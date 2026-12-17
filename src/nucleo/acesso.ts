import { PAINEL_ACCESS_AUD, PAINEL_ACCESS_EQUIPA, PAINEL_EMAILS } from 'astro:env/server';
import type { ChaveTexto } from '../i18n';

/*
 * Quem está a usar o painel.
 *
 * Em produção, /painel fica atrás do Cloudflare Access (login por código enviado para o email,
 * sem palavras-passe guardadas por nós). O Access junta a cada pedido um token assinado
 * (Cf-Access-Jwt-Assertion). Verificamos aqui a assinatura, o destinatário (AUD), o emissor e a
 * validade, para o painel não depender só de a rota estar bem configurada na Cloudflare.
 * Opcionalmente, PAINEL_EMAILS limita ainda mais quem entra.
 */

export type Acesso =
  | { readonly tipo: 'ok'; readonly email: string }
  | { readonly tipo: 'recusado'; readonly motivo: ChaveTexto };

interface Chave extends JsonWebKey {
  kid?: string;
}

let cacheChaves: { equipa: string; ate: number; chaves: Chave[] } | undefined;

function base64url(texto: string): Uint8Array<ArrayBuffer> {
  const b64 = texto.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(texto.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function chaves(equipa: string): Promise<Chave[]> {
  if (cacheChaves && cacheChaves.equipa === equipa && cacheChaves.ate > Date.now()) return cacheChaves.chaves;
  const resposta = await fetch(`https://${equipa}/cdn-cgi/access/certs`);
  if (!resposta.ok) throw new Error('Não foi possível obter as chaves do Cloudflare Access');
  const { keys } = (await resposta.json()) as { keys: Chave[] };
  cacheChaves = { equipa, ate: Date.now() + 60 * 60 * 1000, chaves: keys };
  return keys;
}

async function verificarToken(token: string, equipa: string, aud: string): Promise<string | null> {
  const partes = token.split('.');
  if (partes.length !== 3) return null;
  const [h, p, s] = partes as [string, string, string];
  const cabecalho = JSON.parse(new TextDecoder().decode(base64url(h))) as { alg?: string; kid?: string };
  if (cabecalho.alg !== 'RS256') return null;
  const jwk = (await chaves(equipa)).find((k) => k.kid === cabecalho.kid);
  if (!jwk) return null;
  const chave = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valido = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', chave, base64url(s), new TextEncoder().encode(`${h}.${p}`));
  if (!valido) return null;
  const dados = JSON.parse(new TextDecoder().decode(base64url(p))) as {
    aud?: string | string[];
    iss?: string;
    exp?: number;
    nbf?: number;
    email?: string;
  };
  const agora = Date.now() / 1000;
  const auds = Array.isArray(dados.aud) ? dados.aud : [dados.aud];
  if (!auds.includes(aud)) return null;
  if (dados.iss !== `https://${equipa}`) return null;
  if (!dados.exp || dados.exp < agora || (dados.nbf && dados.nbf > agora + 60)) return null;
  return typeof dados.email === 'string' ? dados.email.toLowerCase() : null;
}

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
