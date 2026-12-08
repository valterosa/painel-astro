import type { APIRoute } from 'astro';
import { ErroArmazem, obterArmazem } from '../../nucleo/armazem';
import { interfacePainel } from '../../nucleo/config';
import { lerPagina, lerPaginas, textoPagina, validarPagina } from '../../nucleo/paginas';

/*
 * Editor de páginas: POST { id, pagina } grava a página (e as fotografias novas) num só commit.
 */

export const prerender = false;

const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export const POST: APIRoute = async ({ request, url, locals }) => {
  const { lingua, t } = interfacePainel(locals);
  let corpo: { id?: unknown; pagina?: unknown };
  try {
    corpo = (await request.json()) as typeof corpo;
  } catch {
    return json({ erro: t('pag.erro.pedido') }, 400);
  }
  const armazem = obterArmazem(url);
  try {
    const original = await lerPagina(armazem, String(corpo.id ?? ''));
    if (!original) return json({ erro: t('pag.naoEncontrada') }, 404);
    const paginas = await lerPaginas(armazem);
    const r = validarPagina({ id: original.id, entrada: corpo.pagina, original: original.dados, paginas, lingua });
    const texto = textoPagina(original.texto, r.dados);
    if (texto === original.texto && r.alteracoes.length === 0) return json({ ok: true, alterado: false });
    await armazem.gravar([...r.alteracoes, { caminho: original.ficheiro, texto }], `Páginas: editar ${original.id}`, locals.painel?.email ?? 'painel');
    return json({ ok: true, alterado: true });
  } catch (e) {
    if (!(e instanceof ErroArmazem)) console.error('[painel] gravar página', e);
    return json({ erro: e instanceof ErroArmazem ? e.message : t('pag.erro.guardar') }, e instanceof ErroArmazem ? 400 : 503);
  }
};
