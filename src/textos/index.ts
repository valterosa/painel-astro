import { getEntry } from 'astro:content';
import { config } from 'virtual:painel/config';

/*
 * Textos de uma página (coleção das páginas, por omissão "paginas"), com as marcas que o editor
 * visual do painel usa.
 *
 *   import { textosPagina } from 'painel-astro/textos';
 *   const { v, p, m } = await textosPagina('inicio', lang);
 *
 *  - v('chave')  → texto na língua da página (cai para a língua principal se a tradução estiver vazia)
 *  - p('chave')  → o mesmo texto partido em parágrafos (linha em branco = novo parágrafo)
 *  - m('chave')  → atributo data-ed="<ficheiro>#<chave>", que diz ao editor de onde vem o texto
 *
 * As marcas são só atributos: não mudam o aspeto nem o comportamento do site.
 */

export type Marca = Record<string, string>;
/** Função que dá a marca de um campo de um componente (ex.: m('titulo')). */
export type Marcador = (campo: string) => Marca;
export const semMarca: Marcador = () => ({});

/** Marca de um campo de qualquer ficheiro de conteúdo (ex.: src/content/pilares/01.yaml#titulo). */
export function marca(ficheiro: string | undefined, campo: string, tipo?: 'paragrafos'): Marca {
  if (!ficheiro) return {};
  return { 'data-ed': `${ficheiro}#${campo}`, ...(tipo ? { 'data-ed-tipo': tipo } : {}) };
}

/** Parágrafos separados por linha em branco. */
export function paragrafos(texto: string | undefined): string[] {
  return (texto ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export async function textosPagina(pagina: string, lang: string) {
  const colecao = config.textos ? config.textos.paginas : 'paginas';
  // A coleção é do site: o tipo exato não é conhecido aqui.
  const entrada = (await getEntry(colecao as never, pagina as never)) as { data: Record<string, string | undefined> } | undefined;
  if (!entrada) throw new Error(`Falta src/content/${colecao}/${pagina}.yaml`);
  const dados = entrada.data;
  const ficheiro = `src/content/${colecao}/${pagina}.yaml`;
  const principal = config.linguas.principal;
  const v = (chave: string): string => {
    const traduzido = lang === principal ? undefined : dados[`${chave}_${lang}`];
    const valor = traduzido || dados[chave];
    if (valor === undefined) throw new Error(`Falta o texto "${chave}" em ${ficheiro}`);
    return valor;
  };
  return {
    v,
    p: (chave: string) => paragrafos(v(chave)),
    m: (chave: string, tipo?: 'paragrafos') => marca(ficheiro, chave, tipo),
    /** Marcador para um componente: o campo "titulo" do componente fica com a chave "<prefixo>_titulo". */
    prefixo: (prefixo: string): Marcador => (campo) => marca(ficheiro, `${prefixo}_${campo}`),
    /** Marcador com nomes à medida: campos({ conduz: 'faixa_texto' }). Campos fora da lista ficam sem marca. */
    campos: (mapa: Record<string, string>): Marcador => (campo) => (mapa[campo] ? marca(ficheiro, mapa[campo]) : {}),
  };
}
