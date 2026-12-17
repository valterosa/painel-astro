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

/** O que o rascunho fez a um ficheiro, em relação ao que está publicado. */
export interface Mudanca {
  readonly caminho: string;
  readonly tipo: 'novo' | 'alterado' | 'apagado';
}

export interface Estado {
  readonly modo: 'local' | 'github';
  /** Ficheiros alterados no rascunho e ainda não publicados (no modo local é sempre vazio). */
  readonly pendentes: readonly string[];
  /** Os mesmos ficheiros, com o que lhes aconteceu. */
  readonly mudancas: readonly Mudanca[];
  /** Os commits comparados, para ler os dois lados tal como estavam (null no modo local). */
  readonly versoes: { readonly publicado: string; readonly rascunho: string } | null;
}

/** Só uma parte do rascunho: estes ficheiros, tal como estavam no commit `rascunho`. */
export interface ParteRascunho {
  readonly ficheiros: readonly string[];
  readonly rascunho: string;
  /** Nome do item, para o histórico. */
  readonly nome: string;
}

export type ResultadoPublicar =
  | { readonly tipo: 'publicado' }
  | { readonly tipo: 'nada' }
  | { readonly tipo: 'conflito' }
  /** Não publicou: o rascunho mexe em ficheiros fora de `armazem.pastas`. */
  | { readonly tipo: 'fora'; readonly ficheiros: readonly string[] }
  | { readonly tipo: 'local' };

/** Uma publicação feita no painel (um commit no ramo do site). */
export interface Publicacao {
  readonly id: string;
  /** O site antes dela. */
  readonly anterior: string;
  readonly tipo: 'tudo' | 'item' | 'reversao';
  /** Nome do item publicado, ou da publicação revertida (vazio quando foi tudo). */
  readonly nome: string;
  readonly autor: string;
  /** Data ISO. */
  readonly data: string;
  readonly ficheiros: readonly string[];
  readonly revertida: boolean;
}

export type ResultadoReverter =
  | { readonly tipo: 'revertido' }
  | { readonly tipo: 'nada' }
  /** Os mesmos ficheiros já voltaram a mudar no site. */
  | { readonly tipo: 'conflito' }
  /** Os mesmos ficheiros têm alterações por publicar. */
  | { readonly tipo: 'pendente' }
  | { readonly tipo: 'local' };

export interface Armazem {
  readonly modo: 'local' | 'github';
  /**
   * Ficheiros de texto (.md, .yaml, .json) de uma pasta, até `profundidade` níveis (1 = só a pasta).
   * Lê o rascunho; com `versao` (um commit de `estado().versoes` ou de uma publicação), lê essa versão.
   */
  ficheiros(pasta: string, profundidade?: number, versao?: string): Promise<Ficheiro[]>;
  ler(caminho: string): Promise<string | null>;
  lerBinario(caminho: string): Promise<ArrayBuffer | null>;
  /** Grava várias alterações de uma vez (um só commit no modo github). Fora de `armazem.pastas` dá erro e não grava nenhuma. */
  gravar(alteracoes: readonly Alteracao[], mensagem: string, autor: string): Promise<void>;
  estado(): Promise<Estado>;
  /** Publica o rascunho todo ou só uma parte. Para publicar um item, use publicarItem() (nucleo/itens). */
  publicar(autor: string, parte?: ParteRascunho): Promise<ResultadoPublicar>;
  /** Deita fora o que está no rascunho (todo ou só uma parte) e volta ao que está publicado. */
  descartar(parte?: { readonly ficheiros: readonly string[]; readonly nome: string; readonly autor: string }): Promise<void>;
  /** As últimas publicações feitas no painel, da mais recente para a mais antiga. */
  historico(): Promise<Publicacao[]>;
  /** O que mudou no site entre duas versões. */
  mudancasEntre(antes: string, depois: string): Promise<Mudanca[]>;
  /** Desfaz uma publicação: os ficheiros dela voltam ao que eram antes. */
  reverter(publicacao: Publicacao, autor: string): Promise<ResultadoReverter>;
}

export class ErroArmazem extends Error {}
