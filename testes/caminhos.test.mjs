/* npm test: o painel só lê e grava dentro das pastas de conteúdo, em astro dev e no GitHub. */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { githubSimulado } from './ajuda/github.mjs';
import './ajuda/painel.mjs';
import { dentroDasPastas, limparCaminho } from '../src/nucleo/armazem/caminhos.js';
import { ligarPonteLocal } from '../src/ponte-local.js';

const { armazemGithub } = await import('../src/nucleo/armazem/github.ts');
const { credencialToken } = await import('../src/nucleo/armazem/credenciais.ts');

const PASTAS = ['src/content/', 'src/assets/'];
const FORA = [
  '',
  '/',
  '/etc/passwd',
  '\\etc\\passwd',
  '../fora.md',
  'src/content/../../package.json',
  'src\\content\\..\\..\\package.json',
  'src/content/..',
  'src/content/a/../../pages/x.md',
  'package.json',
  'src/pages/index.astro',
  'src/contentores/x.md',
  'src/content',
  'src/content/',
  './src/content/.',
  'SRC/content/x.md',
  '.github/workflows/x.yml',
  `src/content/${'a'.repeat(300)}`,
  null,
  undefined,
  42,
  ['src/content/a.md'],
  {},
];

test('limparCaminho', () => {
  assert.equal(limparCaminho('src/content/a.md'), 'src/content/a.md');
  assert.equal(limparCaminho('./src//content/./a.md'), 'src/content/a.md');
  assert.equal(limparCaminho('src\\content\\a.md'), 'src/content/a.md');
  assert.equal(limparCaminho('src/content/a..b.md'), 'src/content/a..b.md');
  for (const c of ['../a', 'a/../b', 'a\\..\\b', '/a', '\\a', '.', '', null, 1]) assert.equal(limparCaminho(c), null, String(c));
});

test('dentroDasPastas, com e sem barra no fim da pasta', () => {
  for (const pastas of [PASTAS, ['src/content', 'src/assets']]) {
    assert.equal(dentroDasPastas('src/content/a.md', pastas), true);
    assert.equal(dentroDasPastas('src/assets/a/b.jpg', pastas), true);
    for (const c of ['src/content', 'src/content/', 'src/contentores/a.md', 'src/a.md', 'x/src/content/a.md']) assert.equal(dentroDasPastas(c, pastas), false, c);
  }
});

/* ---------- astro dev: a ponte local, com ficheiros a sério ---------- */

async function ponte(t) {
  const base = await mkdtemp(join(tmpdir(), 'painel-teste-'));
  const raiz = join(base, 'site');
  await mkdir(join(raiz, 'src/content/a'), { recursive: true });
  await writeFile(join(raiz, 'src/content/a/um.md'), 'um');
  await writeFile(join(raiz, 'package.json'), 'original');
  await writeFile(join(base, 'fora.md'), 'original');
  let servico;
  ligarPonteLocal({ middlewares: { use: (_caminho, f) => (servico = f) } }, raiz, PASTAS);
  const servidor = createServer((req, res) => servico(req, res));
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  t.after(async () => {
    servidor.close();
    await rm(base, { recursive: true });
  });
  const endereco = `http://127.0.0.1:${servidor.address().port}/`;
  const pedir = async (corpo, { cabecalhos = {}, metodo = 'POST' } = {}) => {
    const r = await fetch(endereco, {
      method: metodo,
      headers: { 'content-type': 'application/json', 'x-painel-local': '1', ...cabecalhos },
      body: metodo === 'GET' ? undefined : JSON.stringify(corpo),
    });
    return { estado: r.status, dados: await r.json() };
  };
  return { raiz, base, pedir };
}

test('ponte local: lê e grava nas pastas de conteúdo', async (t) => {
  const { raiz, pedir } = await ponte(t);
  assert.deepEqual((await pedir({ op: 'ler', caminho: 'src/content/a/um.md' })).dados, { texto: 'um' });
  assert.deepEqual((await pedir({ op: 'ficheiros', pasta: 'src/content', profundidade: 2 })).dados.ficheiros, [{ caminho: 'src/content/a/um.md', texto: 'um' }]);
  assert.equal((await pedir({ op: 'gravar', alteracoes: [{ caminho: 'src/content/novo/dois.md', texto: 'dois' }] })).estado, 200);
  assert.equal(await readFile(join(raiz, 'src/content/novo/dois.md'), 'utf8'), 'dois');
  await pedir({ op: 'gravar', alteracoes: [{ caminho: 'src/content/a/um.md', apagar: true }] });
  assert.deepEqual((await pedir({ op: 'ler', caminho: 'src/content/a/um.md' })).dados, { texto: null });
});

test('ponte local: recusa tudo o que está fora, sem gravar nada', async (t) => {
  const { raiz, base, pedir } = await ponte(t);
  for (const caminho of FORA) {
    for (const corpo of [
      { op: 'ler', caminho },
      { op: 'binario', caminho },
      { op: 'gravar', alteracoes: [{ caminho: 'src/content/boa.md', texto: 'x' }, { caminho, texto: 'x' }] },
      { op: 'gravar', alteracoes: [{ caminho, apagar: true }] },
    ]) assert.equal((await pedir(corpo)).estado, 400, JSON.stringify(corpo));
  }
  for (const pasta of ['', '/', '.', '..', 'src', 'src/pages', 'src/content/..', '../site/src/content', null]) {
    assert.equal((await pedir({ op: 'ficheiros', pasta })).estado, 400, String(pasta));
  }
  assert.equal(await readFile(join(raiz, 'package.json'), 'utf8'), 'original');
  assert.equal(await readFile(join(base, 'fora.md'), 'utf8'), 'original');
  // Uma alteração má recusa o grupo todo: a boa também não se grava.
  await assert.rejects(readFile(join(raiz, 'src/content/boa.md')));
});

test('ponte local: só aceita pedidos do próprio servidor', async (t) => {
  const { pedir } = await ponte(t);
  const corpo = { op: 'ler', caminho: 'src/content/a/um.md' };
  assert.equal((await pedir(corpo)).estado, 200);
  assert.equal((await pedir(corpo, { metodo: 'GET' })).estado, 403);
  assert.equal((await pedir(corpo, { cabecalhos: { 'x-painel-local': '' } })).estado, 403);
  assert.equal((await pedir(corpo, { cabecalhos: { origin: 'http://127.0.0.1' } })).estado, 403);
  assert.equal((await pedir(corpo, { cabecalhos: { 'content-type': 'text/plain' } })).estado, 403);
});

/* ---------- produção: o GitHub ---------- */

function repositorio(t) {
  const github = githubSimulado({ 'src/content/a.md': 'a', 'package.json': 'original' });
  const pedidos = t.mock.method(globalThis, 'fetch', async (url, pedido) => github.responder(url, pedido));
  const armazem = armazemGithub({ credencial: credencialToken('t'), repositorio: 'conta/site', ramo: 'main', rascunho: 'painel-rascunho', pastas: PASTAS });
  return { github, armazem, pedidos };
}

test('GitHub: guardar fica no rascunho e publicar junta ao site', async (t) => {
  const { github, armazem } = repositorio(t);
  await armazem.gravar([{ caminho: 'src/content/a.md', texto: 'b' }, { caminho: 'src/assets/f.png', base64: 'AAEC' }], 'Editar', 'ana@exemplo.pt');
  assert.equal(github.ler('painel-rascunho', 'src/content/a.md'), 'b');
  assert.equal(github.ler('main', 'src/content/a.md'), 'a');
  assert.match(github.mensagem('painel-rascunho'), /ana@exemplo\.pt/);
  assert.deepEqual((await armazem.estado()).pendentes.sort(), ['src/assets/f.png', 'src/content/a.md']);
  assert.deepEqual(await armazem.publicar('ana@exemplo.pt'), { tipo: 'publicado' });
  assert.equal(github.ler('main', 'src/content/a.md'), 'b');
  assert.equal(github.ler('main', 'package.json'), 'original');
  assert.deepEqual(await armazem.publicar('ana@exemplo.pt'), { tipo: 'nada' });
});

test('GitHub: gravar fora das pastas é recusado antes de qualquer pedido', async (t) => {
  const { armazem, pedidos } = repositorio(t);
  for (const caminho of FORA) {
    for (const alteracao of [{ caminho, texto: 'x' }, { caminho, base64: 'AAEC' }, { caminho, apagar: true }]) {
      await assert.rejects(armazem.gravar([{ caminho: 'src/content/boa.md', texto: 'x' }, alteracao], 'm', 'a'), /fora das pastas/, String(caminho));
    }
  }
  assert.equal(pedidos.mock.callCount(), 0);
});

test('GitHub: publicar é recusado se o rascunho mexer fora das pastas', async (t) => {
  for (const alteracao of [{ 'package.json': 'mudado' }, { 'package.json': null }, { 'src/pages/x.astro': 'x' }, { 'src/contentores/x.md': 'x' }]) {
    const { github, armazem } = repositorio(t);
    await armazem.gravar([{ caminho: 'src/content/a.md', texto: 'b' }], 'm', 'a');
    github.commitar('painel-rascunho', alteracao);
    assert.deepEqual(await armazem.publicar('a'), { tipo: 'fora', ficheiros: Object.keys(alteracao) });
    assert.equal(github.ler('main', 'src/content/a.md'), 'a');
    assert.equal(github.ler('main', 'package.json'), 'original');
    t.mock.restoreAll();
  }
});

test('GitHub: o que o programador muda em main não impede publicar; um conflito impede', async (t) => {
  const { github, armazem } = repositorio(t);
  await armazem.gravar([{ caminho: 'src/content/a.md', texto: 'b' }], 'm', 'a');
  github.commitar('main', { 'package.json': 'novo' });
  assert.deepEqual(await armazem.publicar('a'), { tipo: 'publicado' });
  assert.equal(github.ler('main', 'package.json'), 'novo');
  await armazem.gravar([{ caminho: 'src/content/a.md', texto: 'c' }], 'm', 'a');
  github.commitar('main', { 'src/content/a.md': 'd' });
  assert.deepEqual(await armazem.publicar('a'), { tipo: 'conflito' });
  assert.equal(github.ler('main', 'src/content/a.md'), 'd');
});

test('GitHub: descartar volta ao que está publicado', async (t) => {
  const { github, armazem } = repositorio(t);
  await armazem.gravar([{ caminho: 'src/content/a.md', texto: 'b' }], 'm', 'a');
  await armazem.descartar();
  assert.equal(github.ler('painel-rascunho', 'src/content/a.md'), 'a');
  assert.deepEqual((await armazem.estado()).pendentes, []);
});
