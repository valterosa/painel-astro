/*
 * npm run test:worker: o site de exemplo já construído, a correr no runtime da Cloudflare.
 * O Astro escolhe a rota com o endereço descodificado e o middleware decide pelo `url.pathname`: este teste
 * confirma que nenhuma maneira de escrever o endereço chega ao painel sem passar pelo login.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { request } from 'node:http';
import { enderecoDe, registos } from '../ajuda/painel.mjs';
import configExemplo from '../../exemplo/painel.config.ts';

const EXEMPLO = fileURLToPath(new URL('../../exemplo/', import.meta.url));
let worker;
let porta;

before(async () => {
  assert.ok(existsSync(`${EXEMPLO}dist/server/wrangler.json`), 'Falta a build do exemplo: npm run exemplo:build');
  worker = spawn(
    process.execPath,
    ['node_modules/wrangler/bin/wrangler.js', 'dev', '-c', 'dist/server/wrangler.json', '--ip', '127.0.0.1', '--port', '0', '--var', 'PAINEL_ACCESS_EQUIPA:equipa.cloudflareaccess.com', '--var', 'PAINEL_ACCESS_AUD:aud'],
    { cwd: EXEMPLO, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } },
  );
  let saida = '';
  porta = await new Promise((resolver, recusar) => {
    const prazo = setTimeout(() => recusar(new Error(`O Worker não arrancou:\n${saida}`)), 60_000);
    const ler = (dados) => {
      saida += dados;
      const m = /Ready on http:\/\/127\.0\.0\.1:(\d+)/.exec(saida);
      if (!m) return;
      clearTimeout(prazo);
      resolver(Number(m[1]));
    };
    worker.stdout.on('data', ler);
    worker.stderr.on('data', ler);
    worker.on('exit', () => recusar(new Error(`O Worker parou:\n${saida}`)));
  });
});
after(() => worker?.kill());

/** Com node:http e não com fetch, que arrumava o endereço (/./, \) antes de o enviar. */
function pedir(path, { metodo = 'GET', cabecalhos = {} } = {}) {
  return new Promise((resolver, recusar) => {
    const r = request({ host: '127.0.0.1', port: porta, path, method: metodo, headers: cabecalhos }, (resposta) => {
      let corpo = '';
      resposta.setEncoding('utf8').on('data', (d) => (corpo += d)).on('end', () => resolver({ estado: resposta.statusCode, cabecalhos: resposta.headers, corpo }));
    });
    r.on('error', recusar).end();
  });
}

test('o site público abre sem login', async () => {
  const r = await pedir('/');
  assert.equal(r.estado, 200);
  assert.match(r.corpo, /Bem-vindo ao site de exemplo/);
});

test('todas as rotas do painel pedem login', async () => {
  const rotas = registos(configExemplo).rotas.filter((r) => r.pattern.startsWith('/painel'));
  assert.ok(rotas.length >= 15);
  for (const { pattern } of rotas) {
    const r = await pedir(enderecoDe(pattern));
    assert.equal(r.estado, 401, pattern);
    assert.match(r.corpo, /data-painel-erro/);
    assert.equal(r.cabecalhos['cache-control'], 'no-store');
    assert.match(r.cabecalhos['content-security-policy'], /frame-ancestors/);
  }
});

test('outras maneiras de escrever o endereço não passam ao lado do login', async () => {
  const variantes = (resto) => [
    `/%70ainel${resto}`,
    `/%70%61%69%6e%65%6c${resto}`,
    `/%2570ainel${resto}`,
    `//painel${resto}`,
    `/./painel${resto}`,
    `/x/../painel${resto}`,
    `/x/%2e%2e/painel${resto}`,
    `/x/..%2Fpainel${resto}`,
    `/%2Fpainel${resto}`,
    `/%5Cpainel${resto}`,
    `/\\painel${resto}`,
    `/painel%2F${resto.slice(1)}`,
    `/painel%00${resto}`,
    `/painel;a${resto}`,
    `/PAINEL${resto}`,
    `/en/painel${resto}`,
    `/painel${resto}/`,
    `/painel/${resto}`,
  ];
  for (const resto of ['/textos', '/api/textos?f=src/content/paginas/inicio.yaml', '/paginas/inicio', '/c/equipa', '/mensagens', '/ficheiro?caminho=src/assets/equipa/ana.jpg']) {
    for (const caminho of variantes(resto)) {
      const r = await pedir(caminho);
      assert.ok([301, 302, 307, 308, 400, 401, 404].includes(r.estado), `${caminho} → ${r.estado}`);
      assert.ok(!r.corpo.includes('boas-vindas'), caminho);
    }
  }
});

test('os cabeçalhos internos do Astro não mudam a rota', async () => {
  for (const nome of ['x-astro-path', 'x-middleware-subrequest', 'x-original-url', 'x-rewrite-url', 'x-forwarded-host', 'x-forwarded-proto']) {
    const r = await pedir('/painel/textos', { cabecalhos: { [nome]: nome === 'x-forwarded-proto' ? 'x:/public?' : '/' } });
    assert.equal(r.estado, 401, nome);
    const inverso = await pedir('/nao-existe', { cabecalhos: { [nome]: '/painel/textos' } });
    assert.ok([401, 404].includes(inverso.estado), `${nome} → ${inverso.estado}`);
  }
});

test('um pedido de outro site é recusado', async () => {
  const r = await pedir('/painel/publicar', { metodo: 'POST', cabecalhos: { origin: 'https://outro.exemplo', 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(r.estado, 403);
});
