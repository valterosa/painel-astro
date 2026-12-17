import { defineMiddleware } from 'astro:middleware';
import { dominioAcesso, verificarAcesso } from './nucleo/acesso';
import { ErroArmazem } from './nucleo/armazem/tipos';
import { cabecalhosPainel, novoNonce } from './nucleo/cabecalhos';
import { linguaDoPedido } from './nucleo/config';
import { t, type LinguaPainel } from './i18n';

/*
 * Protege tudo o que está em /painel. As páginas públicas do site são estáticas e não passam aqui.
 * Injetado pela integração (addMiddleware, ordem "pre").
 */
export const onRequest = defineMiddleware(async (contexto, seguinte) => {
  const { url, request } = contexto;
  if (contexto.isPrerendered || !(url.pathname === '/painel' || url.pathname.startsWith('/painel/'))) {
    return seguinte();
  }

  const lingua = linguaDoPedido(request.headers.get('cookie'));
  const nonce = novoNonce();
  const cabecalhos = cabecalhosPainel({ caminho: url.pathname, nonce, dominioAcesso: dominioAcesso() });

  // Pedidos que alteram dados só podem vir do próprio painel.
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const origem = request.headers.get('origin');
    if (origem !== url.origin) {
      return new Response(t(lingua, 'acesso.recusado'), { status: 403, headers: cabecalhos });
    }
  }

  const acesso = await verificarAcesso(request, url);
  if (acesso.tipo === 'recusado') {
    return new Response(paginaRecusada(lingua, t(lingua, acesso.motivo)), {
      status: 401,
      headers: { ...cabecalhos, 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
  contexto.locals.painel = { email: acesso.email, papel: acesso.papel, lingua, nonce };

  // As páginas do painel são pequenas: lemos a resposta inteira antes de a enviar. Assim, um erro
  // a meio (ex.: o GitHub recusar o acesso) dá uma página com a explicação, e não uma página partida.
  let resposta: Response;
  try {
    const original = await seguinte();
    let corpo: ArrayBuffer | string = await original.arrayBuffer();
    if (import.meta.env.DEV && original.headers.get('content-type')?.startsWith('text/html')) {
      // A barra de desenvolvimento do Astro traz um script inline, que sem o nonce ficava bloqueado.
      corpo = new TextDecoder().decode(corpo).replace('<script>window.__astro_dev_toolbar__', `<script nonce="${nonce}">window.__astro_dev_toolbar__`);
    }
    resposta = new Response(corpo, { status: original.status, statusText: original.statusText, headers: original.headers });
  } catch (e) {
    console.error('[painel]', e);
    const motivo = e instanceof ErroArmazem ? e.message : t(lingua, 'aviso.erro');
    return new Response(paginaRecusada(lingua, motivo, t(lingua, 'acesso.erroTitulo')), {
      status: 503,
      headers: { ...cabecalhos, 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
  for (const [k, v] of Object.entries(cabecalhos)) {
    // As imagens do painel podem ficar em cache privada por pouco tempo; o resto nunca.
    if (k === 'Cache-Control' && resposta.headers.has(k)) continue;
    resposta.headers.set(k, v);
  }
  return resposta;
});

function paginaRecusada(lingua: LinguaPainel, motivo: string, titulo = t(lingua, 'acesso.titulo')): string {
  const texto = motivo.replace(/[<>&]/g, '');
  return `<!doctype html><html lang="${lingua === 'pt' ? 'pt-PT' : 'en'}" data-painel-erro><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t(lingua, 'painel')}</title><body style="font-family:system-ui;display:grid;place-items:center;min-height:90vh;color:#232339">
<div style="max-width:28rem;text-align:center"><h1 style="font-weight:600">${titulo}</h1><p>${texto}</p>
<p><a href="/painel">${t(lingua, 'acesso.tentar')}</a></p></div></body></html>`;
}
