import { defineConfig, passthroughImageService } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import tailwind from '@astrojs/tailwind';

const isBuild = process.argv.includes('build');

export default defineConfig({
  output: 'server',
  adapter: cloudflare({
    entrypointResolution: 'auto',
    platformProxy: { enabled: true },
    imageService: 'passthrough',
  }),
  image: {
    service: passthroughImageService(),
  },
  integrations: [
    react(),
    tailwind(),
  ],
  vite: {
    resolve: {
      conditions: ['workerd', 'worker', 'browser'],
      alias: isBuild ? {
        'react-dom/server': 'react-dom/server.edge',
      } : {},
    },
  },
});
