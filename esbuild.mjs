import * as esbuild from 'esbuild';

await Promise.all([
  // Single-file executable LSP CLI bundle for Zed / editors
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
  // Single-file executable MCP stdio server bundle for AI agent plugins (Antigravity, Grok Build, Cursor)
  esbuild.build({
    entryPoints: ['src/mcpServer.ts'],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    outfile: 'dist/email-mcp-server.cjs',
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
