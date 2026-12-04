import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const siteUrl = (process.env.VITE_SITE_URL || 'https://alibeks.github.io/proforientation').replace(/\/+$/, '');

export default defineConfig({
  base: process.env.SITE_BASE || './',
  plugins: [
    {
      name: 'inject-site-url',
      transformIndexHtml(html) {
        return html.replaceAll('__SITE_URL__', siteUrl);
      },
    },
  ],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        admin: resolve(__dirname, 'admin/index.html'),
      },
    },
  },
});
