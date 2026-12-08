/*
 * Verificação dos textos das páginas, antes de cada build (a integração chama-a em astro:build:start).
 *
 * Garante que tudo o que se escreve nas páginas fica editável no painel → Textos:
 *  1. os componentes em src/components/paginas/ não têm texto escrito diretamente
 *     (os textos vêm de v('chave') e ficam marcados com m('chave'));
 *  2. cada ficheiro em src/content/paginas/ tem nome e endereço para o menu do editor,
 *     tem o seu componente e não tem textos em português vazios.
 *
 * Se falhar, diz o ficheiro, a linha e o que fazer. Exceções (nomes de marca, que não se traduzem):
 * textos.permitidos na config do painel.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

/** Atributos e propriedades que levam texto visível ou lido em voz alta. */
const ATRIBUTOS_TEXTO = ['alt', 'title', 'aria-label', 'placeholder', 'titulo', 'texto', 'sub', 'botao', 'olho', 'conduz', 'antes', 'textoLigacao', 'descricao', 'nome', 'legenda', 'label', 'valor', 'sobre'];

const temLetras = (s) => /\p{L}{2,}/u.test(s);
/** Nomes internos (chaves, ícones, variantes): minúsculas sem espaços nem acentos, ex.: "faixa_olho", "seta". */
const eIdentificador = (s) => /^[a-z][a-z0-9_-]*$/.test(s);

/** Apaga (com espaços, para manter as linhas) as partes do ficheiro que não são HTML da página. */
function soMarcacao(fonte) {
  const branco = (m) => m.replace(/[^\n]/g, ' ');
  return fonte
    .replace(/^---\n[\s\S]*?\n---\n/, branco) // código do componente
    .replace(/<script\b[\s\S]*?<\/script>/g, branco)
    .replace(/<style\b[\s\S]*?<\/style>/g, branco)
    .replace(/<!--[\s\S]*?-->/g, branco)
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, branco);
}

const linhaDe = (texto, indice) => texto.slice(0, indice).split('\n').length;

/**
 * @param {string} RAIZ pasta do site
 * @param {import('../config').ConfigCompleta} config
 * @returns {{ erros: string[], mensagem: string }}
 */
export function verificarTextos(RAIZ, config) {
const textos = config.textos;
const PASTA_COMPONENTES = path.join(RAIZ, textos.componentes);
const PASTA_TEXTOS = path.join(RAIZ, 'src/content', textos.paginas);
const PERMITIDOS = new Set(textos.permitidos);
const outras = config.linguas.conteudo.filter((l) => l !== config.linguas.principal);
const SUFIXO = new RegExp(`_(${outras.join('|') || '$^'})$`);
// Com páginas feitas de blocos (config paginas), cada página não tem componente próprio: os textos
// estão dentro de `blocos` e o esquema da coleção valida os tipos.
const comBlocos = Boolean(config.paginas);
const erros = [];
const relativo = (f) => path.relative(RAIZ, f);

/* ---------- 1. componentes das páginas ---------- */

const componentes = fs.existsSync(PASTA_COMPONENTES) ? fs.readdirSync(PASTA_COMPONENTES).filter((f) => f.endsWith('.astro')) : [];
for (const nome of componentes) {
  const ficheiro = path.join(PASTA_COMPONENTES, nome);
  const marcacao = soMarcacao(fs.readFileSync(ficheiro, 'utf8'));

  // Texto entre etiquetas: <p>Olá</p>
  for (const m of marcacao.matchAll(/>([^<>{}]+)</g)) {
    const texto = m[1].trim();
    if (temLetras(texto) && !PERMITIDOS.has(texto)) {
      erros.push(`${relativo(ficheiro)}:${linhaDe(marcacao, m.index)}  texto escrito no código: "${texto.slice(0, 60)}"`);
    }
  }
  // Atributos com texto: alt="…", titulo="…"; e propriedades em objetos: { nome: '…' }
  const atributos = ATRIBUTOS_TEXTO.join('|');
  const padroes = [new RegExp(`\\b(${atributos})="([^"]*)"`, 'g'), new RegExp(`\\b(${atributos})\\s*:\\s*'([^']*)'`, 'g')];
  for (const padrao of padroes) {
    for (const m of marcacao.matchAll(padrao)) {
      if (temLetras(m[2]) && !eIdentificador(m[2]) && !PERMITIDOS.has(m[2])) {
        erros.push(`${relativo(ficheiro)}:${linhaDe(marcacao, m.index)}  ${m[1]} escrito no código: "${m[2].slice(0, 60)}"`);
      }
    }
  }
}

/* ---------- 2. ficheiros de textos ---------- */

const ficheirosTextos = fs.existsSync(PASTA_TEXTOS) ? fs.readdirSync(PASTA_TEXTOS).filter((f) => f.endsWith('.yaml')) : [];
const caminhos = new Map();
for (const nome of ficheirosTextos) {
  const ficheiro = path.join(PASTA_TEXTOS, nome);
  const id = nome.replace(/\.yaml$/, '');
  let dados;
  try {
    dados = parse(fs.readFileSync(ficheiro, 'utf8')) ?? {};
  } catch (e) {
    erros.push(`${relativo(ficheiro)}  não é um YAML válido: ${e.message.split('\n')[0]}`);
    continue;
  }
  if (!/^[a-z0-9-]+$/.test(id)) erros.push(`${relativo(ficheiro)}  o nome do ficheiro só pode ter letras minúsculas, algarismos e hífens`);
  if (!dados._nome) erros.push(`${relativo(ficheiro)}  falta _nome (nome da página no menu do editor)`);
  if (typeof dados._caminho !== 'string' || !dados._caminho.startsWith('/')) {
    erros.push(`${relativo(ficheiro)}  falta _caminho (endereço da página na língua principal, ex.: "/vender-imovel")`);
  } else if (caminhos.has(dados._caminho)) {
    erros.push(`${relativo(ficheiro)}  o _caminho "${dados._caminho}" já é usado por ${caminhos.get(dados._caminho)}`);
  } else {
    caminhos.set(dados._caminho, nome);
  }
  const componente = id.charAt(0).toUpperCase() + id.slice(1).replace(/-(.)/g, (_, l) => l.toUpperCase());
  if (!comBlocos && !componentes.includes(`${componente}.astro`)) {
    erros.push(`${relativo(ficheiro)}  falta o componente ${textos.componentes}/${componente}.astro`);
  }
  for (const [chave, valor] of Object.entries(dados)) {
    if (chave.startsWith('_')) continue;
    if (comBlocos && chave === 'seo_imagem') continue;
    if (comBlocos && chave === 'blocos') {
      if (!Array.isArray(valor)) {
        erros.push(`${relativo(ficheiro)}  "blocos" tem de ser uma lista`);
        continue;
      }
      valor.forEach((b, i) => {
        if (!b || typeof b !== 'object' || typeof b.tipo !== 'string' || typeof b.id !== 'string') {
          erros.push(`${relativo(ficheiro)}  o bloco ${i + 1} precisa de "tipo" e "id"`);
          return;
        }
        for (const k of Object.keys(b)) {
          const base = k.replace(SUFIXO, '');
          if (base !== k && !(base in b)) erros.push(`${relativo(ficheiro)}  bloco "${b.id}": "${k}" é uma tradução de "${base}", que não existe`);
        }
      });
      continue;
    }
    if (typeof valor !== 'string') {
      erros.push(`${relativo(ficheiro)}  "${chave}" tem de ser um texto (entre aspas)`);
      continue;
    }
    const base = chave.replace(SUFIXO, '');
    if (base === chave && !valor.trim()) erros.push(`${relativo(ficheiro)}  "${chave}" está vazio na língua principal`);
    if (base !== chave && !(base in dados)) erros.push(`${relativo(ficheiro)}  "${chave}" é uma tradução de "${base}", que não existe`);
  }
}

const sufixos = outras.map((l) => `_${l}`).join(', ');
if (erros.length > 0) {
  const mensagem = [
    `✗ Textos das páginas: ${erros.length} problema(s)`,
    ...erros.map((e) => `  ${e}`),
    '',
    `Os textos das páginas têm de estar em src/content/${textos.paginas}/<página>.yaml (${config.linguas.principal}${sufixos ? ` e ${sufixos}` : ''}),`,
    "para se poderem editar no painel → Textos. No componente, use v('chave') para o texto e",
    "{...m('chave')} no elemento que o mostra.",
  ].join('\n');
  return { erros, mensagem };
}
return { erros, mensagem: `✓ Textos das páginas: ${componentes.length} componentes e ${ficheirosTextos.length} ficheiros de textos verificados.` };
}
