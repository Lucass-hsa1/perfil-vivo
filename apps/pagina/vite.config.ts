import { defineConfig } from 'vite';
import { condicoes } from '../../condicoes.ts';

// Caminhos relativos: a página funciona em qualquer endereço, inclusive numa subpasta
export default defineConfig({ base: './', resolve: { conditions: ['browser', ...condicoes] } });
