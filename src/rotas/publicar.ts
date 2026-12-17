import type { APIRoute } from 'astro';
import { obterArmazem } from '../nucleo/armazem';
import { ehAdmin } from '../nucleo/config';
import { publicarItem } from '../nucleo/itens';
import { comAviso, destinoSeguro } from '../nucleo/pagina';

/**
 * Publica o rascunho: junta-o ao ramo do site, que a Cloudflare volta a construir.
 * Com `item` (o ficheiro principal), publica só esse item; o resto fica no rascunho.
 */
export const prerender = false;

export const POST: APIRoute = async ({ request, url, locals, redirect }) => {
  const form = await request.formData();
  const voltar = destinoSeguro(form.get('voltar'));
  const item = form.get('item');
  const email = locals.painel?.email ?? '';
  try {
    const armazem = obterArmazem(url);
    const r = item === null ? await armazem.publicar(email) : await publicarItem(armazem, String(item), { email, admin: ehAdmin(locals) });
    if (r.tipo === 'fora') console.error('[painel] publicar recusado: alterações fora das pastas de conteúdo', r.ficheiros);
    const aviso =
      item === null
        ? r.tipo
        : { publicado: 'item-publicado', conflito: 'item-conflito', depende: 'item-depende', papel: 'papel', nada: 'nada', fora: 'fora', local: 'local' }[r.tipo];
    return redirect(comAviso(voltar, aviso), 303);
  } catch (e) {
    console.error('[painel] publicar', e);
    return redirect(comAviso(voltar, 'erro'), 303);
  }
};
