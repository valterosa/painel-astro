import { Document, isMap, parseDocument } from 'yaml';

/*
 * Leitura e escrita de ficheiros de conteúdo (YAML, Markdown com frontmatter, JSON).
 * Ao editar, o YAML existente é alterado campo a campo, por isso a formatação e a ordem dos
 * campos que não mudam ficam como estavam.
 */

// doubleQuotedAsJSON mantém o texto entre aspas como está nos ficheiros (\n em vez de quebras de linha).
export const OPCOES_YAML = { lineWidth: 0, doubleQuotedAsJSON: true } as const;

export type Dados = Record<string, unknown>;

/* ---------- utilitários ---------- */

export const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n?---\r?\n?([\s\S]*)$/;

export function separar(texto: string): { yaml: string; corpo: string } {
  const m = FRONTMATTER.exec(texto);
  return m ? { yaml: m[1] ?? '', corpo: (m[2] ?? '').replace(/^\s*\n/, '').trimEnd() } : { yaml: '', corpo: texto.trim() };
}

export function objeto(yaml: string): Dados {
  const valor: unknown = parseDocument(yaml).toJS();
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Dados) : {};
}

/** Resolve um caminho relativo (como "../../../assets/x.jpg") a partir da pasta de um ficheiro. */
export function resolver(ficheiro: string, relativo: string): string {
  const partes = ficheiro.split('/').slice(0, -1);
  for (const p of relativo.split('/')) {
    if (p === '..') partes.pop();
    else if (p !== '.' && p !== '') partes.push(p);
  }
  return partes.join('/');
}

/** Caminho relativo de `destino` visto a partir da pasta de `ficheiro`. */
export function relativo(ficheiro: string, destino: string): string {
  const de = ficheiro.split('/').slice(0, -1);
  const para = destino.split('/');
  let i = 0;
  while (i < de.length && i < para.length - 1 && de[i] === para[i]) i++;
  return [...Array(de.length - i).fill('..'), ...para.slice(i)].join('/');
}

export function slugificar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export const vazio = (v: unknown) =>
  v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

/** Aplica os valores a um documento YAML existente: altera, acrescenta ou retira campos. */
export function aplicar(doc: Document, valores: Dados) {
  if (!isMap(doc.contents)) doc.contents = doc.createNode({}) as typeof doc.contents;
  const atual = (doc.toJS() ?? {}) as Dados;
  for (const [chave, valor] of Object.entries(valores)) {
    if (vazio(valor)) {
      if (chave in atual) doc.delete(chave);
    } else if (JSON.stringify(atual[chave]) !== JSON.stringify(valor)) {
      // Só reescreve o campo que mudou; os outros mantêm a formatação original.
      doc.set(chave, valor);
    }
  }
}

/* ---------- ficheiros YAML e JSON ---------- */

export function lerYaml(texto: string): Dados {
  return objeto(texto);
}

/** Texto de um ficheiro .yaml com os novos valores; só os campos que mudam são reescritos. */
export function textoYaml(original: string | null, valores: Dados): string {
  const doc = original === null ? new Document({}) : parseDocument(original);
  aplicar(doc, valores);
  return doc.toString(OPCOES_YAML);
}

/**
 * Como textoYaml, mas as chaves podem apontar para um campo de um bloco: "blocos.<id>.<campo>".
 * O bloco é procurado pelo id; os outros blocos e campos ficam como estão.
 */
export function textoYamlBlocos(original: string, valores: Dados): string {
  const doc = parseDocument(original);
  const simples: Dados = {};
  for (const [chave, valor] of Object.entries(valores)) {
    const m = /^blocos\.([^.]+)\.([^.]+)$/.exec(chave);
    if (!m) {
      simples[chave] = valor;
      continue;
    }
    const lista = (doc.toJS() as Dados)?.blocos;
    const i = Array.isArray(lista) ? lista.findIndex((b) => b && (b as Dados).id === m[1]) : -1;
    if (i < 0) throw new Error(`bloco "${m[1]}" não existe`);
    const atual = doc.getIn(['blocos', i, m[2]]);
    if (vazio(valor)) {
      if (atual !== undefined) doc.deleteIn(['blocos', i, m[2]]);
    } else if (JSON.stringify(atual) !== JSON.stringify(valor)) {
      doc.setIn(['blocos', i, m[2]], valor);
    }
  }
  aplicar(doc, simples);
  return doc.toString(OPCOES_YAML);
}

/** Texto de um ficheiro .json com os novos valores, mantendo a ordem das chaves e o final do ficheiro. */
export function textoJson(original: string, valores: Dados): string {
  const dados = JSON.parse(original) as Dados;
  for (const [chave, valor] of Object.entries(valores)) dados[chave] = valor;
  return JSON.stringify(dados, null, 2) + (original.endsWith('\n') ? '\n' : '');
}
