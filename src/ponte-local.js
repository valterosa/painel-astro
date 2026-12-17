/*
 * Painel em modo local (só em `astro dev`).
 *
 * Em desenvolvimento, o código do servidor corre no runtime da Cloudflare (workerd), que não
 * tem acesso ao disco. Este serviço corre no Node do servidor de desenvolvimento e lê/grava
 * os ficheiros de conteúdo por conta do painel. Em produção não existe: o painel usa o GitHub.
 *
 * Proteções: só pedidos da própria máquina, só JSON com o cabeçalho x-painel-local (um browser
 * noutro site não consegue enviá-lo sem autorização CORS, que nunca é dada), sem cabeçalho Origin,
 * e só caminhos dentro das pastas da config (por omissão src/content/ e src/assets/).
 */
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { dentroDasPastas, limparCaminho } from './nucleo/armazem/caminhos.js';

const TEXTO = /\.(md|ya?ml|json)$/i;
const LIMITE_PEDIDO = 30 * 1024 * 1024;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function caminhoSeguro(raiz, relativo, pastas) {
  const limpo = limparCaminho(relativo);
  if (!limpo) throw new Error('Caminho inválido');
  if (!dentroDasPastas(limpo, pastas)) throw new Error('Caminho fora das pastas de conteúdo');
  return { absoluto: path.join(raiz, limpo), relativo: limpo };
}

async function ficheiros(raiz, pasta, profundidade, pastas) {
  const limpa = limparCaminho(pasta);
  if (!limpa) throw new Error('Caminho inválido');
  // Ao listar, a própria pasta da config também serve (ex.: src/content).
  if (!dentroDasPastas(`${limpa}/x`, pastas)) throw new Error('Caminho fora das pastas de conteúdo');
  const saida = [];
  async function percorrer(abs, rel, nivel) {
    let entradas;
    try {
      entradas = await readdir(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entradas) {
      if (e.name.startsWith('.')) continue;
      const filhoAbs = path.join(abs, e.name);
      const filhoRel = rel + e.name;
      if (e.isDirectory() && nivel < profundidade) await percorrer(filhoAbs, filhoRel + '/', nivel + 1);
      else if (e.isFile() && TEXTO.test(e.name)) saida.push({ caminho: filhoRel, texto: await readFile(filhoAbs, 'utf8') });
    }
  }
  await percorrer(path.join(raiz, limpa), `${limpa}/`, 1);
  return saida;
}

async function executar(raiz, pedido, pastas) {
  switch (pedido.op) {
    case 'ficheiros':
      return { ficheiros: await ficheiros(raiz, pedido.pasta, Math.min(Number(pedido.profundidade) || 1, 3), pastas) };
    case 'ler': {
      const { absoluto } = caminhoSeguro(raiz, pedido.caminho, pastas);
      return { texto: await readFile(absoluto, 'utf8').catch(() => null) };
    }
    case 'binario': {
      const { absoluto } = caminhoSeguro(raiz, pedido.caminho, pastas);
      const dados = await readFile(absoluto).catch(() => null);
      return { base64: dados ? dados.toString('base64') : null };
    }
    case 'gravar': {
      if (!Array.isArray(pedido.alteracoes) || pedido.alteracoes.length > 200) throw new Error('Alterações inválidas');
      // Valida tudo antes de escrever o primeiro ficheiro.
      const lista = pedido.alteracoes.map((a) => ({ ...a, ...caminhoSeguro(raiz, a.caminho, pastas) }));
      for (const a of lista) {
        if (a.apagar) {
          await rm(a.absoluto, { force: true });
        } else {
          await mkdir(path.dirname(a.absoluto), { recursive: true });
          if (typeof a.base64 === 'string') await writeFile(a.absoluto, Buffer.from(a.base64, 'base64'));
          else if (typeof a.texto === 'string') await writeFile(a.absoluto, a.texto, 'utf8');
          else throw new Error('Alteração sem conteúdo');
        }
      }
      return { gravados: lista.length };
    }
    default:
      throw new Error('Operação desconhecida');
  }
}

/** Liga o serviço /__painel/fs ao servidor de desenvolvimento (só existe em `astro dev`). */
export function ligarPonteLocal(server, raiz, pastas) {
  server.middlewares.use('/__painel/fs', (req, res) => {
    const recusar = (estado, msg) => {
      res.statusCode = estado;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ erro: msg }));
    };
    if (
      req.method !== 'POST' ||
      !LOOPBACK.has(req.socket.remoteAddress ?? '') ||
      req.headers['x-painel-local'] !== '1' ||
      req.headers.origin !== undefined ||
      !String(req.headers['content-type'] ?? '').startsWith('application/json')
    ) {
      return recusar(403, 'Recusado');
    }
    const partes = [];
    let tamanho = 0;
    req.on('data', (c) => {
      tamanho += c.length;
      if (tamanho > LIMITE_PEDIDO) req.destroy();
      else partes.push(c);
    });
    req.on('end', async () => {
      try {
        const resposta = await executar(raiz, JSON.parse(Buffer.concat(partes).toString('utf8')), pastas);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(resposta));
      } catch (e) {
        recusar(400, e instanceof Error ? e.message : 'Erro');
      }
    });
  });
}
