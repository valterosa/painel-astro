import { ErroArmazem, type Alteracao, type Armazem, type Ficheiro } from './tipos';

/** Modo local: fala com o serviço de integracoes/painel-local.mjs, que só existe em `astro dev`. */
export function armazemLocal(origem: string): Armazem {
  async function pedir<T>(corpo: object): Promise<T> {
    const resposta = await fetch(new URL('/__painel/fs', origem), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-painel-local': '1' },
      body: JSON.stringify(corpo),
    });
    const dados: unknown = await resposta.json().catch(() => ({}));
    if (!resposta.ok) {
      const erro = typeof dados === 'object' && dados && 'erro' in dados ? String(dados.erro) : resposta.status;
      throw new ErroArmazem(`Modo local: ${erro}`);
    }
    return dados as T;
  }

  return {
    modo: 'local',
    async ficheiros(pasta, profundidade = 1) {
      return (await pedir<{ ficheiros: Ficheiro[] }>({ op: 'ficheiros', pasta, profundidade })).ficheiros;
    },
    async ler(caminho) {
      return (await pedir<{ texto: string | null }>({ op: 'ler', caminho })).texto;
    },
    async lerBinario(caminho) {
      const { base64 } = await pedir<{ base64: string | null }>({ op: 'binario', caminho });
      return base64 === null ? null : Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer;
    },
    async gravar(alteracoes: readonly Alteracao[]) {
      await pedir({ op: 'gravar', alteracoes });
    },
    async estado() {
      return { modo: 'local', pendentes: [], mudancas: [], versoes: null };
    },
    async publicar() {
      return { tipo: 'local' };
    },
    async descartar() {},
    async historico() {
      return [];
    },
    async mudancasEntre() {
      return [];
    },
    async reverter() {
      return { tipo: 'local' };
    },
  };
}
