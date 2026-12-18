import { env } from 'cloudflare:workers';
import { config } from 'virtual:painel/config';
import type { Papel } from '../nucleo/acesso';
import type { BaseD1 } from './mensagens';

/*
 * Pessoas com acesso ao painel, geridas em /painel/utilizadores por um administrador.
 * São dados pessoais: ficam numa base D1 (por omissão a das mensagens), nunca no GitHub.
 *
 * O Cloudflare Access continua a fazer o login (confirma que o email é da pessoa); esta lista diz quem
 * entra e com que papel. Lê-se em cada pedido, para quem é retirado perder logo o acesso.
 * Os emails de PAINEL_ADMINS não estão aqui: entram sempre, mesmo que a base falhe (ver nucleo/acesso.ts).
 */

export interface Utilizador {
  email: string;
  nome: string;
  papel: Papel;
  criado: string; // ISO, UTC
  criado_por: string;
}

const opcoes = () => {
  if (!config.utilizadores) throw new Error('[painel-astro] O módulo de utilizadores não está ligado na config.');
  return config.utilizadores;
};

function base(): BaseD1 {
  const { binding } = opcoes();
  const db = (env as unknown as Record<string, unknown>)[binding];
  if (!db || typeof db !== 'object' || !('prepare' in db)) throw new Error(`[painel-astro] Utilizadores: falta a ligação D1 "${binding}" no Worker.`);
  return db as BaseD1;
}

let tabelaCriada = false;
async function preparada(): Promise<BaseD1> {
  const db = base();
  if (!tabelaCriada) {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS ${opcoes().tabela} (
        email TEXT PRIMARY KEY,
        nome TEXT NOT NULL DEFAULT '',
        papel TEXT NOT NULL CHECK (papel IN ('administrador', 'editor')),
        criado TEXT NOT NULL,
        criado_por TEXT NOT NULL DEFAULT ''
      )`,
      )
      .run();
    tabelaCriada = true;
  }
  return db;
}

/** O email como o token do Access o dá (minúsculas, sem espaços); null se não for um email. */
export function limparEmail(valor: unknown): string | null {
  const email = typeof valor === 'string' ? valor.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>".]+$/.test(email) ? email : null;
}

export const ehPapel = (valor: unknown): valor is Papel => valor === 'administrador' || valor === 'editor';

/** O papel de alguém na lista, ou null se não estiver lá. Dá erro se a base falhar. */
export async function papelNaLista(email: string): Promise<Papel | null> {
  const db = await preparada();
  const linha = await db.prepare(`SELECT papel FROM ${opcoes().tabela} WHERE email = ?`).bind(email).first<{ papel: string }>();
  return linha && ehPapel(linha.papel) ? linha.papel : null;
}

export async function listarUtilizadores(): Promise<Utilizador[]> {
  const db = await preparada();
  return (await db.prepare(`SELECT * FROM ${opcoes().tabela} ORDER BY papel, email`).all<Utilizador>()).results;
}

/** false se o email já estiver na lista (não muda nada). */
export async function acrescentarUtilizador(u: Omit<Utilizador, 'criado'>): Promise<boolean> {
  const db = await preparada();
  const r = await db
    .prepare(`INSERT INTO ${opcoes().tabela} (email, nome, papel, criado, criado_por) VALUES (?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING`)
    .bind(u.email, u.nome, u.papel, new Date().toISOString(), u.criado_por)
    .run();
  return (r.meta.changes ?? 0) > 0;
}

/** false se o email não estiver na lista. */
export async function mudarPapel(email: string, papel: Papel): Promise<boolean> {
  const db = await preparada();
  const r = await db.prepare(`UPDATE ${opcoes().tabela} SET papel = ? WHERE email = ?`).bind(papel, email).run();
  return (r.meta.changes ?? 0) > 0;
}

/** false se o email não estiver na lista. */
export async function retirarUtilizador(email: string): Promise<boolean> {
  const db = await preparada();
  const r = await db.prepare(`DELETE FROM ${opcoes().tabela} WHERE email = ?`).bind(email).run();
  return (r.meta.changes ?? 0) > 0;
}
