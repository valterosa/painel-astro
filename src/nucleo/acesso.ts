import { PAINEL_ACCESS_AUD, PAINEL_ACCESS_EQUIPA, PAINEL_EMAILS } from 'astro:env/server';
import type { ChaveTexto } from '../i18n';
import { verificarToken } from './token-acesso';

/*
 * Quem está a usar o painel.
 *
 * Em produção, /painel fica atrás do Cloudflare Access (login por código enviado para o email,
 * sem palavras-passe guardadas por nós). O Access junta a cada pedido um token assinado
 * (Cf-Access-Jwt-Assertion). Verificamos (token-acesso.ts) a assinatura, o destinatário (AUD), o emissor e a
 * validade, para o painel não depender só de a rota estar bem configurada na Cloudflare.
 * Opcionalmente, PAINEL_EMAILS limita ainda mais quem entra.
 */

export type Acesso =
  | { readonly tipo: 'ok'; readonly email: string }
  | { readonly tipo: 'recusado'; readonly motivo: ChaveTexto };

/** Domínio da equipa no Access (onde fica o login), ou null se não estiver configurado. */
export function dominioAcesso(): string | null {
  if (!PAINEL_ACCESS_EQUIPA) return null;
  const equipa = PAINEL_ACCESS_EQUIPA.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return equipa.includes('.') ? equipa : `${equipa}.cloudflareaccess.com`;
}

export async function verificarAcesso(request: Request, url: URL): Promise<Acesso> {
  const dominio = dominioAcesso();
  if (!dominio || !PAINEL_ACCESS_AUD) {
    // Sem Access configurado, só se entra no próprio computador, em `astro dev`.
    if (import.meta.env.DEV && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
      return { tipo: 'ok', email: 'local' };
    }
    return { tipo: 'recusado', motivo: 'acesso.naoConfigurado' };
  }
  const cookie = /(?:^|;\s*)CF_Authorization=([^;]+)/.exec(request.headers.get('cookie') ?? '')?.[1];
  const token = request.headers.get('cf-access-jwt-assertion') ?? cookie;
  if (!token) return { tipo: 'recusado', motivo: 'acesso.entrar' };
  let email: string | null = null;
  try {
    email = await verificarToken(token, dominio, PAINEL_ACCESS_AUD);
  } catch {
    return { tipo: 'recusado', motivo: 'acesso.naoConfirmado' };
  }
  if (!email) return { tipo: 'recusado', motivo: 'acesso.expirou' };
  const permitidos = (PAINEL_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (permitidos.length > 0 && !permitidos.includes(email)) {
    return { tipo: 'recusado', motivo: 'acesso.emailRecusado' };
  }
  return { tipo: 'ok', email };
}
