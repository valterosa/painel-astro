/* npm test: o HTML e as ligações perigosas dos .md não chegam às páginas nem se guardam no painel. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { satteri } from '@astrojs/markdown-satteri';
import { enderecoSeguro, protegerMarkdown } from '../src/markdown-seguro.js';
import { temHtml } from '../src/nucleo/markdown.ts';

const RAIZ = '/site/';
const processador = satteri();
assert.equal(protegerMarkdown(processador, RAIZ, ['src/content/']), true);
const renderer = await processador.createRenderer({ syntaxHighlight: false });
const gerar = async (md, ficheiro = '/site/src/content/a/b.md') => (await renderer.render(md, { fileURL: ficheiro && pathToFileURL(ficheiro) })).code;

const COM_HTML = [
  '<script>\nalert(1)\n\nalert(2)\n</script>',
  'Olá <b onclick="x()">mundo</b>',
  '<div>\n*um*\n\n</div>',
  '- <img src=x onerror=alert(1)>',
  '> <iframe src="x"></iframe>',
  '| a |\n|---|\n| <i>x</i> |',
  'nota[^1]\n\n[^1]: <u>n</u>',
  '# <svg/onload=alert(1)>',
  '[<b>x</b>](/a)',
  '*<b>x</b>*',
  '<!-- a --> <script>x()</script>',
];
const COM_LIGACAO = [
  '[a](javascript:alert(1))',
  '[a](<javascript:alert(1)>)',
  '[c][r]\n\n[r]: JavaScript:alert(1)',
  '<javascript:alert(1)>',
  '![i](data:text/html,x)',
  '[a](vbscript:x)',
];
const NORMAIS = [
  'T3 com 120 m² < 150 m² e > 100 m².',
  'Texto **forte**, *leve* e [ligação](https://a.pt "t").',
  '<https://a.pt> e <a@b.pt>',
  'O preço: 100 000 €; dados: ver [aqui](/dados#x).',
  'Escreva `<b>` assim.',
  '```html\n<b>x</b>\n```',
  'Com barra: \\<b>',
  'Antes <!-- nota --> depois',
];

test('o HTML passa a texto', async () => {
  for (const md of COM_HTML) {
    const html = await gerar(md);
    assert.doesNotMatch(html, /<(script|b|div|img|iframe|i|u|svg)\b/, md);
    assert.match(html, /&lt;/, md);
  }
});

test('as ligações que correm código ficam sem destino', async () => {
  for (const md of [...COM_LIGACAO, '[a](&#106;avascript:alert(1))', '[a](<java&#10;script:alert(1)>)']) {
    assert.doesNotMatch(await gerar(md), /(href|src)="[^"]*script|(href|src)="data:/i, md);
  }
});

test('o Markdown normal fica igual ao do Astro', async () => {
  const semProtecao = await satteri().createRenderer({ syntaxHighlight: false });
  for (const md of NORMAIS.slice(0, -1)) assert.equal(await gerar(md), (await semProtecao.render(md)).code, md);
  assert.doesNotMatch(await gerar('Antes <!-- nota --> depois'), /nota/);
});

test('só mexe nas pastas do painel', async () => {
  assert.match(await gerar('a <b>x</b>', '/site/src/pages/x.md'), /<b>/);
  assert.match(await gerar('a <b>x</b>', '/outro/src/content/x.md'), /<b>/);
  assert.doesNotMatch(await gerar('a <b>x</b>', null), /<b>/);
});

test('endereços', () => {
  for (const u of ['/a', 'a/b.jpg', '#x', '?a=b:c', 'https://a.pt', 'mailto:a@b.pt', 'tel:+351', '']) assert.ok(enderecoSeguro(u), u);
  for (const u of ['javascript:x', ' JAVASCRIPT:x', 'java\tscript:x', '\u0001javascript:x', 'data:x', 'file:///x']) assert.ok(!enderecoSeguro(u), u);
});

test('um processador desconhecido é assinalado', () => {
  assert.equal(protegerMarkdown({ name: 'outro', options: {} }, RAIZ, []), false);
});

test('temHtml ao guardar', () => {
  for (const md of [...COM_HTML, ...COM_LIGACAO]) assert.ok(temHtml(md), md);
  for (const md of NORMAIS) assert.ok(!temHtml(md), md);
});
