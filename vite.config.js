import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const bundledLicenses = {
  'inter.txt': '@fontsource-variable/inter/LICENSE',
  'space-grotesk.txt': '@fontsource-variable/space-grotesk/LICENSE',
  'font-awesome.txt': '@fortawesome/fontawesome-free/LICENSE.txt'
};

export default defineConfig({
  publicDir: false,
  plugins: [{
    name: 'gisrcorp-asset-licenses',
    apply: 'build',
    generateBundle() {
      for (const [file, source] of Object.entries(bundledLicenses)) {
        this.emitFile({
          type: 'asset',
          fileName: `licenses/${file}`,
          source: readFileSync(new URL(`./node_modules/${source}`, import.meta.url))
        });
      }
    }
  }],
  build: {
    rolldownOptions: {
      input: {
        home: fileURLToPath(new URL('./index.html', import.meta.url)),
        studio: fileURLToPath(new URL('./studio/index.html', import.meta.url))
      }
    }
  },
  server: {
    fs: {
      deny: [
        '.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.gisrcorp-data/**',
        '**/*.sqlite*', '**/outbox/**', '**/media/**', '**/server/**', '**/scripts/**'
      ]
    },
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${process.env.API_PORT || 3001}`,
        changeOrigin: false
      }
    }
  }
});
