/*
 * Configuração do painel de um site: `painel.config.ts` na raiz do site.
 *
 *   import { definirPainel } from 'painel-astro/config';
 *   export default definirPainel({ site: { nome: 'Empresa' }, ... });
 *
 * Só dados (nada de funções): a integração passa a configuração às rotas do painel como JSON.
 * Segredos (token do GitHub, AUD do Access) nunca entram aqui: vêm das variáveis do Worker.
 * Os tipos estão em config.d.ts.
 */

import { ICONES } from './src/ui/icones.js';

const MODULOS = new Set(['textos', 'mensagens', 'paginas', 'utilizadores']);
const NOME_COLECAO = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
const TIPOS_CAMPO = new Set(['texto', 'texto-longo', 'numero', 'booleano', 'data', 'escolha', 'escolhas', 'lista', 'imagem', 'referencia', 'email', 'telefone', 'url', 'oculto']);

/** @param {import('./config').ConfigPainel} entrada @returns {import('./config').ConfigCompleta} */
export function definirPainel(entrada) {
  const erro = (msg) => {
    throw new Error(`[painel-astro] painel.config: ${msg}`);
  };
  if (!entrada || typeof entrada !== 'object') erro('falta a configuração');
  if (!entrada.site?.nome) erro('falta site.nome');

  const conteudo = entrada.linguas?.conteudo ?? ['pt'];
  const principal = entrada.linguas?.principal ?? conteudo[0] ?? 'pt';
  if (!conteudo.includes(principal)) erro(`linguas.principal "${principal}" não está em linguas.conteudo`);
  const painel = entrada.linguas?.painel ?? ['pt', 'en'];
  for (const l of painel) if (l !== 'pt' && l !== 'en') erro(`a interface do painel só existe em pt e en (recebido "${l}")`);

  const textos =
    entrada.textos === false
      ? false
      : {
          pastas: entrada.textos?.pastas ?? ['paginas'],
          paginas: entrada.textos?.paginas ?? 'paginas',
          componentes: entrada.textos?.componentes ?? 'src/components/paginas',
          permitidos: entrada.textos?.permitidos ?? [],
          rotulos: entrada.textos?.rotulos ?? {},
          verificar: entrada.textos?.verificar ?? true,
        };
  if (textos && !textos.pastas.includes(textos.paginas)) textos.pastas = [textos.paginas, ...textos.pastas];

  const mensagens = entrada.mensagens
    ? {
        binding: entrada.mensagens.binding ?? 'MENSAGENS',
        tabela: entrada.mensagens.tabela ?? 'mensagens',
        diasConservacao: entrada.mensagens.diasConservacao ?? 730,
        extras: entrada.mensagens.extras ?? {},
        ficha: entrada.mensagens.ficha ?? ['origem', 'assunto', ...Object.keys(entrada.mensagens.extras ?? {}), 'telefone', 'email', 'lingua'],
        resumo: entrada.mensagens.resumo ?? [],
        ligacao: entrada.mensagens.ligacao ?? null,
        turnstile: entrada.mensagens.turnstile ?? null,
        limite: entrada.mensagens.limite ?? null,
      }
    : false;
  if (mensagens && !/^[a-z_][a-z0-9_]*$/.test(mensagens.tabela)) erro('mensagens.tabela só pode ter letras minúsculas, algarismos e _');
  if (mensagens) {
    for (const k of ['turnstile', 'limite']) if (mensagens[k] !== null && (typeof mensagens[k] !== 'string' || !mensagens[k])) erro(`mensagens.${k} tem de ser um texto não vazio`);
    // Um prazo errado apagava mensagens a mais (a limpeza corre sozinha todos os dias).
    if (!Number.isInteger(mensagens.diasConservacao) || mensagens.diasConservacao < 1) erro('mensagens.diasConservacao tem de ser um número inteiro de dias, a partir de 1');
    for (const c of Object.keys(mensagens.extras)) if (!/^[a-z_][a-z0-9_]*$/.test(c)) erro(`mensagens.extras: nome de coluna inválido "${c}"`);
  }

  // Pessoas com acesso ao painel, na mesma base D1 das mensagens se não se disser outra.
  const utilizadores = entrada.utilizadores
    ? {
        binding: entrada.utilizadores.binding ?? (mensagens ? mensagens.binding : 'PAINEL'),
        tabela: entrada.utilizadores.tabela ?? 'utilizadores',
      }
    : false;
  if (utilizadores && !/^[a-z_][a-z0-9_]*$/.test(utilizadores.tabela)) erro('utilizadores.tabela só pode ter letras minúsculas, algarismos e _');
  if (utilizadores && mensagens && utilizadores.binding === mensagens.binding && utilizadores.tabela === mensagens.tabela) erro('utilizadores.tabela tem de ser diferente de mensagens.tabela');

  const colecoes = lerColecoes(entrada.colecoes, erro);
  const itens = juntarGalerias(lerItens(entrada.itens, erro), colecoes);

  // Páginas feitas de blocos (painel → Páginas). Os caminhos são relativos à raiz do site.
  const paginas = entrada.paginas
    ? {
        blocos: entrada.paginas.blocos ?? 'src/blocos/index.ts',
        moldura: entrada.paginas.moldura ?? 'src/blocos/Moldura.astro',
        colecao: entrada.paginas.colecao ?? (textos ? textos.paginas : 'paginas'),
        pastaImagens: entrada.paginas.pastaImagens ?? 'src/assets/paginas',
        reservados: entrada.paginas.reservados ?? [],
        menu: entrada.paginas.menu ?? false,
      }
    : false;
  if (paginas) {
    if (typeof paginas.menu !== 'boolean') erro('paginas.menu é true ou false');
    for (const k of ['blocos', 'moldura', 'pastaImagens']) {
      if (!/^src\/[a-zA-Z0-9_./-]+$/.test(paginas[k]) || paginas[k].includes('..')) erro(`paginas.${k} tem de ser um caminho dentro de src/ (ex.: "src/blocos/index.ts")`);
    }
    if (!NOME_COLECAO.test(paginas.colecao)) erro(`paginas.colecao inválida "${paginas.colecao}"`);
  }

  const menuAutomatico = !entrada.menu;
  const menu = entrada.menu ?? [...(textos ? ['textos'] : []), ...(mensagens ? ['mensagens'] : [])];
  const icone = (nome, onde) => {
    if (nome !== undefined && !Object.hasOwn(ICONES, nome)) erro(`${onde}: ícone desconhecido "${nome}" (use ${Object.keys(ICONES).join(', ')})`);
  };
  const verificarItem = (item) => {
    if (typeof item === 'string') {
      // Uma string que não é módulo é o nome de uma coleção (verificada no build, com os esquemas).
      if (!MODULOS.has(item) && !NOME_COLECAO.test(item)) erro(`menu: entrada inválida "${item}"`);
      if (!MODULOS.has(item) && colecoes.excluir.includes(item)) erro(`menu tem a coleção "${item}", que está em colecoes.excluir`);
      if (item === 'mensagens' && !mensagens) erro('menu tem "mensagens" mas falta a secção mensagens');
      if (item === 'utilizadores' && !utilizadores) erro('menu tem "utilizadores" mas falta a secção utilizadores');
      if (item === 'textos' && !textos) erro('menu tem "textos" mas textos está desligado');
      if (item === 'paginas' && !paginas) erro('menu tem "paginas" mas falta a secção paginas');
    } else if (!item?.caminho?.startsWith('/painel/') || !item.rotulo) {
      erro('cada entrada do menu é "textos", "mensagens", o nome de uma coleção, { caminho: "/painel/…", rotulo } ou um grupo { grupo, itens }');
    } else {
      icone(item.icone, `menu ${item.caminho}`);
    }
  };
  for (const item of menu) {
    if (item && typeof item === 'object' && 'grupo' in item) {
      if (!item.grupo || !Array.isArray(item.itens) || item.itens.length === 0) erro('cada grupo do menu é { grupo: rótulo, itens: [...] }, com pelo menos uma entrada');
      item.itens.forEach(verificarItem);
    } else {
      verificarItem(item);
    }
  }
  for (const [nome, c] of Object.entries(colecoes.definidas)) icone(c.icone, `colecoes.${nome}.icone`);

  return {
    site: {
      nome: entrada.site.nome,
      curto: entrada.site.curto ?? entrada.site.nome,
      logotipo: entrada.site.logotipo ?? null,
      cores: entrada.site.cores ?? {},
    },
    linguas: { conteudo, principal, painel, painelPadrao: entrada.linguas?.painelPadrao ?? painel[0] },
    inicio: entrada.inicio ?? (textos ? '/painel/textos' : mensagens ? '/painel/mensagens' : null),
    menu,
    menuAutomatico,
    textos,
    mensagens,
    utilizadores,
    paginas,
    colecoes,
    itens,
    armazem: {
      rascunho: entrada.armazem?.rascunho ?? 'painel-rascunho',
      pastas: entrada.armazem?.pastas ?? ['src/content/', 'src/assets/'],
    },
  };
}

/* ---------- itens das secções próprias do site ---------- */

const PASTA = /^src\/[^.]+[^/]$/;

/** Que ficheiros formam um item, por pasta. Ver config.d.ts. */
function lerItens(entrada, erro) {
  for (const [pasta, i] of Object.entries(entrada ?? {})) {
    const onde = `itens["${pasta}"]`;
    const pastaValida = (p) => typeof p === 'string' && PASTA.test(p);
    if (!pastaValida(pasta)) erro(`${onde}: a pasta tem de começar por src/ (sem / no fim)`);
    if (!i || typeof i !== 'object') erro(`${onde} tem de ser um objeto`);
    if (i.url !== undefined && !/^\/painel\/.*\{id\}/.test(i.url)) erro(`${onde}.url tem de ser um endereço do painel com {id} (ex.: "/painel/imoveis/{id}")`);
    if (i.relacionados !== undefined && !Array.isArray(i.relacionados)) erro(`${onde}.relacionados é uma lista de { pasta, campo }`);
    for (const r of i.relacionados ?? []) if (!pastaValida(r?.pasta) || !r.campo) erro(`${onde}.relacionados: cada um é { pasta: "src/…", campo }`);
    for (const [campo, p] of Object.entries(i.referencias ?? {})) if (!pastaValida(p)) erro(`${onde}.referencias.${campo} tem de ser uma pasta de src/`);
  }
  return entrada ?? {};
}

/** As fotografias de uma listagem publicam-se com a entrada a que pertencem. */
function juntarGalerias(itens, colecoes) {
  const saida = { ...itens };
  for (const [nome, c] of Object.entries(colecoes.definidas)) {
    if (!c.listagem?.galeria) continue;
    const pasta = c.pasta ?? `src/content/${nome}`;
    const { colecao, campo } = c.listagem.galeria;
    const fotos = { pasta: `src/content/${colecao}`, campo };
    const outros = (saida[pasta]?.relacionados ?? []).filter((r) => r.pasta !== fotos.pasta);
    saida[pasta] = { ...saida[pasta], relacionados: [...outros, fotos] };
  }
  return saida;
}

/* ---------- coleções (formulários automáticos) ---------- */

/** Pistas das coleções: só o que o esquema do Astro não diz. Ver config.d.ts. */
function lerColecoes(entrada, erro) {
  const { automaticas = true, excluir = [], ...porNome } = entrada ?? {};
  if (!Array.isArray(excluir)) erro('colecoes.excluir tem de ser uma lista de nomes');
  const caminhos = new Set();
  const definidas = {};
  const galerias = [];
  for (const [nome, c] of Object.entries(porNome)) {
    const onde = `colecoes.${nome}`;
    if (!NOME_COLECAO.test(nome)) erro(`${onde}: nome de coleção inválido`);
    if (!c || typeof c !== 'object') erro(`${onde} tem de ser um objeto`);
    if (c.caminho !== undefined) {
      if (!/^\/painel\/[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(c.caminho)) erro(`${onde}.caminho tem de ser um endereço /painel/… (letras minúsculas, algarismos e -)`);
      if (/^\/painel\/(c|textos|mensagens|publicar|descartar|alteracoes|historico|reverter|utilizadores|ficheiro|lingua|api)(\/|$)/.test(c.caminho)) erro(`${onde}.caminho "${c.caminho}" já é usado pelo painel`);
      if (caminhos.has(c.caminho)) erro(`${onde}.caminho "${c.caminho}" repetido`);
      caminhos.add(c.caminho);
    }
    if (c.pasta !== undefined && !/^src\/[^.]+[^/]$/.test(c.pasta)) erro(`${onde}.pasta tem de começar por src/ (sem / no fim)`);
    if (c.unico !== undefined && !/^[a-z0-9-]+$/.test(c.unico)) erro(`${onde}.unico é o nome do ficheiro sem extensão (ex.: "site")`);
    if (c.verNoSite !== undefined && !c.verNoSite.startsWith('/')) erro(`${onde}.verNoSite tem de começar por / (ex.: "/equipa/{id}")`);
    if (c.resumo !== undefined && !Array.isArray(c.resumo)) erro(`${onde}.resumo é uma lista de campos`);
    if (c.soAdmin !== undefined && typeof c.soAdmin !== 'boolean') erro(`${onde}.soAdmin é true ou false`);
    if (c.apagar !== undefined && typeof c.apagar !== 'boolean') erro(`${onde}.apagar é true ou false`);
    const campos = {};
    for (const [campo, p] of Object.entries(c.campos ?? {})) {
      const ondeCampo = `${onde}.campos.${campo}`;
      if (!p || typeof p !== 'object') erro(`${ondeCampo} tem de ser um objeto`);
      if (p.tipo !== undefined && !TIPOS_CAMPO.has(p.tipo)) erro(`${ondeCampo}.tipo desconhecido "${p.tipo}" (use ${[...TIPOS_CAMPO].join(', ')})`);
      if (p.padrao !== undefined) {
        try {
          new RegExp(p.padrao);
        } catch {
          erro(`${ondeCampo}.padrao não é uma expressão regular válida`);
        }
      }
      if (p.pasta !== undefined && !/^src\/[^.]+[^/]$/.test(p.pasta)) erro(`${ondeCampo}.pasta tem de começar por src/ (sem / no fim)`);
      if (p.limpar !== undefined && !['espacos', 'minusculas', 'maiusculas'].includes(p.limpar)) erro(`${ondeCampo}.limpar é "espacos", "minusculas" ou "maiusculas"`);
      if (p.largura !== undefined && !['quarto', 'terco', 'meia', 'inteira'].includes(p.largura)) erro(`${ondeCampo}.largura é "quarto", "terco", "meia" ou "inteira"`);
      if (p.opcoes !== undefined && (!p.opcoes || typeof p.opcoes !== 'object')) erro(`${ondeCampo}.opcoes é uma lista de valores ou { valor: rótulo }`);
      for (const k of ['minimo', 'maximo']) if (p[k] !== undefined && typeof p[k] !== 'number') erro(`${ondeCampo}.${k} é um número`);
      if (p.soAdmin !== undefined && typeof p.soAdmin !== 'boolean') erro(`${ondeCampo}.soAdmin é true ou false`);
      if (p.seVazio !== undefined && !p.seVazio.campo) erro(`${ondeCampo}.seVazio precisa de { campo }`);
      campos[campo] = p;
    }
    for (const s of c.seccoes ?? []) if (!s?.titulo || !Array.isArray(s.campos)) erro(`${onde}.seccoes: cada uma é { titulo, campos: [...] }`);
    if (c.listagem !== undefined) {
      if (c.unico) erro(`${onde}: uma coleção de um só ficheiro não pode ser uma listagem`);
      const galeria = lerListagem(c.listagem, `${onde}.listagem`, erro);
      if (galeria) galerias.push(galeria);
    }
    definidas[nome] = { ...c, campos };
  }
  if (new Set(galerias).size !== galerias.length) erro('cada listagem precisa da sua coleção de fotografias (listagem.galeria.colecao repetida)');
  for (const g of galerias) if (definidas[g]) erro(`colecoes.${g} é a galeria de uma listagem: edita-se dentro de cada entrada e não tem pistas`);
  return { automaticas: automaticas !== false, excluir: [...new Set([...excluir, ...galerias])], definidas };
}

/** Confirma a pista `listagem` e devolve a coleção da galeria, se tiver. Os campos são verificados na build, com o esquema. */
function lerListagem(l, onde, erro) {
  if (!l || typeof l !== 'object') erro(`${onde} tem de ser um objeto`);
  const texto = (v) => typeof v === 'string' && v !== '';
  for (const k of ['data', 'visivel', 'destaque']) if (l[k] !== undefined && !texto(l[k])) erro(`${onde}.${k} é o nome de um campo`);
  for (const k of ['referencia', 'estado', 'preco']) if (l[k] !== undefined && !texto(l[k]?.campo)) erro(`${onde}.${k} precisa de { campo }`);
  for (const k of ['procura', 'filtros']) if (l[k] !== undefined && !Array.isArray(l[k])) erro(`${onde}.${k} é uma lista de campos`);
  for (const [valor, cor] of Object.entries(l.estado?.cores ?? {})) if (!['verde', 'ouro', 'vermelho', 'cinza'].includes(cor)) erro(`${onde}.estado.cores.${valor} é "verde", "ouro", "vermelho" ou "cinza"`);
  if (l.preco?.moeda !== undefined && !/^[A-Z]{3}$/.test(l.preco.moeda)) erro(`${onde}.preco.moeda é um código de 3 letras (ex.: "EUR")`);
  if (l.galeria === undefined) return null;
  if (!NOME_COLECAO.test(l.galeria?.colecao ?? '') || !texto(l.galeria.campo)) erro(`${onde}.galeria precisa de { colecao, campo }`);
  if (l.galeria.pasta !== undefined && !PASTA.test(l.galeria.pasta)) erro(`${onde}.galeria.pasta tem de começar por src/ (sem / no fim)`);
  return l.galeria.colecao;
}
