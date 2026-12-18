/** Texto em várias línguas da interface do painel (ou um texto só, igual em todas). */
export type Rotulo = string | { pt: string; en?: string };

export interface EntradaMenu {
  /** Endereço da secção, ex.: "/painel/imoveis". */
  caminho: string;
  rotulo: Rotulo;
  /** Prefixo que marca a secção como ativa (por omissão, o próprio caminho). */
  ativo?: string;
  /** Ícone no menu (ver src/ui/icones.js): casa, edificio, mensagens, textos, pessoas, perguntas, categorias, livro, medalha, empresa, documento, definicoes, pasta, imagem, etiqueta, calendario. */
  icone?: NomeIcone;
}

export type NomeIcone =
  | 'casa' | 'edificio' | 'mensagens' | 'textos' | 'pessoas' | 'perguntas' | 'categorias' | 'livro'
  | 'medalha' | 'empresa' | 'documento' | 'definicoes' | 'pasta' | 'imagem' | 'etiqueta' | 'calendario'
  | 'blocos' | 'titulo' | 'lista' | 'chamada' | 'estrela' | 'video' | 'mapa' | 'procurar' | 'formulario' | 'instagram';

/** Um item do menu: módulo ("textos", "mensagens", "paginas", "utilizadores"), nome de uma coleção ou secção própria do site. */
export type ItemMenu = string | EntradaMenu;

/** Grupo do menu lateral, com um título por cima (ex.: "Dia a dia"). */
export interface GrupoMenu {
  grupo: Rotulo;
  itens: ItemMenu[];
}

/** Pistas para um campo de uma coleção (o resto vem do esquema do Astro). */
export interface PistaCampo {
  /** Como se edita. Por omissão vem do esquema (texto, número, caixa, lista, data, escolha). */
  tipo?: 'texto' | 'texto-longo' | 'numero' | 'booleano' | 'data' | 'escolha' | 'escolhas' | 'lista' | 'imagem' | 'referencia' | 'email' | 'telefone' | 'url' | 'oculto';
  rotulo?: Rotulo;
  ajuda?: Rotulo;
  /** Texto de exemplo dentro do campo vazio. */
  exemplo?: Rotulo;
  /** Parte da linha que o campo ocupa. */
  largura?: 'quarto' | 'terco' | 'meia' | 'inteira';
  /**
   * Nome de cada opção no painel (ex.: { vendido: { pt: 'Vendido' } }). Num `z.array(z.string())` com
   * tipo 'escolhas', é também a lista das opções (pode ser só uma lista de valores).
   */
  opcoes?: readonly string[] | Record<string, Rotulo>;
  /** Número: unidade mostrada no fim do campo (ex.: "€", "m²"). */
  unidade?: string;
  /** Número: só inteiros. "150.000" e "150 000" contam como 150000. */
  inteiro?: boolean;
  /** Número: o menor valor aceite. */
  minimo?: number;
  /** Texto: número máximo de letras que o campo deixa escrever. */
  maximo?: number;
  /** Imagens: pasta onde ficam as novas (por omissão src/assets/<coleção>). O ficheiro chama-se <id>.<ext>. */
  pasta?: string;
  /** Telefone: indicativo acrescentado aos números sem indicativo (ex.: "+351"). */
  indicativo?: string;
  /** Expressão regular que o valor (já limpo) tem de cumprir. */
  padrao?: string;
  /** Mensagem quando o valor não é aceite. */
  erro?: Rotulo;
  /** Antes de validar: tirar os espaços, ou passar a minúsculas ou a maiúsculas. */
  limpar?: 'espacos' | 'minusculas' | 'maiusculas';
  /** Se ficar vazio, usar as primeiras `palavras` de outro campo (ex.: nome curto a partir do nome). */
  seVazio?: { campo: string; palavras?: number };
  /** Só o administrador vê e muda este campo. O editor continua a guardar os outros. */
  soAdmin?: boolean;
  /** Referência: a coleção de onde vêm as opções (por omissão, adivinhada pelo nome do campo). */
  referencia?: string;
}

/** Pistas para uma coleção do Astro editada no painel. */
export interface PistaColecao {
  /** Nome da secção no menu e no título. */
  rotulo?: Rotulo;
  /** Ícone no menu (por omissão "pasta", ou "definicoes" numa coleção de um só ficheiro). */
  icone?: NomeIcone;
  /** Botão e título para criar uma entrada (ex.: "Novo consultor"). */
  novo?: Rotulo;
  /** Frase por baixo do título da lista. */
  descricao?: Rotulo;
  /** Aviso depois de criar uma entrada. */
  criado?: Rotulo;
  /** Campo usado como título na lista (por omissão titulo, nome, pergunta…). */
  titulo?: string;
  /** Campos mostrados por baixo do título na lista. */
  resumo?: string[];
  /** Campo de imagem mostrado na lista. */
  miniatura?: string;
  /** Campo numérico que ordena a lista (por omissão "ordem", se existir). */
  ordem?: string;
  /** O id (nome do ficheiro) de uma entrada nova vem deste campo, ou de vários juntos; depois nunca muda. */
  idDe?: string | string[];
  /** Endereço da entrada no site, com {id} (ex.: "/equipa/{id}"). */
  verNoSite?: string;
  /** Só o administrador abre, muda e publica esta secção (ver PAINEL_ADMINS no README). */
  soAdmin?: boolean;
  /** Quem apaga entradas: por omissão só o administrador; `true`, também o editor; `false`, ninguém. */
  apagar?: boolean;
  /** Coleção de um só ficheiro: o nome dele sem extensão (ex.: "site"). Abre o formulário direto. */
  unico?: string;
  /** Endereço da secção no painel (por omissão /painel/c/<coleção>). */
  caminho?: string;
  /** Pasta dos ficheiros (por omissão src/content/<coleção>). */
  pasta?: string;
  /** Rótulo do texto principal dos ficheiros .md. */
  corpo?: { rotulo?: Rotulo; ajuda?: Rotulo; exemplo?: Rotulo };
  campos?: Record<string, PistaCampo>;
  /** Partes do formulário, com título e pela ordem dos campos ("corpo" = texto do .md). Os campos que faltarem ficam no fim. */
  seccoes?: { titulo: Rotulo; campos: string[] }[];
  /** A coleção é uma listagem (casas, bicicletas, máquinas…): galeria, estado, destaque, procura e filtros. */
  listagem?: ConfigListagem;
}

/** Módulo de listagens. Tudo é opcional; cada campo é um campo do esquema da coleção. */
export interface ConfigListagem {
  /** Fotografias de cada entrada: uma coleção com um ficheiro por fotografia. A primeira é a capa. */
  galeria?: {
    /** Coleção das fotografias, em src/content/<colecao>/<entrada>/NN.yaml. Sai do menu: edita-se dentro de cada entrada. */
    colecao: string;
    /** Campo com o id da entrada (ex.: "imovel"). */
    campo: string;
    /** Pasta das imagens (por omissão src/assets/<coleção da listagem>). Cada entrada tem a sua subpasta. */
    pasta?: string;
  };
  /** Referência dada pelo painel a uma entrada nova (ex.: RLS-0007). Não se edita. */
  referencia?: { campo: string; prefixo?: string; algarismos?: number };
  /** Campo com o dia em que a entrada foi criada, preenchido pelo painel. Não se edita. */
  data?: string;
  /** Caixa que mostra ou esconde a entrada no site. */
  visivel?: string;
  /** Caixa que põe a entrada em destaque. */
  destaque?: string;
  /** Estado da entrada (ex.: reservado, vendido): um z.enum. Os nomes vêm de campos.<campo>.opcoes. */
  estado?: { campo: string; /** Nome de quando está vazio (por omissão "Disponível"). */ vazio?: Rotulo; cores?: Record<string, 'verde' | 'ouro' | 'vermelho' | 'cinza'> };
  /** Preço, mostrado na lista. */
  preco?: { campo: string; /** Texto de quando está vazio (por omissão "Sob consulta"). */ vazio?: Rotulo; moeda?: string };
  /** Campos onde a procura do painel procura (por omissão o título, a referência e os do `resumo`). */
  procura?: string[];
  /** Campos com um filtro na lista do painel, e nos filtros do site. */
  filtros?: string[];
}

/** Uma secção própria do site: que ficheiros formam cada item, para o publicar sozinho. */
export interface ConfigItem {
  /** Nome da secção em "Por publicar". */
  rotulo?: Rotulo;
  /** Endereço do item no painel, com {id} (ex.: "/painel/imoveis/{id}"). */
  url?: string;
  /** Campo com o nome do item (por omissão titulo, nome…). */
  titulo?: string;
  /** Ficheiros de outra pasta que fazem parte do item: os que têm o id dele em `campo` (ex.: as fotografias de um imóvel). */
  relacionados?: { pasta: string; campo: string }[];
  /** Campos com o id de um ficheiro de outra pasta (ex.: { consultor: 'src/content/consultores' }). O item não se publica antes dele. */
  referencias?: Record<string, string>;
  /** Só o administrador publica e descarta estes itens. */
  soAdmin?: boolean;
}

export interface ConfigColecoes {
  /** Todas as coleções com esquema aparecem no painel, menos as excluídas (por omissão, sim). */
  automaticas?: boolean;
  /** Coleções que o painel não mostra (a pasta das páginas do editor de textos já fica de fora). */
  excluir?: string[];
  [colecao: string]: PistaColecao | boolean | string[] | undefined;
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
  /** Menu do topo: módulos do pacote ("textos", "mensagens"), nomes de coleções e secções do site.
   *  Pode ter grupos: { grupo: { pt: 'Dia a dia' }, itens: ['imoveis', 'mensagens'] }.
   *  Sem menu: textos, mensagens e todas as coleções automáticas, em grupos. */
  menu?: (ItemMenu | GrupoMenu)[];
  /** Formulários automáticos a partir das coleções do Astro (content.config.ts). */
  colecoes?: ConfigColecoes;
  /** Secções próprias do site, pela pasta dos ficheiros (ex.: { 'src/content/imoveis': {…} }). As coleções e as páginas não precisam. */
  itens?: Record<string, ConfigItem>;
  /** Páginas feitas de blocos (painel → Páginas). Ver README, "Blocos e páginas". */
  paginas?: {
    /** Lista dos blocos do site (export default de definirBloco[]). Por omissão src/blocos/index.ts. */
    blocos?: string;
    /** Componente à volta dos blocos (cabeçalho, rodapé, SEO). Por omissão src/blocos/Moldura.astro. */
    moldura?: string;
    /** Coleção das páginas (por omissão, a de textos.paginas). */
    colecao?: string;
    /** Onde ficam as fotografias carregadas nos blocos. Por omissão src/assets/paginas. */
    pastaImagens?: string;
    /** Endereços que as páginas novas não podem usar, além dos do painel e das línguas (ex.: ['/imoveis/', '/favoritos']). Terminado em / reserva tudo o que está por baixo. */
    reservados?: string[];
    /** O menu do site é feito a partir das páginas (`itensMenu` de painel-astro/blocos): o painel mostra "Mostrar no menu" e a ordem. Por omissão, false. */
    menu?: boolean;
  };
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
    /** Dias até uma mensagem ser apagada (por omissão 730). A limpeza diária precisa do Cron Trigger: ver README. */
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
    /** Chave pública (site key) do Cloudflare Turnstile. O segredo vai em PAINEL_TURNSTILE_SEGREDO, nunca aqui. */
    turnstile?: string | null;
    /** Nome do Rate Limiting binding que limita os formulários por visitante (wrangler.jsonc → ratelimits). */
    limite?: string | null;
  };
  /** Página Utilizadores, onde o administrador gere quem entra no painel. Precisa de uma base D1 e de PAINEL_ADMINS. Ver README. */
  utilizadores?: {
    /** Ligação D1 (por omissão a das mensagens, ou PAINEL). */
    binding?: string;
    tabela?: string;
  };
  armazem?: {
    /** Ramo onde o painel grava antes de publicar. */
    rascunho?: string;
    /** Únicas pastas onde o painel grava e publica (por omissão src/content/ e src/assets/). */
    pastas?: string[];
  };
}

export interface ConfigCompleta {
  site: { nome: string; curto: string; logotipo: string | null; cores: NonNullable<ConfigPainel['site']['cores']> };
  linguas: { conteudo: string[]; principal: string; painel: ('pt' | 'en')[]; painelPadrao: 'pt' | 'en' };
  inicio: string | null;
  menu: (ItemMenu | GrupoMenu)[];
  /** Sem menu na config: as coleções automáticas entram no fim. */
  menuAutomatico: boolean;
  colecoes: { automaticas: boolean; excluir: string[]; definidas: Record<string, PistaColecao & { campos: Record<string, PistaCampo> }> };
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
        turnstile: string | null;
        limite: string | null;
      };
  utilizadores: false | { binding: string; tabela: string };
  paginas: false | { blocos: string; moldura: string; colecao: string; pastaImagens: string; reservados: string[]; menu: boolean };
  itens: Record<string, ConfigItem>;
  armazem: { rascunho: string; pastas: string[] };
}

export function definirPainel(config: ConfigPainel): ConfigCompleta;
