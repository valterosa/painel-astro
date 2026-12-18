/* npm test: "Mostrar no menu", o nome no menu e a ordem das páginas. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { definirPainel } from '../config.js';
import { pedir, preparar } from './ajuda/painel.mjs';

const { itensMenu } = await import('../src/blocos/index.ts');
const { lerPaginas, moverPagina } = await import('../src/nucleo/paginas.ts');
const { config } = await import('virtual:painel/config');
const { obterArmazem } = await import('../src/nucleo/armazem/index.ts');

const yaml = (nome, caminho, ordem, extra = '') => `_nome: "${nome}"\n_caminho: "${caminho}"\n${ordem ? `_ordem: "${ordem}"\n` : ''}${extra}seo_titulo: "${nome}"\nblocos:\n  - tipo: "texto"\n    id: "topo"\n    titulo: "${nome}"\n`;
const f = (id) => `src/content/paginas/${id}.yaml`;

test('itensMenu: só as ligadas, pela ordem, com o nome na língua pedida', () => {
  const paginas = [
    { data: { _nome: 'Sobre', _caminho: '/sobre', _ordem: '10', _menu: true, _menu_nome: 'Sobre nós', _menu_nome_en: 'About us' } },
    { data: { _nome: 'Início', _caminho: '/', _ordem: '2', _menu: true } },
    { data: { _nome: 'Escondida', _caminho: '/x', _ordem: '1' } },
  ];
  assert.deepEqual(itensMenu(paginas, 'en'), [{ nome: 'Início', caminho: '/' }, { nome: 'About us', caminho: '/sobre' }]);
  assert.equal(itensMenu(paginas, 'fr')[1].nome, 'Sobre nós');
});

test('mover troca só duas páginas; com ordens repetidas ou em falta, numera de novo', async (t) => {
  const mover = async (ordens, id, sentido) => {
    preparar(t, { ficheiros: Object.fromEntries(ordens.map((o, i) => ['abc'[i], o]).map(([x, o]) => [f(x), yaml(x, `/${x}`, o)])) });
    const r = moverPagina(await lerPaginas(obterArmazem(new URL('https://site.exemplo/painel'))), id, sentido);
    return Object.fromEntries(r.map((a) => [a.caminho.at(-6), a.texto.match(/_ordem: "(.*)"/)[1]]));
  };
  assert.deepEqual(await mover(['1', '5', '9'], 'c', -1), { b: '9', c: '5' });
  assert.deepEqual(await mover(['1', '5', '9'], 'a', -1), {});
  assert.deepEqual(await mover(['1', '5', '9'], 'c', 1), {});
  assert.deepEqual(await mover(['1', '1', ''], 'c', -1), { b: '3', c: '2' });
});

test('o editor grava o menu quando o site o usa; senão fica o que estava no ficheiro', async (t) => {
  const { github } = preparar(t, { ficheiros: { [f('sobre')]: yaml('Sobre', '/sobre', '2', '_menu: true\n_menu_nome: "Antes"\n') } });
  const guardar = (extra) => pedir('/painel/api/paginas', { metodo: 'POST', json: { id: 'sobre', pagina: { _nome: 'Sobre', _caminho: '/sobre', seo_titulo: 'Novo', blocos: [{ tipo: 'texto', id: 'topo', titulo: 'Sobre' }], ...extra } } });
  const ler = () => github.ler('painel-rascunho', f('sobre'));

  assert.equal(config.paginas.menu, false);
  await guardar({});
  assert.match(ler(), /_menu: true\n_menu_nome: "Antes"/);

  config.paginas.menu = true;
  t.after(() => (config.paginas.menu = false));
  await guardar({ _menu: true, _menu_nome: ' Sobre   nós ', _menu_nome_en: 'About' });
  assert.match(ler(), /_menu: true\n_menu_nome: "Sobre nós"/);
  assert.match(ler(), /_menu_nome_en: "About"/);
  await guardar({ _menu: 'sim' });
  assert.doesNotMatch(ler(), /_menu/);
  assert.throws(() => definirPainel({ site: { nome: 'x' }, paginas: { menu: 'sim' } }), /paginas\.menu é true ou false/);
});

test('uma página guarda-se no endereço reservado onde já estava, mas não se muda para lá', async (t) => {
  const { reservados } = config.paginas;
  config.paginas.reservados = ['/barcos/'];
  t.after(() => (config.paginas.reservados = reservados));
  preparar(t, { ficheiros: { [f('barcos')]: yaml('Barcos', '/barcos', '1'), [f('sobre')]: yaml('Sobre', '/sobre', '2') } });
  const guardar = async (id) => (await pedir('/painel/api/paginas', { metodo: 'POST', json: { id, pagina: { _nome: 'X', _caminho: '/barcos', seo_titulo: 'X', blocos: [] } } })).resposta.status;
  assert.equal(await guardar('barcos'), 200);
  assert.equal(await guardar('sobre'), 400);
});
