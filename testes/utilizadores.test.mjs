/* npm test: a lista de /painel/utilizadores, numa base SQLite em memória no lugar da D1. */
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { definirPainel } from '../config.js';
import { assinar } from './ajuda/access.mjs';
import { CHAVE, EQUIPA, pedir, preparar, registos } from './ajuda/painel.mjs';

const { config } = await import('virtual:painel/config');
const { POST } = await import('../src/rotas/api/utilizadores.ts');
const API = '/painel/api/utilizadores';
const DONO = 'dono@exemplo.pt';

config.utilizadores = { binding: 'BASE', tabela: 'utilizadores' };
const sqlite = new DatabaseSync(':memory:');
const d1 = {
  falha: false,
  prepare(sql) {
    if (d1.falha) throw new Error('D1 em baixo');
    let valores = [];
    const p = {
      bind: (...v) => ((valores = v), p),
      run: async () => ({ results: [], meta: { changes: Number(sqlite.prepare(sql).run(...valores).changes) } }),
      all: async () => ({ results: sqlite.prepare(sql).all(...valores), meta: {} }),
      first: async () => sqlite.prepare(sql).get(...valores) ?? null,
    };
    return p;
  },
};
globalThis.__painelLigacoes.BASE = d1;

const token = (email) => assinar(CHAVE, EQUIPA, { email });
const entrar = async (email) => {
  const r = await pedir('/painel/textos', { token: await token(email) });
  return r.resposta.status === 200 ? r.locals.painel.papel : r.resposta.status;
};
const agir = async (form, quem = DONO) => {
  const r = await pedir(API, { metodo: 'POST', token: await token(quem), form, rota: POST });
  return r.para?.replace('/painel/utilizadores?aviso=', '') ?? r.resposta.status;
};
function comecar(t, env = {}) {
  preparar(t, { env: { PAINEL_ADMINS: DONO, ...env } });
  d1.falha = false;
  t.after(() => sqlite.exec('DELETE FROM utilizadores'));
}

test('só entra quem está na lista, e quem é retirado perde logo o acesso', async (t) => {
  comecar(t);
  assert.equal(await entrar(DONO), 'administrador');
  assert.equal(await entrar('ana@exemplo.pt'), 401);
  assert.equal(await agir({ acao: 'acrescentar', email: ' Ana@Exemplo.pt ', nome: 'Ana', papel: 'editor' }), 'util-criado');
  assert.equal(await entrar('ana@exemplo.pt'), 'editor');
  assert.equal(await agir({ acao: 'papel', email: 'ana@exemplo.pt', papel: 'administrador' }), 'util-papel');
  assert.equal(await entrar('ana@exemplo.pt'), 'administrador');
  assert.equal(await agir({ acao: 'retirar', email: 'ana@exemplo.pt' }), 'util-retirado');
  assert.equal(await entrar('ana@exemplo.pt'), 401);
});

test('um editor não gere utilizadores', async (t) => {
  comecar(t);
  await agir({ acao: 'acrescentar', email: 'rui@exemplo.pt', papel: 'editor' });
  for (const form of [
    { acao: 'papel', email: 'rui@exemplo.pt', papel: 'administrador' },
    { acao: 'acrescentar', email: 'novo@exemplo.pt', papel: 'administrador' },
    { acao: 'retirar', email: 'rui@exemplo.pt' },
  ]) assert.equal(await agir(form, 'rui@exemplo.pt'), 403);
  assert.equal(await entrar('rui@exemplo.pt'), 'editor');
  assert.equal(await entrar('novo@exemplo.pt'), 401);
});

test('ninguém muda o próprio acesso nem os administradores do Worker', async (t) => {
  comecar(t, { PAINEL_ADMINS: `${DONO},outro@exemplo.pt` });
  await agir({ acao: 'acrescentar', email: 'ana@exemplo.pt', papel: 'administrador' });
  assert.equal(await agir({ acao: 'papel', email: 'ANA@exemplo.pt', papel: 'editor' }, 'ana@exemplo.pt'), 'util-proprio');
  assert.equal(await agir({ acao: 'retirar', email: 'ana@exemplo.pt' }, 'ana@exemplo.pt'), 'util-proprio');
  assert.equal(await agir({ acao: 'acrescentar', email: 'outro@exemplo.pt', papel: 'editor' }), 'util-fixo');
  assert.equal(await entrar('ana@exemplo.pt'), 'administrador');
});

test('recusa emails e papéis inválidos, repetidos e em falta', async (t) => {
  comecar(t);
  for (const email of ['', 'ana', 'ana@exemplo', 'a@b.pt,c@d.pt', '<a@b.pt>', 'a b@c.pt', `${'x'.repeat(250)}@b.pt`]) assert.equal(await agir({ acao: 'acrescentar', email, papel: 'editor' }), 'util-email', email);
  assert.equal(await agir({ acao: 'acrescentar', email: 'ana@exemplo.pt', papel: 'dono' }), 400);
  assert.equal(await agir({ acao: 'outra', email: 'ana@exemplo.pt', papel: 'editor' }), 400);
  assert.equal(await agir({ acao: 'retirar', email: 'ana@exemplo.pt' }), 'util-falta');
  assert.equal(await agir({ acao: 'papel', email: 'ana@exemplo.pt', papel: 'editor' }), 'util-falta');
  await agir({ acao: 'acrescentar', email: 'ana@exemplo.pt', papel: 'editor' });
  // Repetir não muda o papel às escondidas.
  assert.equal(await agir({ acao: 'acrescentar', email: 'ana@exemplo.pt', papel: 'administrador' }), 'util-existe');
  assert.equal(await entrar('ana@exemplo.pt'), 'editor');
});

test('PAINEL_EMAILS continua a dar acesso, e a lista pode subir o papel', async (t) => {
  comecar(t, { PAINEL_EMAILS: 'ana@exemplo.pt' });
  assert.equal(await entrar('ana@exemplo.pt'), 'editor');
  await agir({ acao: 'acrescentar', email: 'ana@exemplo.pt', papel: 'administrador' });
  assert.equal(await entrar('ana@exemplo.pt'), 'administrador');
});

test('se a base falhar, só entram os administradores do Worker', async (t) => {
  comecar(t);
  await agir({ acao: 'acrescentar', email: 'ana@exemplo.pt', papel: 'administrador' });
  d1.falha = true;
  assert.equal(await entrar('ana@exemplo.pt'), 401);
  assert.equal(await entrar(DONO), 'administrador');
  assert.equal(await agir({ acao: 'acrescentar', email: 'rui@exemplo.pt', papel: 'editor' }), 'erro');
});

test('sem PAINEL_ADMINS a lista não se aplica, para ninguém ficar de fora ao ligar o módulo', async (t) => {
  comecar(t, { PAINEL_ADMINS: undefined });
  assert.equal(await entrar('ana@exemplo.pt'), 'administrador');
});

test('a config: base das mensagens por omissão, e rotas só com o módulo ligado', () => {
  const com = (extra) => definirPainel({ site: { nome: 'x' }, ...extra });
  assert.deepEqual(com({ mensagens: { binding: 'M' }, utilizadores: {} }).utilizadores, { binding: 'M', tabela: 'utilizadores' });
  assert.equal(com({ utilizadores: {} }).utilizadores.binding, 'PAINEL');
  assert.throws(() => com({ utilizadores: { tabela: 'a b' } }), /tabela/);
  assert.throws(() => com({ mensagens: {}, utilizadores: { tabela: 'mensagens' } }), /diferente/);
  assert.throws(() => com({ menu: ['utilizadores'] }), /falta a secção/);
  const rotas = (c) => registos(c).rotas.map((r) => r.pattern).filter((p) => p.includes('utilizadores'));
  assert.deepEqual(rotas(com({})), []);
  assert.deepEqual(rotas(com({ utilizadores: {} })), ['/painel/utilizadores', API]);
});
