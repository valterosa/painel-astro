import type { APIRoute } from 'astro';
import { config, COOKIE_LINGUA } from '../nucleo/config';

/** Muda a língua da interface do painel (guardada num cookie, por browser). */
export const prerender = false;

export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const form = await request.formData();
  const lingua = String(form.get('lingua') ?? '');
  const voltar = String(form.get('voltar') ?? '');
  if ((config.linguas.painel as string[]).includes(lingua)) {
    cookies.set(COOKIE_LINGUA, lingua, { path: '/painel', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax', httpOnly: true, secure: import.meta.env.PROD });
  }
  return redirect(/^\/painel(\/[a-z0-9/_\-[\]]*)?(\?[^#]*)?$/i.test(voltar) ? voltar : '/painel', 303);
};
