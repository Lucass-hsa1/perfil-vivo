import { defineConfig } from 'vitest/config';
import { condicoes } from './condicoes.ts';

export default defineConfig({ resolve: { conditions: condicoes }, ssr: { resolve: { conditions: condicoes } }, test: { testTimeout: 30_000, include: ['packages/*/testes/*.test.ts'] } });
