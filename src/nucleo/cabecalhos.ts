/*
 * Cabeçalhos de segurança das respostas de /painel (postos pelo middleware).
 *
 * As páginas do painel só correm scripts do próprio site em ficheiro, ou inline com o nonce do pedido
 * (Astro.locals.painel.nonce). Texto vindo de fora (uma mensagem, por exemplo) nunca corre como script,
 * mesmo que uma página se esqueça de o escapar.
 *
 * A pré-visualização é diferente: mostra uma página do site, com os scripts, mapas e vídeos que o site
 * quiser. Por isso tem uma política própria, e o editor carrega-a como uma página (com srcdoc herdava a
 * política do editor e ficava sem eles).
 */
const COMUNS = {
  'X-Robots-Tag': 'noindex, nofollow',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

export function cabecalhosPainel(o: { caminho: string; nonce: string; dominioAcesso: string | null }): Record<string, string> {
  if (o.caminho.startsWith('/painel/previsualizar/')) {
    return {
      ...COMUNS,
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy': politica({
        'object-src': "'none'",
        'base-uri': "'self'",
        'form-action': "'none'",
        'frame-ancestors': "'self'",
      }),
    };
  }
  return {
    ...COMUNS,
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': politica({
      'default-src': "'self'",
      'script-src': `'self' 'nonce-${o.nonce}'`,
      // Os atributos style e o CSS inline (build.inlineStylesheets) não se conseguem marcar com nonce.
      'style-src': "'self' 'unsafe-inline'",
      'img-src': "'self' data: blob:",
      'font-src': "'self' data:",
      'object-src': "'none'",
      'base-uri': "'none'",
      // Com a sessão expirada, o Access reencaminha o envio para o login; sem isto o browser bloqueava-o.
      'form-action': o.dominioAcesso ? `'self' https://${o.dominioAcesso}` : "'self'",
      'frame-ancestors': "'none'",
    }),
  };
}

const politica = (regras: Record<string, string>) =>
  Object.entries(regras)
    .map(([nome, valor]) => `${nome} ${valor}`)
    .join('; ');

export function novoNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}
