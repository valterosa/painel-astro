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

const MODULOS = new Set(['textos', 'mensagens']);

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
      }
    : false;
  if (mensagens && !/^[a-z_][a-z0-9_]*$/.test(mensagens.tabela)) erro('mensagens.tabela só pode ter letras minúsculas, algarismos e _');
  if (mensagens) {
    for (const c of Object.keys(mensagens.extras)) if (!/^[a-z_][a-z0-9_]*$/.test(c)) erro(`mensagens.extras: nome de coluna inválido "${c}"`);
  }

  const menu = entrada.menu ?? ['textos', ...(mensagens ? ['mensagens'] : [])];
  for (const item of menu) {
    if (typeof item === 'string') {
      if (!MODULOS.has(item)) erro(`menu: módulo desconhecido "${item}" (use ${[...MODULOS].join(', ')} ou { caminho, rotulo })`);
      if (item === 'mensagens' && !mensagens) erro('menu tem "mensagens" mas falta a secção mensagens');
      if (item === 'textos' && !textos) erro('menu tem "textos" mas textos está desligado');
    } else if (!item?.caminho?.startsWith('/painel/') || !item.rotulo) {
      erro('cada entrada do menu é "textos", "mensagens" ou { caminho: "/painel/…", rotulo }');
    }
  }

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
    textos,
    mensagens,
    armazem: {
      rascunho: entrada.armazem?.rascunho ?? 'painel-rascunho',
      pastas: entrada.armazem?.pastas ?? ['src/content/', 'src/assets/'],
    },
  };
}
