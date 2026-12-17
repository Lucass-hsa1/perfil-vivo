import { defineConfig } from 'vite';
import { condicoes } from '../../condicoes.ts';

// O GitHub roda a Action sem instalar nada, por isso tudo vai num arquivo só, que fica no repositório.
export default defineConfig({
  ssr: { noExternal: true, resolve: { conditions: condicoes } },
  build: { ssr: 'src/index.ts', outDir: 'pronta', emptyOutDir: true, minify: false, target: 'node24', rollupOptions: { output: { entryFileNames: 'index.mjs' } } },
});
