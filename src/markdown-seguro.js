/*
 * O Astro deixa passar para a página o HTML escrito num .md. Como esses ficheiros se editam no painel,
 * aqui o HTML passa a texto (vê-se "<b>" escrito) e as ligações que correm código ficam sem destino.
 * Só mexe nos ficheiros das pastas que o painel pode gravar (armazem.pastas).
 */
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dentroDasPastas, limparCaminho } from './nucleo/armazem/caminhos.js';

const ESQUEMAS = new Set(['http', 'https', 'mailto', 'tel', 'sms']);
/** Nós do Markdown que só aceitam blocos: o texto solto precisa de um parágrafo. */
const DE_BLOCOS = new Set(['root', 'blockquote', 'listItem', 'footnoteDefinition']);

/** Endereço relativo, âncora ou de um esquema conhecido. O browser ignora espaços e controlos no esquema. */
export function enderecoSeguro(url) {
  // eslint-disable-next-line no-control-regex
  const esquema = /^([a-z][a-z0-9+.-]*):/i.exec(String(url ?? '').replace(/[\u0000- \u007f- ]/g, ''));
  return !esquema || ESQUEMAS.has(esquema[1].toLowerCase());
}

/** O que fica no lugar de um nó de HTML: nada, se for só um comentário, ou o próprio código como texto. */
function substituto(html, pai) {
  if (/^\s*<!--[\s\S]*-->\s*$/.test(html)) return [];
  const texto = { type: 'text', value: html };
  return [DE_BLOCOS.has(pai) ? { type: 'paragraph', children: [texto] } : texto];
}

// Uma imagem não pode ficar com "#": o Astro procurava um ficheiro com esse nome.
const semDestino = (tipo) => (tipo === 'image' ? '' : '#');

/** Plugin para o processador por omissão do Astro (Sätteri). */
function pluginSatteri(aplica) {
  const endereco = (no, ctx) => {
    if (aplica(ctx.fileURL) && !enderecoSeguro(no.url)) ctx.setField(no, 'url', semDestino(no.type));
  };
  return {
    name: 'painel-astro:markdown-seguro',
    html(no, ctx) {
      if (aplica(ctx.fileURL)) ctx.replaceNode(no, substituto(no.value, ctx.parent(no)?.type));
    },
    link: endereco,
    image: endereco,
    definition: endereco,
  };
}

/** O mesmo para o `unified()` de @astrojs/markdown-remark. */
function pluginRemark(aplica) {
  const percorrer = (no) => {
    if (!no.children) return;
    no.children = no.children.flatMap((filho) => {
      if (filho.type === 'html') return substituto(filho.value, no.type);
      if (['link', 'image', 'definition'].includes(filho.type) && !enderecoSeguro(filho.url)) filho.url = semDestino(filho.type);
      percorrer(filho);
      return [filho];
    });
  };
  return function painelMarkdownSeguro() {
    return (arvore, ficheiro) => {
      if (aplica(ficheiro?.path)) percorrer(arvore);
    };
  };
}

/**
 * Acrescenta a proteção ao processador de Markdown do site, antes dos plugins dele (o HTML que esses
 * plugins criem é do site e fica). Devolve false se não conhecer o processador.
 */
export function protegerMarkdown(processador, raiz, pastas) {
  const aplica = (ficheiro) => {
    if (!ficheiro) return true; // sem caminho não se sabe de onde vem: protege
    const absoluto = ficheiro instanceof URL || String(ficheiro).startsWith('file:') ? fileURLToPath(ficheiro) : String(ficheiro);
    const caminho = limparCaminho(relative(raiz, absoluto).replaceAll('\\', '/'));
    return caminho !== null && dentroDasPastas(caminho, pastas);
  };
  const opcoes = processador?.options;
  if (processador?.name === 'satteri' && Array.isArray(opcoes?.mdastPlugins)) {
    opcoes.mdastPlugins.unshift(pluginSatteri(aplica));
    return true;
  }
  if (processador?.name === 'unified' && Array.isArray(opcoes?.remarkPlugins)) {
    opcoes.remarkPlugins.unshift(pluginRemark(aplica));
    return true;
  }
  return false;
}
