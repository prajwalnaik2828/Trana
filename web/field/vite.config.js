import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'node:fs';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.TRANA_API_TARGET || 'http://127.0.0.1:8000';

  let httpsConfig = undefined;
  if (
    env.TRANA_CERT_FILE &&
    env.TRANA_KEY_FILE &&
    fs.existsSync(env.TRANA_CERT_FILE) &&
    fs.existsSync(env.TRANA_KEY_FILE)
  ) {
    httpsConfig = {
      cert: fs.readFileSync(env.TRANA_CERT_FILE),
      key: fs.readFileSync(env.TRANA_KEY_FILE),
    };
  } else {
    console.warn('HTTPS disabled: cert files not found');
  }

  const proxyConfig = {
    '/api': {
      target: apiTarget,
      changeOrigin: true,
    },
  };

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
          name: 'TRANA Field',
          short_name: 'TRANA',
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
      host: true,
      port: 5173,
      strictPort: true,
      https: httpsConfig,
      proxy: proxyConfig,
    },
    preview: {
      host: true,
      port: 4173,
      strictPort: true,
      https: httpsConfig,
      proxy: proxyConfig,
    },
  };
});
