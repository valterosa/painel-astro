/* Verificação das imagens enviadas pelo painel. */

export const MAX_BYTES_IMAGEM = 12 * 1024 * 1024;

/** O formato real da imagem, pelos primeiros bytes (não confiamos no nome nem no tipo enviado). */
export function formatoImagem(base64: string): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  let b: Uint8Array;
  try {
    b = Uint8Array.from(atob(base64.slice(0, 16)), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  const ascii = String.fromCharCode(...b);
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export const EXTENSAO: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
