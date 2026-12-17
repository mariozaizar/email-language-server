import * as esbuild from 'esbuild';

await Promise.all([
  // Single-file executable CLI bundle for Zed / editors
  esbuild.build({
    entryPoints: ['src/server.ts'],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    outfile: 'dist/email-language-server.cjs',
    banner: {
      js: '#!/usr/bin/env node',
    },
    sourcemap: false,
  }),
  // ESM library bundle for direct unit tests
  esbuild.build({
    entryPoints: ['src/index.ts'],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'esm',
    outfile: 'dist/lib.mjs',
    sourcemap: false,
  }),
]);
