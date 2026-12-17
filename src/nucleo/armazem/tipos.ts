/*
 * Onde o painel lê e grava o conteúdo. Há duas implementações com o mesmo contrato:
 *  - local: em `astro dev`, grava diretamente nos ficheiros do projeto;
 *  - github: em produção, grava num ramo de rascunho; "Publicar" junta-o ao ramo do site.
 * Os caminhos são sempre relativos à raiz do projeto (ex.: src/content/imoveis/casa-t1.md).
 */

export interface Ficheiro {
  readonly caminho: string;
  readonly texto: string;
}

export type Alteracao =
  | { readonly caminho: string; readonly texto: string }
  | { readonly caminho: string; readonly base64: string }
  | { readonly caminho: string; readonly apagar: true };

export interface Estado {
  readonly modo: 'local' | 'github';
  /** Ficheiros alterados no rascunho e ainda não publicados (no modo local é sempre vazio). */
  readonly pendentes: readonly string[];
}

export type ResultadoPublicar =
  | { readonly tipo: 'publicado' }
  | { readonly tipo: 'nada' }
  | { readonly tipo: 'conflito' }
  /** Não publicou: o rascunho mexe em ficheiros fora de `armazem.pastas`. */
  | { readonly tipo: 'fora'; readonly ficheiros: readonly string[] }
  | { readonly tipo: 'local' };

export interface Armazem {
  readonly modo: 'local' | 'github';
  /** Ficheiros de texto (.md, .yaml, .json) de uma pasta, até `profundidade` níveis (1 = só a pasta). */
  ficheiros(pasta: string, profundidade?: number): Promise<Ficheiro[]>;
  ler(caminho: string): Promise<string | null>;
  lerBinario(caminho: string): Promise<ArrayBuffer | null>;
  /** Grava várias alterações de uma vez (um só commit no modo github). Fora de `armazem.pastas` dá erro e não grava nenhuma. */
  gravar(alteracoes: readonly Alteracao[], mensagem: string, autor: string): Promise<void>;
  estado(): Promise<Estado>;
  publicar(autor: string): Promise<ResultadoPublicar>;
  /** Deita fora o que está no rascunho e volta ao que está publicado. */
  descartar(): Promise<void>;
}

export class ErroArmazem extends Error {}
