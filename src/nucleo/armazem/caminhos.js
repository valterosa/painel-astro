/*
 * Onde o painel pode mexer: só dentro de `armazem.pastas` (por omissão src/content/ e src/assets/).
 * A mesma regra para o modo local e para o GitHub. Em JavaScript simples porque a ponte local
 * corre diretamente no Node, sem passar pelo Vite.
 */

/** O caminho sem `.`, `//` nem `\`; null se for absoluto, sair da raiz (`..`) ou for inválido. */
export function limparCaminho(caminho) {
  if (typeof caminho !== 'string' || caminho.length === 0 || caminho.length > 300) return null;
  const barras = caminho.replaceAll('\\', '/');
  if (barras.startsWith('/')) return null;
  const partes = barras.split('/').filter((p) => p !== '' && p !== '.');
  if (partes.length === 0 || partes.includes('..')) return null;
  return partes.join('/');
}

/** O ficheiro está dentro de uma das pastas? A própria pasta não conta (não se grava por cima dela). */
export function dentroDasPastas(caminho, pastas) {
  return pastas.some((p) => {
    const pasta = p.endsWith('/') ? p : `${p}/`;
    return caminho.startsWith(pasta) && caminho.length > pasta.length;
  });
}
