/* Tokens como os do Cloudflare Access, assinados com chaves criadas para os testes. */
const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const b64 = (dados) => Buffer.from(dados).toString('base64url');

export const AUD = 'aud-do-painel';

export async function novaChave(kid) {
  const par = await crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['sign', 'verify']);
  return { kid, privada: par.privateKey, publica: { ...(await crypto.subtle.exportKey('jwk', par.publicKey)), kid } };
}

export async function assinar(chave, equipa, { cabecalho = {}, ...dados } = {}) {
  const agora = Math.floor(Date.now() / 1000);
  const h = b64(JSON.stringify({ alg: 'RS256', kid: chave.kid, ...cabecalho }));
  const p = b64(JSON.stringify({ aud: [AUD], iss: `https://${equipa}`, exp: agora + 86_400, email: 'Ana@Exemplo.pt', ...dados }));
  return `${h}.${p}.${b64(await crypto.subtle.sign(RSA, chave.privada, Buffer.from(`${h}.${p}`)))}`;
}
