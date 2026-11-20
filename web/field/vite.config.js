import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'node:fs';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.TRANA_API_TARGET || 'http://127.0.0.1:8000';

  const hasCert = env.TRANA_CERT_FILE && fs.existsSync(env.TRANA_CERT_FILE);
  const hasKey = env.TRANA_KEY_FILE && fs.existsSync(env.TRANA_KEY_FILE);
  const httpsConfig = hasCert && hasKey
    ? {
        cert: fs.readFileSync(env.TRANA_CERT_FILE),
        key: fs.readFileSync(env.TRANA_KEY_FILE),
      }
    : undefined;

  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src/offline',
        filename: 'sw.js',
        registerType: 'autoUpdate',
        manifest: {
          name: 'TRANA Field App',
          short_name: 'TRANA Field',
          description: 'Offline-First Disaster Relief Allocation Field App',
          theme_color: '#0284c7',
          background_color: '#ffffff',
          display: 'standalone',
          icons: [
            {
              src: 'icons/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: 'icons/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
            },
          ],
        },
      }),
    ],
    server: {
      host: '0.0.0.0',
      port: 5173,
      https: httpsConfig,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
  };
});
