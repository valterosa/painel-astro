import { PAINEL_GITHUB_APP_CHAVE, PAINEL_GITHUB_APP_ID, PAINEL_GITHUB_RAMO, PAINEL_GITHUB_REPO, PAINEL_GITHUB_TOKEN } from 'astro:env/server';
import { config } from 'virtual:painel/config';
import { credencialApp, credencialToken, type Credencial } from './credenciais';
import { armazemGithub } from './github';
import { armazemLocal } from './local';
import { ErroArmazem, type Armazem } from './tipos';

export * from './tipos';

/** A GitHub App, se estiver configurada; senão, o token fine-grained. */
function credencial(repositorio: string): Credencial | null {
  if (PAINEL_GITHUB_APP_ID && PAINEL_GITHUB_APP_CHAVE) {
    return credencialApp({ id: PAINEL_GITHUB_APP_ID, chave: PAINEL_GITHUB_APP_CHAVE, repositorio });
  }
  // Com metade da App configurada, usar o token em silêncio esconderia o engano.
  if (PAINEL_GITHUB_APP_ID || PAINEL_GITHUB_APP_CHAVE) {
    throw new ErroArmazem(`A GitHub App do painel está incompleta: falta ${PAINEL_GITHUB_APP_ID ? 'PAINEL_GITHUB_APP_CHAVE' : 'PAINEL_GITHUB_APP_ID'}.`);
  }
  return PAINEL_GITHUB_TOKEN ? credencialToken(PAINEL_GITHUB_TOKEN) : null;
}

/** GitHub quando está configurado; senão, o modo local (só existe em `astro dev`). */
export function obterArmazem(url: URL): Armazem {
  const acesso = PAINEL_GITHUB_REPO ? credencial(PAINEL_GITHUB_REPO) : null;
  if (PAINEL_GITHUB_REPO && acesso) {
    return armazemGithub({
      credencial: acesso,
      repositorio: PAINEL_GITHUB_REPO,
      ramo: PAINEL_GITHUB_RAMO || 'main',
      rascunho: config.armazem.rascunho,
      pastas: config.armazem.pastas,
    });
  }
  if (import.meta.env.DEV) return armazemLocal(url.origin);
  throw new ErroArmazem('O painel não está configurado: são precisos PAINEL_GITHUB_REPO e a GitHub App (PAINEL_GITHUB_APP_ID e PAINEL_GITHUB_APP_CHAVE) ou PAINEL_GITHUB_TOKEN.');
}
