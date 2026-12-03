import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, mergeConfig } from 'vite';

import config from '../../config/config.mts';
import { rtlStylesheetPlugin } from './vite/rtl-stylesheet.mts';
import { webStyles } from './vite/web-styles.mts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const apiTarget = process.env.TRUSTROOTS_API_URL || 'http://localhost:3001';
const port = Number(process.env.PORT) || 3000;

function startPlugins() {
  return (
    tanstackStart({
      srcDirectory: 'apps/web/src',
      router: {
        entry: 'start-router.tsx',
        basepath: '/',
      },
      client: { entry: 'react-main.tsx' },
      // Prerendered to public/assets/_shell.html, which Express serves.
      spa: { enabled: true, maskPath: '/assets/' },
    })
      .flat(2)
      // In development Start prefixes every path outside /assets/ with that
      // base, before Vite's proxy could send it to Express.
      .filter(
        plugin =>
          !(
            plugin &&
            'name' in plugin &&
            plugin.name === 'tanstack-start-core:dev-base-rewrite'
          ),
      )
  );
}

const app = defineConfig({
  base: '/assets/',
  root,
  // Express owns public files; copying public/ into public/assets would nest it.
  publicDir: false,
  plugins: [rtlStylesheetPlugin(), ...startPlugins(), react()],
  server: {
    // Honour the configured bind address, including local.js.
    host: config.host,
    port,
    strictPort: true,
    proxy: {
      '^/(?!assets/).*': {
        target: apiTarget,
        changeOrigin: true,
        ws: true,
      },
    },
  },
  // Start prerenders the SPA shell through the preview server. Bind the
  // address it fetches, which in containers can differ from "localhost".
  preview: { host: '127.0.0.1', proxy: {} },
  environments: {
    client: {
      build: {
        outDir: resolve(root, 'public/assets'),
        rolldownOptions: {
          output: { entryFileNames: 'react-main-[hash].js' },
        },
      },
    },
    // Start prerenders the SPA shell with this bundle and serves requests
    // through it, handing unmatched ones to Express.
    ssr: { build: { outDir: resolve(root, 'build/start-server') } },
  },
  build: {
    assetsDir: '.',
    emptyOutDir: false,
    // Inline small assets while keeping larger files independently cacheable.
    assetsInlineLimit: 10000,
    sourcemap: true,
    manifest: 'vite-manifest.json',
    cssCodeSplit: false,
    rolldownOptions: {
      output: {
        assetFileNames: (assetInfo: { name?: string }) => {
          const extension = extname(assetInfo.name || '').toLowerCase();
          if (extension === '.css') return 'react-main.css';
          // Production serves .js with the JavaScript MIME type required by workers.
          if (extension === '.mjs') return '[name]-[hash].js';
          if (/\.(woff2?|eot|ttf|otf)$/.test(extension)) {
            return 'fonts/[name]-[hash][extname]';
          }

          return 'images/[name]-[hash][extname]';
        },
      },
    },
  },
});

export default mergeConfig(webStyles(), app);
