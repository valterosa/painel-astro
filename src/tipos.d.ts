/* Tipos que o painel acrescenta ao site (injetados pela integração em .astro/painel.d.ts). */

declare namespace App {
  interface Locals {
    /** Quem entrou no painel e em que língua vê a interface (definido pelo middleware do painel). */
    painel?: { email: string; lingua: 'pt' | 'en' };
  }
}

declare module 'virtual:painel/config' {
  export const config: import('painel-astro/config').ConfigCompleta;
  /** Ficheiros das páginas (texto YAML), por caminho a partir da raiz do site. */
  export const ficheirosPaginas: Record<string, string>;
}

declare module 'cloudflare:workers' {
  export const env: Record<string, unknown>;
}
