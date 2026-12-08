import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { esquemaPaginas } from 'painel-astro/blocos';
import blocos from './blocos';

/** Pessoas da equipa: aparece no painel sem configuração (formulário automático). */
const equipa = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/equipa' }),
  schema: ({ image }) =>
    z.object({
      nome: z.string(),
      cargo: z.string(),
      cargo_en: z.string().optional(),
      foto: image(),
      bio: z.string(),
      ordem: z.number().default(0),
    }),
});

/** Páginas feitas de blocos (painel → Páginas); as rotas são geradas pelo painel-astro. */
const paginas = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/paginas' }),
  schema: ({ image }) => esquemaPaginas({ blocos, image, linguas: ['pt', 'en'] }),
});

export const collections = { paginas, equipa };
