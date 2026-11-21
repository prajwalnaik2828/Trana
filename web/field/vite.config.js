// vite.config.js
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'node:fs';
import path from 'node:path';
import { handleStubRequest } from './dev-stub/server.mjs';

function embeddedStubPlugin(mode, apiTarget) {
  let backendActive = false;
  let lastCheck = 0;

  async function checkBackend() {
    if (mode === 'stub') return false;
    const now = Date.now();
    if (now - lastCheck < 2000) return backendActive;
    lastCheck = now;
    try {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 400);
      const res = await fetch(`${apiTarget}/api/health`, { signal: controller.signal });
      clearTimeout(id);
      backendActive = res.ok;
    } catch {
      backendActive = false;
    }
    return backendActive;
  }

  const middleware = async (req, res, next) => {
    const url = req.url || '';
    if (url.startsWith('/api') || url.startsWith('/__stub')) {
      if (url.startsWith('/__stub') || mode === 'stub') {
        return handleStubRequest(req, res);
      }
      const hasBackend = await checkBackend();
      if (!hasBackend) {
        return handleStubRequest(req, res);
      }
    }
    next();
  };

  return {
    name: 'embedded-stub-plugin',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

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
    '/__stub': {
      target: apiTarget,
      changeOrigin: true,
    },
  };

  // Check if icons exist in public/icons
  const hasIcon192 = fs.existsSync(path.resolve('public/icons/icon-192.png'));
  const hasIcon512 = fs.existsSync(path.resolve('public/icons/icon-512.png'));
  const manifestIcons = (hasIcon192 && hasIcon512)
    ? [
        {
          src: '/icons/icon-192.png',
          sizes: '192x192',
          type: 'image/png',
        },
        {
          src: '/icons/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
        },
      ]
    : undefined;

  return {
    plugins: [
      embeddedStubPlugin(mode, apiTarget),
      react(),
      tailwindcss(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src/offline',
        filename: 'sw.js',
        registerType: 'prompt',
        devOptions: {
          enabled: false,
        },
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
          globIgnores: ['**/tiles/**', 'tiles/**'],
        },
        manifest: {
          name: 'TRANA Field',
          short_name: 'TRANA',
          description: 'Offline-First Disaster Relief Allocation Engine',
          display: 'standalone',
          start_url: '/',
          theme_color: '#0284c7',
          background_color: '#f8fafc',
          icons: manifestIcons,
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
