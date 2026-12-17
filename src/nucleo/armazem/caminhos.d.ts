/** O caminho sem `.`, `//` nem `\`; null se for absoluto, sair da raiz (`..`) ou for inválido. */
export declare function limparCaminho(caminho: unknown): string | null;
/** O ficheiro está dentro de uma das pastas? A própria pasta não conta. */
export declare function dentroDasPastas(caminho: string, pastas: readonly string[]): boolean;
