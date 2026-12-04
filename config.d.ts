/** Texto em várias línguas da interface do painel (ou um texto só, igual em todas). */
export type Rotulo = string | { pt: string; en?: string };

export interface EntradaMenu {
  /** Endereço da secção, ex.: "/painel/imoveis". */
  caminho: string;
  rotulo: Rotulo;
  /** Prefixo que marca a secção como ativa (por omissão, o próprio caminho). */
  ativo?: string;
}

export interface ConfigPainel {
  site: {
    nome: string;
    /** Nome curto na barra de topo ("Painel <curto>"). */
    curto?: string;
    /** Imagem em public/, ex.: "/logo.png". */
    logotipo?: string;
    /** Cores da interface: escuro (barra de topo) e destaque (botões principais). */
    cores?: { escuro?: string; escuro2?: string; destaque?: string; destaqueEscuro?: string; destaqueFundo?: string };
  };
  linguas?: {
    /** Línguas do conteúdo do site. A primeira (ou `principal`) não tem sufixo; as outras usam _en, _es… */
    conteudo?: string[];
    principal?: string;
    /** Línguas da interface do painel (pt, en). */
    painel?: ('pt' | 'en')[];
    painelPadrao?: 'pt' | 'en';
  };
  /** Página aberta em /painel. */
  inicio?: string;
  /** Menu do topo: módulos do pacote ("textos", "mensagens") e secções do site. */
  menu?: (('textos' | 'mensagens') | EntradaMenu)[];
  /** Editor visual de textos (painel → Textos). `false` desliga. */
  textos?:
    | false
    | {
        /** Pastas de src/content/ com YAML editável. */
        pastas?: string[];
        /** Pasta com uma entrada por página (com _nome, _caminho, _ordem). */
        paginas?: string;
        /** Componentes das páginas, verificados no build (sem texto escrito no código). */
        componentes?: string;
        /** Textos fixos aceites no código (nomes de marca). */
        permitidos?: string[];
        /** Nomes dos campos em "Outros textos" (ex.: { mapa_titulo: { pt: 'Nome do mapa' } }). */
        rotulos?: Record<string, Rotulo>;
        /** Verificar os textos antes de cada build (por omissão, sim). */
        verificar?: boolean;
      };
  /** Caixa de mensagens dos formulários do site, numa base D1 da Cloudflare. */
  mensagens?: {
    binding?: string;
    tabela?: string;
    diasConservacao?: number;
    /** Colunas extra, além de origem, assunto, nome, telefone, email, mensagem e lingua. */
    extras?: Record<string, Rotulo>;
    /** Campos mostrados na ficha, por ordem. */
    ficha?: string[];
    /** Campos extra mostrados na lista, a seguir ao assunto. */
    resumo?: string[];
    /** Ligação da mensagem a uma entrada do site (ex.: o imóvel pela referência). */
    ligacao?: {
      padrao: string;
      campos: string[];
      pasta: string;
      campo: string;
      url: string;
      rotulo: Rotulo;
    } | null;
  };
  armazem?: {
    /** Ramo onde o painel grava antes de publicar. */
    rascunho?: string;
    /** Únicas pastas onde o painel lê e grava. */
    pastas?: string[];
  };
}

export interface ConfigCompleta {
  site: { nome: string; curto: string; logotipo: string | null; cores: NonNullable<ConfigPainel['site']['cores']> };
  linguas: { conteudo: string[]; principal: string; painel: ('pt' | 'en')[]; painelPadrao: 'pt' | 'en' };
  inicio: string | null;
  menu: (('textos' | 'mensagens') | EntradaMenu)[];
  textos:
    | false
    | { pastas: string[]; paginas: string; componentes: string; permitidos: string[]; rotulos: Record<string, Rotulo>; verificar: boolean };
  mensagens:
    | false
    | {
        binding: string;
        tabela: string;
        diasConservacao: number;
        extras: Record<string, Rotulo>;
        ficha: string[];
        resumo: string[];
        ligacao: NonNullable<NonNullable<ConfigPainel['mensagens']>['ligacao']> | null;
      };
  armazem: { rascunho: string; pastas: string[] };
}

export function definirPainel(config: ConfigPainel): ConfigCompleta;
