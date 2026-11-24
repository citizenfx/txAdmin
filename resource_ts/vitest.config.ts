import { defineConfig } from 'vitest/config';

export default defineConfig({
    //The tests import scripts/build/resource.ts, which has no tsconfig.json above it in this repo.
    //Without this, vite searches the parent folders of the repo for one.
    //NOTE: it must be a string, vite still looks for a tsconfig.json when given an object
    esbuild: {
        tsconfigRaw: '{}',
    },
});
