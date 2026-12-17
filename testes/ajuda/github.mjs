/* Um repositório em memória que responde aos pedidos que o painel faz à API do GitHub. */
import { createHash } from 'node:crypto';

const sha1 = (dados) => createHash('sha1').update(dados).digest('hex');

export function githubSimulado(inicial) {
  const commits = new Map(); // sha → { pais, ficheiros: Map(caminho → Buffer), mensagem }
  const arvores = new Map(); // sha → Map(caminho → Buffer)
  const blobs = new Map();
  const ramos = new Map();
  let contador = 0;

  const commit = (ficheiros, pais, mensagem) => {
    const sha = sha1(`commit ${++contador}`);
    commits.set(sha, { ficheiros, pais, mensagem, data: new Date(Date.UTC(2026, 11, 17) + contador * 60_000).toISOString() });
    arvores.set(`arvore-${sha}`, ficheiros);
    return sha;
  };
  const antepassados = (sha) => {
    const vistos = new Set();
    const fila = [sha];
    while (fila.length) {
      const s = fila.shift();
      if (vistos.has(s)) continue;
      vistos.add(s);
      fila.push(...commits.get(s).pais);
    }
    return vistos;
  };
  const resolver = (nome) => ramos.get(nome) ?? nome;
  const igual = (a, b) => a === b || (!!a && !!b && a.equals(b));
  const mudados = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((f) => !igual(a.get(f), b.get(f)));

  ramos.set('main', commit(new Map(Object.entries(inicial).map(([c, t]) => [c, Buffer.from(t)])), [], 'início'));

  function comparar(base, cabeca) {
    const deBase = antepassados(base);
    const daCabeca = antepassados(cabeca);
    const comum = [...daCabeca].find((s) => deBase.has(s));
    return {
      comum,
      ahead_by: [...daCabeca].filter((s) => !deBase.has(s)).length,
      behind_by: [...deBase].filter((s) => !daCabeca.has(s)).length,
      files: mudados(commits.get(comum).ficheiros, commits.get(cabeca).ficheiros).map((filename) => ({
        filename,
        status: !commits.get(comum).ficheiros.has(filename) ? 'added' : !commits.get(cabeca).ficheiros.has(filename) ? 'removed' : 'modified',
      })),
    };
  }

  const json = (dados, status = 200) => Response.json(dados, { status });

  function responder(url, pedido = {}) {
    const { pathname, searchParams } = new URL(url);
    const metodo = pedido.method ?? 'GET';
    const corpo = pedido.body ? JSON.parse(pedido.body) : undefined;
    if (pathname === '/graphql') {
      const [sha, pasta] = corpo.variables.expr.split(/:(.*)/s);
      const nivel = (prefixo) => {
        const nomes = [...new Set([...commits.get(sha).ficheiros.keys()].filter((c) => c.startsWith(`${prefixo}/`)).map((c) => c.slice(prefixo.length + 1).split('/')[0]))];
        return {
          entries: nomes.map((name) => {
            const ficheiro = commits.get(sha).ficheiros.get(`${prefixo}/${name}`);
            return ficheiro ? { name, type: 'blob', object: { text: ficheiro.toString('utf8'), isBinary: false } } : { name, type: 'tree', object: nivel(`${prefixo}/${name}`) };
          }),
        };
      };
      return json({ data: { repository: { object: nivel(pasta) } } });
    }
    const rota = pathname.replace('/repos/conta/site', '');
    let m;
    if ((m = /^\/git\/ref\/heads\/(.+)$/.exec(rota))) {
      const sha = ramos.get(decodeURIComponent(m[1]));
      return sha ? json({ object: { sha } }) : json({}, 404);
    }
    if (rota === '/git/refs' && metodo === 'POST') {
      const nome = corpo.ref.replace('refs/heads/', '');
      if (ramos.has(nome)) return json({}, 422);
      ramos.set(nome, corpo.sha);
      return json({}, 201);
    }
    if ((m = /^\/git\/refs\/heads\/(.+)$/.exec(rota)) && metodo === 'PATCH') {
      if (!corpo.force && !antepassados(corpo.sha).has(ramos.get(m[1]))) return json({}, 422);
      ramos.set(m[1], corpo.sha);
      return json({});
    }
    if (rota === '/git/commits' && metodo === 'POST') {
      return json({ sha: commit(arvores.get(corpo.tree), corpo.parents, corpo.message) }, 201);
    }
    if ((m = /^\/git\/commits\/(.+)$/.exec(rota))) return json({ tree: { sha: `arvore-${m[1]}` } });
    if (rota === '/git/blobs') {
      const dados = Buffer.from(corpo.content, corpo.encoding);
      blobs.set(sha1(dados), dados);
      return json({ sha: sha1(dados) }, 201);
    }
    if (rota === '/git/trees' && metodo === 'POST') {
      const nova = new Map(arvores.get(corpo.base_tree));
      for (const e of corpo.tree) {
        // Como o GitHub: apagar um ficheiro que não existe é um erro.
        if (e.sha === null && !nova.has(e.path)) return json({}, 422);
        if (e.sha && !blobs.has(e.sha)) return json({}, 422);
        if (e.sha === null) nova.delete(e.path);
        else nova.set(e.path, e.sha ? blobs.get(e.sha) : Buffer.from(e.content));
      }
      const sha = `arvore-nova-${++contador}`;
      arvores.set(sha, nova);
      return json({ sha }, 201);
    }
    if ((m = /^\/git\/trees\/(.+)$/.exec(rota))) {
      for (const d of commits.get(m[1]).ficheiros.values()) blobs.set(sha1(d), d);
      return json({ truncated: false, tree: [...commits.get(m[1]).ficheiros].map(([path, d]) => ({ path, mode: '100644', type: 'blob', sha: sha1(d) })) });
    }
    if (rota === '/commits') {
      const [n, p] = [Number(searchParams.get('per_page')), Number(searchParams.get('page'))];
      const todos = [...antepassados(searchParams.get('sha'))].sort((a, b) => commits.get(b).data.localeCompare(commits.get(a).data));
      return json(todos.slice((p - 1) * n, p * n).map((sha) => ({ sha, parents: commits.get(sha).pais.map((s) => ({ sha: s })), commit: { message: commits.get(sha).mensagem, committer: { date: commits.get(sha).data } } })));
    }
    if ((m = /^\/compare\/(.+)\.\.\.(.+)$/.exec(rota))) {
      const { comum, ...resto } = comparar(resolver(m[1]), resolver(m[2]));
      return json({ ...resto, merge_base_commit: { sha: comum } });
    }
    if (rota === '/merges') {
      const base = ramos.get(corpo.base);
      const { comum, ahead_by } = comparar(base, corpo.head);
      if (ahead_by === 0) return new Response(null, { status: 204 });
      const [antes, nosso, deles] = [comum, base, corpo.head].map((s) => commits.get(s).ficheiros);
      const junto = new Map(nosso);
      for (const f of mudados(antes, deles)) {
        if (!igual(antes.get(f), nosso.get(f)) && !igual(nosso.get(f), deles.get(f))) return json({}, 409);
        if (deles.has(f)) junto.set(f, deles.get(f));
        else junto.delete(f);
      }
      const sha = commit(junto, [base, corpo.head], corpo.commit_message);
      ramos.set(corpo.base, sha);
      return json({ sha }, 201);
    }
    if ((m = /^\/contents\/(.+)$/.exec(rota))) {
      const dados = commits.get(searchParams.get('ref')).ficheiros.get(decodeURIComponent(m[1]));
      return dados ? new Response(dados) : json({}, 404);
    }
    throw new Error(`Pedido ao GitHub que a simulação não conhece: ${metodo} ${pathname}`);
  }

  return {
    ramos,
    responder,
    ler: (ramo, caminho) => commits.get(ramos.get(ramo))?.ficheiros.get(caminho)?.toString('utf8') ?? null,
    mensagem: (ramo) => commits.get(ramos.get(ramo)).mensagem,
    /** Um commit feito fora do painel (no GitHub ou por um programador). */
    commitar(ramo, alteracoes) {
      const ficheiros = new Map(commits.get(ramos.get(ramo)).ficheiros);
      for (const [c, t] of Object.entries(alteracoes)) t === null ? ficheiros.delete(c) : ficheiros.set(c, Buffer.from(t));
      ramos.set(ramo, commit(ficheiros, [ramos.get(ramo)], 'à mão'));
    },
  };
}
