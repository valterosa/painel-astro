import { Document, parseDocument } from 'yaml';
import type { Alteracao, Armazem } from './armazem';
import { rotuloCampo, rotuloOpcao, valorResumo, type Colecao, type Entrada } from './colecoes';
import { config, SUFIXOS } from './config';
import { aplicar, objeto, OPCOES_YAML, relativo, resolver, type Dados } from './conteudo';
import { EXTENSAO } from './imagens';
import { rotulo, t, type LinguaPainel } from '../i18n';

/*
 * Listagens (pista `listagem` de uma coleção): casas, bicicletas, máquinas… O formulário é o das outras
 * coleções; aqui está o que elas não têm: a referência automática e a galeria de fotografias.
 *
 * Cada fotografia é um ficheiro da coleção da galeria, src/content/<galeria>/<entrada>/NN.yaml, com o id
 * da entrada, `ordem`, `imagem` e `alt` (e alt_en, alt_es…). A imagem fica em <pasta>/<entrada>/NN.jpg.
 * A primeira fotografia é a capa.
 */

export interface Fotografia {
  /** "<entrada>/NN" */
  readonly id: string;
  readonly caminho: string;
  readonly numero: number;
  readonly ordem: number;
  /** Caminho da imagem a partir da raiz do projeto. */
  readonly imagem: string;
  readonly dados: Dados;
  readonly texto: string;
}

/** O que se escreve no painel sobre uma fotografia: alt, alt_en, alt_es… */
export const CAMPOS_ALT: readonly string[] = ['alt', ...SUFIXOS.map((s) => `alt${s}`)];

function galeriaDe(c: Colecao) {
  const g = c.pistas.listagem?.galeria;
  return g ? { campo: g.campo, fichas: `src/content/${g.colecao}`, imagens: g.pasta ?? `src/assets/${c.nome}` } : null;
}

/** As fotografias de uma entrada, ou de todas, pela ordem. */
export async function lerFotografias(armazem: Armazem, c: Colecao, entrada?: string): Promise<Fotografia[]> {
  const g = galeriaDe(c);
  if (!g) return [];
  const ficheiros = await armazem.ficheiros(entrada ? `${g.fichas}/${entrada}` : g.fichas, entrada ? 1 : 4);
  return ficheiros
    .filter((f) => /\.ya?ml$/.test(f.caminho))
    .map((f) => {
      const dados = objeto(f.texto);
      const id = f.caminho.slice(g.fichas.length + 1).replace(/\.ya?ml$/, '');
      return {
        id,
        caminho: f.caminho,
        numero: Number(/(\d+)$/.exec(id)?.[1] ?? 0),
        ordem: Number(dados.ordem ?? 0),
        imagem: typeof dados.imagem === 'string' ? resolver(f.caminho, dados.imagem) : '',
        dados,
        texto: f.texto,
      };
    })
    .filter((f) => !entrada || String(f.dados[g.campo]) === entrada)
    .sort((a, b) => a.ordem - b.ordem || a.numero - b.numero);
}

/** Fotografias por entrada, para a lista. */
export function porEntrada(c: Colecao, fotos: readonly Fotografia[]): Map<string, Fotografia[]> {
  const saida = new Map<string, Fotografia[]>();
  const campo = c.pistas.listagem?.galeria?.campo ?? '';
  for (const f of fotos) {
    const id = String(f.dados[campo] ?? '');
    saida.set(id, [...(saida.get(id) ?? []), f]);
  }
  return saida;
}

/** Alterações para acrescentar fotografias no fim da galeria de uma entrada. */
export function alteracoesNovasFotos(c: Colecao, entrada: Entrada, existentes: readonly Fotografia[], novas: readonly { base64: string; tipo: string }[]): Alteracao[] {
  const g = galeriaDe(c);
  if (!g) return [];
  const titulo = (c.titulo && valorResumo(c, entrada, c.titulo)) || entrada.id;
  let numero = Math.max(0, ...existentes.map((f) => f.numero));
  let ordem = Math.max(0, ...existentes.map((f) => f.ordem));
  return novas.flatMap((foto) => {
    const nn = String(++numero).padStart(2, '0');
    const imagem = `${g.imagens}/${entrada.id}/${nn}.${EXTENSAO[foto.tipo] ?? 'jpg'}`;
    const caminho = `${g.fichas}/${entrada.id}/${nn}.yaml`;
    const alt = t(config.linguas.principal === 'pt' ? 'pt' : 'en', 'fotos.altNova', { titulo, n: ++ordem });
    const doc = new Document({ [g.campo]: entrada.id, ordem, imagem: relativo(caminho, imagem), alt });
    return [{ caminho: imagem, base64: foto.base64 }, { caminho, texto: doc.toString(OPCOES_YAML) }];
  });
}

export interface FotografiaEditada {
  readonly id: string;
  /** Descrições por nome do campo (alt, alt_en…). As que não vierem ficam como estão. */
  readonly alt: Readonly<Record<string, string>>;
}

/** Alterações para a nova ordem e as descrições (só os ficheiros que mudam). */
export function alteracoesOrdem(fotos: readonly Fotografia[], editadas: readonly FotografiaEditada[]): Alteracao[] {
  const porId = new Map(fotos.map((f) => [f.id, f]));
  const alteracoes: Alteracao[] = [];
  editadas.forEach((e, indice) => {
    const foto = porId.get(e.id);
    if (!foto) return;
    const valores: Dados = { ordem: indice + 1 };
    for (const campo of CAMPOS_ALT) if (e.alt[campo] !== undefined) valores[campo] = e.alt[campo]?.trim();
    // A descrição principal é obrigatória no esquema: vazia, fica a que estava.
    if (!valores.alt) delete valores.alt;
    const doc = parseDocument(foto.texto);
    const antes = doc.toString(OPCOES_YAML);
    aplicar(doc, valores);
    const depois = doc.toString(OPCOES_YAML);
    if (depois !== antes) alteracoes.push({ caminho: foto.caminho, texto: depois });
  });
  return alteracoes;
}

/** Apagar fotografias. A imagem só se apaga se estiver na pasta desta entrada (nunca uma partilhada). */
export function alteracoesApagarFotos(c: Colecao, entrada: string, fotos: readonly Fotografia[]): Alteracao[] {
  const g = galeriaDe(c);
  return fotos.flatMap((f) => [{ caminho: f.caminho, apagar: true as const }, ...(g && f.imagem.startsWith(`${g.imagens}/${entrada}/`) ? [{ caminho: f.imagem, apagar: true as const }] : [])]);
}

/** O que o painel preenche numa entrada nova de uma listagem: a referência seguinte e o dia de hoje. */
export function valoresDoPainel(c: Colecao, entradas: readonly Entrada[], hoje = new Date()): Dados {
  const { referencia: r, data } = c.pistas.listagem ?? {};
  const valores: Dados = {};
  if (r) {
    const numeros = entradas.map((e) => Number(/(\d+)$/.exec(String(e.dados[r.campo] ?? ''))?.[1] ?? 0));
    valores[r.campo] = `${r.prefixo ?? ''}${String(Math.max(0, ...numeros) + 1).padStart(r.algarismos ?? 4, '0')}`;
  }
  if (data) valores[data] = hoje.toISOString().slice(0, 10);
  return valores;
}

/** Preço na língua do painel: 150000 → "150 000 €". */
export function formatarPreco(valor: number, moeda = 'EUR', lingua = 'pt'): string {
  return new Intl.NumberFormat(lingua === 'pt' ? 'pt-PT' : lingua === 'en' ? 'en-GB' : lingua, {
    style: 'currency',
    currency: moeda,
    minimumFractionDigits: Number.isInteger(valor) ? 0 : 2,
    maximumFractionDigits: 2,
    useGrouping: 'always' as never,
  }).format(valor);
}

/* ---------- estado e filtros: iguais no painel e no site ---------- */

/** Nomes das entradas de outras coleções, por campo de referência. */
export type Referencias = Readonly<Record<string, readonly { id: string; nome: string }[]>>;
/** No estado, uma entrada sem valor (ex.: "Disponível") também é uma escolha. */
const VAZIO = '-';

const campoDe = (c: Colecao, nome: string | undefined) => c.campos.find((x) => x.nome === nome);

/** Uma caixa está ligada? Se faltar no ficheiro, conta o valor por omissão do esquema. */
export function ligado(c: Colecao, dados: Dados, campo: string | undefined): boolean {
  return !!campo && (dados[campo] ?? campoDe(c, campo)?.padrao) === true;
}

/** Os valores de uma entrada num campo com filtro. */
export function valoresFiltro(c: Colecao, dados: Dados, campo: string): string[] {
  if (campoDe(c, campo)?.tipo === 'booleano') return [ligado(c, dados, campo) ? 'sim' : 'nao'];
  const v = dados[campo];
  if (v === undefined || v === null || v === '') return campo === c.pistas.listagem?.estado?.campo ? [VAZIO] : [];
  return (Array.isArray(v) ? v : [v]).map(String);
}

/** Um valor, como se lê. */
export function nomeValor(c: Colecao, campo: string, valor: string, lingua: LinguaPainel, referencias: Referencias = {}): string {
  const l = c.pistas.listagem;
  if (campoDe(c, campo)?.tipo === 'booleano') {
    if (campo === l?.visivel) return t(lingua, valor === 'sim' ? 'lst.visivel' : 'lst.oculto');
    if (campo === l?.destaque) return t(lingua, valor === 'sim' ? 'lst.destaque' : 'lst.semDestaque');
    return t(lingua, valor === 'sim' ? 'lst.sim' : 'lst.nao');
  }
  if (valor === VAZIO && campo === l?.estado?.campo) return l.estado.vazio ? rotulo(l.estado.vazio, lingua) : t(lingua, 'lst.disponivel');
  return referencias[campo]?.find((o) => o.id === valor)?.nome ?? rotuloOpcao(campoDe(c, campo), valor, lingua);
}

export interface Filtro {
  readonly campo: string;
  readonly nome: string;
  readonly opcoes: readonly { valor: string; nome: string }[];
}

/** Os filtros da config, só com os valores que existem, e só os que têm por onde escolher. */
export function filtrosDe(c: Colecao, lista: readonly Dados[], lingua: LinguaPainel, referencias: Referencias = {}): Filtro[] {
  return (c.pistas.listagem?.filtros ?? []).flatMap((campo) => {
    const def = campoDe(c, campo);
    const usados = [...new Set(lista.flatMap((d) => valoresFiltro(c, d, campo)))];
    if (!def || usados.length < 2) return [];
    // Pela ordem do esquema; o que não vier de lá (textos, referências), pela ordem alfabética.
    const ordem = [VAZIO, 'sim', 'nao', ...def.opcoes];
    const pos = (v: string) => (ordem.includes(v) ? ordem.indexOf(v) : ordem.length);
    const opcoes = usados.map((valor) => ({ valor, nome: nomeValor(c, campo, valor, lingua, referencias) }));
    opcoes.sort((a, b) => pos(a.valor) - pos(b.valor) || a.nome.localeCompare(b.nome, 'pt', { numeric: true }));
    return [{ campo, nome: rotuloCampo(def, lingua), opcoes }];
  });
}

/** O preço de uma entrada, ou o texto de quando não tem. null = a listagem não tem preços. */
export function precoDe(c: Colecao, dados: Dados, lingua: LinguaPainel, local: string = lingua): string | null {
  const p = c.pistas.listagem?.preco;
  if (!p) return null;
  const v = dados[p.campo];
  return typeof v === 'number' ? formatarPreco(v, p.moeda, local) : p.vazio ? rotulo(p.vazio, lingua) : t(lingua, 'lst.sobConsulta');
}
