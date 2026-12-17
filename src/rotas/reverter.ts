import type { APIRoute } from 'astro';
import { obterArmazem } from '../nucleo/armazem';
import { ehAdmin } from '../nucleo/config';
import { reverterPublicacao } from '../nucleo/itens';
import { comAviso } from '../nucleo/pagina';

/** Desfaz uma publicação do histórico. Só o administrador: pode fazer desaparecer páginas do site. */
export const prerender = false;

export const POST: APIRoute = async ({ request, url, locals, redirect }) => {
  const voltar = '/painel/historico';
  if (!ehAdmin(locals)) return redirect(comAviso(voltar, 'papel'), 303);
  try {
    const id = String((await request.formData()).get('id') ?? '');
    const r = await reverterPublicacao(obterArmazem(url), id, locals.painel?.email ?? '');
    const aviso = { revertido: 'revertido', nada: 'reverter-nada', conflito: 'reverter-conflito', pendente: 'reverter-pendente', depende: 'reverter-depende', local: 'local' }[r.tipo];
    return redirect(comAviso(voltar, aviso), 303);
  } catch (e) {
    console.error('[painel] reverter', e);
    return redirect(comAviso(voltar, 'erro'), 303);
  }
};
