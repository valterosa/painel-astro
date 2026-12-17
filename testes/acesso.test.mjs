/* npm test: o token do Cloudflare Access, e o que acontece quando a Cloudflare muda as chaves. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { verificarToken } from '../src/nucleo/token-acesso.ts';

const AUD = 'aud-do-painel';
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const MINUTO = 60_000;
const b64 = (dados) => Buffer.from(dados).toString('base64url');

async function novaChave(kid) {
  const par = await crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['sign', 'verify']);
  return { kid, privada: par.privateKey, publica: { ...(await crypto.subtle.exportKey('jwk', par.publicKey)), kid } };
}
const ANTIGA = await novaChave('antiga');
const NOVA = await novaChave('nova');

async function assinar(chave, equipa, { cabecalho = {}, ...dados } = {}) {
  const agora = Math.floor(Date.now() / 1000);
  const h = b64(JSON.stringify({ alg: 'RS256', kid: chave.kid, ...cabecalho }));
  const p = b64(JSON.stringify({ aud: [AUD], iss: `https://${equipa}`, exp: agora + 86_400, email: 'Ana@Exemplo.pt', ...dados }));
  return `${h}.${p}.${b64(await crypto.subtle.sign(RSA, chave.privada, Buffer.from(`${h}.${p}`)))}`;
}

// Cada teste usa uma equipa diferente, por isso começa sempre sem chaves em memória.
let numero = 0;
function preparar(t) {
  const equipa = `equipa${++numero}.cloudflareaccess.com`;
  const access = { equipa, chaves: [ANTIGA], falha: false, pedidos: 0 };
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 17) });
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(String(url), `https://${equipa}/cdn-cgi/access/certs`);
    access.pedidos++;
    return access.falha ? new Response('', { status: 500 }) : Response.json({ keys: access.chaves.map((c) => c.publica) });
  });
  return { access, entrar: async (chave, dados) => verificarToken(await assinar(chave, equipa, dados), equipa, AUD) };
}

test('token válido dá o email, e as chaves pedem-se uma vez por hora', async (t) => {
  const { access, entrar } = preparar(t);
  assert.equal(await entrar(ANTIGA), 'ana@exemplo.pt');
  t.mock.timers.tick(59 * MINUTO);
  assert.equal(await entrar(ANTIGA), 'ana@exemplo.pt');
  assert.equal(access.pedidos, 1);
  t.mock.timers.tick(MINUTO);
  assert.equal(await entrar(ANTIGA), 'ana@exemplo.pt');
  assert.equal(access.pedidos, 2);
});

test('uma chave nova é aceite sem esperar que a hora passe', async (t) => {
  const { access, entrar } = preparar(t);
  await entrar(ANTIGA);
  access.chaves = [NOVA, ANTIGA];
  t.mock.timers.tick(5 * MINUTO);
  assert.equal(await entrar(NOVA), 'ana@exemplo.pt');
  assert.equal(await entrar(ANTIGA), 'ana@exemplo.pt');
  assert.equal(access.pedidos, 2);
});

test('vários pedidos ao mesmo tempo com a chave nova são todos aceites', async (t) => {
  const { access, entrar } = preparar(t);
  await entrar(ANTIGA);
  access.chaves = [NOVA];
  t.mock.timers.tick(5 * MINUTO);
  assert.deepEqual(await Promise.all([1, 2, 3].map(() => entrar(NOVA))), Array(3).fill('ana@exemplo.pt'));
});

test('kid inventados não fazem mais de um pedido por minuto', async (t) => {
  const { access, entrar } = preparar(t);
  await entrar(ANTIGA);
  t.mock.timers.tick(5 * MINUTO);
  for (let i = 0; i < 10; i++) assert.equal(await entrar(ANTIGA, { cabecalho: { kid: `falso${i}` } }), null);
  assert.equal(access.pedidos, 2);
  t.mock.timers.tick(MINUTO);
  assert.equal(await entrar(NOVA), null);
  assert.equal(access.pedidos, 3);
});

test('se o pedido extra falhar, as chaves conhecidas continuam a servir', async (t) => {
  const { access, entrar } = preparar(t);
  await entrar(ANTIGA);
  access.falha = true;
  t.mock.timers.tick(5 * MINUTO);
  await assert.rejects(entrar(NOVA));
  assert.equal(await entrar(NOVA), null);
  assert.equal(await entrar(ANTIGA), 'ana@exemplo.pt');
  assert.equal(access.pedidos, 2);
  access.falha = false;
  access.chaves = [NOVA];
  t.mock.timers.tick(MINUTO);
  assert.equal(await entrar(NOVA), 'ana@exemplo.pt');
});

test('recusa tokens que não servem', async (t) => {
  const { access, entrar } = preparar(t);
  const passado = Math.floor(Date.now() / 1000) - 10;
  const futuro = Math.floor(Date.now() / 1000) + 600;
  for (const dados of [
    { aud: ['outra'] },
    { aud: undefined },
    { iss: 'https://outra.cloudflareaccess.com' },
    { exp: passado },
    { exp: undefined },
    { nbf: futuro },
    { email: undefined },
    { cabecalho: { alg: 'none' } },
    { cabecalho: { kid: undefined } },
  ]) assert.equal(await entrar(ANTIGA, dados), null, JSON.stringify(dados));
  // Assinado por outra chave, mas a dizer que é a conhecida.
  assert.equal(await entrar(NOVA, { cabecalho: { kid: 'antiga' } }), null);
  assert.equal(await verificarToken('a.b', access.equipa, AUD), null);
});
