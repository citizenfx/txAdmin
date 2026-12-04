import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { buildSync, type BuildOptions } from 'esbuild';
import { expect, it, suite } from 'vitest';
import { getResourceBuildOptions } from '../../scripts/build/resource';

const [serverOptions, clientOptions] = getResourceBuildOptions('out');
const srcPath = (file: string) => fileURLToPath(new URL(`../${file}`, import.meta.url));

/**
 * Bundles with the options of the real build, optionally swapping the entry file
 */
const bundle = (options: BuildOptions | undefined, overrides: BuildOptions = {}) => {
    if (!options) throw new Error('Missing build options.');
    return buildSync({ ...options, sourcemap: false, write: false, ...overrides }).outputFiles![0]!.text;
};
const serverIndexBundle = bundle(serverOptions);
const serverStateBundle = bundle(serverOptions, { entryPoints: [srcPath('server/serverState.ts')] });
const clientIndexBundle = bundle(clientOptions);
const clientStateBundle = bundle(clientOptions, {
    entryPoints: [srcPath('client/clientState.ts')],
    globalName: 'clientState',
});

const gen8State = { GAME_NAME: 'fivem', IS_FIVEM: true, IS_REDM: false, IS_FIVEM_GEN8: true, IS_FIVEM_GEN9: false };
const gen9State = { GAME_NAME: 'fivem', IS_FIVEM: true, IS_REDM: false, IS_FIVEM_GEN8: false, IS_FIVEM_GEN9: true };
const redmState = { GAME_NAME: 'redm', IS_FIVEM: false, IS_REDM: true, IS_FIVEM_GEN8: false, IS_FIVEM_GEN9: false };

/**
 * Convar natives over a plain object.
 * GetConvarBool follows the native: any casing of true/false, or an integer, otherwise the default.
 * Like legacy fxserver, it returns 1 instead of true.
 */
const convarNatives = (convars: Record<string, string>) => ({
    GetConvar: (name: string, fallback: string) => convars[name] ?? fallback,
    GetConvarBool: (name: string, fallback: boolean) => {
        const value = convars[name]?.toLowerCase();
        if (value === undefined) return fallback;
        if (value === 'true') return 1;
        if (value === 'false') return false;
        const parsed = parseInt(value, 10);
        if (Number.isNaN(parsed)) return fallback;
        return parsed !== 0 ? 1 : false;
    },
});


/**
 * Runs a server bundle with stubbed natives, where process.exit() stops it like in fxserver
 */
class ExitSignal extends Error {
    constructor(public readonly code: number) { super(`exit ${code}`); }
}
const serverConvars = {
    txAdminServerMode: 'true',
    'txAdmin-menuEnabled': 'true',
    'txAdmin-luaComHost': '127.0.0.1:40120',
    'txAdmin-luaComToken': 'luacom-token',
};
const runServer = (code: string, convars: Record<string, string>, natives?: Record<string, unknown>) => {
    const logs: string[] = [];
    const module = { exports: {} as Record<string, unknown> };
    let exitCode: number | undefined;
    try {
        runInNewContext(code, {
            module,
            exports: module.exports,
            console: { log: (message: string) => logs.push(message) },
            process: { exit: (code: number) => { throw new ExitSignal(code); } },
            require: createRequire(import.meta.url),
            setInterval: () => { },
            ...(natives ?? {
                ...convarNatives(convars),
                GetGameName: () => 'fxserver',
                GetCurrentResourceName: () => 'monitor',
                onNet: () => { },
                PrintStructuredTrace: () => { },
            }),
        });
    } catch (error) {
        if (!(error instanceof ExitSignal)) throw error;
        exitCode = error.code;
    }
    return { state: { ...module.exports }, logs, exitCode };
};

suite('server state', () => {
    it.each([
        [undefined, gen8State],
        ['gta5', gen8State],
        ['rdr3', redmState],
        ['gta5enhanced', gen9State],
    ])('detects the game from gamename %s', (gamename, expected) => {
        const convars = gamename ? { ...serverConvars, gamename } : serverConvars;
        const { state, exitCode } = runServer(serverStateBundle, convars);
        expect(exitCode).toBeUndefined();
        expect(state).toEqual({
            ...expected,
            RESOURCE_NAME: 'monitor',
            MENU_ENABLED: true,
            LUACOMHOST: '127.0.0.1:40120',
            LUACOMTOKEN: 'luacom-token',
        });
    });

    it.each(['redm', 'gta4', ''])('stops the server on the unknown gamename "%s"', (gamename) => {
        const { logs, exitCode } = runServer(serverStateBundle, { ...serverConvars, gamename });
        expect(exitCode).toBe(999);
        expect(logs).toEqual([
            `txAdmin resource fatal error: unknown gamename convar '${gamename}', expected 'gta5', 'rdr3' or 'gta5enhanced'.`,
        ]);
    });

    it.each([
        ['true', true],
        ['TRUE', true],
        ['1', true],
        ['false', false],
        ['0', false],
        ['yes', false],
        [undefined, false],
    ])('reads the menu convar %s as %s', (value, expected) => {
        const { 'txAdmin-menuEnabled': _removed, ...convars } = serverConvars;
        const { state } = runServer(serverStateBundle, value === undefined ? convars : { ...convars, 'txAdmin-menuEnabled': value });
        expect(state.MENU_ENABLED).toBe(expected);
    });
});

suite('server entry', () => {
    it('loads in server mode', () => {
        const { logs, exitCode } = runServer(serverIndexBundle, serverConvars);
        expect(exitCode).toBeUndefined();
        expect(logs).toEqual([]);
    });

    it.each([
        ['outside fxserver', {}, 'the server scripts must be run inside FXServer.'],
        [
            'on the client side',
            { ...convarNatives({ txAdminServerMode: 'true' }), GetGameName: () => 'fivem' },
            `the server scripts must be run on the server side, but the game name is 'fivem'.`,
        ],
        [
            'outside txAdmin server mode',
            { ...convarNatives({}), GetGameName: () => 'fxserver' },
            'the server scripts must be run by a server started by txAdmin.',
        ],
    ])('stops when loaded %s, before reading any state', (_title, natives, reason) => {
        //NOTE: GetCurrentResourceName is not stubbed, so reading the state would throw
        const { logs, exitCode } = runServer(serverIndexBundle, {}, natives);
        expect(exitCode).toBe(999);
        expect(logs).toEqual([`txAdmin resource fatal error: ${reason}`]);
    });
});


/**
 * Runs a client bundle with stubbed natives, in a context that has no node globals
 */
const runClient = (code: string, gameName: string, isEnhanced?: boolean | number) => {
    const logs: string[] = [];
    const context: Record<string, unknown> = {
        console: { log: (message: string) => logs.push(message) },
        ...convarNatives({ 'txAdmin-menuEnabled': 'true' }),
        GetGameName: () => gameName,
        GetCurrentResourceName: () => 'monitor',
    };
    if (isEnhanced !== undefined) context.IsGameEnhancedVersion = () => isEnhanced;
    runInNewContext(code, context);
    return { state: { ...(context.clientState as Record<string, unknown>) }, logs };
};

suite('client state', () => {
    it.each([
        ['fivem', undefined, gen8State],
        ['fivem', false, gen8State],
        ['fivem', true, gen9State],
        ['fivem', 0, gen8State],
        ['fivem', 1, gen9State],
        ['redm', undefined, redmState],
        ['redm', true, redmState],
    ])('detects the game from game name %s and IsGameEnhancedVersion %s', (gameName, isEnhanced, expected) => {
        const { state } = runClient(clientStateBundle, gameName, isEnhanced);
        expect(state).toEqual({ ...expected, RESOURCE_NAME: 'monitor', MENU_ENABLED: true });
    });

    it.each(['fxserver', 'libertym'])('throws on the unknown game name %s', (gameName) => {
        expect(() => runClient(clientStateBundle, gameName)).toThrow(`Unknown game name: ${gameName}`);
    });
});

suite('client entry', () => {
    it('loads without node globals', () => {
        const { logs } = runClient(clientIndexBundle, 'fivem', true);
        expect(logs).toEqual([]);
    });
});
