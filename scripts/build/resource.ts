import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild, { type BuildOptions } from 'esbuild';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));

/**
 * The resource has one bundle per side, each one built for its own runtime.
 * NOTE: it is a production build when the license banner is provided.
 */
export const getResourceBuildOptions = (outputRoot: string, licenseBanner?: string): BuildOptions[] => {
    const production = licenseBanner !== undefined;
    const common: BuildOptions = {
        bundle: true,
        outdir: outputRoot,
        charset: 'utf8',
        minifyWhitespace: production,
        banner: production ? { js: licenseBanner } : undefined,
        legalComments: production ? 'none' : 'eof',
    };
    return [
        {
            //Runs in the fxserver node runtime, loaded by entrypoint.js
            ...common,
            entryPoints: {
                'resource/server': path.join(projectRoot, 'resource_ts', 'server', 'index.ts'),
            },
            platform: 'node',
            target: 'node22',
            format: 'cjs',
            sourcemap: production ? false : 'linked',
        },
        {
            //Runs in the game client, which is not node
            //FIXME:NEXT:UPDATE: the target is a guess, the client js runtime version was not checked in game
            ...common,
            entryPoints: {
                'resource/client': path.join(projectRoot, 'resource_ts', 'client', 'index.ts'),
            },
            platform: 'browser',
            target: 'es2020',
            format: 'iife',
        },
    ];
};

export const buildResource = async (outputRoot: string, licenseBanner?: string) => {
    await Promise.all(
        getResourceBuildOptions(outputRoot, licenseBanner).map((options) => esbuild.build(options)),
    );
};
