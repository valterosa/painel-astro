/* npm test: quem entra no painel, e com que cabeçalhos sai cada resposta. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { assinar } from './ajuda/access.mjs';
import { CHAVE, EQUIPA, pedir, preparar, SITE } from './ajuda/painel.mjs';

const ENTRADA = '/painel/textos';

test('sem token, ou com um token inválido, a página não corre', async (t) => {
  preparar(t);
  for (const token of [null, 'lixo', 'a.b.c', await assinar(CHAVE, EQUIPA, { aud: ['outra'] }), await assinar(CHAVE, EQUIPA, { exp: 1 })]) {
    const r = await pedir(ENTRADA, { token });
    assert.equal(r.resposta.status, 401, String(token));
    assert.equal(r.correu, false);
    assert.equal(r.locals.painel, undefined);
  }
});

test('com um token válido, a página recebe o email', async (t) => {
  preparar(t);
  const r = await pedir(ENTRADA);
  assert.equal(r.resposta.status, 200);
  assert.equal(r.locals.painel.email, 'ana@exemplo.pt');
});

test('o token também serve no cookie do Access', async (t) => {
  preparar(t);
  const jwt = await assinar(CHAVE, EQUIPA);
  assert.equal((await pedir(ENTRADA, { token: null, cabecalhos: { cookie: `a=1; CF_Authorization=${jwt}; b=2` } })).resposta.status, 200);
  assert.equal((await pedir(ENTRADA, { token: null, cabecalhos: { cookie: `OUTRO_CF_Authorization=${jwt}` } })).resposta.status, 401);
  // O cabeçalho vem do Access: se estiver errado, o cookie não o substitui.
  assert.equal((await pedir(ENTRADA, { token: 'a.b.c', cabecalhos: { cookie: `CF_Authorization=${jwt}` } })).resposta.status, 401);
});

test('PAINEL_EMAILS: só entra quem está na lista', async (t) => {
  for (const [lista, estado] of [
    ['ana@exemplo.pt', 200],
    [' rui@exemplo.pt , ANA@exemplo.PT ', 200],
    ['', 200],
    [' , ', 200],
    ['rui@exemplo.pt', 401],
    ['ana@exemplo.pt.outro.com', 401],
    ['mariana@exemplo.pt', 401],
  ]) {
    preparar(t, { env: { PAINEL_EMAILS: lista } });
    const r = await pedir(ENTRADA);
    assert.equal(r.resposta.status, estado, JSON.stringify(lista));
    assert.equal(r.correu, estado === 200);
    t.mock.restoreAll();
  }
});

test('sem o Access configurado só se entra em astro dev, no próprio computador', async (t) => {
  const casos = [
    [{ dev: false, base: 'http://localhost:4321' }, 401],
    [{ dev: false, base: SITE }, 401],
    [{ dev: true, base: 'http://localhost:4321' }, 200],
    [{ dev: true, base: 'http://127.0.0.1:4321' }, 200],
    [{ dev: true, base: 'http://192.168.1.5:4321' }, 401],
    [{ dev: true, base: 'http://localhost.exemplo.pt' }, 401],
  ];
  for (const env of [{ PAINEL_ACCESS_EQUIPA: undefined }, { PAINEL_ACCESS_AUD: undefined }]) {
    for (const [{ dev, base }, estado] of casos) {
      preparar(t, { dev, env });
      assert.equal((await pedir(ENTRADA, { base, token: null })).resposta.status, estado, `${dev} ${base}`);
      t.mock.restoreAll();
    }
  }
});

test('com o Access configurado, astro dev também pede login', async (t) => {
  preparar(t, { dev: true });
  assert.equal((await pedir(ENTRADA, { base: 'http://localhost:4321', token: null })).resposta.status, 401);
});

test('pedidos que alteram dados só do próprio painel', async (t) => {
  preparar(t);
  for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const origem of [null, 'null', 'https://outro.exemplo', 'http://site.exemplo', 'https://site.exemplo.outro.com', 'https://site.exemplo:8443']) {
      const r = await pedir('/painel/publicar', { metodo, origem });
      assert.equal(r.resposta.status, 403, `${metodo} ${origem}`);
      assert.equal(r.correu, false);
    }
  }
  assert.equal((await pedir(ENTRADA, { metodo: 'POST' })).resposta.status, 200);
});

test('só trata dos endereços do painel', async (t) => {
  preparar(t);
  for (const caminho of ['/', '/painel-solar', '/painelx/textos', '/en/painel', '/api/contacto']) {
    const r = await pedir(caminho, { token: null });
    assert.equal(r.correu, true, caminho);
    assert.equal(r.resposta.headers.get('content-security-policy'), null);
  }
  for (const caminho of ['/painel', '/painel/', '/painel/seccao-do-site', '/painel?x=1']) {
    assert.equal((await pedir(caminho, { token: null })).resposta.status, 401, caminho);
  }
  assert.equal((await pedir('/painel', { token: null, prerendered: true })).correu, true);
});

test('cabeçalhos de segurança em todas as respostas, também nas recusas e nos erros', async (t) => {
  preparar(t);
  const falha = () => {
    throw new Error('segredo interno');
  };
  const respostas = {
    200: await pedir(ENTRADA),
    401: await pedir(ENTRADA, { token: null }),
    403: await pedir(ENTRADA, { metodo: 'POST', origem: null }),
    503: await pedir(ENTRADA, { rota: falha }),
  };
  for (const [estado, { resposta }] of Object.entries(respostas)) {
    assert.equal(resposta.status, Number(estado));
    assert.equal(resposta.headers.get('x-content-type-options'), 'nosniff', estado);
    assert.equal(resposta.headers.get('cache-control'), 'no-store', estado);
    assert.equal(resposta.headers.get('x-frame-options'), 'DENY', estado);
    assert.match(resposta.headers.get('content-security-policy'), /script-src 'self' 'nonce-[^']+'/, estado);
  }
  assert.doesNotMatch(await respostas[503].resposta.text(), /segredo interno/);
  assert.match(respostas[200].resposta.headers.get('content-security-policy'), new RegExp(`form-action 'self' https://${EQUIPA}`));
});

test('cada pedido tem um nonce diferente, igual ao que a página recebe', async (t) => {
  preparar(t);
  const [a, b] = [await pedir(ENTRADA), await pedir(ENTRADA)];
  assert.notEqual(a.locals.painel.nonce, b.locals.painel.nonce);
  assert.ok(a.resposta.headers.get('content-security-policy').includes(`'nonce-${a.locals.painel.nonce}'`));
});

test('uma página não consegue ficar em cache pública nem baixar a política', async (t) => {
  preparar(t);
  const r = await pedir(ENTRADA, { rota: () => new Response('x', { headers: { 'Content-Security-Policy': "default-src *", 'X-Frame-Options': 'ALLOWALL' } }) });
  assert.match(r.resposta.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(r.resposta.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.resposta.headers.get('cache-control'), 'no-store');
});

test('a página de recusa usa a língua escolhida', async (t) => {
  preparar(t);
  const texto = async (cookie) => (await pedir(ENTRADA, { token: null, cabecalhos: { cookie } })).resposta.text();
  assert.match(await texto('painel_lingua=en'), /<html lang="en"/);
  assert.match(await texto('painel_lingua=xx'), /<html lang="pt-PT"/);
});
