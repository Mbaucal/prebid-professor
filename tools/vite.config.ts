import { fileURLToPath } from 'node:url';
import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { activeCompilerBuildPlugin } from '../scripts/active-compiler-build.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
export default defineConfig({
  root,
  cacheDir: fileURLToPath(new URL('../.generated/vite-cache', import.meta.url)),
  resolve: { alias: [{find: /^terser$/, replacement: fileURLToPath(new URL('../vendor/terser-compatible-security/index.mjs', import.meta.url))}] },
  plugins: [react(), cloudflare({configPath: fileURLToPath(new URL('../wrangler.jsonc', import.meta.url))}), activeCompilerBuildPlugin(root)],
});
