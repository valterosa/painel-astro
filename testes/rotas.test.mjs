/* npm test: as rotas do painel, com o middleware à frente e um GitHub simulado atrás. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { config, enderecoDe, pedir, preparar, registos, ROTAS } from './ajuda/painel.mjs';

const PAGINA = '_nome: "Início"\n_caminho: "/"\n_fixa: true\nseo_titulo: "Início"\nblocos:\n  - tipo: "texto"\n    id: "topo"\n    titulo: "Olá"\n';
const FICHEIRO = 'src/content/paginas/inicio.yaml';
const FICHEIROS = { [FICHEIRO]: PAGINA, 'src/content/equipa/ana.yaml': 'seo_titulo: "Ana"\n', 'src/assets/a.jpg': 'fotografia', 'src/assets/nota.txt': 'x', 'package.json': '{}', 'src/pages/a.jpg': 'x' };
const RASCUNHO = 'painel-rascunho';

/* ---------- registo ---------- */

test('as rotas do painel correm no Worker, com o middleware antes de tudo', () => {
  const { rotas, middleware } = registos();
  assert.equal(middleware.length, 1);
  assert.equal(middleware[0].order, 'pre');
  assert.match(middleware[0].entrypoint, /src\/middleware\.ts$/);
  // Uma página pré-gerada não passa pelo login: do painel, nenhuma o pode ser.
  for (const r of rotas) assert.equal(r.prerender, !r.pattern.startsWith('/painel'), r.pattern);
  assert.deepEqual(rotas.filter((r) => !r.pattern.startsWith('/painel')).map((r) => r.pattern), ['/[...caminho]']);
});

test('as secções desligadas não têm rotas', () => {
  const padroes = registos({ ...config, textos: false, paginas: false, mensagens: false }).rotas.map((r) => r.pattern);
  for (const p of padroes) assert.doesNotMatch(p, /textos|paginas|mensagens|previsualizar|caminho/);
  assert.ok(padroes.includes('/painel/publicar'));
});

test('nenhuma rota corre sem login, nem a pedido de outro site', async (t) => {
  const { github } = preparar(t, { ficheiros: FICHEIROS });
  assert.ok(ROTAS.length >= 15);
  for (const { pattern } of ROTAS) {
    const caminho = enderecoDe(pattern);
    for (const metodo of ['GET', 'POST']) {
      const r = await pedir(caminho, { metodo, token: null });
      assert.equal(r.resposta.status, 401, `${metodo} ${caminho}`);
      assert.equal(r.correu, false);
    }
    const r = await pedir(caminho, { metodo: 'POST', origem: 'https://outro.exemplo' });
    assert.equal(r.resposta.status, 403, caminho);
    assert.equal(r.correu, false);
  }
  assert.deepEqual([...github.ramos.keys()], ['main']);
});

/* ---------- início e língua ---------- */

test('/painel abre a secção inicial e mantém o aviso', async (t) => {
  preparar(t);
  const r = await pedir('/painel?aviso=publicado');
  assert.equal(r.resposta.status, 302);
  assert.equal(r.para, '/painel/textos?aviso=publicado');
});

test('língua: só as do painel, e volta sempre ao painel', async (t) => {
  preparar(t);
  const mudar = (form) => pedir('/painel/lingua', { metodo: 'POST', form });
  const r = await mudar({ lingua: 'en', voltar: '/painel/textos?f=a' });
  assert.equal(r.para, '/painel/textos?f=a');
  assert.equal(r.cookies[0].valor, 'en');
  assert.deepEqual([r.cookies[0].opcoes.httpOnly, r.cookies[0].opcoes.secure, r.cookies[0].opcoes.path], [true, true, '/painel']);
  assert.deepEqual((await mudar({ lingua: 'xx' })).cookies, []);
  for (const voltar of EXTERNOS) assert.equal((await mudar({ lingua: 'pt', voltar })).para, '/painel', voltar);
});

const EXTERNOS = ['https://outro.exemplo', '//outro.exemplo', '/\\outro.exemplo', '/painel@outro.exemplo', '/painel.outro.exemplo', '/outra', 'javascript:alert(1)', '/painel/../fora', ''];

/* ---------- publicar e descartar ---------- */

test('guardar, publicar e descartar, do pedido ao repositório', async (t) => {
  const { github } = preparar(t, { ficheiros: FICHEIROS });
  const guardar = (valor) => pedir('/painel/api/textos', { metodo: 'POST', json: { alteracoes: [{ ficheiro: FICHEIRO, campo: 'blocos.topo.titulo', valor }], descricao: 'Início' } });
  const acao = (nome, voltar = '/painel/textos') => pedir(`/painel/${nome}`, { metodo: 'POST', form: { voltar } });

  assert.deepEqual(await (await guardar('Bom dia')).resposta.json(), { ok: true, ficheiros: 1 });
  assert.equal(github.ler(RASCUNHO, FICHEIRO), PAGINA.replace('Olá', 'Bom dia'));
  assert.equal(github.ler('main', FICHEIRO), PAGINA);
  assert.match(github.mensagem(RASCUNHO), /Textos: Início[\s\S]*ana@exemplo\.pt/);

  const publicado = await acao('publicar');
  assert.equal(publicado.resposta.status, 303);
  assert.equal(publicado.para, '/painel/textos?aviso=publicado');
  assert.match(github.ler('main', FICHEIRO), /Bom dia/);
  assert.equal((await acao('publicar')).para, '/painel/textos?aviso=nada');

  await guardar('Boa noite');
  assert.equal((await acao('descartar')).para, '/painel/textos?aviso=descartado');
  assert.match(github.ler(RASCUNHO, FICHEIRO), /Bom dia/);
});

test('publicar recusa um rascunho com alterações fora das pastas', async (t) => {
  const { github } = preparar(t, { ficheiros: FICHEIROS });
  github.ramos.set(RASCUNHO, github.ramos.get('main'));
  github.commitar(RASCUNHO, { 'package.json': '{"scripts":{}}' });
  assert.equal((await pedir('/painel/publicar', { metodo: 'POST', form: {} })).para, '/painel?aviso=fora');
  assert.equal(github.ler('main', 'package.json'), '{}');
});

test('publicar e descartar só voltam a endereços do painel', async (t) => {
  preparar(t, { ficheiros: FICHEIROS });
  for (const voltar of EXTERNOS) {
    for (const acao of ['publicar', 'descartar']) {
      assert.match((await pedir(`/painel/${acao}`, { metodo: 'POST', form: { voltar } })).para, /^\/painel\?aviso=/, voltar);
    }
  }
});

test('descartar numa entrada volta à lista da secção', async (t) => {
  preparar(t, { ficheiros: FICHEIROS });
  const para = async (voltar) => (await pedir('/painel/descartar', { metodo: 'POST', form: { voltar } })).para;
  assert.equal(await para('/painel/equipa/ana'), '/painel/equipa?aviso=descartado');
  assert.equal(await para('/painel/c/perguntas/pt~01'), '/painel/c/perguntas?aviso=descartado');
  assert.equal(await para('/painel/c/perguntas'), '/painel/c/perguntas?aviso=descartado');
});

test('se o GitHub falhar, publicar e descartar dão um aviso de erro', async (t) => {
  preparar(t, { env: { PAINEL_GITHUB_TOKEN: undefined } });
  for (const acao of ['publicar', 'descartar']) assert.equal((await pedir(`/painel/${acao}`, { metodo: 'POST', form: {} })).para, '/painel?aviso=erro');
});

/* ---------- imagens do rascunho ---------- */

test('/painel/ficheiro só mostra imagens das pastas de conteúdo', async (t) => {
  preparar(t, { ficheiros: FICHEIROS });
  const ver = (caminho) => pedir(`/painel/ficheiro?caminho=${encodeURIComponent(caminho)}`);
  const boa = await ver('src/assets/a.jpg');
  assert.equal(boa.resposta.status, 200);
  assert.equal(boa.resposta.headers.get('content-type'), 'image/jpeg');
  assert.equal(boa.resposta.headers.get('cache-control'), 'private, max-age=60');
  assert.equal(await boa.resposta.text(), 'fotografia');
  for (const c of ['', 'src/assets/falta.jpg', 'src/assets/nota.txt', 'package.json', 'src/pages/a.jpg', 'src/assets/../pages/a.jpg', 'src\\assets\\..\\pages\\a.jpg', '/src/assets/a.jpg', 'src/assets', FICHEIRO]) {
    assert.equal((await ver(c)).resposta.status, 404, c);
  }
});

/* ---------- API dos textos ---------- */

test('textos: ler só devolve ficheiros editáveis', async (t) => {
  preparar(t, { ficheiros: FICHEIROS });
  const r = await pedir(`/painel/api/textos?f=${FICHEIRO}&f=package.json&f=src/content/paginas/../../../package.json`);
  const dados = await r.resposta.json();
  assert.deepEqual(Object.keys(dados.ficheiros), [FICHEIRO]);
  assert.equal(dados.ficheiros[FICHEIRO]['blocos.topo.titulo'], 'Olá');
});

test('textos: recusa outros ficheiros, campos que não existem e pedidos malformados', async (t) => {
  const { github } = preparar(t, { ficheiros: FICHEIROS });
  const boa = { ficheiro: FICHEIRO, campo: 'seo_titulo', valor: 'x' };
  const alterar = async (alteracao) => (await pedir('/painel/api/textos', { metodo: 'POST', json: { alteracoes: [boa, alteracao] } })).resposta.status;
  for (const ma of [
    { ...boa, ficheiro: 'package.json' },
    { ...boa, ficheiro: 'src/content/paginas/../../../package.json' },
    { ...boa, ficheiro: 'src/content/equipa/ana.yaml' },
    { ...boa, ficheiro: 'src/content/paginas/falta.yaml' },
    { ...boa, campo: 'inventado' },
    { ...boa, campo: '__proto__' },
    { ...boa, campo: 'blocos.topo.tipo' },
    { ...boa, campo: 'blocos.outro.titulo' },
    { ...boa, valor: '' },
    { ...boa, valor: 'x'.repeat(5000) },
    { ...boa, valor: 3 },
    null,
  ]) assert.equal(await alterar(ma), 400, JSON.stringify(ma)?.slice(0, 100));
  assert.equal((await pedir('/painel/api/textos', { metodo: 'POST', json: '{' })).resposta.status, 400);
  assert.equal(github.ler(RASCUNHO, FICHEIRO) ?? PAGINA, PAGINA);
});

/* ---------- API das páginas ---------- */

test('páginas: guarda a página e recusa o que não é válido', async (t) => {
  const { github } = preparar(t, { ficheiros: FICHEIROS });
  const pagina = { _nome: 'Início', _caminho: '/', seo_titulo: 'Início', blocos: [{ tipo: 'texto', id: 'topo', titulo: 'Novo' }] };
  const guardar = async (id, p) => {
    const { resposta } = await pedir('/painel/api/paginas', { metodo: 'POST', json: { id, pagina: p } });
    return { estado: resposta.status, dados: await resposta.json() };
  };
  const bloco = (b) => ({ ...pagina, blocos: [{ ...pagina.blocos[0], ...b }] });

  for (const id of ['falta', '../inicio', 'inicio.yaml', '', null]) assert.equal((await guardar(id, pagina)).estado, 404, String(id));
  for (const ma of [
    null,
    { ...pagina, _nome: '' },
    bloco({ tipo: 'inventado' }),
    bloco({ id: '../x' }),
    bloco({ ligacao: 'javascript:alert(1)' }),
    bloco({ foto: '../../../package.json' }),
    bloco({ foto: { base64: Buffer.from('<svg onload=alert(1)>').toString('base64') } }),
  ]) assert.equal((await guardar('inicio', ma)).estado, 400, JSON.stringify(ma));
  assert.equal((await pedir('/painel/api/paginas', { metodo: 'POST', json: '{' })).resposta.status, 400);
  assert.equal(github.ler(RASCUNHO, FICHEIRO) ?? PAGINA, PAGINA);

  assert.deepEqual(await guardar('inicio', pagina), { estado: 200, dados: { ok: true, alterado: true } });
  assert.equal(github.ler(RASCUNHO, FICHEIRO), PAGINA.replace('Olá', 'Novo'));
  assert.deepEqual((await guardar('inicio', pagina)).dados, { ok: true, alterado: false });
});

test('páginas: a inicial não muda de endereço, mesmo sem _fixa; as outras só se forem fixas', async (t) => {
  const sem = (p) => p.replace('_fixa: true\n', '');
  const sobre = PAGINA.replace('"/"', '"/sobre"');
  const ler = { inicio: sem(PAGINA), sobre, livre: sem(PAGINA).replace('"/"', '"/livre"') };
  const { github } = preparar(t, { ficheiros: { ...FICHEIROS, ...Object.fromEntries(Object.entries(ler).map(([id, texto]) => [`src/content/paginas/${id}.yaml`, texto])) } });
  for (const id of Object.keys(ler)) {
    const pagina = { _nome: 'Mudada', _caminho: `/novo-${id}`, seo_titulo: 'X', blocos: [{ tipo: 'texto', id: 'topo', titulo: 'Olá' }] };
    assert.equal((await pedir('/painel/api/paginas', { metodo: 'POST', json: { id, pagina } })).resposta.status, 200, id);
  }
  const endereco = (id) => github.ler(RASCUNHO, `src/content/paginas/${id}.yaml`).match(/_caminho: "(.*)"/)[1];
  assert.deepEqual(['inicio', 'sobre', 'livre'].map(endereco), ['/', '/sobre', '/novo-livre']);
});
