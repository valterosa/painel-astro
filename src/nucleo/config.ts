import { config, ficheirosPaginas, esquemas } from 'virtual:painel/config';
import { tradutor, type LinguaPainel } from '../i18n';

/* A configuração do painel deste site (painel.config.ts), já completa. */
export { config, ficheirosPaginas, esquemas };

export const COOKIE_LINGUA = 'painel_lingua';

/** Língua da interface para este pedido: a escolhida no menu de conta, ou a padrão do site. */
export function linguaDoPedido(cookies: string | null): LinguaPainel {
  const escolhida = /(?:^|;\s*)painel_lingua=(pt|en)\b/.exec(cookies ?? '')?.[1] as LinguaPainel | undefined;
  return escolhida && config.linguas.painel.includes(escolhida) ? escolhida : config.linguas.painelPadrao;
}

/** Língua e tradutor de uma página do painel: const { lingua, t } = interfacePainel(Astro.locals). */
export function interfacePainel(locals: App.Locals) {
  const lingua = locals.painel?.lingua ?? config.linguas.painelPadrao;
  return { lingua, t: tradutor(lingua) };
}

/** Quem entrou é administrador? Sem sessão do painel, não. */
export function ehAdmin(locals: App.Locals): boolean {
  return locals.painel?.papel === 'administrador';
}

/** Sufixos das línguas do conteúdo que não são a principal: ['_en', '_es', '_fr']. */
export const SUFIXOS = config.linguas.conteudo.filter((l) => l !== config.linguas.principal).map((l) => `_${l}`);
