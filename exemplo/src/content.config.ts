import { defineCollection, reference } from 'astro:content';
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

/** Uma listagem (painel → Bicicletas): configurada em painel.config.ts, `colecoes.bicicletas`. */
const bicicletas = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/bicicletas' }),
  schema: z.object({
    referencia: z.string(),
    entrada: z.coerce.date(),
    modelo: z.string(),
    modelo_en: z.string().optional(),
    tipo: z.enum(['estrada', 'montanha', 'cidade']),
    quadro: z.enum(['S', 'M', 'L']),
    peso: z.number().optional(),
    preco: z.number().optional(),
    equipamento: z.array(z.string()).default([]),
    descricao: z.string(),
    descricao_en: z.string().optional(),
    situacao: z.enum(['reservada', 'vendida']).optional(),
    visivel: z.boolean().default(true),
    destaque: z.boolean().default(false),
  }),
});

/** As fotografias das bicicletas: um ficheiro por fotografia, feitos pelo painel. */
const fotos_bicicletas = defineCollection({
  loader: glob({ pattern: '**/*.yaml', base: './src/content/fotos_bicicletas' }),
  schema: ({ image }) =>
    z.object({ bicicleta: reference('bicicletas'), ordem: z.number(), imagem: image(), alt: z.string(), alt_en: z.string().optional() }),
});

/** Páginas feitas de blocos (painel → Páginas); as rotas são geradas pelo painel-astro. */
const paginas = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/paginas' }),
  schema: ({ image }) => esquemaPaginas({ blocos, image, linguas: ['pt', 'en'] }),
});

export const collections = { paginas, equipa, bicicletas, fotos_bicicletas };
