/* npm test: quem pode apagar entradas das coleções, e o que impede de apagar. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { definirPainel } from '../config.js';
import { preparar } from './ajuda/painel.mjs';

const { colecoes, paraPapel } = await import('../src/nucleo/colecoes.ts');
const { quemUsa } = await import('../src/nucleo/itens.ts');
const { obterArmazem } = await import('../src/nucleo/armazem/index.ts');
const { config } = await import('virtual:painel/config');
const colecao = (nome) => colecoes().find((c) => c.nome === nome);

test('por omissão só o administrador apaga; com apagar: true também o editor', () => {
  const pode = (nome) => [true, false].map((admin) => paraPapel(colecao(nome), admin, false).apagar);
  assert.deepEqual(pode('artigos'), [true, false]);
  assert.deepEqual(pode('barcos'), [true, true]);
});

test('apagar: false e as coleções de um só ficheiro não deixam apagar a ninguém', async () => {
  const { lerColecao } = await import('../src/nucleo/colecoes.ts');
  const vazio = { ficheiros: async () => [] };
  const original = config.colecoes.definidas.artigos;
  for (const pistas of [{ campos: {}, apagar: false }, { campos: {}, unico: 'site', apagar: true }]) {
    config.colecoes.definidas.artigos = pistas;
    const { colecao: c } = await lerColecao(vazio, colecao('artigos'));
    assert.deepEqual([true, false].map((admin) => paraPapel(c, admin, false).apagar), [false, false]);
  }
  config.colecoes.definidas.artigos = original;
  assert.throws(() => definirPainel({ site: { nome: 'x' }, colecoes: { a: { apagar: 'sim' } } }), /apagar é true ou false/);
});

test('uma entrada ainda usada diz por quem; as próprias fotografias não contam', async (t) => {
  preparar(t, {
    ficheiros: {
      'src/content/equipa/ana.yaml': 'nome: "Ana"\n',
      'src/content/equipa/rui.yaml': 'nome: "Rui"\n',
      'src/content/artigos/um.yaml': 'titulo: "Um"\nautor: "ana"\n',
      'src/content/casas/praia.yaml': 'titulo: "Praia"\nresponsavel: "ana"\n',
      'src/content/fotografias/praia/01.yaml': 'casa: "praia"\n',
    },
  });
  const armazem = obterArmazem(new URL('https://site.exemplo/painel'));
  const usos = await quemUsa(armazem, 'src/content/equipa/ana.yaml');
  assert.deepEqual(usos.map((u) => u.nome).sort(), ['Praia', 'Um']);
  assert.deepEqual(await quemUsa(armazem, 'src/content/equipa/rui.yaml'), []);
  assert.deepEqual(await quemUsa(armazem, 'src/content/casas/praia.yaml'), []);
});

test('uma referência a uma coleção que o painel não conhece também impede de apagar', async (t) => {
  preparar(t, { ficheiros: { 'src/content/equipa/ana.yaml': 'nome: "Ana"\n', 'src/content/artigos/um.yaml': 'titulo: "Um"\nrevisores: ["rui", "ana"]\n' } });
  const usos = await quemUsa(obterArmazem(new URL('https://site.exemplo/painel')), 'src/content/equipa/ana.yaml');
  assert.deepEqual(usos.map((u) => u.nome), ['Um']);
});
