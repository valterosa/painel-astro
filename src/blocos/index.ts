import { z } from 'astro/zod';
import type { ImageMetadata } from 'astro';
import type { Marca } from '../textos';

/*
 * Blocos das páginas (painel → Páginas).
 *
 * Um bloco é um componente Astro do site com a descrição dos seus campos. O site junta-os numa lista
 * (src/blocos/index.ts) e cada página (src/content/paginas/<id>.yaml) é uma lista de blocos:
 *
 *   import { definirBloco, campo } from 'painel-astro/blocos';
 *   export default [
 *     definirBloco({
 *       tipo: 'faixa',
 *       nome: { pt: 'Faixa de título', en: 'Title band' },
 *       componente: () => import('./Faixa.astro'),
 *       campos: { titulo: campo.texto({ traduzivel: true, obrigatorio: true }) },
 *     }),
 *   ];
 *
 * O componente recebe PropsBloco: v('titulo') dá o texto na língua da página, m('titulo') a marca do
 * editor de textos, img('foto') a fotografia (use <Imagem> de painel-astro/Imagem.astro).
 */

export type Rotulo = string | { pt: string; en?: string };

export type TipoCampo = 'texto' | 'textoLongo' | 'imagem' | 'ligacao' | 'escolha' | 'numero' | 'caixa';

export interface CampoBloco {
  tipo: TipoCampo;
  rotulo?: Rotulo;
  ajuda?: Rotulo;
  /** Tem uma versão por língua do site (campo_en, campo_es…). */
  traduzivel?: boolean;
  obrigatorio?: boolean;
  /** escolha: valor → nome mostrado. */
  opcoes?: Record<string, Rotulo>;
  /** imagem: pasta onde ficam as fotografias carregadas (por omissão src/assets/paginas). */
  pasta?: string;
  /** textoLongo: o texto divide-se em parágrafos (linha em branco). */
  paragrafos?: boolean;
}

type OpcoesCampo = Omit<CampoBloco, 'tipo'>;

export const campo = {
  texto: (o: OpcoesCampo = {}): CampoBloco => ({ ...o, tipo: 'texto' }),
  textoLongo: (o: OpcoesCampo = {}): CampoBloco => ({ ...o, tipo: 'textoLongo' }),
  imagem: (o: OpcoesCampo = {}): CampoBloco => ({ ...o, tipo: 'imagem' }),
  /** Endereço: uma página do site ("/contacto", "#avaliacao") ou https://… */
  ligacao: (o: OpcoesCampo = {}): CampoBloco => ({ ...o, tipo: 'ligacao' }),
  escolha: (opcoes: Record<string, Rotulo>, o: OpcoesCampo = {}): CampoBloco => ({ ...o, opcoes, tipo: 'escolha' }),
  numero: (o: OpcoesCampo = {}): CampoBloco => ({ ...o, tipo: 'numero' }),
  caixa: (o: OpcoesCampo = {}): CampoBloco => ({ ...o, tipo: 'caixa' }),
};

export interface DefinicaoBloco {
  /** Identificador no YAML (minúsculas e hífens). */
  tipo: string;
  /** Nome na biblioteca de blocos, escrito para o cliente. */
  nome: Rotulo;
  descricao?: Rotulo;
  /** Ícone do painel (ver src/ui/icones.js). */
  icone?: string;
  componente: () => Promise<{ default: unknown }>;
  campos: Record<string, CampoBloco>;
  /** Recebe um número ("01", "02"…) pela ordem na página. */
  numerado?: boolean;
  /** Não se move, não se apaga e não aparece na biblioteca (motor de pesquisa, formulários…). */
  fixo?: boolean;
  /** Valores ao inserir o bloco. */
  exemplo?: Record<string, unknown>;
}

export function definirBloco(d: DefinicaoBloco): DefinicaoBloco {
  if (!/^[a-z][a-z0-9-]*$/.test(d.tipo)) throw new Error(`[painel-astro] bloco "${d.tipo}": o tipo só pode ter minúsculas, algarismos e hífens`);
  for (const nome of Object.keys(d.campos)) {
    if (!/^[a-z][a-zA-Z0-9_]*$/.test(nome) || ['tipo', 'id', 'oculto', 'semNumero'].includes(nome)) {
      throw new Error(`[painel-astro] bloco "${d.tipo}": nome de campo inválido "${nome}"`);
    }
  }
  return d;
}

/** Campos comuns a todos os blocos no YAML. */
export const ID_BLOCO = /^[a-z0-9][a-z0-9-]{0,39}$/;

export interface PaginaBlocos {
  _nome: string;
  _caminho: string;
  _ordem?: string | number;
  _fixa?: boolean;
  /** Aparece no menu do site (config paginas.menu). */
  _menu?: boolean;
  /** Nome no menu (_menu_nome_en… nas outras línguas). Vazio = _nome. */
  _menu_nome?: string;
  blocos: Bloco[];
  [campo: string]: unknown;
}

export interface Bloco {
  tipo: string;
  id: string;
  oculto?: boolean;
  semNumero?: boolean;
  [campo: string]: unknown;
}

export interface ItemMenu {
  nome: string;
  /** Endereço na língua principal ("/sobre"); o prefixo da língua é com o site. */
  caminho: string;
}

/**
 * As páginas com "Mostrar no menu" ligado, pela ordem do painel, com o nome na língua pedida:
 *
 *   const itens = itensMenu(await getCollection('paginas'), lang);
 */
export function itensMenu(paginas: readonly { data: object }[], lang: string): ItemMenu[] {
  const ordem = (d: Record<string, unknown>) => Number(d._ordem ?? 999);
  return paginas
    .map((p) => p.data as Record<string, unknown>)
    .filter((d) => d._menu === true)
    .sort((a, b) => ordem(a) - ordem(b) || String(a._nome).localeCompare(String(b._nome)))
    .map((d) => ({ nome: String(d[`_menu_nome_${lang}`] || d._menu_nome || d._nome), caminho: String(d._caminho) }));
}

/** Fotografia de um bloco: a otimizada no build ou o endereço da do rascunho (pré-visualização). */
export type ImagemBloco = ImageMetadata | string;

export interface PropsBloco {
  /** Texto na língua da página (cai para a língua principal se a tradução estiver vazia). */
  v: (campo: string) => string;
  /** O mesmo texto em parágrafos (linha em branco = novo parágrafo). */
  p: (campo: string) => string[];
  /** Marca do editor de textos (data-ed). */
  m: (campo: string, tipo?: 'paragrafos') => Marca;
  /** Fotografia do campo (vazio se não houver). */
  img: (campo: string) => ImagemBloco | undefined;
  /** Valor tal como está (números, caixas, escolhas, ligações). */
  valor: (campo: string) => unknown;
  lang: string;
  /** "01", "02"… nos blocos numerados. */
  numero?: string;
  id: string;
  pagina: { id: string; caminho: string };
  /** Na pré-visualização do painel (rascunho), não no site publicado. */
  previsualizacao: boolean;
}

/**
 * Esquema da coleção das páginas, para o content.config.ts do site:
 *
 *   import blocos from './blocos';
 *   import { esquemaPaginas } from 'painel-astro/blocos';
 *   const paginas = defineCollection({
 *     loader: glob({ pattern: '*.yaml', base: './src/content/paginas' }),
 *     schema: ({ image }) => esquemaPaginas({ blocos, image, linguas: ['pt', 'en'] }),
 *   });
 */
export function esquemaPaginas(o: { blocos: readonly DefinicaoBloco[]; image: () => z.ZodType; linguas: readonly string[] }) {
  const outras = o.linguas.slice(1);
  const texto = (obrigatorio?: boolean) => (obrigatorio ? z.string().min(1) : z.string().optional());
  const traduzir = (nome: string, base: z.ZodType, traduzivel?: boolean): Record<string, z.ZodType> => ({
    [nome]: base,
    ...(traduzivel ? Object.fromEntries(outras.map((l) => [`${nome}_${l}`, z.string().optional()])) : {}),
  });
  const esquemaCampo = (nome: string, c: CampoBloco): Record<string, z.ZodType> => {
    switch (c.tipo) {
      case 'texto':
      case 'textoLongo':
        return traduzir(nome, texto(c.obrigatorio), c.traduzivel);
      case 'ligacao':
        return traduzir(nome, texto(c.obrigatorio), c.traduzivel);
      case 'imagem':
        return { [nome]: c.obrigatorio ? o.image() : o.image().optional() };
      case 'escolha': {
        const valores = Object.keys(c.opcoes ?? {}) as [string, ...string[]];
        return { [nome]: c.obrigatorio ? z.enum(valores) : z.enum(valores).optional() };
      }
      case 'numero':
        return { [nome]: z.number().optional() };
      case 'caixa':
        return { [nome]: z.boolean().optional() };
    }
  };
  const tipos = o.blocos.map((b) =>
    z
      .object({
        tipo: z.literal(b.tipo),
        id: z.string().regex(ID_BLOCO),
        oculto: z.boolean().optional(),
        semNumero: z.boolean().optional(),
        ...Object.assign({}, ...Object.entries(b.campos).map(([n, c]) => esquemaCampo(n, c))),
      })
      .strict(),
  );
  const bloco = tipos.length > 0 ? z.discriminatedUnion('tipo', tipos as unknown as [z.ZodObject, ...z.ZodObject[]]) : z.never();
  return z
    .object({
      _nome: z.string().min(1),
      _caminho: z.string().regex(/^\/[a-z0-9/-]*$/),
      _ordem: z.union([z.string(), z.number()]).optional(),
      _fixa: z.boolean().optional(),
      _menu: z.boolean().optional(),
      ...traduzir('_menu_nome', z.string().optional(), true),
      ...traduzir('seo_titulo', z.string().min(1), true),
      ...traduzir('seo_descricao', z.string().optional(), true),
      seo_imagem: o.image().optional(),
      blocos: z.array(bloco),
    })
    .strict()
    .superRefine((p, ctx) => {
      const ids = new Set<string>();
      for (const b of p.blocos as Bloco[]) {
        if (ids.has(b.id)) ctx.addIssue({ code: 'custom', message: `id de bloco repetido: "${b.id}"` });
        ids.add(b.id);
      }
    });
}
