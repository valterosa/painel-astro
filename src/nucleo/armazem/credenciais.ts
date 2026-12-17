import { ErroArmazem } from './tipos';

/*
 * Com que identidade o painel fala com o GitHub:
 *  - GitHub App (recomendado): a chave privada assina um JWT de poucos minutos, que se troca por um
 *    token de instalação. Esse token dura uma hora, só vale para o repositório do site e só mexe em conteúdos;
 *  - token fine-grained: de longa duração, guardado tal e qual no Worker.
 */

export const API = 'https://api.github.com';

export const CABECALHOS = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'painel-astro',
} as const;

export interface Credencial {
  token(): Promise<string>;
  /** Esquece um token que o GitHub recusou. Devolve false se não houver maneira de pedir outro. */
  esquecer(recusado: string): boolean;
  /** Mensagens para quando o GitHub responde 401 e 403. */
  readonly recusado: string;
  readonly semPermissao: string;
}

export function credencialToken(token: string): Credencial {
  return {
    token: async () => token,
    esquecer: () => false,
    recusado: 'O GitHub não aceitou o token do painel: está incompleto, foi revogado ou expirou. Crie um novo e volte a guardar PAINEL_GITHUB_TOKEN.',
    semPermissao: 'O token do painel não tem permissão para este repositório. Dê-lhe acesso ao repositório com "Contents: Read and write".',
  };
}

interface ConfiguracaoApp {
  readonly id: string; // App ID ou Client ID
  readonly chave: string; // ficheiro .pem que o GitHub dá, tal e qual
  readonly repositorio: string; // "conta/nome"
}

// Entre pedidos guarda-se só o valor. Uma promessa não pode passar de um pedido para outro no Worker.
const cacheTokens = new Map<string, { token: string; ate: number }>();
const MARGEM = 5 * 60 * 1000; // pede um token novo 5 minutos antes de o atual expirar

export function credencialApp(cfg: ConfiguracaoApp): Credencial {
  const indice = `${cfg.id} ${cfg.repositorio}`;
  let emCurso: Promise<string> | undefined; // leituras em paralelo na mesma página partilham um só pedido

  async function pedir(): Promise<string> {
    const jwt = await jwtDaApp(cfg.id, cfg.chave);
    const [dono, nome] = cfg.repositorio.split('/') as [string, string];
    const gh = (caminho: string, body?: unknown) =>
      fetch(API + caminho, {
        method: body ? 'POST' : 'GET',
        headers: { ...CABECALHOS, Authorization: `Bearer ${jwt}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });

    const instalacao = await gh(`/repos/${dono}/${nome}/installation`);
    if (instalacao.status === 401) {
      throw new ErroArmazem('O GitHub não aceitou a GitHub App do painel. Confirme que PAINEL_GITHUB_APP_ID e PAINEL_GITHUB_APP_CHAVE são da mesma App e que a chave não foi apagada.');
    }
    if (instalacao.status === 404) {
      throw new ErroArmazem(`A GitHub App do painel não está instalada em ${cfg.repositorio}. Instale-a nesse repositório.`);
    }
    if (!instalacao.ok) throw new ErroArmazem(`GitHub respondeu ${instalacao.status} ao procurar a instalação da GitHub App`);
    const { id } = (await instalacao.json()) as { id: number };

    // Pede menos do que a App possa ter: só este repositório e só os conteúdos.
    const resposta = await gh(`/app/installations/${id}/access_tokens`, { repositories: [nome], permissions: { contents: 'write' } });
    if (resposta.status === 403 || resposta.status === 422) {
      throw new ErroArmazem('A GitHub App do painel não tem a permissão "Contents: Read and write", a permissão ainda não foi aceite na instalação, ou a instalação está suspensa.');
    }
    if (!resposta.ok) throw new ErroArmazem(`GitHub respondeu ${resposta.status} ao criar o token da GitHub App`);
    const { token, expires_at } = (await resposta.json()) as { token: string; expires_at: string };
    cacheTokens.set(indice, { token, ate: Date.parse(expires_at) - MARGEM });
    return token;
  }

  return {
    async token() {
      const guardado = cacheTokens.get(indice);
      if (guardado && guardado.ate > Date.now()) return guardado.token;
      emCurso ??= pedir().finally(() => {
        emCurso = undefined;
      });
      return emCurso;
    },
    esquecer(recusado) {
      // Só apaga o que foi recusado: outra leitura pode já ter pedido um novo.
      if (cacheTokens.get(indice)?.token === recusado) cacheTokens.delete(indice);
      return true;
    },
    recusado: 'O GitHub não aceitou o token da GitHub App do painel. Confirme que a App continua instalada no repositório.',
    semPermissao: 'O GitHub recusou o pedido da GitHub App do painel. Confirme que está instalada neste repositório com "Contents: Read and write".',
  };
}

async function jwtDaApp(id: string, pem: string): Promise<string> {
  let chave: CryptoKey;
  try {
    chave = await crypto.subtle.importKey('pkcs8', lerChave(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  } catch {
    throw new ErroArmazem('PAINEL_GITHUB_APP_CHAVE não é uma chave válida. Guarde o conteúdo completo do ficheiro .pem que o GitHub deu.');
  }
  const agora = Math.floor(Date.now() / 1000);
  // Um minuto para trás, por causa de relógios desacertados. O GitHub aceita no máximo 10 minutos.
  const dados = { iat: agora - 60, exp: agora + 8 * 60, iss: id };
  const codificar = (o: unknown) => base64url(new TextEncoder().encode(JSON.stringify(o)));
  const corpo = `${codificar({ alg: 'RS256', typ: 'JWT' })}.${codificar(dados)}`;
  const assinatura = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', chave, new TextEncoder().encode(corpo));
  return `${corpo}.${base64url(new Uint8Array(assinatura))}`;
}

/** A chave em PKCS#8, o único formato que o WebCrypto lê. O GitHub dá-a em PKCS#1 ("BEGIN RSA PRIVATE KEY"). */
function lerChave(pem: string): Uint8Array<ArrayBuffer> {
  // Num .dev.vars a chave pode estar numa só linha, com "\n" escrito.
  const texto = pem.replace(/\\n/g, '\n');
  const bloco = /-----BEGIN (RSA )?PRIVATE KEY-----([\s\S]+?)-----END (?:RSA )?PRIVATE KEY-----/.exec(texto);
  if (!bloco) throw new Error('sem bloco PEM');
  const der = Uint8Array.from(atob(bloco[2]!.replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  if (!bloco[1]) return der;
  // SEQUENCE { INTEGER 0, SEQUENCE { OID rsaEncryption, NULL }, OCTET STRING { PKCS#1 } }
  const versaoEAlgoritmo = [0x02, 0x01, 0x00, 0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  return elementoDer(0x30, Uint8Array.from([...versaoEAlgoritmo, ...elementoDer(0x04, der)]));
}

function elementoDer(tipo: number, conteudo: Uint8Array): Uint8Array<ArrayBuffer> {
  const tamanho: number[] = [];
  for (let n = conteudo.length; n > 0; n >>= 8) tamanho.unshift(n & 0xff);
  const cabecalho = conteudo.length < 0x80 ? [conteudo.length] : [0x80 | tamanho.length, ...tamanho];
  return Uint8Array.from([tipo, ...cabecalho, ...conteudo]);
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
