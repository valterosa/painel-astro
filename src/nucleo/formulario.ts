import type { Dados } from './conteudo';

/* Ajudas para os formulários do painel. */

export type Erros = Record<string, string>;

/** Valor de um campo do formulário, com as mudanças de linha do browser (\r\n) passadas a \n. */
export function campoTexto(f: FormData, nome: string): string {
  return String(f.get(nome) ?? '')
    .replace(/\r\n?/g, '\n')
    .trim();
}

/** Linhas não vazias de uma caixa de texto (uma por linha). */
export function campoLinhas(f: FormData, nome: string): string[] {
  return campoTexto(f, nome)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Valores para mostrar no formulário (a partir do ficheiro ou do que foi enviado com erros). */
export function valorCampo(dados: Dados, nome: string): string {
  const valor = dados[nome];
  if (valor === undefined || valor === null) return '';
  if (Array.isArray(valor)) return valor.map(String).join('\n');
  return String(valor);
}
