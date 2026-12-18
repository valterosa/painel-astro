import { Document, parseDocument } from 'yaml';
import type { EntradaMenu, PistaCampo, PistaColecao } from '../../config';
import type { Alteracao, Armazem } from './armazem';
import { aplicar, objeto, OPCOES_YAML, relativo, resolver, separar, slugificar, vazio, type Dados } from './conteudo';
import { config, esquemas, SUFIXOS } from './config';
import { campoTexto, type Erros } from './formulario';
import { EXTENSAO, formatoImagem, MAX_BYTES_IMAGEM } from './imagens';
import { temHtml } from './markdown';
import { rotulo, t, type LinguaPainel, type Rotulo } from '../i18n';

/*
 * Formulários automáticos: cada coleção do Astro (content.config.ts) passa a ser uma secção do painel.
 * Os campos vêm do esquema JSON que o Astro gera; as pistas da painel.config dizem o resto
 * (imagens, rótulos, textos longos, validações). Ao gravar, só os campos alterados são reescritos.
 */

export type TipoCampo =
  | 'texto'
  | 'texto-longo'
  | 'numero'
  | 'booleano'
  | 'data'
  | 'escolha'
  | 'escolhas'
  | 'lista'
  | 'imagem'
  | 'referencia'
  | 'email'
  | 'telefone'
  | 'url'
  | 'oculto';

export interface Campo {
  readonly nome: string;
  readonly tipo: TipoCampo;
  readonly obrigatorio: boolean;
  /** Valor por omissão do esquema (um campo novo com este valor não é escrito no ficheiro). */
  readonly padrao: unknown;
  readonly opcoes: readonly string[];
  /** Coleção das opções de uma referência. */
  readonly referencia: string | null;
  /** Sufixos de tradução que existem no esquema (_en, _es…). */
  readonly traducoes: readonly string[];
  /** Campo só de traduções (ex.: nome_en sem "nome"): não aparece em Dados. */
  readonly soTraducoes: boolean;
  readonly pista: PistaCampo;
}

export type Formato = 'yaml' | 'json' | 'md';

export interface Colecao {
  readonly nome: string;
  readonly pistas: PistaColecao & { campos: Record<string, PistaCampo> };
  /** Endereço da secção no painel. */
  readonly caminho: string;
  readonly pasta: string;
  readonly campos: readonly Campo[];
  readonly titulo: string | null;
  readonly miniatura: string | null;
  readonly ordem: string | null;
  readonly unico: string | null;
  /** Podem apagar-se entradas? (para quem: ver paraPapel) */
  readonly apagar: boolean;
}

export interface Entrada {
  /** Caminho do ficheiro a partir da pasta da coleção, sem extensão (ex.: "joao" ou "pt/01"). */
  readonly id: string;
  readonly caminho: string;
  readonly formato: Formato;
  readonly texto: string;
  readonly dados: Dados;
  /** Texto principal de um .md. */
  readonly corpo: string;
}

/* ---------- do esquema aos campos ---------- */

type No = { type?: string | string[]; enum?: unknown[]; format?: string; default?: unknown; items?: No; anyOf?: No[]; properties?: Record<string, No> };

const EXTENSOES: Record<string, Formato> = { yaml: 'yaml', yml: 'yaml', json: 'json', md: 'md', mdx: 'md' };
const IMAGEM = /\.(jpe?g|png|webp|gif|avif|svg)$/i;
export const TITULOS = ['titulo', 'nome', 'title', 'name', 'pergunta', 'tipo', 'empresa'];

function tipoDoEsquema(no: No): { tipo: TipoCampo; opcoes: string[]; referencia: boolean } {
  if (no.anyOf?.some((o) => o.properties && 'collection' in o.properties)) return { tipo: 'referencia', opcoes: [], referencia: true };
  const tipo = Array.isArray(no.type) ? no.type.find((x) => x !== 'null') : no.type;
  if (Array.isArray(no.enum)) return { tipo: 'escolha', opcoes: no.enum.map(String), referencia: false };
  if (tipo === 'string') return { tipo: no.format === 'date-time' || no.format === 'date' ? 'data' : 'texto', opcoes: [], referencia: false };
  if (tipo === 'number' || tipo === 'integer') return { tipo: 'numero', opcoes: [], referencia: false };
  if (tipo === 'boolean') return { tipo: 'booleano', opcoes: [], referencia: false };
  if (tipo === 'array' && no.items) {
    if (Array.isArray(no.items.enum)) return { tipo: 'escolhas', opcoes: no.items.enum.map(String), referencia: false };
    if (no.items.type === 'string') return { tipo: 'lista', opcoes: [], referencia: false };
  }
  // Objetos, listas de objetos…: não se editam aqui e ficam como estão no ficheiro.
  return { tipo: 'oculto', opcoes: [], referencia: false };
}

/**
 * Campos com ids de outra coleção que o painel não sabe qual é: o esquema JSON não o diz, e nem o nome do campo
 * nem a pista `referencia` ajudam. Inclui as listas de referências, que não se editam no formulário.
 */
export function referenciasIncertas(c: Colecao): string[] {
  const ehReferencia = (no: No | undefined) => !!no?.anyOf?.some((o) => o.properties && 'collection' in o.properties);
  const props = (esquemas[c.nome]?.properties ?? {}) as Record<string, No>;
  return Object.keys(props).filter((p) => (ehReferencia(props[p]) || ehReferencia(props[p]?.items)) && !c.campos.some((x) => x.nome === p && x.tipo === 'referencia' && x.referencia));
}

/** Os campos de uma coleção, pela ordem do esquema; as traduções ficam agarradas ao campo principal. */
function camposDe(esquema: (typeof esquemas)[string], pistas: Record<string, PistaCampo>, valores: readonly Dados[]): Campo[] {
  const props = esquema.properties as Record<string, No>;
  const obrigatorios = new Set(esquema.required ?? []);
  const nomes = Object.keys(props).filter((p) => p !== '$schema');
  const base = (p: string) => {
    const s = SUFIXOS.find((suf) => p.endsWith(suf));
    return s ? p.slice(0, -s.length) : p;
  };
  const campos: Campo[] = [];
  const vistos = new Set<string>();
  for (const p of nomes) {
    const principal = base(p);
    if (vistos.has(principal)) continue;
    vistos.add(principal);
    const existe = principal in props;
    const no = props[existe ? principal : p] ?? {};
    const pista = pistas[principal] ?? {};
    const doEsquema = tipoDoEsquema(no);
    let tipo: TipoCampo = pista.tipo ?? doEsquema.tipo;
    // Imagens (image() no Astro) aparecem como texto no esquema: reconhecem-se pelos valores.
    if (!pista.tipo && tipo === 'texto' && valores.some((v) => typeof v[principal] === 'string' && IMAGEM.test(v[principal] as string) && /^\.{0,2}\//.test(v[principal] as string))) {
      tipo = 'imagem';
    }
    // Texto longo: quando a pista o diz, ou quando os valores já têm parágrafos ou são compridos.
    if (!pista.tipo && tipo === 'texto' && valores.some((v) => typeof v[principal] === 'string' && (/\n/.test(v[principal] as string) || (v[principal] as string).length > 120))) {
      tipo = 'texto-longo';
    }
    if (pista.tipo === 'escolha' && doEsquema.tipo === 'escolhas') tipo = 'escolhas';
    let referencia: string | null = null;
    if (tipo === 'referencia') {
      const candidatos = [pista.referencia, principal, `${principal}s`, `${principal}es`, principal.replace(/ao$/, 'oes')].filter(Boolean) as string[];
      referencia = candidatos.find((c) => c in esquemas || config.colecoes.excluir.includes(c)) ?? pista.referencia ?? null;
    }
    const traducoes = SUFIXOS.filter((s) => principal + s in props);
    campos.push({
      nome: principal,
      tipo,
      obrigatorio: existe && obrigatorios.has(principal) && no.default === undefined && tipo !== 'booleano' && !pista.seVazio,
      padrao: no.default,
      opcoes: doEsquema.opcoes.length > 0 ? doEsquema.opcoes : Array.isArray(pista.opcoes) ? pista.opcoes.map(String) : Object.keys(pista.opcoes ?? {}),
      referencia,
      traducoes: tipo === 'imagem' || tipo === 'oculto' ? [] : traducoes,
      soTraducoes: !existe,
      pista,
    });
  }
  return campos;
}

/** Nome legível de um campo sem rótulo: "nomeCurto" → "Nome curto". */
export function humanizar(nome: string): string {
  const texto = nome
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .trim();
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export function rotuloCampo(campo: Campo, lingua: LinguaPainel): string {
  return campo.pista.rotulo ? rotulo(campo.pista.rotulo, lingua) : humanizar(campo.nome);
}

/** Nome de uma opção de um campo de escolha, pela pista `opcoes` (sem ela, o próprio valor). */
export function rotuloOpcao(campo: Campo | undefined, valor: string, lingua: LinguaPainel): string {
  const nomes = campo?.pista.opcoes;
  return nomes && !Array.isArray(nomes) && Object.hasOwn(nomes, valor) ? rotulo((nomes as Record<string, Rotulo>)[valor], lingua) : valor;
}

export function rotuloColecao(c: Colecao, lingua: LinguaPainel): string {
  return c.pistas.rotulo ? rotulo(c.pistas.rotulo, lingua) : humanizar(c.nome);
}

/* ---------- as coleções do site ---------- */

let cache: { chave: unknown; lista: Colecao[] } | null = null;

/** As coleções editáveis no painel (sem os valores, que só se conhecem ao ler os ficheiros). */
export function colecoes(): Colecao[] {
  if (cache?.chave === esquemas) return cache.lista;
  const lista = Object.entries(esquemas).map(([nome, esquema]) => montar(nome, esquema, []));
  cache = { chave: esquemas, lista };
  return lista;
}

function montar(nome: string, esquema: (typeof esquemas)[string], valores: readonly Dados[]): Colecao {
  const pistas = config.colecoes.definidas[nome] ?? { campos: {} };
  // A referência e a data de uma listagem são dadas pelo painel: não se editam.
  const doPainel = [pistas.listagem?.referencia?.campo, pistas.listagem?.data];
  const campos = camposDe(esquema, pistas.campos, valores).map((c) => (doPainel.includes(c.nome) ? { ...c, tipo: 'oculto' as const, traducoes: [] } : c));
  const existe = (c: string | undefined) => (c && campos.some((x) => x.nome === c) ? c : null);
  return {
    nome,
    pistas,
    caminho: pistas.caminho ?? `/painel/c/${nome}`,
    pasta: pistas.pasta ?? `src/content/${nome}`,
    campos,
    titulo: existe(pistas.titulo) ?? TITULOS.find((t) => campos.some((c) => c.nome === t && !c.soTraducoes)) ?? campos.find((c) => c.tipo === 'texto')?.nome ?? null,
    miniatura: existe(pistas.miniatura) ?? campos.find((c) => c.tipo === 'imagem')?.nome ?? null,
    ordem: existe(pistas.ordem) ?? (campos.some((c) => c.nome === 'ordem' && c.tipo === 'numero') ? 'ordem' : null),
    unico: pistas.unico ?? null,
    apagar: pistas.apagar !== false && !pistas.unico,
  };
}

/** A coleção de um pedido: pelo parâmetro de /painel/c/[colecao] ou pelo `caminho` da config. */
export function colecaoDoPedido(params: Record<string, string | undefined>, url: URL): Colecao | null {
  const todas = colecoes();
  if (params.colecao) {
    const c = todas.find((x) => x.nome === params.colecao);
    return c ?? null;
  }
  const caminho = url.pathname.replace(/\/$/, '');
  return todas.find((x) => x.caminho !== `/painel/c/${x.nome}` && (caminho === x.caminho || caminho.startsWith(x.caminho + '/'))) ?? null;
}

/** As coleções no menu: entradas { caminho, rotulo } prontas para a barra de topo. */
export function entradaMenu(nome: string, admin = true): EntradaMenu | null {
  const c = colecoes().find((x) => x.nome === nome);
  if (!c || (c.pistas.soAdmin && !admin)) return null;
  return { caminho: c.caminho, rotulo: c.pistas.rotulo ?? humanizar(c.nome), icone: c.pistas.icone ?? (c.unico ? 'definicoes' : 'pasta') };
}

/* ---------- leitura ---------- */

function ler(c: Colecao, caminho: string, texto: string): Entrada | null {
  const m = /^(.*)\.([a-z]+)$/.exec(caminho.slice(c.pasta.length + 1));
  const formato = m ? EXTENSOES[m[2] ?? ''] : undefined;
  if (!m || !formato) return null;
  if (formato === 'md') {
    const { yaml, corpo } = separar(texto);
    return { id: m[1] ?? '', caminho, formato, texto, dados: objeto(yaml), corpo };
  }
  let dados: Dados = {};
  if (formato === 'json') {
    try {
      const v: unknown = JSON.parse(texto);
      if (v && typeof v === 'object' && !Array.isArray(v)) dados = v as Dados;
    } catch {
      return null;
    }
  } else {
    dados = objeto(texto);
  }
  return { id: m[1] ?? '', caminho, formato, texto, dados, corpo: '' };
}

export interface Conteudo {
  readonly colecao: Colecao;
  readonly entradas: Entrada[];
}

/** Lê as entradas da coleção e afina os campos com os valores (imagens, textos longos). */
export async function lerColecao(armazem: Armazem, base: Colecao): Promise<Conteudo> {
  const ficheiros = await armazem.ficheiros(base.pasta, 3);
  const entradas = ficheiros.map((f) => ler(base, f.caminho, f.texto)).filter((e): e is Entrada => e !== null);
  const esquema = esquemas[base.nome];
  const colecao = esquema ? montar(base.nome, esquema, entradas.map((e) => e.dados)) : base;
  const ordem = colecao.ordem;
  entradas.sort((a, b) => {
    const grupo = pastaDe(a.id).localeCompare(pastaDe(b.id));
    if (grupo !== 0) return grupo;
    // Listagens com referência: as mais recentes primeiro.
    const ref = colecao.pistas.listagem?.referencia?.campo;
    if (ref && !ordem) {
      const d = String(b.dados[ref] ?? '').localeCompare(String(a.dados[ref] ?? ''), 'pt', { numeric: true });
      if (d !== 0) return d;
    }
    if (ordem) {
      const d = Number(a.dados[ordem] ?? 0) - Number(b.dados[ordem] ?? 0);
      if (d !== 0) return d;
    }
    return a.id.localeCompare(b.id, 'pt', { numeric: true });
  });
  return { colecao, entradas };
}

/**
 * A coleção tal como o editor a edita: os campos `soAdmin` ficam de fora do formulário e mantêm o valor
 * do ficheiro. Numa entrada nova, os obrigatórios aparecem na mesma; sem eles, a build do site falhava.
 * O editor só apaga entradas com `apagar: true` na config.
 */
export function paraPapel(c: Colecao, admin: boolean, nova: boolean): Colecao {
  if (admin) return c;
  return { ...c, apagar: c.apagar && c.pistas.apagar === true, campos: c.campos.map((x) => (x.pista.soAdmin && !(nova && x.obrigatorio) ? { ...x, tipo: 'oculto' as const, traducoes: [] } : x)) };
}

/** Subpasta de uma entrada ("pt/01" → "pt"; "joao" → ""). */
export function pastaDe(id: string): string {
  const i = id.lastIndexOf('/');
  return i < 0 ? '' : id.slice(0, i);
}

/**
 * Endereço de uma entrada no painel. As subpastas vão com ~ em vez de / ("pt~01"): um segmento
 * /pt/ no endereço seria apanhado pelo i18n do Astro (a língua principal não tem prefixo → 404).
 */
export function urlEntrada(c: Colecao, id: string): string {
  return `${c.caminho}/${id.replaceAll('/', '~')}`;
}

export function idDoUrl(parametro: string): string {
  return parametro.replace(/\/$/, '').replaceAll('~', '/');
}

export function idValido(id: string): boolean {
  return /^[a-z0-9_-]+(\/[a-z0-9_-]+)*$/i.test(id) && id.split('/').every((p) => p !== 'novo');
}

/** Caminho de uma imagem guardada num campo, a partir da raiz do projeto. */
export function caminhoImagem(e: Entrada, campo: string): string {
  const v = e.dados[campo];
  if (typeof v !== 'string' || !v) return '';
  return v.startsWith('/') ? `public${v}` : resolver(e.caminho, v);
}

/** Texto curto de um valor, para a lista (telefones com indicativo mostrados em grupos de 3). */
export function valorResumo(c: Colecao, e: Entrada, campo: string): string {
  const v = e.dados[campo];
  if (v === undefined || v === null) return '';
  const def = c.campos.find((x) => x.nome === campo);
  if (def?.tipo === 'telefone' && typeof v === 'string' && def.pista.indicativo && v.startsWith(def.pista.indicativo)) {
    return v.slice(def.pista.indicativo.length).replace(/(\d{3})(?=\d)/g, '$1 ');
  }
  if (typeof v === 'boolean') return v ? '✓' : '';
  if (Array.isArray(v)) return v.map(String).join(', ');
  return String(v);
}

/* ---------- formulário ---------- */

export interface ImagemNova {
  readonly campo: string;
  readonly base64: string;
  readonly tipo: string;
}

export interface Resultado {
  readonly valores: Dados;
  readonly corpo: string | null;
  readonly imagens: ImagemNova[];
  readonly erros: Erros;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function limpar(valor: string, pista: PistaCampo): string {
  if (pista.limpar === 'espacos') return valor.replace(/\s/g, '');
  if (pista.limpar === 'minusculas') return valor.toLowerCase();
  if (pista.limpar === 'maiusculas') return valor.toUpperCase();
  return valor;
}

/** "962 747 551" → "+351962747551"; números de outro país têm de vir com o indicativo. */
export function normalizarTelefone(valor: string, indicativo?: string): string | null {
  const limpo = valor.replace(/[\s().-]/g, '').replace(/^00/, '+');
  if (indicativo && /^\d{6,12}$/.test(limpo)) return `${indicativo}${limpo}`;
  return /^\+\d{8,15}$/.test(limpo) ? limpo : null;
}

/** "150 000 €", "1.250,5", "85,5" → número; NaN se não for um. Com `inteiro`, "150.000" são 150 mil. */
export function lerNumero(valor: string, pista: PistaCampo): number {
  let limpo = valor.replace(/\s/g, '');
  const unidade = (pista.unidade ?? '').replace(/\s/g, '');
  if (unidade && limpo.toLowerCase().endsWith(unidade.toLowerCase())) limpo = limpo.slice(0, -unidade.length);
  if (pista.inteiro && /^-?\d{1,3}([.,]\d{3})+$/.test(limpo)) limpo = limpo.replace(/[.,]/g, '');
  else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(limpo)) limpo = limpo.replace(/\./g, '');
  const n = /^-?\d+([.,]\d+)?$/.test(limpo) ? Number(limpo.replace(',', '.')) : NaN;
  return (pista.inteiro && !Number.isInteger(n)) || (pista.minimo !== undefined && n < pista.minimo) ? NaN : n;
}

/** Lê e valida o formulário de uma entrada. `opcoesReferencias` são os ids válidos de cada referência. */
export function lerFormulario(
  c: Colecao,
  f: FormData,
  lingua: LinguaPainel,
  opcoes: { atual: Entrada | null; opcoesReferencias: Record<string, string[]>; temCorpo: boolean },
): Resultado {
  const erros: Erros = {};
  const v: Dados = {};
  const imagens: ImagemNova[] = [];
  const erro = (campo: Campo, chave: Parameters<typeof t>[1]) => {
    erros[campo.nome] = campo.pista.erro ? rotulo(campo.pista.erro, lingua) : t(lingua, chave);
  };

  for (const campo of c.campos) {
    const { nome, pista } = campo;
    if (campo.tipo === 'oculto') continue;
    for (const s of campo.traducoes) {
      const texto = campoTexto(f, nome + s);
      v[nome + s] = campo.tipo === 'lista' ? texto.split('\n').map((l) => l.trim()).filter(Boolean) : texto || undefined;
    }
    if (campo.soTraducoes) continue;

    switch (campo.tipo) {
      case 'imagem': {
        const base64 = campoTexto(f, `${nome}__base64`);
        if (base64) {
          const tipo = formatoImagem(base64);
          if (!tipo) erros[nome] = t(lingua, 'col.erro.imagem');
          else if ((base64.length * 3) / 4 > MAX_BYTES_IMAGEM) erros[nome] = t(lingua, 'col.erro.imagemGrande');
          else imagens.push({ campo: nome, base64, tipo });
        } else if (campo.obrigatorio && !opcoes.atual?.dados[nome]) {
          erro(campo, 'col.erro.imagemFalta');
        }
        break;
      }
      case 'booleano':
        v[nome] = f.get(nome) === 'on';
        break;
      case 'numero': {
        const texto = campoTexto(f, nome);
        const n = lerNumero(texto, pista);
        if (!texto) {
          v[nome] = undefined;
          if (campo.obrigatorio) erro(campo, 'col.erro.obrigatorio');
        } else if (Number.isNaN(n)) {
          v[nome] = texto;
          erro(campo, 'col.erro.numero');
        } else {
          v[nome] = n;
        }
        break;
      }
      case 'lista':
        v[nome] = campoTexto(f, nome)
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        break;
      case 'escolhas': {
        const escolhidas = f.getAll(nome).map(String);
        v[nome] = campo.opcoes.filter((o) => escolhidas.includes(o));
        break;
      }
      default: {
        let texto = limpar(campoTexto(f, nome), pista);
        if (!texto && pista.seVazio) {
          const origem = String(v[pista.seVazio.campo] ?? campoTexto(f, pista.seVazio.campo));
          texto = pista.seVazio.palavras ? origem.split(/\s+/).slice(0, pista.seVazio.palavras).join(' ') : origem;
        }
        v[nome] = texto || undefined;
        if (!texto) {
          if (campo.obrigatorio) erro(campo, 'col.erro.obrigatorio');
          break;
        }
        if (campo.tipo === 'email') {
          v[nome] = texto = texto.toLowerCase();
          if (!EMAIL.test(texto)) erro(campo, 'col.erro.email');
        } else if (campo.tipo === 'url') {
          if (!/^https:\/\/[^\s]+$/.test(texto)) erro(campo, 'col.erro.url');
        } else if (campo.tipo === 'telefone') {
          const tel = normalizarTelefone(texto, pista.indicativo);
          if (tel) v[nome] = tel;
          else erro(campo, 'col.erro.telefone');
        } else if (campo.tipo === 'escolha' && campo.opcoes.length > 0 && !campo.opcoes.includes(texto)) {
          erro(campo, 'col.erro.escolha');
        } else if (campo.tipo === 'referencia') {
          const validos = opcoes.opcoesReferencias[nome];
          if (validos && !validos.includes(texto)) erro(campo, 'col.erro.escolha');
        } else if (campo.tipo === 'data') {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) erro(campo, 'col.erro.data');
          // Mantém a hora que o ficheiro já tinha, se o dia não mudou.
          const antes = opcoes.atual?.dados[nome];
          if (typeof antes === 'string' && antes.startsWith(texto)) v[nome] = antes;
        }
        if (pista.padrao && !erros[nome] && !new RegExp(pista.padrao).test(String(v[nome]))) erro(campo, 'col.erro.padrao');
      }
    }
  }
  const corpo = opcoes.temCorpo ? campoTexto(f, '__corpo') : null;
  // Um texto que já estava assim no ficheiro não impede de guardar os outros campos.
  if (corpo !== null && corpo !== opcoes.atual?.corpo.trim() && temHtml(corpo)) erros.__corpo = t(lingua, 'col.erro.html');
  return { valores: v, corpo, imagens, erros };
}

/* ---------- gravação ---------- */

/** Só os valores que mudam: um campo que não estava no ficheiro e fica com o valor por omissão não é escrito. */
function mudancas(c: Colecao, atual: Dados, valores: Dados): Dados {
  const finais: Dados = {};
  for (const [chave, valor] of Object.entries(valores)) {
    const antes = atual[chave];
    if (!(chave in atual)) {
      const def = c.campos.find((x) => x.nome === chave);
      // Uma caixa desligada só se escreve se, por omissão, estivesse ligada.
      if (vazio(valor) || (valor === false && def?.padrao !== true) || (def && JSON.stringify(def.padrao) === JSON.stringify(valor))) continue;
    } else if (JSON.stringify(antes) === JSON.stringify(valor) || (vazio(antes) && vazio(valor))) {
      continue;
    }
    finais[chave] = valor;
  }
  return finais;
}

function textoNovo(e: Entrada | null, formato: Formato, valores: Dados, corpo: string | null): string {
  if (formato === 'json') {
    const dados = { ...(e?.dados ?? {}) };
    for (const [k, v] of Object.entries(valores)) {
      if (vazio(v)) delete dados[k];
      else dados[k] = v;
    }
    return JSON.stringify(dados, null, 2) + (e ? (e.texto.endsWith('\n') ? '\n' : '') : '\n');
  }
  if (formato === 'md') {
    const doc = e ? parseDocument(separar(e.texto).yaml) : new Document({});
    aplicar(doc, valores);
    const texto = (corpo ?? e?.corpo ?? '').trim();
    return `---\n${doc.toString(OPCOES_YAML)}---\n${texto ? `\n${texto}\n` : ''}`;
  }
  const doc = e ? parseDocument(e.texto) : new Document({});
  aplicar(doc, valores);
  return doc.toString(OPCOES_YAML);
}

/** As alterações para gravar uma entrada (ficheiro e imagens novas). Sem mudanças, devolve []. */
export function alteracoesEntrada(c: Colecao, id: string, atual: Entrada | null, formato: Formato, r: Resultado): Alteracao[] {
  const caminho = atual?.caminho ?? `${c.pasta}/${id}.${formato === 'yaml' ? 'yaml' : formato}`;
  const alteracoes: Alteracao[] = [];
  const valores = { ...r.valores };
  for (const img of r.imagens) {
    const campo = c.campos.find((x) => x.nome === img.campo);
    const pasta = campo?.pista.pasta ?? `src/assets/${c.nome}`;
    const destino = `${pasta}/${id}.${EXTENSAO[img.tipo] ?? 'jpg'}`;
    alteracoes.push({ caminho: destino, base64: img.base64 });
    valores[img.campo] = relativo(caminho, destino);
    // A imagem antiga com outro nome (ex.: .png → .jpg) deixa de ser usada, se for desta pasta.
    const antiga = atual ? caminhoImagem(atual, img.campo) : '';
    if (antiga && antiga !== destino && antiga.startsWith(`${pasta}/`)) alteracoes.push({ caminho: antiga, apagar: true });
  }
  let finais = mudancas(c, atual?.dados ?? {}, valores);
  if (!atual) {
    // Ficheiro novo: os campos pela ordem do esquema (cada tradução a seguir ao seu campo).
    const ordem = Object.keys(esquemas[c.nome]?.properties ?? {});
    const pos = (k: string) => (ordem.includes(k) ? ordem.indexOf(k) : ordem.length);
    finais = Object.fromEntries(Object.entries(finais).sort(([a], [b]) => pos(a) - pos(b)));
  }
  const corpoMudou = r.corpo !== null && atual !== null && r.corpo.trim() !== atual.corpo.trim();
  if (atual && Object.keys(finais).length === 0 && !corpoMudou) return alteracoes;
  alteracoes.push({ caminho, texto: textoNovo(atual, formato, finais, r.corpo) });
  return alteracoes;
}

/** Apagar uma entrada: o ficheiro e as imagens dela que estão na pasta de imagens da coleção. */
export function alteracoesApagar(c: Colecao, e: Entrada): Alteracao[] {
  const alteracoes: Alteracao[] = [{ caminho: e.caminho, apagar: true }];
  for (const campo of c.campos.filter((x) => x.tipo === 'imagem')) {
    const img = caminhoImagem(e, campo.nome);
    const pasta = campo.pista.pasta ?? `src/assets/${c.nome}`;
    if (img.startsWith(`${pasta}/`)) alteracoes.push({ caminho: img, apagar: true });
  }
  return alteracoes;
}

/** O formato de uma entrada nova: o dos ficheiros que já existem (por omissão YAML). */
export function formatoNovo(entradas: readonly Entrada[]): Formato {
  return entradas[0]?.formato ?? 'yaml';
}

/** Id de uma entrada nova: a partir de um campo (idDe/título) ou o número seguinte (01, 02…). */
export function idNovo(c: Colecao, entradas: readonly Entrada[], pasta: string, valores: Dados): string {
  const prefixo = pasta ? `${pasta}/` : '';
  const usados = new Set(entradas.map((e) => e.id));
  const nomes = entradas.filter((e) => pastaDe(e.id) === pasta).map((e) => e.id.slice(prefixo.length));
  const numerados = nomes.length > 0 && nomes.every((n) => /^\d+$/.test(n));
  let raiz: string;
  if (!c.pistas.idDe && numerados) {
    const largura = Math.max(...nomes.map((n) => n.length));
    const seguinte = Math.max(...nomes.map(Number)) + 1;
    raiz = String(seguinte).padStart(largura, '0');
  } else {
    const campos = [c.pistas.idDe ?? c.titulo ?? []].flat();
    raiz = slugificar(campos.map((campo) => String(valores[campo] ?? '')).join(' ')) || c.nome.replace(/s$/, '') || 'entrada';
  }
  if (raiz === 'novo') raiz = 'novo-1';
  let id = prefixo + raiz;
  for (let n = 2; usados.has(id); n++) id = `${prefixo}${raiz}-${n}`;
  return id;
}

/** Valores iniciais de uma entrada nova: os valores por omissão e a ordem a seguir à última. */
export function valoresIniciais(c: Colecao, entradas: readonly Entrada[]): Dados {
  const dados: Dados = {};
  for (const campo of c.campos) if (campo.padrao !== undefined) dados[campo.nome] = campo.padrao;
  if (c.ordem) dados[c.ordem] = Math.max(0, ...entradas.map((e) => Number(e.dados[c.ordem ?? ''] ?? 0))) + 1;
  return dados;
}

/** Nomes das entradas de cada referência do formulário (ex.: consultor → os consultores), por campo. */
export async function opcoesReferencias(armazem: Armazem, c: Colecao): Promise<Record<string, { id: string; nome: string }[]>> {
  const saida: Record<string, { id: string; nome: string }[]> = {};
  for (const campo of c.campos.filter((x) => x.tipo === 'referencia' && x.referencia)) {
    const outra = colecoes().find((x) => x.nome === campo.referencia);
    if (!outra) continue;
    const { colecao, entradas } = await lerColecao(armazem, outra);
    saida[campo.nome] = entradas.map((e) => ({ id: e.id, nome: (colecao.titulo ? valorResumo(colecao, e, colecao.titulo) : '') || e.id }));
  }
  return saida;
}

/** O endereço da entrada no site (pista verNoSite com {id}). */
export function urlNoSite(c: Colecao, id: string): string | null {
  return c.pistas.verNoSite ? c.pistas.verNoSite.replaceAll('{id}', id) : null;
}
