import type { Armazem, Alteracao } from './armazem';
import { ErroArmazem } from './armazem';
import { lerYaml, textoYamlBlocos, type Dados } from './conteudo';
import { config, ficheirosPaginas } from './config';
import { blocos as definicoesBlocos } from 'virtual:painel/blocos';
import { colecoes, humanizar } from './colecoes';
import { nomeLingua, rotulo, t, type LinguaPainel } from '../i18n';

/*
 * Editor visual de textos (painel → Textos).
 *
 * As páginas públicas marcam cada texto editável com data-ed="<ficheiro>#<campo>" (ver painel-astro/textos).
 * O editor abre a página do site numa moldura, deixa escrever por cima e manda para aqui as alterações.
 * Aqui só se aceitam ficheiros YAML das pastas de textos.pastas e campos que já existem na língua principal.
 */

export const LINGUAS_SITE: readonly string[] = config.linguas.conteudo;
const PRINCIPAL = config.linguas.principal;
const OUTRAS = LINGUAS_SITE.filter((l) => l !== PRINCIPAL);
const SUFIXO = new RegExp(`_(${OUTRAS.join('|') || '$^'})$`);
const opcoes = () => {
  if (!config.textos) throw new ErroArmazem('O editor de textos está desligado.');
  return config.textos;
};

export interface PaginaEditavel {
  readonly id: string;
  readonly nome: string;
  readonly caminho: string;
}

/**
 * Páginas que o editor conhece: uma por ficheiro na pasta das páginas (textos.paginas), pela ordem de `_ordem`.
 * Cada ficheiro diz o nome no menu (`_nome`) e o endereço em português (`_caminho`).
 * Uma página nova aparece no editor assim que o ficheiro existir no site publicado.
 */
export const PAGINAS_EDITAVEIS: readonly PaginaEditavel[] = Object.entries(ficheirosPaginas)
  .map(([caminho, texto]) => {
    const dados = lerYaml(texto);
    const id = caminho.replace(/^.*\/|\.yaml$/g, '');
    return {
      id,
      nome: String(dados._nome ?? id),
      caminho: String(dados._caminho ?? `/${id}`),
      ordem: Number(dados._ordem ?? 999),
    };
  })
  .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, PRINCIPAL))
  .map(({ id, nome, caminho }) => ({ id, nome, caminho }));

const PASTAS = config.textos ? config.textos.pastas.map((p) => p.replace(/[^a-z0-9_-]/gi, '')).join('|') : '$^';
const FICHEIRO_EDITAVEL = new RegExp(`^src/content/(${PASTAS})/[a-z0-9][a-z0-9-]*\\.yaml$`);
const CAMPO = /^([a-z][a-zA-Z0-9_]*|blocos\.[a-z0-9][a-z0-9-]*\.[a-z][a-zA-Z0-9_]*)$/;
const MAXIMO = 4000;

export function ficheiroEditavel(caminho: string): boolean {
  return FICHEIRO_EDITAVEL.test(caminho);
}

/** Campo sem o sufixo da língua: "topo_titulo_en" → "topo_titulo". */
export function campoBase(campo: string): string {
  return campo.replace(SUFIXO, '');
}

export interface AlteracaoTexto {
  ficheiro: string;
  campo: string;
  valor: string;
}

/**
 * Textos de um ficheiro, prontos para o editor: os campos de texto dos blocos visíveis ficam como
 * "blocos.<id>.<campo>" (com as traduções), ao lado dos campos de topo. Fotografias e outros valores
 * que não são texto ficam de fora.
 */
export function textosPlanos(dados: Dados, lingua: LinguaPainel = 'pt'): { valores: Dados; rotulos: Record<string, string> } {
  const valores: Dados = {};
  const rotulos: Record<string, string> = {};
  for (const [chave, valor] of Object.entries(dados)) {
    if (chave !== 'blocos' && typeof valor === 'string') valores[chave] = valor;
  }
  const lista = Array.isArray(dados.blocos) ? (dados.blocos as Dados[]) : [];
  for (const b of lista) {
    if (!b || b.oculto || typeof b.id !== 'string') continue;
    const def = definicoesBlocos.find((d) => d.tipo === b.tipo);
    if (!def) continue;
    for (const [nome, c] of Object.entries(def.campos)) {
      if (c.tipo !== 'texto' && c.tipo !== 'textoLongo') continue;
      const base = `blocos.${b.id}.${nome}`;
      if (typeof b[nome] !== 'string') continue;
      valores[base] = b[nome];
      rotulos[base] = `${rotulo(def.nome, lingua)} · ${c.rotulo ? rotulo(c.rotulo, lingua) : humanizar(nome)}`;
      if (c.traduzivel) for (const l of OUTRAS) if (typeof b[`${nome}_${l}`] === 'string') valores[`${base}_${l}`] = b[`${nome}_${l}`];
    }
  }
  return { valores, rotulos };
}

/** Lê os ficheiros pedidos (os que não existem ou não são editáveis ficam de fora). */
export async function lerTextos(armazem: Armazem, ficheiros: readonly string[], lingua: LinguaPainel = 'pt'): Promise<{ ficheiros: Record<string, Dados>; rotulos: Record<string, string> }> {
  const saida: Record<string, Dados> = {};
  const rotulos: Record<string, string> = {};
  for (const f of new Set(ficheiros)) {
    if (!ficheiroEditavel(f)) continue;
    const texto = await armazem.ler(f);
    if (texto === null) continue;
    const planos = textosPlanos(lerYaml(texto), lingua);
    saida[f] = planos.valores;
    Object.assign(rotulos, planos.rotulos);
  }
  return { ficheiros: saida, rotulos };
}

/** Normaliza um texto vindo do browser: parágrafos separados por uma linha em branco, sem espaços a mais. */
export function limparTexto(valor: string): string {
  return valor
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/[ \t\n]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n');
}

/** O mesmo ficheiro pode ser de uma coleção: o que lá é só do administrador também o é aqui. */
function soAdmin(ficheiro: string, campo: string): boolean {
  const c = colecoes().find((x) => ficheiro.startsWith(`${x.pasta}/`));
  return c?.pistas.soAdmin === true || c?.pistas.campos[campoBase(campo)]?.soAdmin === true;
}

/** Valida e converte as alterações em gravações de ficheiros (uma por ficheiro). */
export async function alteracoesTextos(armazem: Armazem, pedidos: readonly AlteracaoTexto[], lingua: LinguaPainel, admin: boolean): Promise<Alteracao[]> {
  opcoes();
  if (pedidos.length === 0) return [];
  if (pedidos.length > 300) throw new ErroArmazem(t(lingua, 'textos.erroDemasiadas'));
  const porFicheiro = new Map<string, Dados>();
  for (const p of pedidos) {
    if (typeof p?.ficheiro !== 'string' || typeof p.campo !== 'string' || typeof p.valor !== 'string') {
      throw new ErroArmazem(t(lingua, 'textos.erroPedido'));
    }
    if (!ficheiroEditavel(p.ficheiro) || !CAMPO.test(p.campo)) throw new ErroArmazem(t(lingua, 'textos.erroNaoPode'));
    if (!admin && soAdmin(p.ficheiro, p.campo)) throw new ErroArmazem(t(lingua, 'papel.soAdmin'));
    const valor = limparTexto(p.valor);
    if (valor.length > MAXIMO) throw new ErroArmazem(t(lingua, 'textos.erroLongo', { max: MAXIMO }));
    if (p.campo === campoBase(p.campo) && !valor) throw new ErroArmazem(t(lingua, 'textos.erroVazio', { lingua: nomeLingua(PRINCIPAL, lingua).toLowerCase() }));
    const valores = porFicheiro.get(p.ficheiro) ?? {};
    valores[p.campo] = valor; // vazio numa tradução = apaga a tradução e o site mostra a língua principal
    porFicheiro.set(p.ficheiro, valores);
  }
  const saida: Alteracao[] = [];
  for (const [caminho, valores] of porFicheiro) {
    const original = await armazem.ler(caminho);
    if (original === null) throw new ErroArmazem(t(lingua, 'textos.erroNaoExiste', { ficheiro: caminho }));
    const atuais = textosPlanos(lerYaml(original)).valores;
    for (const campo of Object.keys(valores)) {
      if (typeof atuais[campoBase(campo)] !== 'string') throw new ErroArmazem(t(lingua, 'textos.erroNaoPode'));
    }
    const texto = textoYamlBlocos(original, valores);
    if (texto !== original) saida.push({ caminho, texto });
  }
  return saida;
}
