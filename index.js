/*
 * painel-astro: integração Astro.
 *
 *   // astro.config.mjs
 *   import painel from 'painel-astro';
 *   import config from './painel.config.ts';
 *   export default defineConfig({ integrations: [painel(config)], adapter: cloudflare() });
 *
 * O que faz:
 *  - injeta as rotas /painel/** (páginas e API) e o middleware de acesso (Cloudflare Access);
 *  - declara as variáveis PAINEL_* (segredos do Worker) no astro:env;
 *  - passa a configuração às rotas pelo módulo virtual `virtual:painel/config`;
 *  - em `astro dev`, liga a ponte que deixa o painel gravar nos ficheiros do projeto (modo local);
 *  - antes de cada build, verifica os textos das páginas (ver scripts/verificar-textos.mjs).
 */
import { envField } from 'astro/config';
import { fileURLToPath } from 'node:url';
import { definirPainel } from './config.js';
import { ligarPonteLocal } from './src/ponte-local.js';
import { verificarTextos } from './scripts/verificar-textos.mjs';

const VIRTUAL = 'virtual:painel/config';
const RESOLVIDO = '\0' + VIRTUAL;
const ficheiro = (relativo) => fileURLToPath(new URL(relativo, import.meta.url));

/** @param {import('./config').ConfigCompleta | import('./config').ConfigPainel} entrada */
export default function painel(entrada) {
  // Aceita a config já passada por definirPainel ou o objeto simples.
  const config = entrada && 'armazem' in entrada && entrada.armazem?.pastas ? entrada : definirPainel(entrada);
  let raiz = '';

  return {
    name: 'painel-astro',
    hooks: {
      'astro:config:setup': ({ updateConfig, injectRoute, addMiddleware, config: astro }) => {
        raiz = fileURLToPath(astro.root);
        const segredo = () => envField.string({ context: 'server', access: 'secret', optional: true });
        updateConfig({
          env: {
            schema: {
              PAINEL_GITHUB_TOKEN: segredo(),
              PAINEL_GITHUB_REPO: segredo(),
              PAINEL_GITHUB_RAMO: segredo(),
              PAINEL_ACCESS_EQUIPA: segredo(),
              PAINEL_ACCESS_AUD: segredo(),
              PAINEL_EMAILS: segredo(),
            },
          },
          vite: {
            plugins: [moduloVirtual(config)],
            ssr: { noExternal: ['painel-astro'] },
          },
        });

        const rota = (pattern, entrypoint) => injectRoute({ pattern, entrypoint: ficheiro(entrypoint), prerender: false });
        rota('/painel', './src/rotas/inicio.ts');
        rota('/painel/publicar', './src/rotas/publicar.ts');
        rota('/painel/descartar', './src/rotas/descartar.ts');
        rota('/painel/ficheiro', './src/rotas/ficheiro.ts');
        rota('/painel/lingua', './src/rotas/lingua.ts');
        if (config.textos) {
          rota('/painel/textos', './src/rotas/textos.astro');
          rota('/painel/api/textos', './src/rotas/api/textos.ts');
        }
        if (config.mensagens) {
          rota('/painel/mensagens', './src/rotas/mensagens/index.astro');
          rota('/painel/mensagens/[id]', './src/rotas/mensagens/[id].astro');
        }
        addMiddleware({ entrypoint: ficheiro('./src/middleware.ts'), order: 'pre' });
      },

      'astro:config:done': ({ injectTypes }) => {
        injectTypes({
          filename: 'painel.d.ts',
          content: `/// <reference types="painel-astro/tipos" />\n`,
        });
      },

      'astro:server:setup': ({ server }) => {
        ligarPonteLocal(server, raiz, config.armazem.pastas);
      },

      'astro:build:start': ({ logger }) => {
        if (!config.textos || !config.textos.verificar) return;
        const r = verificarTextos(raiz, config);
        if (r.erros.length > 0) {
          logger.error(r.mensagem);
          throw new Error(`Textos das páginas: ${r.erros.length} problema(s). Ver acima.`);
        }
        logger.info(r.mensagem);
      },
    },
  };
}

function moduloVirtual(config) {
  return {
    name: 'painel-astro:config',
    resolveId(id) {
      if (id === VIRTUAL) return RESOLVIDO;
    },
    load(id) {
      if (id !== RESOLVIDO) return;
      // As páginas que o editor de textos conhece vêm do site publicado (lidas no build).
      const paginas = config.textos
        ? `import.meta.glob('/src/content/${config.textos.paginas}/*.yaml', { query: '?raw', import: 'default', eager: true })`
        : '{}';
      return `export const config = ${JSON.stringify(config)};\nexport const ficheirosPaginas = ${paginas};\n`;
    },
  };
}
