import type { APIRoute } from 'astro';
import { config, interfacePainel } from '../nucleo/config';

/** /painel abre a secção inicial da config (mantém ?aviso=… e os outros parâmetros). */
export const prerender = false;

export const GET: APIRoute = ({ url, locals, redirect }) => {
  if (!config.inicio) {
    const { t } = interfacePainel(locals);
    return new Response(t('inicio.vazio'), { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  return redirect(config.inicio + url.search, 302);
};
