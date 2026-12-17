import type { APIRoute } from 'astro';
import { obterArmazem } from '../nucleo/armazem';
import { comAviso, destinoSeguro } from '../nucleo/pagina';

/** Publica o rascunho: junta-o ao ramo do site, que a Cloudflare volta a construir. */
export const prerender = false;

export const POST: APIRoute = async ({ request, url, locals, redirect }) => {
  const voltar = destinoSeguro((await request.formData()).get('voltar'));
  try {
    const r = await obterArmazem(url).publicar(locals.painel?.email ?? '');
    if (r.tipo === 'fora') console.error('[painel] publicar recusado: alterações fora das pastas de conteúdo', r.ficheiros);
    const aviso = { publicado: 'publicado', nada: 'nada', conflito: 'conflito', fora: 'fora', local: 'local' }[r.tipo];
    return redirect(comAviso(voltar, aviso), 303);
  } catch (e) {
    console.error('[painel] publicar', e);
    return redirect(comAviso(voltar, 'erro'), 303);
  }
};
