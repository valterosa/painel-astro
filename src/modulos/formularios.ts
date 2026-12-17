import { env } from 'cloudflare:workers';
import { PAINEL_TURNSTILE_SEGREDO } from 'astro:env/server';
import { config } from 'virtual:painel/config';
import { colunas, guardarMensagem } from './mensagens';

/*
 * Receção dos formulários públicos do site, antes de chegarem à caixa de mensagens:
 *  1. só aceita pedidos POST feitos a partir do próprio site (Origin);
 *  2. limite de pedidos por visitante (mensagens.limite na config, um Rate Limiting binding);
 *  3. tamanho máximo do pedido, contado enquanto chega;
 *  4. campo escondido para robôs;
 *  5. campos: obrigatórios, tamanhos, formato do email; o que não for coluna da caixa é ignorado;
 *  6. Turnstile (mensagens.turnstile na config e o segredo PAINEL_TURNSTILE_SEGREDO).
 * Só depois grava. A resposta ao visitante (página de sucesso ou de erro) é do site.
 */

/** Tamanho máximo de cada campo, em caracteres. As colunas extra usam LIMITE_EXTRA. */
export const LIMITES: Readonly<Record<string, number>> = { origem: 80, assunto: 120, nome: 120, telefone: 40, email: 160, mensagem: 4000 };
export const LIMITE_EXTRA = 200;

const TAMANHO_PEDIDO = 64 * 1024;
const VERIFICAR = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
/** Segredo de teste publicado pela Cloudflare: aceita sempre. Só em `astro dev`, com a chave de teste de Turnstile.astro. */
const SEGREDO_TESTE = '1x0000000000000000000000000000000AA';

export type DadosFormulario = Record<string, string>;

export interface OpcoesFormulario {
  /** Campos obrigatórios (por omissão, o nome). Também é sempre preciso um telefone ou um email. */
  obrigatorios?: readonly string[];
  /** Tamanhos máximos diferentes dos de LIMITES, por campo. */
  limites?: Readonly<Record<string, number>>;
  /** Nome do campo escondido que só os robôs preenchem (por omissão "website"). */
  armadilha?: string;
  /** Muda os dados já validados antes de gravar (ex.: pôr o assunto em português). */
  preparar?: (dados: DadosFormulario) => DadosFormulario;
}

export type ResultadoFormulario =
  /** `numero` é null se a gravação falhou ou se a base não está ligada: avisar por email ou mostrar erro. */
  | { readonly tipo: 'recebido'; readonly numero: number | null; readonly lingua: string; readonly dados: DadosFormulario }
  /** Um robô preencheu o campo escondido: nada foi gravado. Responder como se tivesse corrido bem. */
  | { readonly tipo: 'robo'; readonly lingua: string }
  | {
      readonly tipo: 'recusado';
      readonly motivo: 'pedido' | 'origem' | 'limite' | 'tamanho' | 'campos' | 'verificacao';
      /** Código HTTP adequado, para sites que respondem sem redirecionar. */
      readonly estado: number;
      readonly lingua: string;
      /** Campos em falta ou inválidos (motivo "campos"). */
      readonly campos: readonly string[];
    };

/** Valida um formulário do site e guarda-o na caixa de mensagens. */
export async function receberFormulario(request: Request, opcoes: OpcoesFormulario = {}): Promise<ResultadoFormulario> {
  if (!config.mensagens) throw new Error('[painel-astro] O módulo de mensagens não está ligado na config.');
  let lingua = config.linguas.principal;
  const recusar = (motivo: Extract<ResultadoFormulario, { tipo: 'recusado' }>['motivo'], estado: number, campos: string[] = []) =>
    ({ tipo: 'recusado', motivo, estado, lingua, campos }) as const;

  if (request.method !== 'POST') return recusar('pedido', 405);
  if (request.headers.get('origin') !== new URL(request.url).origin) return recusar('origem', 403);
  if (!(await dentroDoLimite(request))) return recusar('limite', 429);

  const corpo = await lerCorpo(request, TAMANHO_PEDIDO);
  if (!corpo) return recusar('tamanho', 413);
  let form: FormData;
  try {
    form = await new Response(corpo, { headers: { 'Content-Type': request.headers.get('content-type') ?? '' } }).formData();
  } catch {
    return recusar('pedido', 400);
  }

  const pedida = texto(form, 'lingua') || texto(form, 'lang');
  if (config.linguas.conteudo.includes(pedida)) lingua = pedida;
  if (texto(form, opcoes.armadilha ?? 'website')) return { tipo: 'robo', lingua };

  const dados: DadosFormulario = {};
  const invalidos = new Set<string>();
  for (const campo of colunas()) {
    if (campo === 'lingua') continue;
    const valor = texto(form, campo, campo === 'mensagem');
    if (valor.length > (opcoes.limites?.[campo] ?? LIMITES[campo] ?? LIMITE_EXTRA)) invalidos.add(campo);
    dados[campo] = valor;
  }
  for (const campo of opcoes.obrigatorios ?? ['nome']) if (!dados[campo]) invalidos.add(campo);
  if (!dados.telefone && !dados.email) invalidos.add('telefone').add('email');
  if (dados.email && !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(dados.email)) invalidos.add('email');
  if (invalidos.size > 0) return recusar('campos', 400, [...invalidos]);

  // Depois dos campos: cada resposta do Turnstile só serve uma vez.
  if (!(await passouTurnstile(texto(form, 'cf-turnstile-response')))) return recusar('verificacao', 403);

  const finais = opcoes.preparar ? opcoes.preparar(dados) : dados;
  let numero: number | null = null;
  try {
    numero = await guardarMensagem({ ...finais, lingua });
  } catch (e) {
    console.error('[painel] formulário: falhou a gravação na caixa de mensagens', e);
  }
  return { tipo: 'recebido', numero, lingua, dados: finais };
}

/** O valor sem caracteres de controlo. Só a mensagem pode ter várias linhas. */
function texto(form: FormData, campo: string, linhas = false): string {
  const valor = form.get(campo);
  if (typeof valor !== 'string') return '';
  const limpo = valor.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ');
  return (linhas ? limpo : limpo.replace(/\n/g, ' ')).trim();
}

/** O corpo do pedido, ou null se passar do máximo. Não confia no Content-Length. */
async function lerCorpo(request: Request, maximo: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(request.headers.get('content-length')) > maximo) return null;
  const leitor = request.body?.getReader();
  if (!leitor) return new Uint8Array(0);
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > maximo) {
      await leitor.cancel().catch(() => {});
      return null;
    }
    partes.push(value);
  }
  const corpo = new Uint8Array(total);
  let posicao = 0;
  for (const p of partes) {
    corpo.set(p, posicao);
    posicao += p.byteLength;
  }
  return corpo;
}

/** Se o limitador faltar ou falhar, o pedido passa: perder o contacto de um cliente é pior. O erro fica nos registos. */
async function dentroDoLimite(request: Request): Promise<boolean> {
  const nome = config.mensagens && config.mensagens.limite;
  if (!nome) return true;
  const limitador = (env as Record<string, unknown>)[nome] as { limit(o: { key: string }): Promise<{ success: boolean }> } | undefined;
  if (!limitador) {
    console.error(`[painel] formulário: falta o Rate Limiting binding "${nome}" no Worker`);
    return true;
  }
  try {
    return (await limitador.limit({ key: visitante(request.headers.get('cf-connecting-ip') ?? '') })).success;
  } catch (e) {
    console.error('[painel] formulário: o limitador de pedidos falhou', e);
    return true;
  }
}

/** Em IPv6 conta a rede (/64), porque cada visitante tem milhões de endereços. */
function visitante(ip: string): string {
  if (!ip.includes(':')) return ip || 'desconhecido';
  const [inicio = '', fim] = ip.split('::');
  const a = inicio ? inicio.split(':') : [];
  const b = fim ? fim.split(':') : [];
  const grupos = fim === undefined ? a : [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return grupos.slice(0, 4).join(':');
}

/** Com Turnstile na config, sem uma verificação válida o pedido não passa. */
async function passouTurnstile(resposta: string): Promise<boolean> {
  if (!config.mensagens || !config.mensagens.turnstile) return true;
  const segredo = import.meta.env.DEV ? SEGREDO_TESTE : PAINEL_TURNSTILE_SEGREDO;
  if (!segredo) {
    console.error('[painel] formulário recusado: falta o segredo PAINEL_TURNSTILE_SEGREDO no Worker');
    return false;
  }
  if (!resposta || resposta.length > 2048) return false;
  try {
    const r = await fetch(VERIFICAR, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: segredo, response: resposta }),
      signal: AbortSignal.timeout(8000),
    });
    const resultado = (await r.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (resultado.success !== true) console.warn('[painel] formulário recusado pelo Turnstile', resultado['error-codes']);
    return resultado.success === true;
  } catch (e) {
    console.error('[painel] formulário: sem resposta do Turnstile', e);
    return false;
  }
}
