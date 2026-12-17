import type { APIRoute } from 'astro';
import { obterArmazem } from '../nucleo/armazem';
import { dentroDasPastas, limparCaminho } from '../nucleo/armazem/caminhos.js';
import { config } from '../nucleo/config';

/** Mostra no painel uma imagem do rascunho (ainda não publicada no site). Só nas pastas da config. */
export const prerender = false;

const TIPOS: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export const GET: APIRoute = async ({ url }) => {
  const caminho = limparCaminho(url.searchParams.get('caminho'));
  const ext = /\.([a-z]+)$/i.exec(caminho ?? '')?.[1]?.toLowerCase() ?? '';
  if (!caminho || !dentroDasPastas(caminho, config.armazem.pastas) || !TIPOS[ext]) {
    return new Response('Não encontrado', { status: 404 });
  }
  const dados = await obterArmazem(url).lerBinario(caminho);
  if (!dados) return new Response('Não encontrado', { status: 404 });
  return new Response(dados, {
    headers: { 'Content-Type': TIPOS[ext], 'Cache-Control': 'private, max-age=60' },
  });
};
