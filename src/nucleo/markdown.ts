/*
 * Verificação do texto de um .md ao guardar no painel: só serve para avisar logo quem escreve.
 * A proteção que conta está em src/markdown-seguro.js, que neutraliza o HTML ao gerar as páginas.
 */

/** Uma etiqueta (<b>, </p>, <script …), <!DOCTYPE, <? ou <![CDATA[. "a < b" e <https://…> não contam. */
const ETIQUETA = /(?<!\\)<(?:[a-z][a-z0-9-]*(?=[\s/>]|$)|\/[a-z]|![a-z[]|\?)/i;
/** Uma ligação, imagem ou referência cujo endereço corre código ou traz o conteúdo lá dentro. */
const LIGACAO = /(?:\]\(\s*<?|\]:\s*<?|<)\s*(?:javascript|vbscript|data):/i;

/** O texto tem HTML ou ligações perigosas? Os comentários e os exemplos de código (`<b>`) não contam. */
export function temHtml(corpo: string): boolean {
  const texto = corpo
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[`~]*[ \t]*$/gm, '')
    .replace(/(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  return ETIQUETA.test(texto) || LIGACAO.test(texto);
}
