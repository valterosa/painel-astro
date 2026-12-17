import { dentroDasPastas, limparCaminho } from './caminhos.js';
import { API, CABECALHOS, type Credencial } from './credenciais';
import { lerPublicacoes, mensagemPublicar, mensagemReverter, type CommitGithub } from './publicacoes';
import { ErroArmazem, type Alteracao, type Armazem, type Ficheiro, type Mudanca } from './tipos';

/*
 * Modo github (produção). O painel nunca escreve diretamente no ramo do site:
 *  - cada "Guardar" é um commit no ramo de rascunho (por omissão `painel-rascunho`);
 *  - "Publicar" junta o rascunho ao ramo do site (merge), e a Cloudflare reconstrói o site;
 *  - publicar só um item faz um commit no ramo do site apenas com os ficheiros dele, e depois junta
 *    esse commit ao rascunho, onde o resto continua por publicar;
 *  - "Descartar" põe o rascunho (ou só um item) igual ao que está publicado.
 * Gravar e publicar só mexem em ficheiros dentro de `armazem.pastas`; o resto é recusado.
 * Assim, o histórico do GitHub guarda todas as versões e qualquer publicação pode ser revertida.
 */

interface Configuracao {
  readonly credencial: Credencial; // GitHub App ou token fine-grained
  readonly repositorio: string; // "conta/nome"
  readonly ramo: string; // ramo publicado, normalmente "main"
  readonly rascunho: string; // ramo do rascunho, normalmente "painel-rascunho"
  readonly pastas: readonly string[]; // únicas pastas onde se grava e publica (armazem.pastas)
}

type Pedido = { method?: string; body?: unknown; accept?: string };

export function armazemGithub(cfg: Configuracao): Armazem {
  const [dono, nome] = cfg.repositorio.split('/');
  const RAMO_RASCUNHO = cfg.rascunho;
  if (!dono || !nome) throw new ErroArmazem('PAINEL_GITHUB_REPO deve ter o formato conta/repositorio');

  async function gh(caminho: string, pedido: Pedido = {}): Promise<Response> {
    const enviar = (token: string) =>
      fetch(API + caminho, {
        method: pedido.method ?? 'GET',
        headers: {
          ...CABECALHOS,
          Authorization: `Bearer ${token}`,
          ...(pedido.accept ? { Accept: pedido.accept } : {}),
          ...(pedido.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: pedido.body === undefined ? undefined : JSON.stringify(pedido.body),
      });
    const token = await cfg.credencial.token();
    let resposta = await enviar(token);
    // Um token de App guardado pode ter sido revogado antes da hora (ex.: App reinstalada): pede outro, uma vez.
    if (resposta.status === 401 && cfg.credencial.esquecer(token)) resposta = await enviar(await cfg.credencial.token());
    if (resposta.status === 401) throw new ErroArmazem(cfg.credencial.recusado);
    if (resposta.status === 403) throw new ErroArmazem(cfg.credencial.semPermissao);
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
    const base = await shaPublicado();
    const criar = await gh(`${repo}/git/refs`, { method: 'POST', body: { ref: `refs/heads/${RAMO_RASCUNHO}`, sha: base } });
    // 422 = já existe: outro pedido (ou outra leitura desta mesma página) criou-o entretanto.
    if (criar.status === 422) return (await shaDoRamo(RAMO_RASCUNHO)) ?? base;
    if (!criar.ok) throw new ErroArmazem(`GitHub respondeu ${criar.status} ao criar o ramo ${RAMO_RASCUNHO}`);
    return base;
  }

  async function moverRamo(ramo: string, sha: string, forcar = false): Promise<boolean> {
    const resposta = await gh(`${repo}/git/refs/heads/${caminhoUrl(ramo)}`, { method: 'PATCH', body: { sha, force: forcar } });
    return resposta.ok;
  }
  const moverRascunho = (sha: string, forcar: boolean) => moverRamo(RAMO_RASCUNHO, sha, forcar);

  async function shaPublicado(): Promise<string> {
    const sha = await shaDoRamo(cfg.ramo);
    // Uma credencial sem acesso ao repositório recebe 404, como se o repositório não existisse.
    if (!sha) throw new ErroArmazem(`Não foi possível ler o ramo ${cfg.ramo} de ${cfg.repositorio}. Confirme que o ramo existe e que o painel tem acesso a este repositório.`);
    return sha;
  }

  /** Traz para o rascunho o que foi publicado sem passar por ele. Se houver conflito, o rascunho fica como está. */
  async function juntarAoRascunho(publicado: string): Promise<void> {
    const resposta = await gh(`${repo}/merges`, {
      method: 'POST',
      body: { base: RAMO_RASCUNHO, head: publicado, commit_message: 'Juntar ao rascunho o que está publicado' },
    });
    if (!resposta.ok && resposta.status !== 409) throw new ErroArmazem(`GitHub respondeu ${resposta.status} ao atualizar o rascunho`);
    if (resposta.status === 409) console.error('[painel] o rascunho tem conflitos com o que está publicado');
  }

  /** Lê uma pasta inteira num só pedido (GraphQL), em vez de um pedido por ficheiro. */
  async function ficheiros(pasta: string, profundidade = 1, versao?: string): Promise<Ficheiro[]> {
    // Lê pelo commit exato e não pelo nome do ramo: logo a seguir a gravar, o GitHub ainda pode
    // devolver a versão anterior do ramo durante alguns segundos.
    const sha = versao ?? (await garantirRascunho());
    const nivel = (n: number): string =>
      `entries { name type object { ... on Blob { text isBinary } ${n > 1 ? `... on Tree { ${nivel(n - 1)} }` : ''} } }`;
    const consulta = `query($dono:String!,$nome:String!,$expr:String!){repository(owner:$dono,name:$nome){object(expression:$expr){... on Tree { ${nivel(Math.min(profundidade, 4))} }}}}`;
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

  /** As alterações com o caminho limpo; erro se alguma estiver fora das pastas de conteúdo. */
  function verificadas(alteracoes: readonly Alteracao[]): Alteracao[] {
    return alteracoes.map((a) => {
      const caminho = limparCaminho(a.caminho);
      if (!caminho || !dentroDasPastas(caminho, cfg.pastas)) throw new ErroArmazem(`Caminho fora das pastas de conteúdo: ${a.caminho}`);
      return { ...a, caminho };
    });
  }

  /** Todos os ficheiros de um commit: caminho → modo e conteúdo (sha). */
  async function ficheirosDoCommit(sha: string): Promise<Map<string, string>> {
    const r = await json<{ truncated: boolean; tree: { path: string; mode: string; type: string; sha: string }[] }>(`${repo}/git/trees/${sha}?recursive=1`);
    if (r.truncated) throw new ErroArmazem('O repositório tem ficheiros a mais para confirmar o que vai ser publicado.');
    return new Map(r.tree.filter((f) => f.type !== 'tree').map((f) => [f.path, `${f.mode} ${f.sha}`]));
  }

  /**
   * O que o rascunho tem diferente do publicado. Compara as árvores completas: a lista de ficheiros
   * do /compare acaba nos 300 e inclui o que entretanto ficou igual nos dois lados.
   * `conflitos` são os ficheiros que mudaram nos dois lados, de maneiras diferentes.
   */
  async function comparar(publicado: string, rascunho: string) {
    const c = await json<{ merge_base_commit: { sha: string } }>(`${repo}/compare/${publicado}...${rascunho}`);
    const comum = c.merge_base_commit.sha;
    const [doSite, doRascunho] = await Promise.all([ficheirosDoCommit(publicado), ficheirosDoCommit(rascunho)]);
    const antes = comum === publicado ? doSite : await ficheirosDoCommit(comum);
    const mudancas = diferencas(doSite, doRascunho).filter((m) => antes.get(m.caminho) !== doRascunho.get(m.caminho));
    const conflitos = new Set(mudancas.filter((m) => antes.get(m.caminho) !== doSite.get(m.caminho)).map((m) => m.caminho));
    return { mudancas, conflitos, doSite, doRascunho };
  }

  /** Um commit por cima de `pai` em que estes ficheiros ficam como em `origem` (e desaparecem, se lá não existirem). */
  async function commitCom(pai: string, atuais: Map<string, string>, origem: Map<string, string>, caminhos: readonly string[], mensagem: string): Promise<string> {
    const tree = caminhos
      .filter((c) => atuais.get(c) !== origem.get(c))
      .map((c) => ({ path: c, mode: '100644', type: 'blob', sha: origem.get(c)?.split(' ')[1] ?? null }));
    const commitPai = await json<{ tree: { sha: string } }>(`${repo}/git/commits/${pai}`);
    const arvore = await json<{ sha: string }>(`${repo}/git/trees`, { method: 'POST', body: { base_tree: commitPai.tree.sha, tree } });
    return (await json<{ sha: string }>(`${repo}/git/commits`, { method: 'POST', body: { message: mensagem, tree: arvore.sha, parents: [pai] } })).sha;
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
      const entradas = await arvoreDe(verificadas(alteracoes));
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
      const [rascunho, publicado] = await Promise.all([garantirRascunho(), shaPublicado()]);
      const resultado = (mudancas: Mudanca[], versao = rascunho) => ({
        modo: 'github' as const,
        pendentes: mudancas.map((m) => m.caminho),
        mudancas,
        versoes: { publicado, rascunho: versao },
      });
      if (rascunho === publicado) return resultado([]);
      const c = await json<{ ahead_by: number; behind_by: number; files?: FicheiroComparado[] }>(`${repo}/compare/${publicado}...${rascunho}`);
      if (c.ahead_by === 0) {
        // Sem nada por publicar: acompanha o que foi publicado entretanto (ex.: alterações do programador).
        return resultado([], (await moverRascunho(publicado, false)) ? publicado : rascunho);
      }
      const lista = c.files ?? [];
      // A lista do /compare chega quando o rascunho já tem tudo o que está publicado e não foi cortada.
      const mudancas = c.behind_by === 0 && lista.length < 300 ? lista.flatMap(mudancaDe) : (await comparar(publicado, rascunho)).mudancas;
      return resultado(mudancas);
    },
    async publicar(autor, parte) {
      if (parte) {
        // Duas tentativas: se o site mudou entretanto, volta a confirmar sobre a versão nova.
        for (let tentativa = 0; tentativa < 2; tentativa++) {
          const publicado = await shaPublicado();
          const { mudancas, conflitos, doSite, doRascunho } = await comparar(publicado, parte.rascunho);
          const pedidos = new Set(parte.ficheiros);
          const caminhos = mudancas.map((m) => m.caminho).filter((c) => pedidos.has(c));
          if (caminhos.length === 0) return { tipo: 'nada' };
          const fora = caminhos.filter((c) => !dentroDasPastas(c, cfg.pastas));
          if (fora.length > 0) return { tipo: 'fora', ficheiros: fora };
          if (caminhos.some((c) => conflitos.has(c))) return { tipo: 'conflito' };
          const novo = await commitCom(publicado, doSite, doRascunho, caminhos, mensagemPublicar(parte.nome, autor, caminhos));
          if (!(await moverRamo(cfg.ramo, novo))) continue;
          await atualizarDepois(novo);
          return { tipo: 'publicado' };
        }
        throw new ErroArmazem('O site está a ser alterado ao mesmo tempo. Tente outra vez.');
      }
      const [rascunho, atual] = await Promise.all([garantirRascunho(), shaPublicado()]);
      if (rascunho === atual) return { tipo: 'nada' };
      const { mudancas } = await comparar(atual, rascunho);
      // Um rascunho com commits mas igual ao site (ex.: tudo publicado item a item) não precisa de outra build.
      if (mudancas.length === 0) return { tipo: 'nada' };
      const caminhos = mudancas.map((m) => m.caminho);
      const fora = caminhos.filter((c) => !dentroDasPastas(c, cfg.pastas));
      if (fora.length > 0) return { tipo: 'fora', ficheiros: fora };
      const resposta = await gh(`${repo}/merges`, {
        method: 'POST',
        // Junta o commit verificado, e não o ramo: alguém pode gravar entretanto.
        body: { base: cfg.ramo, head: rascunho, commit_message: mensagemPublicar(null, autor, caminhos) },
      });
      if (resposta.status === 204) return { tipo: 'nada' };
      if (resposta.status === 409) return { tipo: 'conflito' };
      if (!resposta.ok) throw new ErroArmazem(`GitHub respondeu ${resposta.status} ao publicar`);
      const publicado = ((await resposta.json()) as { sha: string }).sha;
      if (!(await moverRascunho(publicado, false))) await atualizarDepois(publicado);
      return { tipo: 'publicado' };
    },
    async descartar(parte) {
      if (!parte) {
        const publicado = await shaPublicado();
        await garantirRascunho();
        if (!(await moverRascunho(publicado, true))) throw new ErroArmazem('Não foi possível descartar o rascunho');
        return;
      }
      for (let tentativa = 0; tentativa < 2; tentativa++) {
        const [rascunho, publicado] = await Promise.all([garantirRascunho(), shaPublicado()]);
        const { mudancas, doSite, doRascunho } = await comparar(publicado, rascunho);
        const pedidos = new Set(parte.ficheiros);
        const caminhos = mudancas.map((m) => m.caminho).filter((c) => pedidos.has(c));
        if (caminhos.length === 0) return;
        const novo = await commitCom(rascunho, doRascunho, doSite, caminhos, `Descartar: ${parte.nome}\n\nPainel: ${parte.autor}`);
        if (await moverRascunho(novo, false)) return;
      }
      throw new ErroArmazem('Outra pessoa está a gravar ao mesmo tempo. Tente outra vez.');
    },
    async historico() {
      const ramo = encodeURIComponent(await shaPublicado());
      return lerPublicacoes((pagina) => json<CommitGithub[]>(`${repo}/commits?sha=${ramo}&per_page=100&page=${pagina}`));
    },
    async mudancasEntre(antes, depois) {
      const [a, b] = await Promise.all([ficheirosDoCommit(antes), ficheirosDoCommit(depois)]);
      return diferencas(a, b);
    },
    async reverter(publicacao, autor) {
      for (let tentativa = 0; tentativa < 2; tentativa++) {
        const [rascunho, publicado] = await Promise.all([garantirRascunho(), shaPublicado()]);
        const [antes, depois, { mudancas, doSite }] = await Promise.all([
          ficheirosDoCommit(publicacao.anterior),
          ficheirosDoCommit(publicacao.id),
          comparar(publicado, rascunho),
        ]);
        const caminhos = diferencas(antes, depois)
          .map((m) => m.caminho)
          .filter((c) => dentroDasPastas(c, cfg.pastas) && doSite.get(c) !== antes.get(c));
        if (caminhos.length === 0) return { tipo: 'nada' };
        if (caminhos.some((c) => doSite.get(c) !== depois.get(c))) return { tipo: 'conflito' };
        if (mudancas.some((m) => caminhos.includes(m.caminho))) return { tipo: 'pendente' };
        const novo = await commitCom(publicado, doSite, antes, caminhos, mensagemReverter(publicacao, autor, caminhos));
        if (!(await moverRamo(cfg.ramo, novo))) continue;
        await atualizarDepois(novo);
        return { tipo: 'revertido' };
      }
      throw new ErroArmazem('O site está a ser alterado ao mesmo tempo. Tente outra vez.');
    },
  };

  /** O site já mudou: se o rascunho não acompanhar agora, não se diz que a publicação falhou. */
  async function atualizarDepois(publicado: string) {
    try {
      await juntarAoRascunho(publicado);
    } catch (e) {
      console.error('[painel] atualizar o rascunho', e);
    }
  }
}

/** Ficheiros diferentes entre duas árvores, por ordem alfabética. */
function diferencas(antes: Map<string, string>, depois: Map<string, string>): Mudanca[] {
  return [...new Set([...antes.keys(), ...depois.keys()])]
    .filter((c) => antes.get(c) !== depois.get(c))
    .sort()
    .map((caminho) => ({ caminho, tipo: !antes.has(caminho) ? 'novo' : !depois.has(caminho) ? 'apagado' : 'alterado' }));
}

interface FicheiroComparado {
  filename: string;
  status: string;
  previous_filename?: string;
}

function mudancaDe(f: FicheiroComparado): Mudanca[] {
  // O GitHub chama "renamed" a um ficheiro apagado e outro parecido criado.
  if (f.status === 'renamed' && f.previous_filename) return [{ caminho: f.previous_filename, tipo: 'apagado' }, { caminho: f.filename, tipo: 'novo' }];
  return [{ caminho: f.filename, tipo: f.status === 'added' || f.status === 'copied' ? 'novo' : f.status === 'removed' ? 'apagado' : 'alterado' }];
}

interface Arvore {
  entries?: { name: string; type: string; object: unknown }[];
}
