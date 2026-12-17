import type { Publicacao } from './tipos';

/*
 * O histórico de publicações vive nas mensagens dos commits do ramo do site:
 *
 *   Publicar: Casa T1 (ana@exemplo.pt)          ← ou "Publicar alterações do painel (…)"
 *
 *   - src/content/imoveis/casa-t1.md
 *
 * Uma reversão é outro commit, que diz no fim qual desfez ("Reverte: <sha>").
 */

const MAX_FICHEIROS = 50;
const MAX_PUBLICACOES = 30;
const MAX_PAGINAS = 3;
const TUDO = 'Publicar alterações do painel';

export interface CommitGithub {
  sha: string;
  parents: { sha: string }[];
  commit: { message: string; committer?: { date?: string } | null };
}

/** Sem quebras de linha nem parênteses retos: "[skip ci]" no nome de uma página impedia a build do site. */
const limpo = (texto: string) => texto.replace(/[\[\]\s\p{Cc}]+/gu, ' ').trim().slice(0, 100);

function mensagem(titulo: string, autor: string, caminhos: readonly string[], fim = ''): string {
  const lista = caminhos.slice(0, MAX_FICHEIROS).map((c) => `- ${limpo(c)}`);
  if (caminhos.length > MAX_FICHEIROS) lista.push(`(e mais ${caminhos.length - MAX_FICHEIROS})`);
  return `${titulo} (${limpo(autor)})\n\n${lista.join('\n')}${fim}`;
}

/** `nome` null: o rascunho todo. */
export function mensagemPublicar(nome: string | null, autor: string, caminhos: readonly string[]): string {
  return mensagem(nome === null ? TUDO : `Publicar: ${limpo(nome) || 'item'}`, autor, caminhos);
}

export function mensagemReverter(p: Publicacao, autor: string, caminhos: readonly string[]): string {
  return mensagem(`Reverter: ${limpo(p.nome)}`.trim(), autor, caminhos, `\n\nReverte: ${p.id}`);
}

const ASSUNTO = /^(Publicar alterações do painel|Publicar:|Reverter:)(.*)\(([^()]*)\)\s*$/;

function lerCommit(c: CommitGithub): (Publicacao & { reverte: string | null }) | null {
  const [assunto = '', ...resto] = c.commit.message.split('\n');
  const m = ASSUNTO.exec(assunto);
  const anterior = c.parents[0]?.sha;
  if (!m || !anterior) return null;
  return {
    id: c.sha,
    anterior,
    tipo: m[1] === TUDO ? 'tudo' : m[1] === 'Reverter:' ? 'reversao' : 'item',
    nome: (m[2] ?? '').trim(),
    autor: (m[3] ?? '').trim(),
    data: c.commit.committer?.date ?? '',
    ficheiros: resto.filter((l) => l.startsWith('- ')).map((l) => l.slice(2)),
    revertida: false,
    reverte: m[1] === 'Reverter:' ? (/^Reverte: ([0-9a-f]{40})$/m.exec(c.commit.message)?.[1] ?? null) : null,
  };
}

/**
 * As últimas publicações. Segue só o primeiro pai de cada commit, que é o que o ramo do site teve:
 * os commits do rascunho entram na lista do GitHub, mas nunca foram uma versão do site.
 */
export async function lerPublicacoes(pedir: (pagina: number) => Promise<CommitGithub[]>): Promise<Publicacao[]> {
  const commits = new Map<string, CommitGithub>();
  const lidas: (Publicacao & { reverte: string | null })[] = [];
  let seguinte: string | undefined;
  for (let pagina = 1; pagina <= MAX_PAGINAS && lidas.length < MAX_PUBLICACOES; pagina++) {
    const lista = await pedir(pagina);
    seguinte ??= lista[0]?.sha;
    for (const c of lista) commits.set(c.sha, c);
    for (let c = commits.get(seguinte ?? ''); c && lidas.length < MAX_PUBLICACOES; c = commits.get(seguinte ?? '')) {
      const p = lerCommit(c);
      if (p) lidas.push(p);
      seguinte = c.parents[0]?.sha;
      if (!seguinte) break;
    }
    if (!seguinte || lista.length < 100) break;
  }
  // Da mais recente para a mais antiga: uma reversão que foi ela própria revertida já não conta.
  const revertidas = new Set<string>();
  return lidas.map(({ reverte, ...p }) => {
    const revertida = revertidas.has(p.id);
    if (reverte && !revertida) revertidas.add(reverte);
    return { ...p, revertida };
  });
}
