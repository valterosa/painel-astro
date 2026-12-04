import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const paginas = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/paginas' }),
  schema: z.record(z.string(), z.union([z.string(), z.number()])),
});

export const collections = { paginas };
