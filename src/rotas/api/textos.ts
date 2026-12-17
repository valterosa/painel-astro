import type { APIRoute } from 'astro';
import { ErroArmazem, obterArmazem } from '../../nucleo/armazem';
import { ehAdmin, interfacePainel } from '../../nucleo/config';
import { alteracoesTextos, lerTextos, type AlteracaoTexto } from '../../nucleo/textos';

/*
 * Editor visual de textos.
 *  GET  ?f=<ficheiro>&f=…   → os textos atuais do rascunho (para mostrar o que ainda não foi publicado)
 *  POST { alteracoes, descricao } → grava tudo num só commit
 */

export const prerender = false;

const json = (dados: unknown, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export const GET: APIRoute = async ({ url, locals }) => {
  const { lingua, t } = interfacePainel(locals);
  const ficheiros = url.searchParams.getAll('f').slice(0, 40);
  try {
    return json(await lerTextos(obterArmazem(url), ficheiros, lingua));
  } catch (e) {
    console.error('[painel] textos', e);
    return json({ erro: e instanceof ErroArmazem ? e.message : t('textos.erroLer') }, 503);
  }
};

export const POST: APIRoute = async ({ request, url, locals }) => {
  const { lingua, t } = interfacePainel(locals);
  let corpo: { alteracoes?: AlteracaoTexto[]; descricao?: string };
  try {
    corpo = (await request.json()) as typeof corpo;
  } catch {
    return json({ erro: t('textos.erroPedido') }, 400);
  }
  const armazem = obterArmazem(url);
  try {
    const alteracoes = await alteracoesTextos(armazem, Array.isArray(corpo.alteracoes) ? corpo.alteracoes : [], lingua, ehAdmin(locals));
    if (alteracoes.length > 0) {
      const descricao = String(corpo.descricao ?? '').replace(/[^\p{L}\p{N} ,()·-]/gu, '').slice(0, 80) || t('textos.paginas');
      await armazem.gravar(alteracoes, `Textos: ${descricao}`, locals.painel?.email ?? 'painel');
    }
    return json({ ok: true, ficheiros: alteracoes.length });
  } catch (e) {
    if (!(e instanceof ErroArmazem)) console.error('[painel] gravar textos', e);
    return json({ erro: e instanceof ErroArmazem ? e.message : t('textos.erroGuardar') }, e instanceof ErroArmazem ? 400 : 503);
  }
};
