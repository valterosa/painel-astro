import type { APIRoute } from 'astro';
import { ErroArmazem, obterArmazem } from '../../nucleo/armazem';
import { colecoes, idValido, lerColecao } from '../../nucleo/colecoes';
import { ehAdmin, interfacePainel } from '../../nucleo/config';
import { formatoImagem, MAX_BYTES_IMAGEM } from '../../nucleo/imagens';
import { alteracoesApagarFotos, alteracoesNovasFotos, alteracoesOrdem, CAMPOS_ALT, lerFotografias } from '../../nucleo/listagem';

/*
 * Fotografias de uma entrada de uma listagem. Corpo JSON: { acao, colecao, entrada, ... }
 *  - carregar: { ficheiros: [{ base64 }] }  (até 25 por pedido; o browser já as reduziu)
 *  - ordenar:  { fotos: [{ id, alt, alt_en… }] }  (todas, pela nova ordem)
 *  - apagar:   { id }
 */
export const prerender = false;

const MAX_POR_PEDIDO = 25;
const MAX_ALT = 300;

const json = (dados: object, status = 200) =>
  new Response(JSON.stringify(dados), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const objeto = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;

export const POST: APIRoute = async ({ request, url, locals }) => {
  const { t } = interfacePainel(locals);
  const pedido = objeto(await request.json().catch(() => null));
  const base = colecoes().find((c) => c.nome === pedido.colecao && c.pistas.listagem?.galeria);
  const id = String(pedido.entrada ?? '');
  if (!base || !idValido(id)) return json({ erro: t('col.naoEncontrada') }, 404);
  if (base.pistas.soAdmin && !ehAdmin(locals)) return json({ erro: t('papel.soAdmin') }, 403);

  const armazem = obterArmazem(url);
  try {
    const { colecao, entradas } = await lerColecao(armazem, base);
    const entrada = entradas.find((e) => e.id === id);
    if (!entrada) return json({ erro: t('col.naoEncontrada') }, 404);
    const fotos = await lerFotografias(armazem, colecao, id);
    const gravar = async (alteracoes: Parameters<typeof armazem.gravar>[0], descricao: string) => {
      if (alteracoes.length > 0) await armazem.gravar(alteracoes, `${colecao.nome} ${id}: ${descricao}`, locals.painel?.email ?? '');
    };

    if (pedido.acao === 'carregar') {
      const lista = Array.isArray(pedido.ficheiros) ? pedido.ficheiros : [];
      if (lista.length === 0 || lista.length > MAX_POR_PEDIDO) return json({ erro: t('fotos.erro.quantas', { n: MAX_POR_PEDIDO }) }, 400);
      const novas: { base64: string; tipo: string }[] = [];
      for (const item of lista) {
        const base64 = String(objeto(item).base64 ?? '');
        const tipo = formatoImagem(base64);
        if (!tipo) return json({ erro: t('col.erro.imagem') }, 400);
        if ((base64.length * 3) / 4 > MAX_BYTES_IMAGEM) return json({ erro: t('col.erro.imagemGrande') }, 400);
        novas.push({ base64, tipo });
      }
      await gravar(alteracoesNovasFotos(colecao, entrada, fotos, novas), novas.length === 1 ? 'nova fotografia' : `${novas.length} fotografias novas`);
      return json({ ok: true, total: fotos.length + novas.length });
    }

    if (pedido.acao === 'ordenar') {
      const editadas = (Array.isArray(pedido.fotos) ? pedido.fotos : []).map((f) => {
        const o = objeto(f);
        return { id: String(o.id ?? ''), alt: Object.fromEntries(CAMPOS_ALT.flatMap((c) => (typeof o[c] === 'string' ? [[c, (o[c] as string).slice(0, MAX_ALT)]] : []))) };
      });
      const atuais = new Set(fotos.map((f) => f.id));
      // Cada fotografia uma só vez: outra pessoa pode ter mudado a galeria entretanto.
      if (editadas.length !== atuais.size || new Set(editadas.map((e) => e.id)).size !== atuais.size || !editadas.every((e) => atuais.has(e.id))) return json({ erro: t('fotos.erro.mudou') }, 409);
      const alteracoes = alteracoesOrdem(fotos, editadas);
      await gravar(alteracoes, 'ordem e descrições das fotografias');
      return json({ ok: true, alterados: alteracoes.length });
    }

    if (pedido.acao === 'apagar') {
      const foto = fotos.find((f) => f.id === pedido.id);
      if (!foto) return json({ erro: t('col.naoEncontrada') }, 404);
      await gravar(alteracoesApagarFotos(colecao, id, [foto]), 'apagar fotografia');
      return json({ ok: true });
    }
    return json({ erro: t('pag.erro.pedido') }, 400);
  } catch (e) {
    console.error('[painel] galeria', e);
    return json({ erro: e instanceof ErroArmazem ? e.message : t('col.erro.guardar') }, 500);
  }
};
