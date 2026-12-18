/*
 * Peças do painel para as secções próprias de um site (ex.: os Imóveis da Reis).
 *
 *   import Painel from 'painel-astro/Painel.astro';
 *   import { obterArmazem, estadoSeguro, avisoDoUrl, interfacePainel } from 'painel-astro/nucleo';
 */
export * from './armazem';
export * from './itens';
export * from './conteudo';
export * from './formulario';
export * from './markdown';
export * from './pagina';
export * from './datas';
export * from './imagens';
export { formatarPreco } from './listagem';
export { config, ehAdmin, interfacePainel, SUFIXOS } from './config';
export { t, tradutor, rotulo, nomeLingua, type LinguaPainel, type Rotulo, type ChaveTexto } from '../i18n';
