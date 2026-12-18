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
 *  - antes de cada build, verifica os textos das páginas (ver scripts/verificar-textos.mjs);
 *  - impede que o HTML escrito nos .md de conteúdo chegue às páginas (ver src/markdown-seguro.js).
 */
import { envField } from 'astro/config';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { definirPainel } from './config.js';
import { protegerMarkdown } from './src/markdown-seguro.js';
import { ligarPonteLocal } from './src/ponte-local.js';
import { verificarTextos } from './scripts/verificar-textos.mjs';

const VIRTUAL = 'virtual:painel/config';
const RESOLVIDO = '\0' + VIRTUAL;
const VIRTUAL_BLOCOS = 'virtual:painel/blocos';
const RESOLVIDO_BLOCOS = '\0' + VIRTUAL_BLOCOS;
const VIRTUAL_MOLDURA = 'virtual:painel/moldura';
const RESOLVIDO_MOLDURA = '\0' + VIRTUAL_MOLDURA;
const ficheiro = (relativo) => fileURLToPath(new URL(relativo, import.meta.url));

/** @param {import('./config').ConfigCompleta | import('./config').ConfigPainel} entrada */
export default function painel(entrada) {
  // Aceita a config já passada por definirPainel ou o objeto simples.
  const config = entrada && 'armazem' in entrada && entrada.armazem?.pastas ? entrada : definirPainel(entrada);
  let raiz = '';

  return {
    name: 'painel-astro',
    hooks: {
      'astro:config:setup': ({ updateConfig, injectRoute, addMiddleware, config: astro, logger }) => {
        raiz = fileURLToPath(astro.root);
        if (!protegerMarkdown(astro.markdown.processor, raiz, config.armazem.pastas)) {
          logger.warn(`O processador de Markdown "${astro.markdown.processor?.name}" não é conhecido: o HTML escrito nos .md vai passar para as páginas.`);
        }
        const segredo = () => envField.string({ context: 'server', access: 'secret', optional: true });
        updateConfig({
          env: {
            schema: {
              PAINEL_GITHUB_APP_ID: segredo(),
              PAINEL_GITHUB_APP_CHAVE: segredo(),
              PAINEL_GITHUB_TOKEN: segredo(),
              PAINEL_GITHUB_REPO: segredo(),
              PAINEL_GITHUB_RAMO: segredo(),
              PAINEL_ACCESS_EQUIPA: segredo(),
              PAINEL_ACCESS_AUD: segredo(),
              PAINEL_EMAILS: segredo(),
              PAINEL_ADMINS: segredo(),
              PAINEL_TURNSTILE_SEGREDO: segredo(),
            },
          },
          vite: {
            plugins: [moduloVirtual(config, () => raiz), permitirPacote()],
            ssr: { noExternal: ['painel-astro'] },
          },
        });

        const rota = (pattern, entrypoint) => injectRoute({ pattern, entrypoint: ficheiro(entrypoint), prerender: false });
        rota('/painel', './src/rotas/inicio.ts');
        rota('/painel/publicar', './src/rotas/publicar.ts');
        rota('/painel/descartar', './src/rotas/descartar.ts');
        rota('/painel/alteracoes', './src/rotas/alteracoes.astro');
        rota('/painel/historico', './src/rotas/historico.astro');
        rota('/painel/reverter', './src/rotas/reverter.ts');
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
        if (config.utilizadores) {
          rota('/painel/utilizadores', './src/rotas/utilizadores.astro');
          rota('/painel/api/utilizadores', './src/rotas/api/utilizadores.ts');
        }
        // Coleções: as automáticas em /painel/c/<coleção>; as que têm `caminho` também nesse endereço.
        rota('/painel/c/[colecao]', './src/rotas/colecoes/lista.astro');
        rota('/painel/c/[colecao]/[...id]', './src/rotas/colecoes/entrada.astro');
        for (const c of Object.values(config.colecoes.definidas)) {
          if (!c.caminho) continue;
          if (c.unico) {
            rota(c.caminho, './src/rotas/colecoes/entrada.astro');
          } else {
            rota(c.caminho, './src/rotas/colecoes/lista.astro');
            rota(`${c.caminho}/[...id]`, './src/rotas/colecoes/entrada.astro');
          }
        }
        if (Object.values(config.colecoes.definidas).some((c) => c.listagem?.galeria)) rota('/painel/api/galeria', './src/rotas/api/galeria.ts');
        if (config.paginas) {
          // Páginas do site feitas de blocos (geradas no build) e a secção Páginas do painel.
          injectRoute({ pattern: '/[...caminho]', entrypoint: ficheiro('./src/blocos/pagina.astro'), prerender: true });
          rota('/painel/paginas', './src/rotas/paginas/lista.astro');
          rota('/painel/paginas/[id]', './src/rotas/paginas/editor.astro');
          rota('/painel/api/paginas', './src/rotas/api/paginas.ts');
          rota('/painel/previsualizar/[id]', './src/rotas/paginas/previsualizar.astro');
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
        // Um esquema novo ou alterado (content.config.ts) aparece no painel sem reiniciar.
        server.watcher.add(join(raiz, '.astro/collections'));
        server.watcher.on('all', (_evento, caminho) => {
          if (!caminho.endsWith('.schema.json') || !caminho.includes('.astro')) return;
          const modulo = server.moduleGraph.getModuleById(RESOLVIDO);
          if (modulo) server.moduleGraph.invalidateModule(modulo);
        });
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

/**
 * Esquemas JSON das coleções que o Astro gera em .astro/collections (no sync, antes do Vite).
 * Ficam no módulo virtual para o Worker não ter de ler ficheiros. Só entram as coleções com pasta no disco
 * ou que o Astro ainda conhece: o git não guarda pastas vazias, e apagar a última entrada no painel não pode
 * fazer falhar a build nem tirar a secção do menu. Um esquema antigo de uma coleção que já não existe fica de fora.
 */
function lerEsquemas(config, raiz) {
  const pasta = join(raiz, '.astro/collections');
  const esquemas = {};
  if (!existsSync(pasta)) return esquemas;
  const tipos = join(raiz, '.astro/content.d.ts');
  const conhecidas = new Set(existsSync(tipos) ? [...readFileSync(tipos, 'utf8').matchAll(/^\s*"([^"]+)": Record</gm)].map((m) => m[1]) : []);
  const { automaticas, excluir, definidas } = config.colecoes;
  const fora = new Set([...excluir, ...(config.textos ? [config.textos.paginas] : []), ...(config.paginas ? [config.paginas.colecao] : [])]);
  for (const ficheiro of readdirSync(pasta)) {
    if (!ficheiro.endsWith('.schema.json')) continue;
    const nome = ficheiro.slice(0, -'.schema.json'.length);
    const pistas = definidas[nome];
    if (fora.has(nome) || (!automaticas && !pistas)) continue;
    const dir = pistas?.pasta ?? `src/content/${nome}`;
    if (!existsSync(join(raiz, dir)) && !conhecidas.has(nome)) continue;
    let esquema;
    try {
      esquema = JSON.parse(readFileSync(join(pasta, ficheiro), 'utf8'));
    } catch {
      continue;
    }
    // Só coleções com campos conhecidos (um z.record, por exemplo, não dá formulário).
    if (esquema?.type !== 'object' || !esquema.properties) continue;
    esquemas[nome] = esquema;
  }
  // As pistas têm de corresponder ao que existe: um erro claro no build é melhor do que um campo perdido.
  for (const [nome, pistas] of Object.entries(definidas)) {
    if (fora.has(nome)) continue;
    const esquema = esquemas[nome];
    if (!esquema) throw new Error(`[painel-astro] painel.config: colecoes.${nome} não corresponde a nenhuma coleção com pasta (${pistas.pasta ?? `src/content/${nome}`})`);
    const existe = (campo) => campo in esquema.properties || Object.keys(esquema.properties).some((p) => p.startsWith(campo + '_'));
    for (const campo of Object.keys(pistas.campos)) {
      if (!existe(campo)) throw new Error(`[painel-astro] painel.config: colecoes.${nome}.campos.${campo} não existe no esquema da coleção`);
    }
    const l = pistas.listagem ?? {};
    const doSite = [l.referencia?.campo, l.data, l.visivel, l.destaque, l.estado?.campo, l.preco?.campo, ...(l.procura ?? []), ...(l.filtros ?? [])];
    const dasSeccoes = (pistas.seccoes ?? []).flatMap((s) => s.campos).filter((c) => c !== 'corpo');
    for (const campo of [pistas.titulo, pistas.miniatura, pistas.ordem, ...[pistas.idDe].flat(), ...(pistas.resumo ?? []), ...doSite, ...dasSeccoes]) {
      if (campo && !existe(campo)) throw new Error(`[painel-astro] painel.config: colecoes.${nome} usa o campo "${campo}", que não existe no esquema`);
    }
  }
  for (const item of config.menu.flatMap((i) => (i && typeof i === 'object' && 'grupo' in i ? i.itens : [i]))) {
    if (typeof item === 'string' && !['textos', 'mensagens', 'paginas', 'utilizadores'].includes(item) && !esquemas[item]) {
      throw new Error(`[painel-astro] painel.config: o menu tem "${item}", que não é uma coleção do site`);
    }
  }
  return esquemas;
}

/**
 * Em `astro dev`, o Worker pede ao Vite as páginas pré-geradas (blocos/pagina.astro) pelo caminho do ficheiro,
 * e o Vite recusa o que está fora da raiz do site ("Does the file exist?"). É o caso do pacote ligado por
 * symlink (npm link, file:..). Acrescenta-se à lista já resolvida: definir `server.fs.allow` na config
 * substituía a raiz do site, que o Vite só põe quando a lista não existe.
 */
function permitirPacote() {
  return {
    name: 'painel-astro:permitir-pacote',
    apply: 'serve',
    configResolved(vite) {
      vite.server.fs.allow.push(ficheiro('./src').replaceAll('\\', '/'));
    },
  };
}

function moduloVirtual(config, raiz) {
  return {
    name: 'painel-astro:config',
    resolveId(id) {
      if (id === VIRTUAL) return RESOLVIDO;
      if (id === VIRTUAL_BLOCOS) return RESOLVIDO_BLOCOS;
      if (id === VIRTUAL_MOLDURA) return RESOLVIDO_MOLDURA;
    },
    load(id) {
      // Os blocos e a moldura são do site; sem `paginas` na config os módulos ficam vazios.
      // A moldura tem um módulo só dela porque traz o CSS do site: só a importam as páginas do site e a
      // pré-visualização. Junto com os blocos, esse CSS entrava em todas as secções do painel que os usam.
      const abs = (c) => JSON.stringify(join(raiz(), c));
      if (id === RESOLVIDO_BLOCOS) {
        return config.paginas ? `export { default as blocos } from ${abs(config.paginas.blocos)};\n` : 'export const blocos = [];\n';
      }
      if (id === RESOLVIDO_MOLDURA) {
        return config.paginas ? `export { default as Moldura } from ${abs(config.paginas.moldura)};\n` : 'export const Moldura = null;\n';
      }
      if (id !== RESOLVIDO) return;
      // As páginas que o editor de textos conhece vêm do site publicado (lidas no build).
      const paginas = config.textos
        ? `import.meta.glob('/src/content/${config.textos.paginas}/*.yaml', { query: '?raw', import: 'default', eager: true })`
        : '{}';
      const esquemas = lerEsquemas(config, raiz());
      return `export const config = ${JSON.stringify(config)};\nexport const ficheirosPaginas = ${paginas};\nexport const esquemas = ${JSON.stringify(esquemas)};\n`;
    },
  };
}
