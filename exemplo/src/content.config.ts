import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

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

const paginas = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/paginas' }),
  schema: z.record(z.string(), z.union([z.string(), z.number()])),
});

export const collections = { paginas, equipa };
