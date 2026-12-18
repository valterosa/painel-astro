import { PAINEL_ACCESS_AUD, PAINEL_ACCESS_EQUIPA, PAINEL_ADMINS, PAINEL_EMAILS } from 'astro:env/server';
import { config } from 'virtual:painel/config';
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
 *
 * PAINEL_ADMINS diz quem é administrador; as outras pessoas são editoras. Sem essa variável, todas são
 * administradoras, como antes de haver papéis.
 *
 * Com `utilizadores` na config e PAINEL_ADMINS definida, só entra quem está em PAINEL_ADMINS, em PAINEL_EMAILS
 * ou na lista de /painel/utilizadores (modulos/utilizadores.ts).
 */

export type Papel = 'administrador' | 'editor';

export type Acesso =
  | { readonly tipo: 'ok'; readonly email: string; readonly papel: Papel }
  | { readonly tipo: 'recusado'; readonly motivo: ChaveTexto };

/** Domínio da equipa no Access (onde fica o login), ou null se não estiver configurado. */
export function dominioAcesso(): string | null {
  if (!PAINEL_ACCESS_EQUIPA) return null;
  const equipa = PAINEL_ACCESS_EQUIPA.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return equipa.includes('.') ? equipa : `${equipa}.cloudflareaccess.com`;
}

/** Emails de uma variável do Worker, separados por vírgulas. */
const lista = (valor: string | undefined) =>
  (valor ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

/** Há administradores definidos no Worker? Sem eles, quem passa no Access é administrador e a lista não se aplica. */
export const papeisAtivos = (): boolean => PAINEL_ADMINS !== undefined;

/** As pessoas definidas nas variáveis do Worker, que não se mudam no painel. */
export function utilizadoresFixos(): { email: string; papel: Papel }[] {
  const admins = [...new Set(lista(PAINEL_ADMINS))];
  const outros = [...new Set(lista(PAINEL_EMAILS))].filter((e) => !admins.includes(e));
  return [...admins.map((email) => ({ email, papel: 'administrador' as const })), ...outros.map((email) => ({ email, papel: 'editor' as const }))];
}

export async function verificarAcesso(request: Request, url: URL): Promise<Acesso> {
  const dominio = dominioAcesso();
  if (!dominio || !PAINEL_ACCESS_AUD) {
    // Sem Access configurado, só se entra no próprio computador, em `astro dev`.
    if (import.meta.env.DEV && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
      return { tipo: 'ok', email: 'local', papel: 'administrador' };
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
  const permitidos = lista(PAINEL_EMAILS);
  const admins = lista(PAINEL_ADMINS);
  if (config.utilizadores && papeisAtivos()) {
    // Primeiro os do Worker: entram mesmo que a base falhe.
    if (admins.includes(email)) return { tipo: 'ok', email, papel: 'administrador' };
    let papel: Papel | null;
    try {
      // Só se carrega com o módulo ligado: o middleware também corre na build, em sites sem D1.
      const { papelNaLista } = await import('../modulos/utilizadores');
      papel = await papelNaLista(email);
    } catch (e) {
      console.error('[painel] utilizadores', e);
      return { tipo: 'recusado', motivo: 'acesso.naoConfirmado' };
    }
    papel ??= permitidos.includes(email) ? 'editor' : null;
    return papel ? { tipo: 'ok', email, papel } : { tipo: 'recusado', motivo: 'acesso.emailRecusado' };
  }
  if (permitidos.length > 0 && !permitidos.includes(email) && !admins.includes(email)) {
    return { tipo: 'recusado', motivo: 'acesso.emailRecusado' };
  }
  // Uma variável definida mas sem emails não dá administração a ninguém.
  const papel = PAINEL_ADMINS === undefined || admins.includes(email) ? 'administrador' : 'editor';
  return { tipo: 'ok', email, papel };
}
