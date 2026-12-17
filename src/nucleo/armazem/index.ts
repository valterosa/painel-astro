import { PAINEL_GITHUB_RAMO, PAINEL_GITHUB_REPO, PAINEL_GITHUB_TOKEN } from 'astro:env/server';
import { config } from 'virtual:painel/config';
import { armazemGithub } from './github';
import { armazemLocal } from './local';
import { ErroArmazem, type Armazem } from './tipos';

export * from './tipos';

/** GitHub quando está configurado; senão, o modo local (só existe em `astro dev`). */
export function obterArmazem(url: URL): Armazem {
  if (PAINEL_GITHUB_TOKEN && PAINEL_GITHUB_REPO) {
    return armazemGithub({
      token: PAINEL_GITHUB_TOKEN,
      repositorio: PAINEL_GITHUB_REPO,
      ramo: PAINEL_GITHUB_RAMO || 'main',
      rascunho: config.armazem.rascunho,
      pastas: config.armazem.pastas,
    });
  }
  if (import.meta.env.DEV) return armazemLocal(url.origin);
  throw new ErroArmazem('O painel não está configurado: faltam PAINEL_GITHUB_TOKEN e PAINEL_GITHUB_REPO.');
}
