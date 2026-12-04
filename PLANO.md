# Painel reutilizável para sites Astro — Plano

Nome de trabalho: **painel-astro** (pacote npm privado no GitHub: `valterosa/painel-astro`).
Primeiro cliente: **Reis Living Solutions** (`/Users/valter/Documents/reis-living-solutions/reis-site`, repo `valterosa/reis-site`).

## 1. Objetivo

Um painel `/painel` que se instala em qualquer site Astro feito por mim e que deixa o cliente:

- editar todos os textos e conteúdos (coleções) sem tocar em código;
- editar textos diretamente no site (editor visual, já existe na Reis);
- **criar e reorganizar páginas a partir de blocos** que eu defino ao construir o site;
- gerir mensagens, imagens, SEO e menu;
- guardar rascunhos e **Publicar** quando quiser.

O cliente nunca vê código. Eu continuo responsável pela estrutura, design e criação de blocos novos.

Interface do painel em **PT e EN** (escolhida por utilizador/site). O conteúdo do site pode ter as línguas que o site quiser (a Reis tem PT/EN/ES/FR).

## 2. Decisões já tomadas

| Tema | Decisão |
|---|---|
| Onde vive | Repo GitHub `valterosa/painel-astro`, instalado nos sites via `github:valterosa/painel-astro#vX.Y.Z` |
| Língua do painel | PT e EN |
| Reis | As 5 páginas atuais (Início, Imóveis, A Reis, Vender, Contacto) passam a ser feitas de blocos |
| Armazenamento | Ficheiros no repo do site (YAML/JSON/MD em `src/content`), rascunho num ramo git, Publicar = merge + rebuild |
| Login | Cloudflare Access (JWT verificado no middleware); outros fornecedores ficam para mais tarde |
| Alojamento | Cloudflare Workers (adaptador `@astrojs/cloudflare`), modo local em `astro dev` |

## 3. O que já existe na Reis (ponto de partida, ~4350 linhas)

Tudo em `reis-site/src/painel`, `src/pages/painel`, `integracoes/painel-local.mjs`, `src/lib`, `src/middleware.ts`. Ver `reis-site/PAINEL.md`.

**Genérico (passa para o pacote quase tal como está):**
- `armazem/` — GitHub (Git Data API, ramo `painel-rascunho`, leitura por SHA), modo local, tipos
- `acesso.ts` + middleware — verificação do JWT do Cloudflare Access
- `Painel.astro`, `painel.css`, `painel-cliente.ts` — moldura, navegação, menu de conta, logout
- `pagina.ts` (avisos), `formulario.ts`, `datas.ts`, `imagens.ts`
- Rotas `publicar`, `descartar`, `ficheiro`, `api/fotos`, `api/textos`
- Editor visual: `textos.astro`, `editor-textos.ts`, `textos.ts`, `src/lib/textos.ts` (`marca()`, `textosPagina()`)
- `scripts/verificar-textos.mjs` (verificação de textos escritos à mão no build)
- `integracoes/painel-local.mjs` (ponte Vite para modo local)

**Específico da Reis (fica no site, como extensão):**
- Formulários de Imóveis e Consultores (`FormImovel.astro`, `FormConsultor.astro`, `conteudo.ts`, `consultores.ts`)
- Mensagens em D1 (`lib/mensagens.ts`) — vira um módulo opcional do pacote, com tabela configurável
- Definições (`definicoes.astro`) — vira formulário automático
- Rótulos em português no código, lista de páginas, cores e logótipo

## 4. Arquitetura

### 4.1 Pacote = integração Astro

```js
// astro.config.mjs do site
import painel from 'painel-astro';
export default defineConfig({
  integrations: [painel({ config: './painel.config.ts' })],
});
```

A integração:
- injeta as rotas `/painel/**` com `injectRoute` (páginas e API);
- injeta o middleware de acesso (`addMiddleware`);
- em `astro dev` liga a ponte local (o atual `painel-local.mjs`);
- acrescenta a verificação de textos ao build (`astro:build:start`);
- expõe componentes e utilitários para o site: `painel-astro/blocos`, `painel-astro/textos` (`marca`, `textosPagina`).

### 4.2 Configuração por site — `painel.config.ts`

```ts
import { definirPainel } from 'painel-astro/config';
import blocos from './src/blocos';

export default definirPainel({
  site: { nome: 'Reis Living Solutions', logotipo: '/logo.svg', cor: '#0b3d2e' },
  linguas: { conteudo: ['pt', 'en', 'es', 'fr'], principal: 'pt', painel: ['pt', 'en'] },
  armazem: { github: { repo: 'valterosa/reis-site', ramo: 'main', rascunho: 'painel-rascunho' } },
  acesso: { cloudflare: { equipa: '…', aud: '…' } },  // valores vêm de env, nunca do repo
  colecoes: {
    imoveis:     { rotulo: { pt: 'Imóveis', en: 'Properties' }, icone: 'casa', formulario: './src/painel/FormImovel.astro' },
    consultores: { rotulo: { pt: 'Consultores', en: 'Consultants' } },     // formulário automático
    definicoes:  { rotulo: { pt: 'Definições', en: 'Settings' }, unico: true },
  },
  paginas: { colecao: 'paginas', blocos },
  modulos: { mensagens: { d1: 'DB', tabela: 'mensagens' } },
});
```

Segredos (token GitHub, AUD do Access) só em variáveis de ambiente do Worker.

### 4.3 Formulários automáticos a partir das coleções

O Astro já escreve `.astro/collections/<nome>.schema.json` (JSON Schema de cada coleção). O pacote lê esses ficheiros e gera o formulário:

- `string` → campo de texto; `string` longo/`.describe('markdown')` → área de texto
- `number`, `boolean`, `enum` → número, interruptor, lista
- `array` de objetos → lista repetível com arrastar para ordenar
- `image()` → seletor da biblioteca de imagens
- `reference()` → lista das entradas da outra coleção
- campos com sufixo `_en/_es/_fr` (ou objeto `{pt, en…}`) → separadores por língua

Pistas extra (rótulo, ajuda, ocultar, ordem) vêm de `.describe()` no Zod ou da config. Casos especiais usam um formulário próprio (`formulario:` na config), como os Imóveis da Reis.

### 4.4 Editor visual de textos (generalizar o atual)

- Marcas `data-ed="<ficheiro>#<campo>"` ficam iguais; `marca()` sai para o pacote.
- O menu de páginas vem da coleção `paginas` (já é automático na Reis).
- Rótulos da UI passam por i18n (PT/EN).
- Com páginas em blocos, cada bloco marca os seus campos sozinho — o site não precisa de lembrar-se.

### 4.5 Construtor de páginas por blocos (a parte nova)

**Bloco** = componente Astro + descrição dos campos. Eu crio-os ao construir o site:

```ts
// src/blocos/index.ts
import { definirBloco, campo } from 'painel-astro/blocos';
import Topo from './Topo.astro';

export default [
  definirBloco({
    tipo: 'topo',
    nome: { pt: 'Topo com vídeo', en: 'Video hero' },
    componente: Topo,
    campos: {
      titulo: campo.texto({ traduzivel: true, obrigatorio: true }),
      subtitulo: campo.texto({ traduzivel: true }),
      imagem: campo.imagem(),
      video: campo.ficheiro({ aceita: 'video/*' }),
      botao: campo.ligacao({ traduzivel: true }),
    },
    variantes: { pt: { claro: 'Claro', escuro: 'Escuro' }, en: { claro: 'Light', escuro: 'Dark' } },
    exemplo: { titulo: 'Encontre a sua casa' },   // conteúdo ao inserir
  }),
  // …
];
```

**Página** = ficheiro em `src/content/paginas/<id>.yaml`:

```yaml
_nome: Início
_caminho: /
_ordem: 1
seo: { titulo: …, titulo_en: …, descricao: …, imagem: … }
blocos:
  - tipo: topo
    id: a1b2
    variante: escuro
    titulo: Encontre a sua casa
    titulo_en: Find your home
  - tipo: destaque
    id: c3d4
    …
```

**Render:** uma rota do site (ou injetada) percorre `blocos` e desenha `<Bloco {...dados} lang m />`. As 20 páginas da Reis (5 × 4 línguas) passam a ser uma rota dinâmica `[...caminho].astro` por língua, gerada da coleção — páginas novas aparecem sem código.

**No painel (secção "Páginas"):**
- lista de páginas → criar, duplicar, apagar, mudar caminho/nome
- dentro de uma página: pré-visualização ao vivo (iframe, 3 tamanhos de ecrã) + painel lateral com a lista de blocos
- **biblioteca de blocos** com miniatura → inserir; arrastar para reordenar; ocultar; apagar; duplicar
- clicar num bloco no ecrã → abre os campos desse bloco; textos editam-se no próprio ecrã (reutiliza o editor visual)
- **Guardar** = commit no ramo de rascunho; **Publicar** = merge + rebuild

**Pré-visualização de rascunhos (decisão técnica central):**
O site é estático; o rascunho não está construído. Solução: uma rota SSR `/painel/previsualizar/[pagina]` (on-demand, protegida pelo Access) que lê a página do ramo de rascunho e desenha os mesmos componentes de bloco. Para alterações não guardadas, o editor envia o JSON por `postMessage` e a rota redesenha só o bloco alterado (`/painel/previsualizar/bloco`), trocando o HTML no iframe. Assim não é preciso rebuild para ver mudanças.

Limite conhecido: blocos que dependem de dados de build (ex. lista de imóveis recentes) usam `getCollection` também em SSR — funciona porque o adaptador Cloudflare inclui a data store no Worker. Confirmar na Fase 3.

### 4.6 Extras (depois do essencial)

- **Menu de navegação** editável (cabeçalho e rodapé), a partir das páginas
- **Biblioteca de média** (imagens no repo ou R2, com otimização no build)
- **SEO por página** (título, descrição, imagem de partilha) — já incluído no modelo de página
- **Papéis**: administrador (eu) vs. editor (cliente) — editor não apaga páginas nem mexe em definições técnicas
- **Histórico**: ver publicações anteriores (commits) e reverter

## 5. Estrutura do repositório `painel-astro`

```
painel-astro/
  package.json            # "name": "painel-astro", exports: ., ./config, ./blocos, ./textos
  src/
    integracao.ts         # a integração Astro (rotas, middleware, dev bridge, build check)
    config.ts             # definirPainel + tipos + validação Zod da config
    blocos/               # definirBloco, campo.*, RenderBlocos.astro
    textos/               # marca(), textosPagina()
    i18n/pt.json, en.json # textos da interface do painel
    nucleo/
      armazem/            # github.ts, local.ts, tipos.ts
      acesso.ts
      esquemas.ts         # leitura dos .schema.json do Astro → descrição de formulário
    rotas/                # páginas e API injetadas (/painel/**)
    ui/                   # Painel.astro, componentes de formulário, painel.css, cliente.ts
    modulos/mensagens/    # módulo opcional D1
  scripts/verificar-textos.mjs
  exemplo/                # site Astro mínimo para testar o pacote (playground)
  docs/                   # guia: instalar, configurar, criar blocos
```

Escrito em TypeScript, distribuído como fontes `.ts`/`.astro` (o Astro/Vite compila no site — sem passo de build próprio no início).

## 6. Fases

### Fase 1 — Núcleo do pacote, Reis a usá-lo (sem mudar o que o cliente vê)
- Criar o repo `valterosa/painel-astro` com a estrutura acima e o site `exemplo/`.
- Mover o código genérico da Reis (§3) para o pacote; tirar tudo o que é Reis para a config.
- i18n da interface (PT/EN) com seletor no menu de conta.
- Imóveis e Consultores ficam como formulários próprios registados pela Reis.
- Reis instala `painel-astro` via GitHub e apaga o código duplicado.

**Pronto quando:** a Reis em produção tem exatamente as mesmas funções de hoje (Imóveis, Mensagens, Consultores, Definições, Textos, Publicar, logout) vindas do pacote; o `exemplo/` corre o painel em modo local com config mínima; `npm run build` passa nos dois.

### Fase 2 — Formulários automáticos
- Gerador de formulários a partir de `.astro/collections/*.schema.json` + pistas.
- Substituir Consultores e Definições da Reis pelo formulário automático.

**Pronto quando:** adicionar uma coleção nova no `content.config.ts` do `exemplo/` faz aparecer uma secção no painel sem escrever código de painel.

### Fase 3 — Construtor de páginas + migração da Reis para blocos
- `definirBloco`, `campo.*`, render de blocos, rota dinâmica de páginas.
- Converter os componentes da Reis em blocos (Topo, Quem, Destaque, Tipos, Recentes, Venda, Confiança, Instagram, Faixa, Numerada, Chamada, FormAvaliação, Pilares, História, Perguntas, Contactos…).
- Converter as 5 páginas (`src/content/paginas/*.yaml`) para listas de blocos, mantendo todos os textos e traduções.
- Secção "Páginas" no painel: lista, biblioteca, ordenar, inserir, apagar, pré-visualização SSR.

**Pronto quando:** as 20 páginas da Reis geradas por blocos têm o mesmo texto/HTML visível que hoje (comparar como no refactor anterior); o cliente consegue criar uma página nova a partir de blocos, pré-visualizá-la e publicá-la.

### Fase 4 — Extras
Menu, biblioteca de média, papéis, histórico/reverter. Prioridade definida depois de a Reis usar a Fase 3.

## 7. Riscos e cuidados

- **Não partir a Reis em produção:** cada fase entra num ramo, verifica-se em modo local e na pré-visualização do Workers, só depois `main`.
- **Versões do pacote:** a Reis fixa uma tag (`#v0.1.0`); atualizar é um passo consciente.
- **Segredos:** nada de tokens no repo; o cliente nunca vê tokens; Access continua a proteger `/painel`.
- **Performance do site público:** os blocos não podem trazer JS do painel para o site; marcas `data-ed` só têm custo de atributos.
- **Simplicidade para o cliente:** cada bloco tem poucos campos e nomes claros; nada de estilos livres (cores, margens) — isso é o que separa isto do Webflow.

## 8. Referências

- Código atual: `reis-site/src/painel`, `reis-site/PAINEL.md`
- Site de teste: https://reis-living-site.valterosa.workers.dev
- Astro: Integration API (`injectRoute`, `addMiddleware`), Content Collections JSON Schema (`.astro/collections`)
