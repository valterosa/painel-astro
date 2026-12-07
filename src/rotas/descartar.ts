import type { APIRoute } from 'astro';
import { obterArmazem } from '../nucleo/armazem';
import { comAviso, destinoSeguro } from '../nucleo/pagina';

/** Deita fora o que está no rascunho e volta ao que está publicado. */
export const prerender = false;

export const POST: APIRoute = async ({ request, url, redirect }) => {
  const voltar = destinoSeguro((await request.formData()).get('voltar'));
  try {
    await obterArmazem(url).descartar();
    // A página onde estava pode ser de uma entrada que só existia no rascunho (ex.: um imóvel novo):
    // volta à lista da secção.
    // (/painel/imoveis/x → /painel/imoveis; /painel/c/perguntas/pt~01 → /painel/c/perguntas)
    const partes = voltar.split('/');
    const tamanho = partes[2] === 'c' ? 4 : 3;
    const lista = partes.length > tamanho ? partes.slice(0, tamanho).join('/') : voltar;
    return redirect(comAviso(lista, 'descartado'), 303);
  } catch (e) {
    console.error('[painel] descartar', e);
    return redirect(comAviso(voltar, 'erro'), 303);
  }
};
