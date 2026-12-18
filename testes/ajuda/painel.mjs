/*
 * O painel sem o Astro: carrega os ficheiros .ts do pacote no Node, com os módulos que o Astro daria
 * (astro:env/server, virtual:painel/config…) trocados por versões dos testes, e faz passar cada pedido
 * pelo middleware verdadeiro e pela rota que a integração regista para esse endereço.
 *
 * As páginas .astro não correm aqui: fica um marcador no lugar delas. Quem as serve a sério é testes/worker.
 */
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import { definirPainel } from '../../config.js';
import { assinar, AUD, novaChave } from './access.mjs';
import { githubSimulado } from './github.mjs';

export const SITE = 'https://site.exemplo';
export const EQUIPA = 'equipa.cloudflareaccess.com';

export const config = definirPainel({
  site: { nome: 'Testes' },
  linguas: { conteudo: ['pt', 'en'], principal: 'pt' },
  paginas: {},
  mensagens: {},
  colecoes: {
    equipa: { caminho: '/painel/equipa', campos: { nif: { soAdmin: true }, bio: { soAdmin: true } } },
    artigos: { campos: { autor: { referencia: 'equipa' } } },
    tecnica: { soAdmin: true },
    barcos: {
      idDe: ['nome', 'porto'],
      apagar: true,
      campos: { preco: { inteiro: true, minimo: 1 }, extras: { tipo: 'escolhas', opcoes: { vela: { pt: 'Vela', en: 'Sail' }, motor: 'Motor' } }, estado: { opcoes: { vendido: { pt: 'Vendido', en: 'Sold' } } }, matricula: { limpar: 'maiusculas' } },
      listagem: {
        galeria: { colecao: 'fotos_barcos', campo: 'barco' },
        referencia: { campo: 'referencia', prefixo: 'B-', algarismos: 3 },
        data: 'entrada',
        visivel: 'visivel',
        destaque: 'destaque',
        estado: { campo: 'estado' },
        preco: { campo: 'preco' },
        filtros: ['porto', 'estado', 'destaque'],
      },
    },
  },
  itens: {
    'src/content/casas': {
      rotulo: 'Casas',
      url: '/painel/casas/{id}',
      relacionados: [{ pasta: 'src/content/fotografias', campo: 'casa' }],
      referencias: { responsavel: 'src/content/equipa' },
    },
  },
});

const VARIAVEIS = ['PAINEL_GITHUB_APP_ID', 'PAINEL_GITHUB_APP_CHAVE', 'PAINEL_GITHUB_TOKEN', 'PAINEL_GITHUB_REPO', 'PAINEL_GITHUB_RAMO', 'PAINEL_ACCESS_EQUIPA', 'PAINEL_ACCESS_AUD', 'PAINEL_EMAILS', 'PAINEL_ADMINS', 'PAINEL_TURNSTILE_SEGREDO'];
const ambiente = (globalThis.__painelAmbiente = { DEV: false, PROD: true });
const BLOCOS = [{ tipo: 'texto', nome: { pt: 'Texto' }, campos: { titulo: { tipo: 'texto', traduzivel: true }, ligacao: { tipo: 'ligacao' }, foto: { tipo: 'imagem' } } }];
const texto = { type: 'string' };
const ESQUEMAS = {
  equipa: { type: 'object', properties: { nome: texto, foto: texto, nif: texto, bio: texto, bio_en: texto }, required: ['nome', 'nif'] },
  artigos: { type: 'object', properties: { titulo: texto, autor: { anyOf: [texto, { type: 'object', properties: { id: texto, collection: texto } }] }, revisores: { type: 'array', items: { anyOf: [texto, { type: 'object', properties: { id: texto, collection: texto } }] } } }, required: ['titulo'] },
  tecnica: { type: 'object', properties: { chave: texto } },
  barcos: {
    type: 'object',
    properties: {
      nome: texto, porto: texto, referencia: texto, entrada: { type: 'string', format: 'date-time' }, preco: { type: 'number' }, matricula: texto,
      extras: { type: 'array', items: texto, default: [] }, estado: { type: 'string', enum: ['reservado', 'vendido'] },
      visivel: { type: 'boolean', default: true }, destaque: { type: 'boolean', default: false },
    },
    required: ['nome', 'porto', 'referencia', 'entrada'],
  },
};
const MODULOS = {
  // As ligações do Worker (D1…): cada teste põe as suas em globalThis.__painelLigacoes.
  'cloudflare:workers': 'export const env = (globalThis.__painelLigacoes ??= {});',
  'astro:middleware': 'export const defineMiddleware = (f) => f;',
  'astro:env/server': `export let ${VARIAVEIS.join(', ')};\nexport function definir(v) { ${VARIAVEIS.map((n) => `${n} = v.${n};`).join(' ')} }`,
  'virtual:painel/config': `export const config = ${JSON.stringify(config)};\nexport const ficheirosPaginas = {};\nexport const esquemas = ${JSON.stringify(ESQUEMAS)};`,
  'virtual:painel/blocos': `export const blocos = ${JSON.stringify(BLOCOS)};`,
};
const PACOTE = new URL('../../src/', import.meta.url).href;

registerHooks({
  resolve(id, contexto, seguinte) {
    if (Object.hasOwn(MODULOS, id)) return { url: `painel-teste:${id}`, shortCircuit: true };
    // Como no Vite: './armazem' serve para armazem.ts e para armazem/index.ts.
    if (id.startsWith('.') && contexto.parentURL?.startsWith(PACOTE)) {
      for (const fim of ['', '.ts', '/index.ts']) {
        const url = new URL(id + fim, contexto.parentURL);
        if (/\.[a-z]+$/.test(url.pathname) && existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
      }
    }
    return seguinte(id, contexto);
  },
  load(url, contexto, seguinte) {
    if (url.startsWith('painel-teste:')) return { format: 'module', source: MODULOS[url.slice('painel-teste:'.length)], shortCircuit: true };
    if (url.startsWith(PACOTE) && url.endsWith('.ts')) {
      const codigo = readFileSync(fileURLToPath(url), 'utf8').replaceAll('import.meta.env', 'globalThis.__painelAmbiente');
      return { format: 'module', source: stripTypeScriptTypes(codigo), shortCircuit: true };
    }
    return seguinte(url, contexto);
  },
});

const { definir } = await import('astro:env/server');
const { onRequest } = await import('../../src/middleware.ts');
const { default: painel } = await import('../../index.js');

/* ---------- as rotas que a integração regista ---------- */

/** O que a integração pede ao Astro com esta config: rotas e middleware. */
export function registos(cfg = config) {
  const rotas = [];
  const middleware = [];
  painel(cfg).hooks['astro:config:setup']({
    config: { root: new URL('../../exemplo/', import.meta.url), markdown: { processor: undefined } },
    logger: { warn() {} },
    updateConfig() {},
    injectRoute: (r) => rotas.push(r),
    addMiddleware: (m) => middleware.push(m),
  });
  return { rotas, middleware };
}

export const ROTAS = registos().rotas.filter((r) => r.pattern.startsWith('/painel'));
/** Um endereço que cada rota serve: '/painel/c/[colecao]/[...id]' → '/painel/c/x/x'. */
export const enderecoDe = (pattern) => pattern.replace(/\[[^\]]+\]/g, 'x');

/* ---------- pedidos ---------- */

export const CHAVE = await novaChave('atual');

/** Prepara um painel com o Access e um GitHub simulados. `env` junta-se às variáveis do Worker. */
export function preparar(t, { env = {}, dev = false, ficheiros = {} } = {}) {
  const github = githubSimulado(ficheiros);
  Object.assign(ambiente, { DEV: dev, PROD: !dev });
  definir({ PAINEL_ACCESS_EQUIPA: EQUIPA, PAINEL_ACCESS_AUD: AUD, PAINEL_GITHUB_REPO: 'conta/site', PAINEL_GITHUB_TOKEN: 'token', ...env });
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async (url, pedido) => {
    const { host } = new URL(url);
    if (host === EQUIPA) return Response.json({ keys: [CHAVE.publica] });
    if (host === 'api.github.com') return github.responder(url, pedido);
    throw new Error(`Pedido inesperado a ${host}`);
  });
  return { github };
}

/**
 * Um pedido ao painel. `token`: por omissão, o de quem entrou; null não manda nenhum.
 * Devolve a resposta, se a rota chegou a correr e o que o middleware lhe passou (locals).
 */
export async function pedir(caminho, { metodo = 'GET', token, origem = SITE, cabecalhos = {}, form, json, base = SITE, rota, prerendered = false } = {}) {
  const url = new URL(caminho, base);
  const headers = new Headers(cabecalhos);
  const jwt = token === undefined ? await assinar(CHAVE, EQUIPA) : token;
  if (jwt) headers.set('cf-access-jwt-assertion', jwt);
  if (metodo !== 'GET' && origem) headers.set('origin', origem);
  let body;
  if (form) body = new URLSearchParams(form);
  if (json !== undefined) {
    body = typeof json === 'string' ? json : JSON.stringify(json);
    headers.set('content-type', 'application/json');
  }
  const cookies = [];
  const contexto = {
    url,
    request: new Request(url, { method: metodo, headers, body }),
    locals: {},
    isPrerendered: prerendered,
    cookies: { set: (nome, valor, opcoes) => cookies.push({ nome, valor, opcoes }) },
    redirect: (para, status = 302) => new Response(null, { status, headers: { Location: para } }),
  };
  let correu = false;
  const resposta = await onRequest(contexto, async () => {
    correu = true;
    if (rota) return rota(contexto);
    const registada = ROTAS.find((r) => r.pattern === url.pathname);
    if (!registada?.entrypoint.endsWith('.ts')) return new Response('página');
    const modulo = await import(new URL(`file://${registada.entrypoint}`).href);
    return modulo[metodo] ? modulo[metodo](contexto) : new Response(null, { status: 404 });
  });
  return { resposta, correu, locals: contexto.locals, cookies, para: resposta.headers.get('location') };
}
