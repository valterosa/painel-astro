/* Tipos que o painel acrescenta ao site (injetados pela integração em .astro/painel.d.ts). */

declare namespace App {
  interface Locals {
    /** Quem entrou no painel e em que língua vê a interface (definido pelo middleware do painel). */
    painel?: {
      email: string;
      /** O editor não apaga páginas, não reverte publicações nem mexe no que a config marca com `soAdmin`. */
      papel: 'administrador' | 'editor';
      lingua: 'pt' | 'en';
      /** Para scripts inline nas secções próprias do site: <script is:inline nonce={Astro.locals.painel?.nonce}>. */
      nonce: string;
    };
  }
}

declare module 'virtual:painel/config' {
  export const config: import('painel-astro/config').ConfigCompleta;
  /** Ficheiros das páginas (texto YAML), por caminho a partir da raiz do site. */
  export const ficheirosPaginas: Record<string, string>;
  /** Esquemas JSON das coleções editáveis no painel (de .astro/collections), por nome. */
  export const esquemas: Record<string, { type: 'object'; properties: Record<string, unknown>; required?: string[] }>;
}

declare module 'virtual:painel/blocos' {
  /** Blocos do site (config paginas.blocos). */
  export const blocos: readonly import('painel-astro/blocos').DefinicaoBloco[];
}

declare module 'virtual:painel/moldura' {
  /** Moldura das páginas do site (config paginas.moldura): recebe id, dados, lang e previsualizacao. */
  export const Moldura: unknown;
}

declare module 'cloudflare:workers' {
  export const env: Record<string, unknown>;
}
