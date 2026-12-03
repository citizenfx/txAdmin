import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';
import { beforeEach, expect, it, suite, vi } from 'vitest';

let convars: Record<string, string>;
const GetConvar = (name: string, fallback: string) => convars[name] ?? fallback;
const GetConvarBool = (name: string, fallback: boolean) => {
    const value = convars[name]?.toLowerCase();
    if (value === 'true' || value === '1') return 1; //legacy fxserver returns 1 instead of true
    if (value === 'false' || value === '0') return false;
    return fallback;
};

beforeEach(() => {
    convars = {
        txAdminServerMode: 'true',
        'txAdmin-menuEnabled': 'true',
        'txAdmin-luaComHost': 'localhost:40120',
        'txAdmin-luaComToken': 'trusted-token',
    };
});

const bundle = buildSync({
    entryPoints: [fileURLToPath(new URL('./index.ts', import.meta.url))],
    bundle: true,
    write: false,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
}).outputFiles[0]!.text;

const nodeRequire = createRequire(import.meta.url);
const runBundle = () => {
    const onNet = vi.fn();
    const log = vi.fn();
    const trace = vi.fn();
    const setNodeInterval = vi.fn();
    runInNewContext(bundle, {
        GetConvar,
        GetConvarBool,
        GetGameName: () => 'fxserver',
        GetCurrentResourceName: () => 'monitor',
        PrintStructuredTrace: trace,
        onNet,
        //node:timers is stubbed so the memory reporter does not leave a real interval running
        require: (id: string) => (id === 'node:timers' ? { setInterval: setNodeInterval } : nodeRequire(id)),
        process: { memoryUsage: { rss: () => 0 } },
        console: { log, warn: vi.fn() },
    });
    return { onNet, log, trace, setNodeInterval };
};

const entrypoint = readFileSync(new URL('../../entrypoint.js', import.meta.url), 'utf8');
const runEntrypoint = (nodeVersion: string) => {
    const load = vi.fn();
    const exit = vi.fn((code: number) => { throw new Error(`exit ${code}`); });
    runInNewContext(entrypoint, {
        IsDuplicityVersion: () => true,
        GetConvar,
        require: load,
        console: { log: vi.fn() },
        process: { versions: { node: nodeVersion }, exit },
    });
    return load;
};

suite('Resource bootstrap', () => {
    it('is loaded by the entrypoint in server mode', () => {
        const load = runEntrypoint('22.12.0');
        expect(load.mock.calls).toEqual([['./resource/server.js']]);
    });

    it('stops the entrypoint on Node.js older than 22', () => {
        expect(() => runEntrypoint('16.9.1')).toThrow('exit 999');
    });

    it('starts the memory reporter even with the menu disabled', () => {
        convars['txAdmin-menuEnabled'] = 'false';
        const { onNet, log, trace, setNodeInterval } = runBundle();
        expect(trace).toHaveBeenCalledOnce();
        expect(JSON.parse(trace.mock.calls[0]![0]).type).toBe('txAdminLogNodeHeap');
        expect(setNodeInterval).toHaveBeenCalledOnce();
        expect(setNodeInterval).toHaveBeenCalledWith(expect.any(Function), 10_000);
        expect(onNet).not.toHaveBeenCalled();
        expect(log).not.toHaveBeenCalled();
    });

    it('registers WebPipe when enabled', () => {
        const { onNet, log } = runBundle();
        expect(onNet).toHaveBeenCalledOnce();
        expect(onNet).toHaveBeenCalledWith('txsv:webpipe:req', expect.any(Function));
        expect(log).not.toHaveBeenCalled();
    });

    it.each([
        ['txAdmin-menuEnabled', 'false', undefined],
        ['txAdmin-luaComHost', 'invalid', 'API Host or Pipe Token ConVars not found'],
        ['txAdmin-luaComToken', 'invalid', 'API Host or Pipe Token ConVars not found'],
        ['txAdmin-luaComToken', 'removed', 'Please do not restart the monitor resource.'],
    ])('does not register WebPipe when %s is %s', (name, value, error) => {
        convars[name] = value;
        const { onNet, log } = runBundle();
        expect(onNet).not.toHaveBeenCalled();
        if (error) {
            expect(log).toHaveBeenCalledOnce();
            expect(log.mock.calls[0]![0]).toContain(error);
        } else {
            expect(log).not.toHaveBeenCalled();
        }
    });
});
