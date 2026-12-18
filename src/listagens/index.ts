import { getCollection } from 'astro:content';
import type { ImageMetadata } from 'astro';
import { colecoes, rotuloCampo, type Colecao } from '../nucleo/colecoes';
import { config } from '../nucleo/config';
import type { Dados } from '../nucleo/conteudo';
import { filtrosDe, ligado, nomeValor, precoDe, valoresFiltro, type Filtro, type Referencias } from '../nucleo/listagem';
import { t, type ChaveTexto } from '../i18n';

/*
 * Listagens no site: lê uma coleção com a pista `listagem` e devolve cada entrada pronta a mostrar
 * (capa, fotografias, estado, preço…), só com as visíveis.
 *
 *   import { lerListagem } from 'painel-astro/listagens';
 *   const { itens, filtros } = await lerListagem('bicicletas', lang);
 *
 * Os componentes Listagem, FiltrosListagem e FichaListagem usam isto; um site com desenho próprio pode
 * usar só esta função.
 */

export type { Filtro };
/**
 * Os nomes da config (estado, campos, opções) e as frases dos componentes existem em português e inglês.
 * Para outras línguas do site: recebe o texto em português e devolve-o traduzido.
 */
export type Traduzir = (texto: string, lang: string) => string;

export interface FotografiaSite {
  readonly imagem: ImageMetadata;
  readonly alt: string;
}

export interface ItemListagem {
  readonly id: string;
  /** Endereço da ficha nesta língua, pela pista `verNoSite`; null sem ela. */
  readonly url: string | null;
  readonly titulo: string;
  readonly referencia: string;
  readonly fotos: readonly FotografiaSite[];
  /** A primeira fotografia. */
  readonly capa: FotografiaSite | undefined;
  readonly destaque: boolean;
  /** undefined = sem estado preenchido (disponível). */
  readonly estado: { readonly valor: string; readonly nome: string } | undefined;
  /** Já formatado; null se a listagem não tiver preços. */
  readonly preco: string | null;
  /** Os campos da pista `resumo`, já legíveis. */
  readonly resumo: readonly string[];
  /** Valores para os filtros, por campo. */
  readonly filtros: Readonly<Record<string, readonly string[]>>;
  /** Os valores da entrada, como vêm da coleção do Astro. */
  readonly dados: Dados;
  /** A entrada do Astro (para render(entrada) nos .md). */
  readonly entrada: unknown;
  /** Nome de um campo na língua da página. */
  rotulo(campo: string): string;
  /** Valor de um campo na língua da página; '' se estiver vazio. Um campo `soAdmin` nunca sai daqui. */
  texto(campo: string): string;
}

type EntradaAstro = { id: string; data: Dados };

/** Referências ({ id, collection }) e datas como texto, para se tratarem como no ficheiro. */
const simples = (v: unknown): unknown => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (v && typeof v === 'object' && 'collection' in v && 'id' in v) return (v as { id: unknown }).id;
  return v;
};

function colecaoDe(nome: string): Colecao {
  const c = colecoes().find((x) => x.nome === nome);
  if (!c?.pistas.listagem) throw new Error(`painel-astro: "${nome}" não é uma listagem. Falta colecoes.${nome}.listagem em painel.config.ts${c ? '' : ', ou a coleção em content.config.ts'}.`);
  return c;
}

const ler = async (nome: string) => (await getCollection(nome as never)) as EntradaAstro[];

/** Uma frase dos componentes, na língua da página. */
export function frase(chave: ChaveTexto, lang: string, traduzir?: Traduzir, valores?: Record<string, string | number>): string {
  if (lang === 'pt' || lang === 'en') return t(lang, chave, valores);
  return traduzir ? traduzir(t('pt', chave, valores), lang) : t('en', chave, valores);
}

export async function lerListagem(nome: string, lang: string = config.linguas.principal, traduzir?: Traduzir): Promise<{ itens: ItemListagem[]; filtros: Filtro[] }> {
  const c = colecaoDe(nome);
  const l = c.pistas.listagem ?? {};
  const lingua = lang === 'pt' || (lang !== 'en' && traduzir) ? 'pt' : 'en';
  const tr = (texto: string) => (lang !== 'pt' && lang !== 'en' && traduzir && texto ? traduzir(texto, lang) : texto);
  const sufixo = lang === config.linguas.principal ? '' : `_${lang}`;
  /** Um texto do conteúdo: a tradução, ou o da língua principal se ela faltar. */
  const doConteudo = (d: Dados, campo: string): unknown => (sufixo && d[campo + sufixo]) || d[campo];

  // Nomes das referências (marca, consultor…), e as fotografias por entrada.
  const referencias: Record<string, { id: string; nome: string }[]> = {};
  for (const campo of c.campos) {
    if (campo.tipo !== 'referencia' || !campo.referencia || campo.pista.soAdmin) continue;
    const alvo = colecoes().find((x) => x.nome === campo.referencia);
    referencias[campo.nome] = (await ler(campo.referencia)).map((e) => ({ id: e.id, nome: String((alvo?.titulo && doConteudo(e.data, alvo.titulo)) || e.id) }));
  }
  const fotos = new Map<string, { ordem: number; foto: FotografiaSite }[]>();
  if (l.galeria) {
    for (const f of await ler(l.galeria.colecao)) {
      const dono = String(simples(f.data[l.galeria.campo]));
      const lista = fotos.get(dono) ?? [];
      lista.push({ ordem: Number(f.data.ordem ?? 0), foto: { imagem: f.data.imagem as ImageMetadata, alt: String(doConteudo(f.data, 'alt') ?? '') } });
      fotos.set(dono, lista);
    }
  }

  const entradas = (await ler(nome))
    .map((e) => ({ e, dados: Object.fromEntries(Object.entries(e.data).map(([k, v]) => [k, simples(v)])) as Dados }))
    .filter(({ dados }) => !l.visivel || ligado(c, dados, l.visivel));
  const filtros = filtrosDe(c, entradas.map((x) => x.dados), lingua, referencias as Referencias)
    .filter((f) => !c.campos.find((x) => x.nome === f.campo)?.pista.soAdmin)
    .map((f) => ({ campo: f.campo, nome: tr(f.nome), opcoes: f.opcoes.map((o) => ({ valor: o.valor, nome: f.campo in referencias ? o.nome : tr(o.nome) })) }));

  const itens = entradas.map(({ e, dados }): ItemListagem => {
    const texto = (campo: string): string => {
      const def = c.campos.find((x) => x.nome === campo);
      if (!def || def.pista.soAdmin) return '';
      const v = doConteudo(dados, campo);
      if (v === undefined || v === null || v === '') return '';
      if (def.tipo === 'booleano') return v === true ? tr(nomeValor(c, campo, 'sim', lingua)) : '';
      if (campo === l.preco?.campo) return precoDe(c, dados, lingua, lang) ?? '';
      if (typeof v === 'number') return new Intl.NumberFormat(lang === 'pt' ? 'pt-PT' : lang).format(v) + (def.pista.unidade ? ` ${def.pista.unidade}` : '');
      if (def.tipo === 'referencia') return nomeValor(c, campo, String(v), lingua, referencias);
      const escolha = def.tipo === 'escolha' || def.tipo === 'escolhas';
      return (Array.isArray(v) ? v : [v]).map((x) => (escolha ? tr(nomeValor(c, campo, String(x), lingua)) : String(x))).join(', ');
    };
    const galeria = (fotos.get(e.id) ?? []).sort((a, b) => a.ordem - b.ordem).map((f) => f.foto);
    const estado = l.estado && dados[l.estado.campo] ? String(dados[l.estado.campo]) : '';
    const caminho = c.pistas.verNoSite?.replace('{id}', e.id);
    const preco = precoDe(c, dados, lingua, lang);
    return {
      id: e.id,
      url: caminho ? (sufixo ? `/${lang}${caminho}` : caminho) : null,
      titulo: (c.titulo && texto(c.titulo)) || e.id,
      referencia: l.referencia ? String(dados[l.referencia.campo] ?? '') : '',
      fotos: galeria,
      capa: galeria[0],
      destaque: ligado(c, dados, l.destaque),
      estado: estado && l.estado ? { valor: estado, nome: tr(nomeValor(c, l.estado.campo, estado, lingua)) } : undefined,
      preco: preco && l.preco && typeof dados[l.preco.campo] !== 'number' ? tr(preco) : preco,
      resumo: (c.pistas.resumo ?? []).map(texto).filter(Boolean),
      filtros: Object.fromEntries(filtros.map((f) => [f.campo, valoresFiltro(c, dados, f.campo)])),
      dados: e.data,
      entrada: e,
      rotulo: (campo) => {
        const def = c.campos.find((x) => x.nome === campo);
        return def ? tr(rotuloCampo(def, lingua)) : campo;
      },
      texto,
    };
  });

  // Como no painel: pelo campo de ordem, ou as mais recentes primeiro. Os destaques vêm antes.
  const numero = (i: ItemListagem) => Number((c.ordem && i.dados[c.ordem]) ?? 0);
  itens.sort((a, b) => Number(b.destaque) - Number(a.destaque) || numero(a) - numero(b) || b.referencia.localeCompare(a.referencia, 'pt', { numeric: true }) || a.titulo.localeCompare(b.titulo, lang));
  return { itens, filtros };
}

/** Para o getStaticPaths das fichas: um caminho por entrada visível. */
export async function caminhosListagem(nome: string): Promise<{ params: { id: string } }[]> {
  return (await lerListagem(nome)).itens.map((i) => ({ params: { id: i.id } }));
}
