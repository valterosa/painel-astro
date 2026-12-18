/* npm test: o módulo de listagens (referência, galeria, filtros, publicação com as fotografias). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { definirPainel } from '../config.js';
import { pedir, preparar, registos, ROTAS } from './ajuda/painel.mjs';

const { obterArmazem } = await import('../src/nucleo/armazem/index.ts');
const { itensPorPublicar } = await import('../src/nucleo/itens.ts');
const col = await import('../src/nucleo/colecoes.ts');
const lst = await import('../src/nucleo/listagem.ts');

const barcos = col.colecoes().find((c) => c.nome === 'barcos');
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]).toString('base64');
const foto = (n, ordem, barco = 'gaivota') => `barco: ${barco}\nordem: ${ordem}\nimagem: ../../../assets/barcos/${barco}/0${n}.jpg\nalt: Foto ${n}\n`;
const BASE = {
  'src/content/barcos/gaivota.yaml': 'nome: Gaivota\nporto: Sines\nreferencia: B-007\nentrada: 2026-01-02\npreco: 1500\n',
  'src/content/barcos/vento.yaml': 'nome: Vento\nporto: Faro\nreferencia: B-009\nentrada: 2026-02-02\nestado: vendido\nvisivel: false\n',
  'src/content/fotos_barcos/gaivota/01.yaml': foto(1, 2),
  'src/content/fotos_barcos/gaivota/02.yaml': foto(2, 1),
  'src/content/fotos_barcos/vento/01.yaml': `barco: vento\nordem: 1\nimagem: ../../../assets/partilhadas/mar.jpg\nalt: Mar\n`,
  'src/assets/barcos/gaivota/01.jpg': '1',
  'src/assets/barcos/gaivota/02.jpg': '2',
  'src/assets/partilhadas/mar.jpg': 'm',
};
const site = (t) => {
  const { github } = preparar(t, { ficheiros: BASE });
  const armazem = obterArmazem(new URL('https://site.exemplo/painel'));
  const galeria = async (corpo) => {
    const r = (await pedir('/painel/api/galeria', { metodo: 'POST', json: { colecao: 'barcos', entrada: 'gaivota', ...corpo } })).resposta;
    return [r.status, await r.json()];
  };
  const ler = async () => {
    const { colecao, entradas } = await col.lerColecao(armazem, barcos);
    return { colecao, entradas, entrada: (id) => entradas.find((e) => e.id === id) };
  };
  return { github, armazem, galeria, ler, fotos: async (id) => lst.lerFotografias(armazem, barcos, id) };
};
const formulario = (valores) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(valores)) for (const x of [v].flat()) f.append(k, x);
  return f;
};

test('configuração: a galeria sai do menu e fica ligada à publicação da entrada', () => {
  const c = (colecoes) => () => definirPainel({ site: { nome: 'X' }, colecoes });
  const galeria = { colecao: 'fotos', campo: 'casa' };
  const ok = c({ casas: { listagem: { galeria } } })();
  assert.ok(ok.colecoes.excluir.includes('fotos'));
  assert.deepEqual(ok.itens['src/content/casas'].relacionados, [{ pasta: 'src/content/fotos', campo: 'casa' }]);
  assert.throws(c({ a: { listagem: { galeria } }, b: { listagem: { galeria } } }), /repetida/);
  assert.throws(c({ casas: { listagem: { galeria } }, fotos: {} }), /galeria de uma listagem/);
  assert.throws(c({ casas: { listagem: { estado: { campo: 'e', cores: { vendido: 'azul' } } } } }), /cores/);
  assert.throws(c({ casas: { unico: 'x', listagem: {} } }), /listagem/);
  assert.ok(ROTAS.some((r) => r.pattern === '/painel/api/galeria'));
  assert.ok(!registos(definirPainel({ site: { nome: 'X' } })).rotas.some((r) => r.pattern === '/painel/api/galeria'));
});

test('uma entrada nova recebe a referência seguinte e a data, que não se editam', async (t) => {
  const { entradas } = await site(t).ler();
  assert.deepEqual(entradas.map((e) => e.id), ['vento', 'gaivota']); // mais recentes primeiro
  assert.deepEqual(lst.valoresDoPainel(barcos, entradas, new Date('2026-12-18T10:00:00Z')), { referencia: 'B-010', entrada: '2026-12-18' });
  assert.deepEqual(lst.valoresDoPainel(barcos, [], new Date('2026-12-18T10:00:00Z')).referencia, 'B-001');
  for (const n of ['referencia', 'entrada']) assert.equal(barcos.campos.find((c) => c.nome === n).tipo, 'oculto');
});

test('formulário: números, escolhas, maiúsculas e caixas ligadas por omissão', async (t) => {
  const s = site(t);
  const { colecao, entrada } = await s.ler();
  const r = col.lerFormulario(colecao, formulario({ nome: 'Gaivota', porto: 'Sines', preco: '150.000', matricula: ' ab1 ', extras: ['vela', 'inventado'], estado: 'vendido' }), entrada('gaivota'), 'pt');
  assert.deepEqual(r.erros, {});
  assert.equal(r.valores.preco, 150000);
  assert.equal(r.valores.matricula, 'AB1');
  assert.deepEqual(r.valores.extras, ['vela']);
  // "visivel" é true por omissão no esquema: desligada, tem de ficar escrita.
  assert.equal(r.valores.visivel, false);
  for (const preco of ['1500,5', '0', 'caro']) assert.ok(col.lerFormulario(colecao, formulario({ nome: 'G', porto: 'S', preco }), entrada('gaivota'), 'pt').erros.preco, preco);
});

test('filtros: só os valores que existem, com os nomes da config', async (t) => {
  const { entradas } = await site(t).ler();
  const f = (l) => lst.filtrosDe(barcos, entradas.map((e) => e.dados), l);
  assert.deepEqual(f('pt').map((x) => [x.campo, x.opcoes.map((o) => o.nome)]), [['porto', ['Faro', 'Sines']], ['estado', ['Disponível', 'Vendido']]]);
  assert.deepEqual(f('en')[1].opcoes.map((o) => o.nome), ['Available', 'Sold']);
  assert.equal(lst.precoDe(barcos, { preco: 150000 }, 'pt').replace(/\s/g, ' '), '150 000 €');
  assert.equal(lst.precoDe(barcos, {}, 'en'), 'Price on request');
});

test('galeria: carregar, ordenar e apagar', async (t) => {
  const s = site(t);
  assert.deepEqual((await s.fotos('gaivota')).map((f) => f.id), ['gaivota/02', 'gaivota/01']);
  assert.deepEqual(await s.galeria({ acao: 'carregar', ficheiros: [{ base64: JPG }] }), [200, { ok: true, total: 3 }]);
  let fotos = await s.fotos('gaivota');
  assert.deepEqual([fotos[2].id, fotos[2].ordem, fotos[2].imagem, fotos[2].dados.alt], ['gaivota/03', 3, 'src/assets/barcos/gaivota/03.jpg', 'Gaivota, fotografia 3']);

  const ordem = (ids) => ({ acao: 'ordenar', fotos: ids.map((n) => ({ id: `gaivota/0${n}`, alt: n === 3 ? 'Proa' : '', alt_en: n === 3 ? 'Bow' : '' })) });
  assert.equal((await s.galeria(ordem([3, 1, 2])))[0], 200);
  fotos = await s.fotos('gaivota');
  assert.deepEqual(fotos.map((f) => [f.id, f.dados.alt, f.dados.alt_en]), [['gaivota/03', 'Proa', 'Bow'], ['gaivota/01', 'Foto 1', undefined], ['gaivota/02', 'Foto 2', undefined]]);
  // Falta uma, ou vem repetida: outra pessoa mudou a galeria.
  assert.equal((await s.galeria(ordem([3, 1])))[0], 409);
  assert.equal((await s.galeria(ordem([3, 1, 1])))[0], 409);

  assert.equal((await s.galeria({ acao: 'apagar', id: 'gaivota/01' }))[0], 200);
  assert.deepEqual((await s.fotos('gaivota')).map((f) => f.id), ['gaivota/03', 'gaivota/02']);
  assert.ok((await s.armazem.estado()).pendentes.includes('src/assets/barcos/gaivota/01.jpg'));

  // As fotografias novas publicam-se com o barco.
  const itens = await itensPorPublicar(s.armazem, await s.armazem.estado());
  assert.equal(itens.length, 1);
  assert.equal(itens[0].caminho, 'src/content/barcos/gaivota.yaml');
});

test('galeria: recusa o que não é desta listagem ou não é uma imagem', async (t) => {
  const s = site(t);
  const estado = async (corpo) => (await s.galeria(corpo))[0];
  assert.equal(await estado({ acao: 'apagar', id: 'vento/01' }), 404);
  assert.equal(await estado({ acao: 'apagar', id: 'gaivota/01', entrada: '../equipa' }), 404);
  assert.equal(await estado({ acao: 'carregar', entrada: 'nenhum', ficheiros: [{ base64: JPG }] }), 404);
  assert.equal(await estado({ acao: 'apagar', colecao: 'equipa', id: 'x' }), 404);
  assert.equal(await estado({ acao: 'carregar', ficheiros: [] }), 400);
  assert.equal(await estado({ acao: 'carregar', ficheiros: [{ base64: Buffer.from('<svg onload=x>').toString('base64') }] }), 400);
  assert.equal(await estado({ acao: 'outra' }), 400);
  assert.deepEqual((await s.armazem.estado()).pendentes.length, 0);
});

test('apagar uma entrada leva as fotografias, menos as imagens de outras pastas', async (t) => {
  const s = site(t);
  const caminhos = async (id) => lst.alteracoesApagarFotos(barcos, id, await s.fotos(id)).map((a) => a.caminho);
  assert.deepEqual(await caminhos('gaivota'), ['src/content/fotos_barcos/gaivota/02.yaml', 'src/assets/barcos/gaivota/02.jpg', 'src/content/fotos_barcos/gaivota/01.yaml', 'src/assets/barcos/gaivota/01.jpg']);
  assert.deepEqual(await caminhos('vento'), ['src/content/fotos_barcos/vento/01.yaml']);
});
