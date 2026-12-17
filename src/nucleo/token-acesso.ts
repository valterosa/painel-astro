/*
 * Verificação do token do Cloudflare Access (JWT assinado com RS256).
 *
 * As chaves públicas ficam em memória durante uma hora. A Cloudflare muda-as de tempos a tempos:
 * se o token vier assinado por uma chave que não conhecemos (`kid`), pedimos a lista outra vez antes
 * de o recusar. Como o `kid` vem de fora, e qualquer pessoa o pode inventar, esses pedidos extra
 * fazem-se no máximo uma vez por minuto.
 *
 * Sem imports do Astro, para se poder testar com `npm test`.
 */

interface Chave extends JsonWebKey {
  kid?: string;
}

const VALIDADE = 60 * 60 * 1000;
const INTERVALO_EXTRA = 60 * 1000;

let cache: { equipa: string; chaves: Chave[]; ate: number; extraDesde: number } | undefined;

function base64url(texto: string): Uint8Array<ArrayBuffer> {
  const b64 = texto.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(texto.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function pedirChaves(equipa: string): Promise<Chave[]> {
  const resposta = await fetch(`https://${equipa}/cdn-cgi/access/certs`);
  if (!resposta.ok) throw new Error('Não foi possível obter as chaves do Cloudflare Access');
  const { keys } = (await resposta.json()) as { keys?: Chave[] };
  if (!Array.isArray(keys)) throw new Error('Resposta inesperada do Cloudflare Access');
  // O intervalo conta a partir do fim do pedido: os pedidos que chegam ao mesmo tempo (a página e as
  // imagens dela) pedem cada um a lista, em vez de serem recusados enquanto o primeiro espera.
  cache = { equipa, chaves: keys, ate: Date.now() + VALIDADE, extraDesde: Date.now() + INTERVALO_EXTRA };
  return keys;
}

async function procurarChave(equipa: string, kid: string): Promise<Chave | undefined> {
  const procurar = (chaves: Chave[]) => chaves.find((k) => k.kid === kid);
  const atual = cache;
  if (!atual || atual.equipa !== equipa || atual.ate <= Date.now()) return procurar(await pedirChaves(equipa));
  const conhecida = procurar(atual.chaves);
  if (conhecida || atual.extraDesde > Date.now()) return conhecida;
  try {
    return procurar(await pedirChaves(equipa));
  } catch (e) {
    // As chaves que já tínhamos continuam a servir; só o próximo pedido extra é que espera.
    atual.extraDesde = Date.now() + INTERVALO_EXTRA;
    throw e;
  }
}

/**
 * Email de quem entrou, ou null se o token não for válido (assinatura, destinatário, emissor, validade).
 * Dá erro se não for possível obter as chaves.
 */
export async function verificarToken(token: string, equipa: string, aud: string): Promise<string | null> {
  const partes = token.split('.');
  if (partes.length !== 3) return null;
  const [h, p, s] = partes as [string, string, string];
  const cabecalho = JSON.parse(new TextDecoder().decode(base64url(h))) as { alg?: string; kid?: string };
  if (cabecalho.alg !== 'RS256' || typeof cabecalho.kid !== 'string') return null;
  const jwk = await procurarChave(equipa, cabecalho.kid);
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
