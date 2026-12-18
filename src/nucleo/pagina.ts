import type { Armazem, Estado } from './armazem';
import { t, type ChaveTexto, type LinguaPainel, type Rotulo, rotulo } from '../i18n';

/* Ajudas comuns às páginas do painel. */

export interface Aviso {
  tipo: 'ok' | 'erro';
  texto: string;
}

const AVISOS: Record<string, { tipo: 'ok' | 'erro'; chave: ChaveTexto }> = {
  guardado: { tipo: 'ok', chave: 'aviso.guardado' },
  publicado: { tipo: 'ok', chave: 'aviso.publicado' },
  nada: { tipo: 'ok', chave: 'aviso.nada' },
  descartado: { tipo: 'ok', chave: 'aviso.descartado' },
  'item-publicado': { tipo: 'ok', chave: 'aviso.itemPublicado' },
  'item-descartado': { tipo: 'ok', chave: 'aviso.itemDescartado' },
  'item-conflito': { tipo: 'erro', chave: 'aviso.itemConflito' },
  'item-depende': { tipo: 'erro', chave: 'aviso.itemDepende' },
  'descartar-depende': { tipo: 'erro', chave: 'aviso.descartarDepende' },
  papel: { tipo: 'erro', chave: 'papel.soAdmin' },
  revertido: { tipo: 'ok', chave: 'aviso.revertido' },
  'reverter-nada': { tipo: 'ok', chave: 'aviso.reverterNada' },
  'reverter-conflito': { tipo: 'erro', chave: 'aviso.reverterConflito' },
  'reverter-pendente': { tipo: 'erro', chave: 'aviso.reverterPendente' },
  'reverter-depende': { tipo: 'erro', chave: 'aviso.reverterDepende' },
  local: { tipo: 'ok', chave: 'aviso.local' },
  conflito: { tipo: 'erro', chave: 'aviso.conflito' },
  fora: { tipo: 'erro', chave: 'aviso.fora' },
  erro: { tipo: 'erro', chave: 'aviso.erro' },
  arquivada: { tipo: 'ok', chave: 'aviso.arquivada' },
  desarquivada: { tipo: 'ok', chave: 'aviso.desarquivada' },
  apagada: { tipo: 'ok', chave: 'aviso.apagada' },
  textos: { tipo: 'ok', chave: 'aviso.textos' },
  'entrada-criada': { tipo: 'ok', chave: 'aviso.criado' },
  'entrada-apagada': { tipo: 'ok', chave: 'aviso.apagado' },
  'util-criado': { tipo: 'ok', chave: 'util.criado' },
  'util-papel': { tipo: 'ok', chave: 'util.papelMudado' },
  'util-retirado': { tipo: 'ok', chave: 'util.retirado' },
  'util-existe': { tipo: 'erro', chave: 'util.existe' },
  'util-falta': { tipo: 'erro', chave: 'util.falta' },
  'util-fixo': { tipo: 'erro', chave: 'util.erroFixo' },
  'util-proprio': { tipo: 'erro', chave: 'util.proprio' },
  'util-email': { tipo: 'erro', chave: 'col.erro.email' },
  'pagina-criada': { tipo: 'ok', chave: 'pag.criada' },
  'pagina-ordem': { tipo: 'ok', chave: 'pag.ordenada' },
  'pagina-apagada': { tipo: 'ok', chave: 'pag.apagada' },
};

/** Avisos próprios de um site: { 'consultor-criado': { tipo: 'ok', texto: { pt: '…', en: '…' } } }. */
export type AvisosSite = Record<string, { tipo: 'ok' | 'erro'; texto: Rotulo }>;

/** O aviso pedido em ?aviso=… (do painel ou dos avisos próprios do site). */
export function avisoDoUrl(url: URL, lingua: LinguaPainel = 'pt', doSite: AvisosSite = {}): Aviso | undefined {
  const codigo = url.searchParams.get('aviso');
  if (!codigo) return undefined;
  const proprio = Object.hasOwn(doSite, codigo) ? doSite[codigo] : undefined;
  if (proprio) return { tipo: proprio.tipo, texto: rotulo(proprio.texto, lingua) };
  const geral = Object.hasOwn(AVISOS, codigo) ? AVISOS[codigo] : undefined;
  return geral ? { tipo: geral.tipo, texto: t(lingua, geral.chave) } : undefined;
}

/** O estado do rascunho para a barra de topo; uma falha aqui não deve impedir a página de abrir. */
export async function estadoSeguro(armazem: Armazem): Promise<Estado | null> {
  try {
    return await armazem.estado();
  } catch (e) {
    console.error('[painel] estado', e);
    return null;
  }
}

/** Para onde voltar depois de uma ação (só caminhos do próprio painel). */
export function destinoSeguro(valor: FormDataEntryValue | null): string {
  const texto = typeof valor === 'string' ? valor : '';
  return /^\/painel(\/[a-z0-9/~_-]*)?$/i.test(texto) ? texto : '/painel';
}

export function comAviso(caminho: string, aviso: string): string {
  return `${caminho}${caminho.includes('?') ? '&' : '?'}aviso=${aviso}`;
}

export function imagemPainel(caminho: string): string {
  return `/painel/ficheiro?caminho=${encodeURIComponent(caminho)}`;
}
