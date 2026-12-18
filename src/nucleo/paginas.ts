import { Document, isMap, isScalar, isSeq, parseDocument, visit, type YAMLMap } from 'yaml';
import { blocos as DEFINICOES } from 'virtual:painel/blocos';
import { ID_BLOCO, type CampoBloco, type DefinicaoBloco } from '../blocos';
import { t, type LinguaPainel } from '../i18n';
import { ErroArmazem, type Alteracao, type Armazem } from './armazem';
import { config } from './config';
import { OPCOES_YAML, objeto, relativo, slugificar, type Dados } from './conteudo';
import { EXTENSAO, MAX_BYTES_IMAGEM, formatoImagem } from './imagens';
import { limparTexto } from './textos';

/*
 * Páginas feitas de blocos (painel → Páginas): um ficheiro YAML por página, com o nome, o endereço,
 * o SEO e a lista de blocos. Ao guardar, o ficheiro existente é alterado bloco a bloco e campo a
 * campo, por isso o que não muda fica byte a byte como estava.
 */

export const DEFS: readonly DefinicaoBloco[] = DEFINICOES;
export const ID_PAGINA = /^[a-z0-9][a-z0-9-]{0,59}$/;
const CAMINHO = /^\/([a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)*)?$/;
const PRINCIPAL = config.linguas.principal;
const OUTRAS = config.linguas.conteudo.filter((l) => l !== PRINCIPAL);
const MAX_BLOCOS = 60;
const MAX_TEXTO = 6000;
const CABECALHO =
  ' Página do site (painel → Páginas). _nome: nome no painel; _caminho: endereço na língua principal;\n _ordem: posição na lista e no menu; _menu: aparece no menu; _fixa: não muda de endereço.';

export function cfg() {
  if (!config.paginas) throw new ErroArmazem('painel-astro: a secção "paginas" não está ativa na config');
  return config.paginas;
}
export const pastaPaginas = () => `src/content/${cfg().colecao}`;
export const ficheiroPagina = (id: string) => `${pastaPaginas()}/${id}.yaml`;
export const definicao = (tipo: unknown) => DEFS.find((d) => d.tipo === tipo);

export interface PaginaLida {
  id: string;
  ficheiro: string;
  texto: string;
  dados: Dados;
}

const ordem = (d: Dados) => Number(d._ordem ?? 999);

/** Todas as páginas do rascunho, pela ordem (_ordem, depois nome). */
export async function lerPaginas(armazem: Armazem): Promise<PaginaLida[]> {
  const ficheiros = await armazem.ficheiros(pastaPaginas(), 1);
  return ficheiros
    .filter((f) => f.caminho.endsWith('.yaml'))
    .map((f) => ({ id: f.caminho.replace(/^.*\/|\.yaml$/g, ''), ficheiro: f.caminho, texto: f.texto, dados: objeto(f.texto) }))
    .filter((p) => ID_PAGINA.test(p.id))
    .sort((a, b) => ordem(a.dados) - ordem(b.dados) || String(a.dados._nome).localeCompare(String(b.dados._nome), PRINCIPAL));
}

export async function lerPagina(armazem: Armazem, id: string): Promise<PaginaLida | null> {
  if (!ID_PAGINA.test(id)) return null;
  const ficheiro = ficheiroPagina(id);
  const texto = await armazem.ler(ficheiro);
  return texto === null ? null : { id, ficheiro, texto, dados: objeto(texto) };
}

/** A página inicial nunca se apaga (o site ficava sem "/"); as outras apagam-se todas, mesmo as `_fixa`. */
export const ehInicial = (d: Dados): boolean => d._caminho === '/';

export const listaBlocos = (d: Dados): Dados[] => (Array.isArray(d.blocos) ? (d.blocos as Dados[]).filter((b) => b && typeof b === 'object') : []);

/* ---------- endereços ---------- */

/** "/Sobre nós/" → "/sobre-nos". */
export function normalizarCaminho(valor: string): string {
  const partes = valor.split('/').map((p) => slugificar(p)).filter(Boolean);
  return '/' + partes.join('/');
}

/** Endereços que uma página nova não pode usar: os do painel, as línguas e os da config do site. */
function reservados(): string[] {
  return ['/painel', '/api', '/_astro', '/_image', '/_server-islands', ...OUTRAS.map((l) => `/${l}`), ...(cfg().reservados ?? [])];
}

/** Erro (chave de texto) se o endereço não puder ser usado por esta página; null se estiver livre. */
export function erroCaminho(caminho: string, paginas: readonly PaginaLida[], idAtual: string | null): 'pag.erro.caminho' | 'pag.erro.caminhoUsado' | 'pag.erro.caminhoReservado' | null {
  if (!CAMINHO.test(caminho)) return 'pag.erro.caminho';
  if (paginas.some((p) => p.id !== idAtual && p.dados._caminho === caminho)) return 'pag.erro.caminhoUsado';
  if (reservados().some((r) => caminho === r.replace(/\/$/, '') || caminho.startsWith(r.endsWith('/') ? r : r + '/'))) return 'pag.erro.caminhoReservado';
  return null;
}

/** Id e endereço livres para uma página nova a partir do nome ("Sobre nós" → sobre-nos, /sobre-nos). */
export function livre(nome: string, paginas: readonly PaginaLida[]): { id: string; caminho: string } {
  const raiz = slugificar(nome).slice(0, 50) || 'pagina';
  for (let n = 1; ; n++) {
    const id = n === 1 ? raiz : `${raiz}-${n}`;
    const caminho = `/${id}`;
    if (!paginas.some((p) => p.id === id) && erroCaminho(caminho, paginas, null) === null) return { id, caminho };
  }
}

/* ---------- validação do que vem do editor ---------- */

/** Fotografia nova enviada pelo editor (o resto dos campos de imagem é o caminho que já lá estava). */
interface FotoNova {
  base64: string;
}
const ehFotoNova = (v: unknown): v is FotoNova => !!v && typeof v === 'object' && typeof (v as FotoNova).base64 === 'string';

function textoLimpo(valor: unknown, longo: boolean): string {
  if (typeof valor !== 'string') return '';
  const v = longo ? limparTexto(valor) : valor.replace(/\s+/g, ' ').trim();
  return v.slice(0, MAX_TEXTO);
}

const LIGACAO = /^(\/[\w\-./#?=&%]*|#[\w-]+|https?:\/\/[^\s"<>]+|mailto:[^\s"<>]+|tel:\+?[\d\s]+)$/;

/** Imagens já usadas na página guardada (um bloco pode ficar com uma fotografia que lá estava). */
function imagensConhecidas(d: Dados): Set<string> {
  const s = new Set<string>();
  if (typeof d.seo_imagem === 'string') s.add(d.seo_imagem);
  for (const b of listaBlocos(d)) {
    const def = definicao(b.tipo);
    for (const [nome, c] of Object.entries(def?.campos ?? {})) if (c.tipo === 'imagem' && typeof b[nome] === 'string') s.add(b[nome] as string);
  }
  return s;
}

export interface ResultadoPagina {
  dados: Dados;
  alteracoes: Alteracao[];
}

/**
 * Valida a página que vem do editor e devolve os dados limpos (com as chaves pela ordem canónica) e
 * as fotografias novas a gravar. `original` é a página guardada (null numa página nova).
 */
export function validarPagina(o: {
  id: string;
  entrada: unknown;
  original: Dados | null;
  paginas: readonly PaginaLida[];
  lingua: LinguaPainel;
}): ResultadoPagina {
  const { lingua } = o;
  const erro = (chave: Parameters<typeof t>[1], vars: Record<string, string | number> = {}) => new ErroArmazem(t(lingua, chave, vars));
  if (!o.entrada || typeof o.entrada !== 'object') throw erro('pag.erro.pedido');
  const e = o.entrada as Dados;
  const original = o.original ?? {};
  const ficheiro = ficheiroPagina(o.id);
  const conhecidas = imagensConhecidas(original);
  const alteracoes: Alteracao[] = [];
  let fotos = 0;

  const imagem = (valor: unknown, nomeBase: string): string | undefined => {
    if (typeof valor === 'string') {
      if (!valor) return undefined;
      if (!conhecidas.has(valor)) throw erro('pag.erro.pedido');
      return valor;
    }
    if (!ehFotoNova(valor)) return undefined;
    const tipo = formatoImagem(valor.base64);
    if (!tipo) throw erro('pag.erro.foto');
    if (valor.base64.length * 0.75 > MAX_BYTES_IMAGEM) throw erro('pag.erro.fotoGrande');
    if (++fotos > 20) throw erro('pag.erro.pedido');
    const caminho = `${cfg().pastaImagens}/${o.id}-${nomeBase}-${Date.now().toString(36)}${fotos}.${EXTENSAO[tipo]}`;
    alteracoes.push({ caminho, base64: valor.base64 });
    return relativo(ficheiro, caminho);
  };

  const saida: Dados = {};
  const nome = textoLimpo(e._nome, false).slice(0, 80);
  if (!nome) throw erro('pag.erro.nome');
  saida._nome = nome;
  // A inicial também não muda de endereço: senão bastava mudá-lo para a poder apagar.
  const fixa = !!original._fixa || ehInicial(original);
  const caminho = fixa ? String(original._caminho) : normalizarCaminho(String(e._caminho ?? ''));
  const problema = erroCaminho(caminho, o.paginas, o.id);
  // Uma página que já estava num endereço reservado (ex.: /imoveis, com fichas por baixo) pode lá ficar.
  if (problema && !(caminho === original._caminho && problema === 'pag.erro.caminhoReservado')) throw erro(problema, { caminho });
  saida._caminho = caminho;
  if (original._ordem !== undefined) saida._ordem = original._ordem;
  if (original._fixa) saida._fixa = true;
  // Sem `paginas.menu` na config o editor não mostra estes campos: fica o que estava no ficheiro.
  const menu = cfg().menu ? e : original;
  if (menu._menu === true) saida._menu = true;
  for (const campo of ['_menu_nome', ...OUTRAS.map((l) => `_menu_nome_${l}`)]) {
    const v = textoLimpo(menu[campo], false).slice(0, 40);
    if (v) saida[campo] = v;
  }
  for (const campo of ['seo_titulo', 'seo_descricao']) {
    const base = textoLimpo(e[campo], false);
    if (campo === 'seo_titulo' && !base) throw erro('pag.erro.seo');
    if (base) saida[campo] = base;
    for (const l of OUTRAS) {
      const v = textoLimpo(e[`${campo}_${l}`], false);
      if (v) saida[`${campo}_${l}`] = v;
    }
  }
  const seoImagem = imagem(e.seo_imagem, 'partilha');
  if (seoImagem) saida.seo_imagem = seoImagem;

  // Blocos
  const entrada = Array.isArray(e.blocos) ? e.blocos : [];
  if (entrada.length > MAX_BLOCOS) throw erro('pag.erro.pedido');
  const ids = new Set<string>();
  const blocos: Dados[] = [];
  for (const bruto of entrada) {
    if (!bruto || typeof bruto !== 'object') throw erro('pag.erro.pedido');
    const b = bruto as Dados;
    const def = definicao(b.tipo);
    const id = String(b.id ?? '');
    if (!def || !ID_BLOCO.test(id) || ids.has(id)) throw erro('pag.erro.pedido');
    ids.add(id);
    const limpo: Dados = { tipo: def.tipo, id };
    if (b.oculto === true && !def.fixo) limpo.oculto = true;
    if (b.semNumero === true) limpo.semNumero = true;
    for (const [nomeCampo, c] of Object.entries(def.campos) as [string, CampoBloco][]) {
      const v = b[nomeCampo];
      switch (c.tipo) {
        case 'texto':
        case 'textoLongo':
        case 'ligacao': {
          const longo = c.tipo === 'textoLongo';
          const base = textoLimpo(v, longo);
          if (c.tipo === 'ligacao' && base && !LIGACAO.test(base)) throw erro('pag.erro.ligacao', { valor: base });
          if (c.obrigatorio && !base && !b.oculto) throw erro('pag.erro.obrigatorio', { bloco: rotuloDef(def, lingua), campo: rotuloCampo(nomeCampo, c, lingua) });
          if (base) limpo[nomeCampo] = base;
          if (c.traduzivel)
            for (const l of OUTRAS) {
              const tr = textoLimpo(b[`${nomeCampo}_${l}`], longo);
              if (tr) limpo[`${nomeCampo}_${l}`] = tr;
            }
          break;
        }
        case 'imagem': {
          const caminhoFoto = imagem(v, `${id}-${nomeCampo}`);
          if (caminhoFoto) limpo[nomeCampo] = caminhoFoto;
          break;
        }
        case 'escolha':
          if (typeof v === 'string' && v && c.opcoes && Object.hasOwn(c.opcoes, v)) limpo[nomeCampo] = v;
          break;
        case 'numero':
          if (typeof v === 'number' && Number.isFinite(v)) limpo[nomeCampo] = v;
          break;
        case 'caixa':
          if (v === true) limpo[nomeCampo] = true;
          break;
      }
    }
    blocos.push(limpo);
  }

  // Blocos fixos: não saem, não se escondem e não mudam de ordem entre si; não se acrescentam.
  const fixos = (lista: Dados[]) => lista.filter((b) => definicao(b.tipo)?.fixo).map((b) => `${b.tipo}#${b.id}`);
  if (fixos(listaBlocos(original)).join() !== fixos(blocos).join()) throw erro('pag.erro.fixo');

  saida.blocos = blocos;
  return { dados: saida, alteracoes };
}

export const rotuloDef = (d: DefinicaoBloco, lingua: LinguaPainel) => (typeof d.nome === 'string' ? d.nome : (d.nome[lingua] ?? d.nome.pt));
function rotuloCampo(nome: string, c: CampoBloco, lingua: LinguaPainel): string {
  if (!c.rotulo) return nome;
  return typeof c.rotulo === 'string' ? c.rotulo : (c.rotulo[lingua] ?? c.rotulo.pt);
}

/* ---------- escrita ---------- */

const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Strings novas entre aspas, como o resto dos ficheiros das páginas. */
function no(doc: Document, valor: unknown) {
  const n = doc.createNode(valor);
  if (isScalar(n) && typeof n.value === 'string') n.type = 'QUOTE_DOUBLE';
  else
    visit(n, {
      Pair(_, p) {
        if (isScalar(p.value) && typeof p.value.value === 'string') p.value.type = 'QUOTE_DOUBLE';
      },
    });
  return n;
}

/** Altera um mapa YAML para ficar com estes valores (só reescreve o que muda). */
function acertar(doc: Document, mapa: YAMLMap, valores: Dados, ignorar: string[] = []) {
  for (const item of [...mapa.items]) {
    const k = String(isScalar(item.key) ? item.key.value : item.key);
    if (!ignorar.includes(k) && !(k in valores)) mapa.delete(k);
  }
  for (const [k, v] of Object.entries(valores)) {
    if (ignorar.includes(k)) continue;
    const atual = mapa.get(k);
    const js = atual && typeof atual === 'object' && 'toJSON' in atual ? (atual as { toJSON(): unknown }).toJSON() : atual;
    if (!igual(js, v)) mapa.set(k, no(doc, v));
  }
}

/** Texto do ficheiro da página com estes dados (já validados). */
export function textoPagina(original: string | null, dados: Dados): string {
  if (original === null) {
    const doc = new Document();
    doc.contents = no(doc, dados) as unknown as typeof doc.contents;
    doc.commentBefore = CABECALHO;
    return doc.toString(OPCOES_YAML);
  }
  const doc = parseDocument(original);
  if (!isMap(doc.contents)) doc.contents = doc.createNode({}) as unknown as typeof doc.contents;
  const raiz = doc.contents as YAMLMap;
  acertar(doc, raiz, dados, ['blocos']);
  const novos = listaBlocos(dados);
  const seq = raiz.get('blocos', true);
  if (!isSeq(seq)) {
    raiz.set('blocos', no(doc, novos));
    return doc.toString(OPCOES_YAML);
  }
  const porId = new Map<string, YAMLMap>();
  for (const item of seq.items) if (isMap(item)) porId.set(String(item.get('id')), item as YAMLMap);
  seq.items = novos.map((b) => {
    const antigo = porId.get(String(b.id));
    if (!antigo || antigo.get('tipo') !== b.tipo) return no(doc, b);
    porId.delete(String(b.id));
    acertar(doc, antigo, b);
    return antigo;
  });
  // "blocos" fica sempre no fim (campos de topo novos entram antes).
  const i = raiz.items.findIndex((p) => isScalar(p.key) && p.key.value === 'blocos');
  if (i >= 0 && i !== raiz.items.length - 1) raiz.items.push(...raiz.items.splice(i, 1));
  return doc.toString(OPCOES_YAML);
}

/** Troca a página de lugar com a de cima (-1) ou a de baixo (1). Só altera os ficheiros cuja ordem muda. */
export function moverPagina(paginas: readonly PaginaLida[], id: string, sentido: -1 | 1): Alteracao[] {
  const de = paginas.findIndex((p) => p.id === id);
  const para = de + sentido;
  if (de < 0 || para < 0 || para >= paginas.length) return [];
  const nova = [...paginas];
  [nova[de], nova[para]] = [nova[para], nova[de]];
  // Com números repetidos ou em falta, trocar dois valores não chega: numera-se tudo de novo.
  const atuais = paginas.map((p) => ordem(p.dados));
  const servem = new Set(atuais).size === atuais.length && !atuais.includes(999) && atuais.every(Number.isFinite);
  return nova.flatMap((p, i) => {
    const valor = servem ? atuais[i] : i + 1;
    return ordem(p.dados) === valor ? [] : [{ caminho: p.ficheiro, texto: textoPagina(p.texto, { ...p.dados, _ordem: String(valor) }) }];
  });
}

/** Página nova: nome, endereço e o primeiro bloco da biblioteca com o nome como título. */
export function paginaNova(nome: string, caminho: string, paginas: readonly PaginaLida[]): Dados {
  const primeiro = DEFS.find((d) => !d.fixo);
  const blocos: Dados[] = [];
  if (primeiro) {
    const b: Dados = { tipo: primeiro.tipo, id: primeiro.tipo, ...(primeiro.exemplo ?? {}) };
    if ('titulo' in primeiro.campos) b.titulo = nome;
    blocos.push(b);
  }
  const maior = Math.max(0, ...paginas.map((p) => ordem(p.dados)).filter((n) => n < 999));
  return { _nome: nome, _caminho: caminho, _ordem: String(maior + 1), seo_titulo: nome, blocos };
}
