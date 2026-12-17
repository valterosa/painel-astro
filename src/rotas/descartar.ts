import type { APIRoute } from 'astro';
import { obterArmazem } from '../nucleo/armazem';
import { ehAdmin } from '../nucleo/config';
import { descartarItem } from '../nucleo/itens';
import { comAviso, destinoSeguro } from '../nucleo/pagina';

/** Deita fora o que está no rascunho (ou só um `item`) e volta ao que está publicado. */
export const prerender = false;

export const POST: APIRoute = async ({ request, url, locals, redirect }) => {
  const form = await request.formData();
  const voltar = destinoSeguro(form.get('voltar'));
  const item = form.get('item');
  try {
    const armazem = obterArmazem(url);
    if (item !== null) {
      const r = await descartarItem(armazem, String(item), { email: locals.painel?.email ?? '', admin: ehAdmin(locals) });
      const aviso = { descartado: 'item-descartado', nada: 'nada', depende: 'descartar-depende', papel: 'papel' }[r.tipo];
      return redirect(comAviso(r.tipo === 'descartado' ? listaDe(voltar) : voltar, aviso), 303);
    }
    await armazem.descartar();
    return redirect(comAviso(listaDe(voltar), 'descartado'), 303);
  } catch (e) {
    console.error('[painel] descartar', e);
    return redirect(comAviso(voltar, 'erro'), 303);
  }
};

/**
 * A página onde estava pode ser de uma entrada que só existia no rascunho (ex.: um imóvel novo):
 * volta à lista da secção.
 * (/painel/imoveis/x → /painel/imoveis; /painel/c/perguntas/pt~01 → /painel/c/perguntas)
 */
function listaDe(voltar: string): string {
  const partes = voltar.split('/');
  const tamanho = partes[2] === 'c' ? 4 : 3;
  return partes.length > tamanho ? partes.slice(0, tamanho).join('/') : voltar;
}
