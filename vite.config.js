import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, normalizePath } from 'vite';

const bundledLicenses = {
  'inter.txt': '@fontsource-variable/inter/LICENSE',
  'space-grotesk.txt': '@fontsource-variable/space-grotesk/LICENSE',
  'font-awesome.txt': '@fortawesome/fontawesome-free/LICENSE.txt',
  'chart-js.txt': 'chart.js/LICENSE.md',
  'kurkle-color.txt': '@kurkle/color/LICENSE.md'
};
const visualManifestFile = normalizePath(fileURLToPath(new URL('./VISUAL_ASSETS.json', import.meta.url)));

export default defineConfig({
  publicDir: false,
  plugins: [{
    name: 'gisrcorp-visual-positions',
    enforce: 'pre',
    transform(source, id) {
      if (id !== visualManifestFile) return;
      const { galerias, geometria, explorar } = JSON.parse(source);
      return {
        code: JSON.stringify({
          galerias: galerias.map(({ categoria, pista, repeticiones, posiciones }) => ({
            categoria, pista, repeticiones,
            posiciones: posiciones.map(({ marcador, proporcionOriginal }) => ({ marcador, proporcionOriginal }))
          })),
          geometria: { horizontal: { proporcionTarjeta: geometria.horizontal.proporcionTarjeta } },
          explorar: { ordenDeclarado: explorar.ordenDeclarado }
        }),
        map: null
      };
    }
  }, {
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
        studio: fileURLToPath(new URL('./studio/index.html', import.meta.url)),
        control: fileURLToPath(new URL('./control/index.html', import.meta.url))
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
