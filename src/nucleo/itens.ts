import { config } from './config';
import { colecoes, humanizar, referenciasIncertas, rotuloColecao, TITULOS, urlEntrada, type Colecao } from './colecoes';
import { objeto, resolver, separar, type Dados } from './conteudo';
import type { Armazem, Estado, Ficheiro, Mudanca, Publicacao, ResultadoPublicar, ResultadoReverter } from './armazem';
import { rotulo, t, type LinguaPainel } from '../i18n';

/*
 * O rascunho visto por itens: uma página, uma entrada de uma coleção ou um imóvel, com as imagens e
 * os outros ficheiros que lhe pertencem. É isto que deixa publicar uma casa e manter um artigo a meio.
 *
 * Um ficheiro pertence a um item quando:
 *  - é o ficheiro dele (src/content/equipa/ana.yaml);
 *  - é uma imagem usada nesse ficheiro, no rascunho ou no site;
 *  - está em `relacionados`, na config `itens` (ex.: as fotografias de um imóvel).
 *
 * Antes de publicar confirma-se que o site não fica com ligações partidas entre conteúdos: isso fazia
 * falhar a build, e o cliente ficava sem perceber porque é que nada mudou.
 */

export interface Item {
  /** O ficheiro principal, que identifica o item. */
  readonly caminho: string;
  readonly tipo: Mudanca['tipo'];
  /** Todos os ficheiros por publicar deste item. */
  readonly ficheiros: readonly string[];
  readonly nome: string;
  readonly seccao: string;
  /** Onde se edita no painel (null se foi apagado ou não tem secção). */
  readonly url: string | null;
  readonly soAdmin: boolean;
}

type Textos = ReadonlyMap<string, string>;
interface Lados {
  readonly rascunho: Textos;
  readonly publicado: Textos;
}

const TEXTO = /\.(md|ya?ml|json)$/i;
const semExtensao = (c: string) => c.replace(/\.[^./]+$/, '');
const nomeFicheiro = (c: string) => c.slice(c.lastIndexOf('/') + 1);
/** Id de um ficheiro dentro de uma pasta ("src/content/perguntas/pt/01.md" → "pt/01"); null se não for dela. */
const idEm = (pasta: string, caminho: string) => (caminho.startsWith(`${pasta}/`) ? semExtensao(caminho.slice(pasta.length + 1)) : null);

function dados(caminho: string, texto: string | undefined): Dados {
  if (texto === undefined) return {};
  try {
    if (caminho.endsWith('.json')) {
      const v: unknown = JSON.parse(texto);
      return v && typeof v === 'object' ? (v as Dados) : {};
    }
    return objeto(caminho.endsWith('.md') ? separar(texto).yaml : texto);
  } catch {
    return {};
  }
}

/** Caminhos de ficheiros escritos num conteúdo: nos campos e, num .md, nas imagens do corpo. */
function caminhosUsados(caminho: string, texto: string): Set<string> {
  const saida = new Set<string>();
  const ver = (v: unknown): void => {
    if (typeof v === 'string') {
      if (v.length > 300 || !/\.[a-z0-9]{2,5}$/i.test(v) || /^[a-z][a-z0-9+.-]*:/i.test(v)) return;
      if (v.startsWith('/')) saida.add(v.slice(1)).add(`public${v}`);
      else saida.add(/^[~@]\//.test(v) ? `src/${v.slice(2)}` : resolver(caminho, v));
    } else if (v && typeof v === 'object') Object.values(v).forEach(ver);
  };
  ver(dados(caminho, texto));
  if (caminho.endsWith('.md')) for (const m of separar(texto).corpo.matchAll(/\]\(\s*<?([^)\s>]+)/g)) ver(m[1]);
  return saida;
}

/** O texto usa este ficheiro? Só se lê o YAML quando o nome aparece no texto. */
const usa = (caminho: string, texto: string | undefined, ficheiro: string) =>
  texto !== undefined && texto.includes(nomeFicheiro(ficheiro)) && caminhosUsados(caminho, texto).has(ficheiro);

/** Um conteúdo de outro item também usa este ficheiro? */
const usadoPorOutro = (item: Item, lado: Textos, ficheiro: string) => [...lado].some(([c, texto]) => usa(c, texto, ficheiro) && donoDoTexto(c, lado) !== item.caminho);

async function lerTextos(armazem: Armazem, versao: string): Promise<Map<string, string>> {
  const listas = await Promise.all(config.armazem.pastas.map((p) => armazem.ficheiros(p.replace(/\/+$/, ''), 4, versao)));
  return new Map(listas.flat().map((f: Ficheiro) => [f.caminho, f.texto]));
}

async function lerLados(armazem: Armazem, versoes: NonNullable<Estado['versoes']>): Promise<Lados> {
  const [rascunho, publicado] = await Promise.all([lerTextos(armazem, versoes.rascunho), lerTextos(armazem, versoes.publicado)]);
  return { rascunho, publicado };
}

/* ---------- de ficheiros a itens ---------- */

const pastaPaginas = () => (config.paginas ? `src/content/${config.paginas.colecao}` : null);

/** O item a que pertence um ficheiro de texto: ele próprio, ou o dono numa relação da config `itens`. */
function donoDoTexto(caminho: string, lado: Textos): string {
  for (const [pasta, i] of Object.entries(config.itens)) {
    for (const r of i.relacionados ?? []) {
      if (idEm(r.pasta, caminho) === null) continue;
      const id = dados(caminho, lado.get(caminho))[r.campo];
      const dono = ['md', 'yaml', 'yml', 'json'].map((e) => `${pasta}/${String(id)}.${e}`).find((c) => lado.has(c));
      if (dono) return dono;
    }
  }
  return caminho;
}

/** Donos de uma fotografia de uma página que já não é usada (ex.: trocada duas vezes antes de publicar). */
function donoPeloNome(ficheiro: string, { rascunho, publicado }: Lados): string[] {
  const pasta = pastaPaginas();
  if (!pasta || !config.paginas || !ficheiro.startsWith(`${config.paginas.pastaImagens}/`)) return [];
  const nome = nomeFicheiro(ficheiro);
  const donos = [...new Set([...rascunho.keys(), ...publicado.keys()])].filter((c) => {
    const id = idEm(pasta, c);
    return id !== null && nome.startsWith(`${id}-`);
  });
  return donos.sort((a, b) => b.length - a.length).slice(0, 1);
}

/** Junta as mudanças em itens: ficheiro principal → ficheiros por publicar. */
function agrupar(mudancas: readonly Mudanca[], lados: Lados): Map<string, Set<string>> {
  const itens = new Map<string, Set<string>>();
  const juntar = (dono: string, ficheiro: string) => itens.set(dono, (itens.get(dono) ?? new Set()).add(ficheiro));
  for (const { caminho } of mudancas) {
    const donos = new Set<string>();
    for (const lado of [lados.rascunho, lados.publicado]) {
      if (TEXTO.test(caminho)) {
        if (lado.has(caminho)) donos.add(donoDoTexto(caminho, lado));
      } else {
        for (const [c, texto] of lado) if (usa(c, texto, caminho)) donos.add(donoDoTexto(c, lado));
      }
    }
    if (donos.size === 0) donoPeloNome(caminho, lados).forEach((d) => donos.add(d));
    if (donos.size === 0) donos.add(caminho);
    for (const d of donos) juntar(d, caminho);
  }
  return itens;
}

/* ---------- o que se mostra de um item ---------- */

const colecaoDe = (caminho: string): Colecao | undefined => colecoes().find((c) => idEm(c.pasta, caminho) !== null);

/** Só o administrador mexe neste ficheiro? (`soAdmin` na coleção ou em `itens`) */
export function ficheiroSoAdmin(caminho: string): boolean {
  if (colecaoDe(caminho)?.pistas.soAdmin) return true;
  return Object.entries(config.itens).some(([pasta, i]) => i.soAdmin === true && idEm(pasta, caminho) !== null);
}

function descrever(caminho: string, tipo: Mudanca['tipo'], d: Dados, lingua: LinguaPainel): Pick<Item, 'nome' | 'seccao' | 'url'> {
  const primeiro = (campos: readonly (string | null | undefined)[]) => {
    for (const c of campos) if (c && (typeof d[c] === 'string' || typeof d[c] === 'number') && String(d[c]).trim()) return String(d[c]).trim();
    return null;
  };
  const url = (u: string) => (tipo === 'apagado' ? null : u);
  const paginas = pastaPaginas();
  const idPagina = paginas && idEm(paginas, caminho);
  if (idPagina) return { nome: primeiro(['_nome']) ?? idPagina, seccao: t(lingua, 'menu.paginas'), url: url(`/painel/paginas/${idPagina}`) };
  const c = colecaoDe(caminho);
  if (c) {
    const id = idEm(c.pasta, caminho) ?? '';
    const seccao = rotuloColecao(c, lingua);
    return { nome: c.unico ? seccao : (primeiro([c.titulo]) ?? id), seccao, url: url(c.unico ? c.caminho : urlEntrada(c, id)) };
  }
  for (const [pasta, i] of Object.entries(config.itens)) {
    const id = idEm(pasta, caminho);
    if (id === null) continue;
    return {
      nome: primeiro([i.titulo, ...TITULOS]) ?? id,
      seccao: i.rotulo ? rotulo(i.rotulo, lingua) : humanizar(nomeFicheiro(pasta)),
      url: i.url ? url(i.url.replaceAll('{id}', id)) : null,
    };
  }
  const textos = config.textos ? `src/content/${config.textos.paginas}` : null;
  const idTextos = textos && idEm(textos, caminho);
  if (idTextos) return { nome: primeiro(['_nome']) ?? idTextos, seccao: t(lingua, 'menu.textos'), url: url(`/painel/textos?pagina=${encodeURIComponent(idTextos)}`) };
  return { nome: primeiro(TITULOS) ?? nomeFicheiro(caminho), seccao: t(lingua, 'alt.outros'), url: null };
}

function montar(mudancas: readonly Mudanca[], lados: Lados, lingua: LinguaPainel): Item[] {
  const tipos = new Map(mudancas.map((m) => [m.caminho, m.tipo]));
  return [...agrupar(mudancas, lados)]
    .map(([caminho, ficheiros]) => {
      const tipo = tipos.get(caminho) ?? 'alterado';
      const texto = lados.rascunho.get(caminho) ?? lados.publicado.get(caminho);
      return { caminho, tipo, ficheiros: [...ficheiros].sort(), soAdmin: ficheiroSoAdmin(caminho), ...descrever(caminho, tipo, dados(caminho, texto), lingua) };
    })
    .sort((a, b) => a.seccao.localeCompare(b.seccao, 'pt') || a.nome.localeCompare(b.nome, 'pt', { numeric: true }));
}

/** Os itens por publicar. Sem nada no rascunho (ou em modo local), não faz pedidos. */
export async function itensPorPublicar(armazem: Armazem, estado: Estado | null, lingua: LinguaPainel = 'pt'): Promise<Item[]> {
  if (!estado?.versoes || estado.mudancas.length === 0) return [];
  return montar(estado.mudancas, await lerLados(armazem, estado.versoes), lingua);
}

/** Como itensPorPublicar, para as listas: uma falha aqui não deve impedir a página de abrir. */
export async function itensSeguros(armazem: Armazem, estado: Estado | null, lingua: LinguaPainel = 'pt'): Promise<Item[]> {
  try {
    return await itensPorPublicar(armazem, estado, lingua);
  } catch (e) {
    console.error('[painel] itens por publicar', e);
    return [];
  }
}

/* ---------- ligações entre conteúdos ---------- */

/** Ligações de um conteúdo a outros: pasta e id de cada referência preenchida. */
function referencias(caminho: string, d: Dados): { pasta: string; id: string }[] {
  const saida: { pasta: string; id: string }[] = [];
  const juntar = (pasta: string, v: unknown) => {
    for (const id of Array.isArray(v) ? v : [v]) if (typeof id === 'string' && id) saida.push({ pasta, id });
  };
  const c = colecaoDe(caminho);
  for (const campo of c?.campos ?? []) {
    if (campo.tipo !== 'referencia' || !campo.referencia) continue;
    juntar(colecoes().find((x) => x.nome === campo.referencia)?.pasta ?? `src/content/${campo.referencia}`, d[campo.nome]);
  }
  for (const [pasta, i] of Object.entries(config.itens)) {
    if (idEm(pasta, caminho) === null) continue;
    for (const [campo, destino] of Object.entries(i.referencias ?? {})) juntar(destino, d[campo]);
  }
  for (const [pasta, i] of Object.entries(config.itens)) for (const r of i.relacionados ?? []) if (idEm(r.pasta, caminho) !== null) juntar(pasta, d[r.campo]);
  return saida;
}

/**
 * Os conteúdos do rascunho que têm uma referência a este (ex.: as casas de um consultor), para não o apagar
 * enquanto é preciso: a build do site falhava. Os ficheiros do próprio item (as fotografias dele) não contam.
 * Uma referência a uma coleção desconhecida conta se tiver o mesmo id: mais vale avisar a mais do que partir o site.
 */
export async function quemUsa(armazem: Armazem, caminho: string, lingua: LinguaPainel = 'pt'): Promise<{ nome: string; seccao: string }[]> {
  const listas = await Promise.all(config.armazem.pastas.map((p) => armazem.ficheiros(p.replace(/\/+$/, ''), 4)));
  const textos = new Map(listas.flat().map((f) => [f.caminho, f.texto]));
  const alvo = semExtensao(caminho);
  const pasta = colecaoDe(caminho)?.pasta ?? alvo.slice(0, alvo.lastIndexOf('/'));
  const id = alvo.slice(pasta.length + 1);
  const donos = new Set<string>();
  for (const [c, texto] of textos) {
    const d = dados(c, texto);
    const colecao = colecaoDe(c);
    const incerta = colecao !== undefined && referenciasIncertas(colecao).some((campo) => [d[campo]].flat().includes(id));
    if (incerta || referencias(c, d).some((r) => `${r.pasta}/${r.id}` === alvo)) donos.add(donoDoTexto(c, textos));
  }
  donos.delete(caminho);
  return [...donos].map((c) => descrever(c, 'alterado', dados(c, textos.get(c)), lingua)).map(({ nome, seccao }) => ({ nome, seccao }));
}

/** O que está partido nesta versão do conteúdo: referências sem destino e páginas com o mesmo endereço. */
function problemas(textos: Textos): Set<string> {
  const saida = new Set<string>();
  const existentes = new Set([...textos.keys()].map(semExtensao));
  const enderecos = new Map<string, string>();
  const paginas = pastaPaginas();
  for (const [caminho, texto] of textos) {
    const d = dados(caminho, texto);
    for (const r of referencias(caminho, d)) if (!existentes.has(`${r.pasta}/${r.id}`)) saida.add(`${caminho} → ${r.pasta}/${r.id}`);
    if (!paginas || idEm(paginas, caminho) === null || typeof d._caminho !== 'string') continue;
    const outra = enderecos.get(d._caminho);
    if (outra) saida.add(`${d._caminho}: ${[outra, caminho].sort().join(', ')}`);
    else enderecos.set(d._caminho, caminho);
  }
  return saida;
}

/** A mudança deixa alguma coisa partida que antes não estava? `origem` tem os textos com que os ficheiros ficam. */
function partiria(antes: Textos, origem: Textos, caminhos: readonly string[], apagados: readonly string[]): boolean {
  const depois = new Map(antes);
  for (const c of caminhos) {
    const texto = origem.get(c);
    if (texto === undefined) depois.delete(c);
    else depois.set(c, texto);
  }
  for (const a of apagados) for (const [c, texto] of depois) if (usa(c, texto, a)) return true;
  const jaEstavam = problemas(antes);
  return [...problemas(depois)].some((p) => !jaEstavam.has(p));
}

/* ---------- publicar, descartar e reverter ---------- */

export type ResultadoItem =
  | ResultadoPublicar
  /** Deixava partida a ligação a outro conteúdo. */
  | { readonly tipo: 'depende' }
  /** Só o administrador. */
  | { readonly tipo: 'papel' };

interface Quem {
  readonly email: string;
  readonly admin: boolean;
}

export async function publicarItem(armazem: Armazem, caminho: string, quem: Quem): Promise<ResultadoItem> {
  const estado = await armazem.estado();
  if (estado.modo === 'local') return { tipo: 'local' };
  if (!estado.versoes || estado.mudancas.length === 0) return { tipo: 'nada' };
  const lados = await lerLados(armazem, estado.versoes);
  const item = montar(estado.mudancas, lados, 'pt').find((i) => i.caminho === caminho);
  if (!item) return { tipo: 'nada' };
  if (item.soAdmin && !quem.admin) return { tipo: 'papel' };
  const apagados = new Set(estado.mudancas.filter((m) => m.tipo === 'apagado').map((m) => m.caminho));
  // Uma imagem apagada que outro item do site ainda usa fica para quando esse for publicado.
  const ficheiros = item.ficheiros.filter((f) => TEXTO.test(f) || !apagados.has(f) || !usadoPorOutro(item, lados.publicado, f));
  if (partiria(lados.publicado, lados.rascunho, ficheiros.filter((f) => TEXTO.test(f)), ficheiros.filter((f) => !TEXTO.test(f) && apagados.has(f)))) return { tipo: 'depende' };
  return armazem.publicar(quem.email, { ficheiros, rascunho: estado.versoes.rascunho, nome: item.nome });
}

export async function descartarItem(armazem: Armazem, caminho: string, quem: Quem): Promise<{ tipo: 'descartado' | 'nada' | 'depende' | 'papel' }> {
  const estado = await armazem.estado();
  if (!estado.versoes || estado.mudancas.length === 0) return { tipo: 'nada' };
  const lados = await lerLados(armazem, estado.versoes);
  const item = montar(estado.mudancas, lados, 'pt').find((i) => i.caminho === caminho);
  if (!item) return { tipo: 'nada' };
  if (item.soAdmin && !quem.admin) return { tipo: 'papel' };
  // Uma imagem que outro item do rascunho também usa (ex.: uma página duplicada) não se tira.
  const ficheiros = item.ficheiros.filter((f) => TEXTO.test(f) || !usadoPorOutro(item, lados.rascunho, f));
  const textos = ficheiros.filter((f) => TEXTO.test(f));
  if (partiria(lados.rascunho, lados.publicado, textos, [])) return { tipo: 'depende' };
  await armazem.descartar({ ficheiros, nome: item.nome, autor: quem.email });
  return { tipo: 'descartado' };
}

/** Desfaz uma publicação do histórico. */
export async function reverterPublicacao(armazem: Armazem, id: string, autor: string): Promise<ResultadoReverter | { tipo: 'depende' }> {
  const estado = await armazem.estado();
  if (estado.modo === 'local') return { tipo: 'local' };
  // Só o que está no histórico: um id inventado não serve para repor outra versão do repositório.
  const publicacao: Publicacao | undefined = (await armazem.historico()).find((p) => p.id === id);
  if (!publicacao || publicacao.revertida || !estado.versoes) return { tipo: 'nada' };
  const mudancas = await armazem.mudancasEntre(publicacao.anterior, publicacao.id);
  const [agora, antes] = await Promise.all([lerTextos(armazem, estado.versoes.publicado), lerTextos(armazem, publicacao.anterior)]);
  const textos = mudancas.map((m) => m.caminho).filter((c) => TEXTO.test(c));
  const apagados = mudancas.filter((m) => m.tipo === 'novo' && !TEXTO.test(m.caminho)).map((m) => m.caminho);
  if (partiria(agora, antes, textos, apagados)) return { tipo: 'depende' };
  return armazem.reverter(publicacao, autor);
}
