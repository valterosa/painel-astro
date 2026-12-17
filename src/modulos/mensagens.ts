import { env } from 'cloudflare:workers';
import { config } from 'virtual:painel/config';

/*
 * Caixa de mensagens dos formulários do site, numa base D1 da Cloudflare (binding na config,
 * por omissão MENSAGENS). São dados pessoais: ficam fora do GitHub, na base de dados.
 * Os pedidos com mais de `diasConservacao` dias (por omissão dois anos) são apagados
 * todos os dias por limparMensagens() (Cron Trigger, ver src/worker.ts) e também ao abrir a lista.
 *
 * Os formulários públicos entram por receberFormulario() (painel-astro/formularios), que valida e protege.
 * guardarMensagem() grava o que recebe, sem validar: só para dados que o site já verificou.
 */

/* Tipos mínimos da D1 (evita depender de @cloudflare/workers-types). */
interface Resultado<T> {
  results: T[];
  meta: { last_row_id?: number; changes?: number };
}
interface Preparada {
  bind(...valores: unknown[]): Preparada;
  run(): Promise<Resultado<never>>;
  all<T>(): Promise<Resultado<T>>;
  first<T>(): Promise<T | null>;
}
export interface BaseD1 {
  prepare(sql: string): Preparada;
}

/** Colunas que todas as caixas têm. As colunas extra vêm de mensagens.extras na config. */
export const COLUNAS_BASE = ['origem', 'assunto', 'nome', 'telefone', 'email', 'mensagem', 'lingua'] as const;

export interface Mensagem {
  id: number;
  criada: string; // ISO, UTC
  origem: string;
  assunto: string;
  nome: string;
  telefone: string;
  email: string;
  mensagem: string;
  lingua: string;
  lida: number;
  arquivada: number;
  /** Colunas extra do site. */
  [extra: string]: string | number;
}

export type NovaMensagem = Partial<Record<(typeof COLUNAS_BASE)[number], string>> & Record<string, string | undefined>;
export type Filtro = 'por-ler' | 'todas' | 'arquivadas';

const opcoes = () => {
  if (!config.mensagens) throw new Error('[painel-astro] O módulo de mensagens não está ligado na config.');
  return config.mensagens;
};

/** Colunas de texto, pela ordem da tabela. */
export function colunas(): string[] {
  return [...COLUNAS_BASE, ...Object.keys(opcoes().extras)];
}

export function baseMensagens(): BaseD1 | null {
  if (!config.mensagens) return null;
  const base = (env as unknown as Record<string, unknown>)[config.mensagens.binding];
  return base && typeof base === 'object' && 'prepare' in base ? (base as BaseD1) : null;
}

/** Teto por campo em guardarMensagem(), para um site sem validação não encher a base. */
const TETO = 10_000;

let tabelaCriada = false;
async function preparar(db: BaseD1) {
  if (tabelaCriada) return;
  const { tabela } = opcoes();
  const texto = colunas()
    .map((c) => `${c} TEXT NOT NULL DEFAULT ${c === 'lingua' ? `'${config.linguas.principal}'` : "''"}`)
    .join(',\n        ');
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS ${tabela} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        criada TEXT NOT NULL,
        ${texto},
        lida INTEGER NOT NULL DEFAULT 0,
        arquivada INTEGER NOT NULL DEFAULT 0
      )`,
    )
    .run();
  await db.prepare(`CREATE INDEX IF NOT EXISTS ${tabela}_criada ON ${tabela} (criada)`).run();
  tabelaCriada = true;
}

/** Guarda uma mensagem e devolve o número dela (ou null se a caixa não estiver ligada). */
export async function guardarMensagem(m: NovaMensagem): Promise<number | null> {
  const db = baseMensagens();
  if (!db) return null;
  await preparar(db);
  const lista = colunas();
  const r = await db
    .prepare(`INSERT INTO ${opcoes().tabela} (criada, ${lista.join(', ')}) VALUES (?, ${lista.map(() => '?').join(', ')})`)
    .bind(new Date().toISOString(), ...lista.map((c) => (m[c] ?? (c === 'lingua' ? config.linguas.principal : '')).slice(0, TETO)))
    .run();
  return r.meta.last_row_id ?? null;
}

/** Apaga os pedidos mais antigos do que o prazo de conservação (política de privacidade). */
async function apagarAntigas(db: BaseD1): Promise<number> {
  const { tabela, diasConservacao } = opcoes();
  const limite = new Date(Date.now() - diasConservacao * 86_400_000).toISOString();
  const r = await db.prepare(`DELETE FROM ${tabela} WHERE criada < ?`).bind(limite).run();
  return r.meta.changes ?? 0;
}

/**
 * Limpeza diária, sem ninguém abrir o painel: devolve quantas mensagens apagou.
 * Dá erro se a base não estiver ligada, para a falha não passar despercebida.
 */
export async function limparMensagens(): Promise<number> {
  const { binding } = opcoes();
  const db = baseMensagens();
  if (!db) throw new Error(`[painel-astro] Limpeza das mensagens: falta a ligação D1 "${binding}" no Worker.`);
  await preparar(db);
  return apagarAntigas(db);
}

export async function listarMensagens(db: BaseD1, filtro: Filtro): Promise<Mensagem[]> {
  await preparar(db);
  await apagarAntigas(db);
  const onde = { 'por-ler': 'lida = 0 AND arquivada = 0', todas: 'arquivada = 0', arquivadas: 'arquivada = 1' }[filtro];
  const r = await db.prepare(`SELECT * FROM ${opcoes().tabela} WHERE ${onde} ORDER BY criada DESC LIMIT 500`).all<Mensagem>();
  return r.results;
}

export async function contarPorLer(db: BaseD1): Promise<number> {
  await preparar(db);
  const r = await db.prepare(`SELECT COUNT(*) AS n FROM ${opcoes().tabela} WHERE lida = 0 AND arquivada = 0`).first<{ n: number }>();
  return r?.n ?? 0;
}

export async function lerMensagem(db: BaseD1, id: number): Promise<Mensagem | null> {
  await preparar(db);
  return db.prepare(`SELECT * FROM ${opcoes().tabela} WHERE id = ?`).bind(id).first<Mensagem>();
}

export async function marcarMensagem(db: BaseD1, id: number, campo: 'lida' | 'arquivada', valor: boolean) {
  await preparar(db);
  await db.prepare(`UPDATE ${opcoes().tabela} SET ${campo} = ? WHERE id = ?`).bind(valor ? 1 : 0, id).run();
}

export async function apagarMensagem(db: BaseD1, id: number) {
  await preparar(db);
  await db.prepare(`DELETE FROM ${opcoes().tabela} WHERE id = ?`).bind(id).run();
}
