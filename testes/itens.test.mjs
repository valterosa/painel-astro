/* npm test: publicar, descartar e reverter por item, os papéis e o histórico, com um GitHub simulado. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { assinar } from './ajuda/access.mjs';
import { CHAVE, EQUIPA, pedir, preparar } from './ajuda/painel.mjs';

const { obterArmazem } = await import('../src/nucleo/armazem/index.ts');
const { itensPorPublicar } = await import('../src/nucleo/itens.ts');
const { colecoes, lerFormulario, paraPapel } = await import('../src/nucleo/colecoes.ts');
const { mensagemPublicar } = await import('../src/nucleo/armazem/publicacoes.ts');

const RASCUNHO = 'painel-rascunho';
const pagina = (nome, caminho, foto = '') => `_nome: "${nome}"\n_caminho: "${caminho}"\nseo_titulo: "${nome}"\nblocos:\n  - tipo: "texto"\n    id: "topo"\n    titulo: "${nome}"\n${foto && `    foto: "../../assets/paginas/${foto}"\n`}`;
const INICIO = 'src/content/paginas/inicio.yaml';
const SOBRE = 'src/content/paginas/sobre.yaml';
const ANA = 'src/content/equipa/ana.yaml';
const RUI = 'src/content/equipa/rui.yaml';
const CASA = 'src/content/casas/t1.md';
const FOTO = 'src/content/fotografias/t1/01.yaml';
const IMAGEM = 'src/assets/casas/t1/01.jpg';
const ARTIGO = 'src/content/artigos/um.yaml';
const BASE = {
  [INICIO]: pagina('Início', '/'),
  [SOBRE]: pagina('Sobre', '/sobre', 'sobre-topo-foto-a1.jpg'),
  'src/assets/paginas/sobre-topo-foto-a1.jpg': 'a1',
  [ANA]: 'nome: Ana\nnif: "1"\n',
  [CASA]: '---\ntitulo: Casa T1\nresponsavel: ana\n---\n\nTexto\n',
  [FOTO]: 'casa: t1\nimagem: ../../../assets/casas/t1/01.jpg\n',
  [IMAGEM]: 'i1',
  'package.json': '{}',
};

const token = (email) => assinar(CHAVE, EQUIPA, { email });
function site(t, env) {
  const { github } = preparar(t, { ficheiros: BASE, env });
  const armazem = obterArmazem(new URL('https://site.exemplo/painel'));
  const gravar = (alteracoes) =>
    armazem.gravar(Object.entries(alteracoes).map(([caminho, v]) => (v === null ? { caminho, apagar: true } : /\.jpg$/.test(caminho) ? { caminho, base64: Buffer.from(v).toString('base64') } : { caminho, texto: v })), 'Editar', 'ana@exemplo.pt');
  const acao = async (nome, form, email) => (await pedir(`/painel/${nome}`, { metodo: 'POST', form: { voltar: '/painel/alteracoes', ...form }, ...(email ? { token: await token(email) } : {}) })).para.replace(/^.*aviso=/, '');
  const itens = async () => itensPorPublicar(armazem, await armazem.estado());
  return { github, armazem, gravar, acao, itens, pendentes: async () => [...(await armazem.estado()).pendentes].sort() };
}

/* ---------- itens ---------- */

test('o rascunho agrupa-se por item, com as imagens e os ficheiros relacionados', async (t) => {
  const s = site(t);
  assert.deepEqual(await s.itens(), []);
  await s.gravar({
    [SOBRE]: pagina('Sobre nós', '/sobre', 'sobre-topo-foto-b2.jpg'),
    'src/assets/paginas/sobre-topo-foto-b2.jpg': 'b2',
    'src/assets/paginas/sobre-topo-foto-b1.jpg': 'b1', // trocada antes de publicar: já ninguém a usa
    [RUI]: 'nome: Rui\nnif: "2"\n',
    'src/content/fotografias/t1/02.yaml': 'casa: t1\nimagem: ../../../assets/casas/t1/02.jpg\n',
    'src/assets/casas/t1/02.jpg': 'i2',
    [ANA]: null,
  });
  const resumo = (await s.itens()).map((i) => [i.seccao, i.nome, i.tipo, i.url, i.ficheiros.length]);
  assert.deepEqual(resumo, [
    ['Casas', 'Casa T1', 'alterado', '/painel/casas/t1', 2],
    ['Equipa', 'Ana', 'apagado', null, 1],
    ['Equipa', 'Rui', 'novo', '/painel/equipa/rui', 1],
    ['Páginas', 'Sobre nós', 'alterado', '/painel/paginas/sobre', 3],
  ]);
});

test('uma casa pronta publica-se e o artigo a meio continua em rascunho', async (t) => {
  const s = site(t);
  await s.gravar({ [ARTIGO]: 'titulo: A meio\n' });
  await s.gravar({ [CASA]: BASE[CASA].replace('Casa T1', 'Casa nova'), [IMAGEM]: 'i2', 'src/content/fotografias/t1/02.yaml': 'casa: t1\nimagem: ../../../assets/casas/t1/02.jpg\n', 'src/assets/casas/t1/02.jpg': 'x' });
  // Entretanto, o programador mexeu noutra coisa.
  s.github.commitar('main', { 'package.json': '{"a":1}' });

  assert.equal(await s.acao('publicar', { item: CASA }), 'item-publicado');
  assert.match(s.github.ler('main', CASA), /Casa nova/);
  assert.equal(s.github.ler('main', IMAGEM), 'i2');
  assert.equal(s.github.ler('main', 'src/assets/casas/t1/02.jpg'), 'x');
  assert.equal(s.github.ler('main', ARTIGO), null);
  assert.equal(s.github.ler('main', 'package.json'), '{"a":1}');
  assert.match(s.github.mensagem('main'), /^Publicar: Casa nova \(ana@exemplo\.pt\)\n/);
  // O rascunho fica só com o artigo, e já tem o que se publicou e o que o programador mudou.
  assert.equal(s.github.ler(RASCUNHO, ARTIGO), 'titulo: A meio\n');
  assert.equal(s.github.ler(RASCUNHO, 'package.json'), '{"a":1}');
  assert.deepEqual(await s.pendentes(), [ARTIGO]);

  assert.equal(await s.acao('publicar', { item: CASA }), 'nada');
  assert.equal(await s.acao('publicar', { item: ARTIGO }), 'item-publicado');
  assert.deepEqual(await s.pendentes(), []);
  const antes = s.github.ramos.get('main');
  assert.equal(await s.acao('publicar', {}), 'nada');
  assert.equal(s.github.ramos.get('main'), antes);
});

test('apagar um item também se publica sozinho', async (t) => {
  const s = site(t);
  await s.gravar({ [CASA]: null, [FOTO]: null, [IMAGEM]: null, [INICIO]: pagina('Novo', '/') });
  assert.equal(await s.acao('publicar', { item: CASA }), 'item-publicado');
  for (const f of [CASA, FOTO, IMAGEM]) assert.equal(s.github.ler('main', f), null, f);
  assert.deepEqual(await s.pendentes(), [INICIO]);
});

test('o mesmo ficheiro mudado no site e no rascunho: avisa e não publica', async (t) => {
  const s = site(t);
  await s.gravar({ [ANA]: 'nome: Ana Silva\nnif: "1"\n', [INICIO]: pagina('Outro', '/') });
  s.github.commitar('main', { [ANA]: 'nome: Do programador\nnif: "1"\n' });
  assert.equal(await s.acao('publicar', { item: ANA }), 'item-conflito');
  assert.match(s.github.ler('main', ANA), /Do programador/);
  // Os outros itens não ficam presos por causa dele, e o publicado deixa de contar.
  assert.equal(await s.acao('publicar', { item: INICIO }), 'item-publicado');
  assert.deepEqual(await s.pendentes(), [ANA]);
  // Descartar traz a versão do programador.
  assert.equal(await s.acao('descartar', { item: ANA }), 'item-descartado');
  assert.match(s.github.ler(RASCUNHO, ANA), /Do programador/);
  assert.deepEqual(await s.pendentes(), []);
});

test('só se publica o que é um item por publicar', async (t) => {
  const s = site(t);
  await s.gravar({ [INICIO]: pagina('Outro', '/') });
  const antes = s.github.ramos.get('main');
  for (const item of ['', 'package.json', ANA, '../x', 'src/content/paginas/falta.yaml']) assert.equal(await s.acao('publicar', { item }), 'nada', item);
  s.github.commitar(RASCUNHO, { 'package.json': '{"scripts":{}}' });
  assert.equal(await s.acao('publicar', { item: 'package.json' }), 'fora');
  assert.equal(s.github.ramos.get('main'), antes);
  // Um ficheiro fora das pastas impede publicar tudo, mas não um item que não o inclui.
  assert.equal(await s.acao('publicar', {}), 'fora');
  assert.equal(await s.acao('publicar', { item: INICIO }), 'item-publicado');
  assert.equal(s.github.ler('main', 'package.json'), '{}');
});

/* ---------- ligações partidas ---------- */

test('não publica um item que usa outro por publicar, nem apaga um que ainda é usado', async (t) => {
  const s = site(t);
  await s.gravar({ [RUI]: 'nome: Rui\nnif: "2"\n', [CASA]: BASE[CASA].replace('ana', 'rui'), [ARTIGO]: 'titulo: Um\n' });
  await s.gravar({ [ANA]: null });
  assert.equal(await s.acao('publicar', { item: CASA }), 'item-depende');
  assert.equal(await s.acao('publicar', { item: ANA }), 'item-depende');
  assert.equal(s.github.ler('main', ANA), BASE[ANA]);
  assert.equal(await s.acao('publicar', { item: RUI }), 'item-publicado');
  assert.equal(await s.acao('publicar', { item: CASA }), 'item-publicado');
  assert.equal(await s.acao('publicar', { item: ANA }), 'item-publicado');
  assert.deepEqual(await s.pendentes(), [ARTIGO]);
});

test('as referências do esquema de uma coleção também contam', async (t) => {
  const s = site(t);
  await s.gravar({ [RUI]: 'nome: Rui\nnif: "2"\n', [ARTIGO]: 'titulo: Um\nautor: rui\n' });
  assert.equal(await s.acao('publicar', { item: ARTIGO }), 'item-depende');
  assert.equal(await s.acao('descartar', { item: RUI }), 'descartar-depende');
  assert.equal(await s.acao('publicar', { item: RUI }), 'item-publicado');
  assert.equal(await s.acao('publicar', { item: ARTIGO }), 'item-publicado');
});

test('duas páginas não ficam com o mesmo endereço', async (t) => {
  const s = site(t);
  await s.gravar({ [SOBRE]: pagina('Sobre', '/quem-somos', 'sobre-topo-foto-a1.jpg'), [INICIO]: pagina('Início', '/sobre') });
  assert.equal(await s.acao('publicar', { item: INICIO }), 'item-depende');
  assert.equal(await s.acao('publicar', { item: SOBRE }), 'item-publicado');
  assert.equal(await s.acao('publicar', { item: INICIO }), 'item-publicado');
});

/* ---------- descartar ---------- */

test('descartar um item deixa os outros no rascunho', async (t) => {
  const s = site(t);
  await s.gravar({ [IMAGEM]: 'trocada', [RUI]: 'nome: Rui\nnif: "2"\n', [ANA]: null });
  assert.equal(await s.acao('descartar', { item: CASA }), 'item-descartado');
  assert.equal(s.github.ler(RASCUNHO, IMAGEM), 'i1');
  assert.deepEqual(await s.pendentes(), [ANA, RUI]);
  // Estava na página de uma entrada que deixou de existir: volta à lista.
  const r = await pedir('/painel/descartar', { metodo: 'POST', form: { item: RUI, voltar: '/painel/equipa/rui' } });
  assert.equal(r.para, '/painel/equipa?aviso=item-descartado');
  assert.equal(s.github.ler(RASCUNHO, RUI), null);
  // casa ainda aponta para ana, que está apagada no rascunho: repor não parte nada.
  assert.equal(await s.acao('descartar', { item: ANA }), 'item-descartado');
  assert.deepEqual(await s.pendentes(), []);
});

test('descartar não tira o que outro item do rascunho usa', async (t) => {
  const s = site(t);
  const foto = 'src/assets/paginas/sobre-topo-foto-b2.jpg';
  const copia = 'src/content/paginas/sobre-copia.yaml';
  await s.gravar({ [SOBRE]: pagina('Sobre', '/sobre', 'sobre-topo-foto-b2.jpg'), [foto]: 'b2', [copia]: pagina('Cópia', '/copia', 'sobre-topo-foto-b2.jpg'), [RUI]: 'nome: Rui\nnif: "2"\n', [CASA]: BASE[CASA].replace('ana', 'rui') });
  assert.equal(await s.acao('descartar', { item: SOBRE }), 'item-descartado');
  assert.equal(s.github.ler(RASCUNHO, foto), 'b2');
  assert.deepEqual((await s.itens()).find((i) => i.caminho === copia).ficheiros, [foto, copia]);
  assert.equal(await s.acao('descartar', { item: RUI }), 'descartar-depende');
  assert.equal(s.github.ler(RASCUNHO, RUI), 'nome: Rui\nnif: "2"\n');
});

/* ---------- histórico ---------- */

test('histórico: só as publicações do painel, e reverter desfaz uma', async (t) => {
  const s = site(t);
  await s.gravar({ [CASA]: BASE[CASA].replace('Casa T1', 'Errada'), [RUI]: 'nome: Rui\nnif: "2"\n' });
  await s.acao('publicar', { item: CASA });
  s.github.commitar('main', { 'package.json': '{"a":1}' });
  await s.acao('publicar', {});
  const lista = await s.armazem.historico();
  assert.deepEqual(lista.map((p) => [p.tipo, p.nome, p.autor, p.ficheiros, p.revertida]), [
    ['tudo', '', 'ana@exemplo.pt', [RUI], false],
    ['item', 'Errada', 'ana@exemplo.pt', [CASA], false],
  ]);

  await s.gravar({ [INICIO]: pagina('A meio', '/') });
  assert.equal(await s.acao('reverter', { id: lista[1].id }), 'revertido');
  assert.equal(s.github.ler('main', CASA), BASE[CASA]);
  assert.equal(s.github.ler(RASCUNHO, CASA), BASE[CASA]);
  assert.equal(s.github.ler('main', RUI), 'nome: Rui\nnif: "2"\n');
  assert.equal(s.github.ler('main', 'package.json'), '{"a":1}');
  assert.deepEqual(await s.pendentes(), [INICIO]);
  let depois = await s.armazem.historico();
  assert.deepEqual(depois.map((p) => [p.tipo, p.nome, p.revertida]), [['reversao', 'Errada', false], ['tudo', '', false], ['item', 'Errada', true]]);
  assert.equal(await s.acao('reverter', { id: lista[1].id }), 'reverter-nada');

  // Reverter a reversão volta a pôr o que estava, e a publicação original pode reverter-se outra vez.
  assert.equal(await s.acao('reverter', { id: depois[0].id }), 'revertido');
  assert.match(s.github.ler('main', CASA), /Errada/);
  depois = await s.armazem.historico();
  assert.deepEqual(depois.map((p) => p.revertida), [false, true, false, false]);
});

test('reverter recusa-se quando ia desfazer trabalho mais recente ou partir o site', async (t) => {
  const s = site(t);
  const publicar = async (alteracoes, item) => {
    await s.gravar(alteracoes);
    assert.equal(await s.acao('publicar', { item }), 'item-publicado');
    return s.github.ramos.get('main');
  };
  const rui = await publicar({ [RUI]: 'nome: Rui\nnif: "2"\n' }, RUI);
  const casa = await publicar({ [CASA]: BASE[CASA].replace('ana', 'rui') }, CASA);
  assert.equal(await s.acao('reverter', { id: rui }), 'reverter-depende');
  await s.gravar({ [CASA]: BASE[CASA].replace('Texto', 'A meio') });
  assert.equal(await s.acao('reverter', { id: casa }), 'reverter-pendente');
  assert.equal(await s.acao('publicar', { item: CASA }), 'item-publicado');
  assert.equal(await s.acao('reverter', { id: casa }), 'reverter-conflito');
  // Só o que está no histórico: nem commits do programador nem ids inventados.
  s.github.commitar('main', { 'package.json': '{"a":1}' });
  const antes = s.github.ramos.get('main');
  for (const id of [antes, '', 'main', '../x', 'f'.repeat(40)]) assert.equal(await s.acao('reverter', { id }), 'reverter-nada', id);
  assert.equal(s.github.ramos.get('main'), antes);
});

test('o nome de um item não escreve nada de especial no commit', () => {
  const m = mensagemPublicar('Casa [skip ci]\n\nReverte: x (y)', 'ana@exemplo.pt', ['src/content/a.md']);
  assert.equal(m, 'Publicar: Casa skip ci Reverte: x (y) (ana@exemplo.pt)\n\n- src/content/a.md');
});

/* ---------- papéis ---------- */

test('papéis: administrador, editor e quem não entra', async (t) => {
  const papel = async (env, email) => {
    preparar(t, { env });
    const r = await pedir('/painel/textos', { token: await token(email) });
    t.mock.restoreAll();
    return r.locals.painel?.papel ?? r.resposta.status;
  };
  assert.equal(await papel({}, 'ana@exemplo.pt'), 'administrador');
  assert.equal(await papel({ PAINEL_ADMINS: 'Valter@Exemplo.pt, outro@exemplo.pt' }, 'valter@exemplo.pt'), 'administrador');
  assert.equal(await papel({ PAINEL_ADMINS: 'valter@exemplo.pt' }, 'ana@exemplo.pt'), 'editor');
  assert.equal(await papel({ PAINEL_ADMINS: ' , ' }, 'ana@exemplo.pt'), 'editor');
  assert.equal(await papel({ PAINEL_ADMINS: 'valter@exemplo.pt', PAINEL_EMAILS: 'ana@exemplo.pt' }, 'valter@exemplo.pt'), 'administrador');
  assert.equal(await papel({ PAINEL_ADMINS: 'valter@exemplo.pt', PAINEL_EMAILS: 'ana@exemplo.pt' }, 'rui@exemplo.pt'), 401);
});

test('o editor publica o conteúdo, mas não reverte nem mexe no que é técnico', async (t) => {
  const s = site(t, { PAINEL_ADMINS: 'valter@exemplo.pt' });
  const tecnica = 'src/content/tecnica/a.yaml';
  await s.gravar({ [tecnica]: 'chave: x\n', [INICIO]: pagina('Outro', '/') });
  for (const acao of ['publicar', 'descartar']) assert.equal(await s.acao(acao, { item: tecnica }, 'ana@exemplo.pt'), 'papel');
  assert.equal(await s.acao('publicar', { item: INICIO }, 'ana@exemplo.pt'), 'item-publicado');
  const id = s.github.ramos.get('main');
  assert.equal(await s.acao('reverter', { id }, 'ana@exemplo.pt'), 'papel');
  assert.equal(s.github.ramos.get('main'), id);
  assert.equal(await s.acao('reverter', { id }, 'valter@exemplo.pt'), 'revertido');
  assert.equal(await s.acao('publicar', { item: tecnica }, 'valter@exemplo.pt'), 'item-publicado');
});

test('campos só do administrador: o editor não os vê, e o que enviar é ignorado', () => {
  const equipa = colecoes().find((c) => c.nome === 'equipa');
  const f = new FormData();
  for (const [k, v] of Object.entries({ nome: 'Ana', nif: '9', bio: 'x', bio_en: 'y' })) f.set(k, v);
  const ler = (c) => lerFormulario(c, f, 'pt', { atual: null, opcoesReferencias: {}, temCorpo: false }).valores;
  const chaves = (admin, nova) => Object.entries(ler(paraPapel(equipa, admin, nova))).filter(([, v]) => v !== undefined).map(([k]) => k).sort();
  assert.deepEqual(chaves(true, false), ['bio', 'bio_en', 'nif', 'nome']);
  assert.deepEqual(chaves(false, false), ['nome']);
  // Numa entrada nova, um campo obrigatório tem de se preencher.
  assert.deepEqual(chaves(false, true), ['nif', 'nome']);
});
