import { ErroArmazem, type Alteracao, type Armazem, type Ficheiro } from './tipos';

/*
 * Modo github (produção). O painel nunca escreve diretamente no ramo do site:
 *  - cada "Guardar" é um commit no ramo de rascunho (por omissão `painel-rascunho`);
 *  - "Publicar" junta o rascunho ao ramo do site (merge), e a Cloudflare reconstrói o site;
 *  - "Descartar" põe o rascunho igual ao que está publicado.
 * Assim, o histórico do GitHub guarda todas as versões e qualquer publicação pode ser revertida.
 */

const API = 'https://api.github.com';

interface Configuracao {
  readonly token: string;
  readonly repositorio: string; // "conta/nome"
  readonly ramo: string; // ramo publicado, normalmente "main"
  readonly rascunho: string; // ramo do rascunho, normalmente "painel-rascunho"
}

type Pedido = { method?: string; body?: unknown; accept?: string };

export function armazemGithub(cfg: Configuracao): Armazem {
  const [dono, nome] = cfg.repositorio.split('/');
  const RAMO_RASCUNHO = cfg.rascunho;
  if (!dono || !nome) throw new ErroArmazem('PAINEL_GITHUB_REPO deve ter o formato conta/repositorio');

  async function gh(caminho: string, pedido: Pedido = {}): Promise<Response> {
    const resposta = await fetch(API + caminho, {
      method: pedido.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: pedido.accept ?? 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'painel-astro',
        ...(pedido.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: pedido.body === undefined ? undefined : JSON.stringify(pedido.body),
    });
    if (resposta.status === 401) {
      throw new ErroArmazem('O GitHub não aceitou o token do painel: está incompleto, foi revogado ou expirou. Crie um novo e volte a guardar PAINEL_GITHUB_TOKEN.');
    }
    if (resposta.status === 403) {
      throw new ErroArmazem('O token do painel não tem permissão para este repositório. Dê-lhe acesso ao repositório com "Contents: Read and write".');
    }
    return resposta;
  }

  async function json<T>(caminho: string, pedido: Pedido = {}): Promise<T> {
    const resposta = await gh(caminho, pedido);
    if (!resposta.ok) throw new ErroArmazem(`GitHub respondeu ${resposta.status} em ${caminho}`);
    return (await resposta.json()) as T;
  }

  const repo = `/repos/${dono}/${nome}`;
  const caminhoUrl = (c: string) => c.split('/').map(encodeURIComponent).join('/');

  async function shaDoRamo(ramo: string): Promise<string | null> {
    const resposta = await gh(`${repo}/git/ref/heads/${encodeURIComponent(ramo)}`);
    if (resposta.status === 404) return null;
    if (!resposta.ok) throw new ErroArmazem(`GitHub respondeu ${resposta.status} ao ler o ramo ${ramo}`);
    return ((await resposta.json()) as { object: { sha: string } }).object.sha;
  }

  /** O ramo de rascunho, criado a partir do ramo publicado se ainda não existir. */
  async function garantirRascunho(): Promise<string> {
    const atual = await shaDoRamo(RAMO_RASCUNHO);
    if (atual) return atual;
    const base = await shaDoRamo(cfg.ramo);
    // Um token sem acesso ao repositório recebe 404, como se o repositório não existisse.
    if (!base) throw new ErroArmazem(`Não foi possível ler o ramo ${cfg.ramo} de ${cfg.repositorio}. Confirme que o token do painel tem acesso a este repositório.`);
    const criar = await gh(`${repo}/git/refs`, { method: 'POST', body: { ref: `refs/heads/${RAMO_RASCUNHO}`, sha: base } });
    // 422 = já existe: outro pedido (ou outra leitura desta mesma página) criou-o entretanto.
    if (criar.status === 422) return (await shaDoRamo(RAMO_RASCUNHO)) ?? base;
    if (!criar.ok) throw new ErroArmazem(`GitHub respondeu ${criar.status} ao criar o ramo ${RAMO_RASCUNHO}`);
    return base;
  }

  async function moverRascunho(sha: string, forcar: boolean): Promise<boolean> {
    const resposta = await gh(`${repo}/git/refs/heads/${RAMO_RASCUNHO}`, { method: 'PATCH', body: { sha, force: forcar } });
    return resposta.ok;
  }

  /** Lê uma pasta inteira num só pedido (GraphQL), em vez de um pedido por ficheiro. */
  async function ficheiros(pasta: string, profundidade = 1): Promise<Ficheiro[]> {
    // Lê pelo commit exato e não pelo nome do ramo: logo a seguir a gravar, o GitHub ainda pode
    // devolver a versão anterior do ramo durante alguns segundos.
    const sha = await garantirRascunho();
    const nivel = (n: number): string =>
      `entries { name type object { ... on Blob { text isBinary } ${n > 1 ? `... on Tree { ${nivel(n - 1)} }` : ''} } }`;
    const consulta = `query($dono:String!,$nome:String!,$expr:String!){repository(owner:$dono,name:$nome){object(expression:$expr){... on Tree { ${nivel(Math.min(profundidade, 3))} }}}}`;
    const limpa = pasta.replace(/\/+$/, '');
    const r = await json<{ data?: { repository?: { object?: Arvore | null } }; errors?: unknown }>('/graphql', {
      method: 'POST',
      body: { query: consulta, variables: { dono, nome, expr: `${sha}:${limpa}` } },
    });
    const saida: Ficheiro[] = [];
    const percorrer = (arvore: Arvore | null | undefined, prefixo: string) => {
      for (const e of arvore?.entries ?? []) {
        const caminho = `${prefixo}/${e.name}`;
        if (e.type === 'tree') percorrer(e.object as Arvore, caminho);
        else if (e.type === 'blob' && /\.(md|ya?ml|json)$/i.test(e.name)) {
          const blob = e.object as { text: string | null; isBinary: boolean } | null;
          if (blob && !blob.isBinary && blob.text !== null) saida.push({ caminho, texto: blob.text });
        }
      }
    };
    percorrer(r.data?.repository?.object, limpa);
    return saida;
  }

  async function lerBruto(caminho: string): Promise<Response | null> {
    const sha = await garantirRascunho(); // pelo commit exato (ver ficheiros())
    const resposta = await gh(`${repo}/contents/${caminhoUrl(caminho)}?ref=${sha}`, {
      accept: 'application/vnd.github.raw+json',
    });
    if (resposta.status === 404) return null;
    if (!resposta.ok) throw new ErroArmazem(`GitHub respondeu ${resposta.status} ao ler ${caminho}`);
    return resposta;
  }

  async function arvoreDe(alteracoes: readonly Alteracao[]) {
    const entradas = [];
    for (const a of alteracoes) {
      if ('apagar' in a) {
        entradas.push({ path: a.caminho, mode: '100644', type: 'blob', sha: null });
      } else if ('base64' in a) {
        const blob = await json<{ sha: string }>(`${repo}/git/blobs`, {
          method: 'POST',
          body: { content: a.base64, encoding: 'base64' },
        });
        entradas.push({ path: a.caminho, mode: '100644', type: 'blob', sha: blob.sha });
      } else {
        entradas.push({ path: a.caminho, mode: '100644', type: 'blob', content: a.texto });
      }
    }
    return entradas;
  }

  return {
    modo: 'github',
    ficheiros,
    async ler(caminho) {
      const r = await lerBruto(caminho);
      return r ? r.text() : null;
    },
    async lerBinario(caminho) {
      const r = await lerBruto(caminho);
      return r ? r.arrayBuffer() : null;
    },
    async gravar(alteracoes, mensagem, autor) {
      if (alteracoes.length === 0) return;
      const entradas = await arvoreDe(alteracoes);
      // Duas tentativas: se outra pessoa gravou entretanto, refaz sobre o commit dela.
      for (let tentativa = 0; tentativa < 2; tentativa++) {
        const pai = await garantirRascunho();
        const commitPai = await json<{ tree: { sha: string } }>(`${repo}/git/commits/${pai}`);
        const arvore = await json<{ sha: string }>(`${repo}/git/trees`, {
          method: 'POST',
          body: { base_tree: commitPai.tree.sha, tree: entradas },
        });
        const commit = await json<{ sha: string }>(`${repo}/git/commits`, {
          method: 'POST',
          body: { message: `${mensagem}\n\nPainel: ${autor}`, tree: arvore.sha, parents: [pai] },
        });
        if (await moverRascunho(commit.sha, false)) return;
      }
      throw new ErroArmazem('Outra pessoa está a gravar ao mesmo tempo. Tente outra vez.');
    },
    async estado() {
      await garantirRascunho();
      const c = await json<{ ahead_by: number; behind_by: number; files?: { filename: string }[] }>(
        `${repo}/compare/${encodeURIComponent(cfg.ramo)}...${RAMO_RASCUNHO}`,
      );
      if (c.ahead_by === 0) {
        // Sem nada por publicar: acompanha o que foi publicado entretanto (ex.: alterações do programador).
        if (c.behind_by > 0) {
          const publicado = await shaDoRamo(cfg.ramo);
          if (publicado) await moverRascunho(publicado, false);
        }
        return { modo: 'github', pendentes: [] };
      }
      return { modo: 'github', pendentes: (c.files ?? []).map((f) => f.filename) };
    },
    async publicar(autor) {
      await garantirRascunho();
      const resposta = await gh(`${repo}/merges`, {
        method: 'POST',
        body: { base: cfg.ramo, head: RAMO_RASCUNHO, commit_message: `Publicar alterações do painel (${autor})` },
      });
      if (resposta.status === 204) return { tipo: 'nada' };
      if (resposta.status === 409) return { tipo: 'conflito' };
      if (!resposta.ok) throw new ErroArmazem(`GitHub respondeu ${resposta.status} ao publicar`);
      const publicado = ((await resposta.json()) as { sha: string }).sha;
      await moverRascunho(publicado, false);
      return { tipo: 'publicado' };
    },
    async descartar() {
      const publicado = await shaDoRamo(cfg.ramo);
      if (!publicado) throw new ErroArmazem(`O ramo ${cfg.ramo} não existe no repositório`);
      await garantirRascunho();
      if (!(await moverRascunho(publicado, true))) throw new ErroArmazem('Não foi possível descartar o rascunho');
    },
  };
}

interface Arvore {
  entries?: { name: string; type: string; object: unknown }[];
}
