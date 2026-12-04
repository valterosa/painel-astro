import type { Armazem, Alteracao } from './armazem';
import { ErroArmazem } from './armazem';
import { lerYaml, textoYaml, type Dados } from './conteudo';
import { config, ficheirosPaginas } from './config';
import { nomeLingua, t, type LinguaPainel } from '../i18n';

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
const CAMPO = /^[a-z][a-zA-Z0-9_]*$/;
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

/** Lê os ficheiros pedidos (os que não existem ou não são editáveis ficam de fora). */
export async function lerTextos(armazem: Armazem, ficheiros: readonly string[]): Promise<Record<string, Dados>> {
  const saida: Record<string, Dados> = {};
  for (const f of new Set(ficheiros)) {
    if (!ficheiroEditavel(f)) continue;
    const texto = await armazem.ler(f);
    if (texto !== null) saida[f] = lerYaml(texto);
  }
  return saida;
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

/** Valida e converte as alterações em gravações de ficheiros (uma por ficheiro). */
export async function alteracoesTextos(armazem: Armazem, pedidos: readonly AlteracaoTexto[], lingua: LinguaPainel = 'pt'): Promise<Alteracao[]> {
  opcoes();
  if (pedidos.length === 0) return [];
  if (pedidos.length > 300) throw new ErroArmazem(t(lingua, 'textos.erroDemasiadas'));
  const porFicheiro = new Map<string, Dados>();
  for (const p of pedidos) {
    if (typeof p?.ficheiro !== 'string' || typeof p.campo !== 'string' || typeof p.valor !== 'string') {
      throw new ErroArmazem(t(lingua, 'textos.erroPedido'));
    }
    if (!ficheiroEditavel(p.ficheiro) || !CAMPO.test(p.campo)) throw new ErroArmazem(t(lingua, 'textos.erroNaoPode'));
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
    const atuais = lerYaml(original);
    for (const campo of Object.keys(valores)) {
      if (typeof atuais[campoBase(campo)] !== 'string') throw new ErroArmazem(t(lingua, 'textos.erroNaoPode'));
    }
    const texto = textoYaml(original, valores);
    if (texto !== original) saida.push({ caminho, texto });
  }
  return saida;
}
