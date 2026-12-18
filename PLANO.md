# Painel reutilizável para sites Astro: plano

Pacote: **painel-astro** (`valterosa/painel-astro`), versão atual **v0.13.0**.
Primeiro cliente: **Reis Living Solutions** (`/Users/valter/Documents/reis-living-solutions/reis-site`, repo `valterosa/reis-site`).
Última revisão: 18 de dezembro de 2026.

Este ficheiro diz para onde vamos e porquê. Como se instala e configura está no [README.md](README.md). Pedidos, bugs e registo de versões estão no Notion.

## 0. Ponto de situação

| Fase | Estado |
|---|---|
| 1. Núcleo do pacote | Feita (v0.1.0). Reis a usá-lo em produção. |
| 2. Formulários automáticos | Feita (v0.2.0 e v0.2.1). Menu lateral na v0.3.0. |
| 3. Construtor de páginas | Feita (v0.4.0). Reis em produção com páginas em blocos. Testada em 16/12/2026. |
| 4A. Segurança e RGPD | Em curso: alta prioridade feita no pacote (v0.5.0) e GitHub App (v0.6.0), cabeçalhos de segurança (v0.7.0), HTML nos `.md` (v0.8.0), chaves do Access (v0.8.1), testes automáticos e dependências (v0.8.2). **Antes de abrir a Reis ao público.** |
| 4B. Publicação por item e papéis | Feita (v0.9.0). Em uso na Reis, com os papéis testados em produção em 18/12/2026. |
| 4C. Módulo de listagens | Feita (v0.10.0). Em uso na Reis e testada em produção em 18/12/2026. |
| 4D. Módulo de blog | Por começar |
| 4E. Extras | Por começar |

As fases 4A a 4E e a ordem delas são uma **proposta** (ver §8, decisões em aberto).

## 1. Objetivo

Um painel `/painel` que se instala em qualquer site Astro feito por mim e que deixa o cliente:

- editar todos os textos e conteúdos (coleções) sem tocar em código;
- editar textos diretamente no site (editor visual);
- **criar e reorganizar páginas simples a partir de blocos** que eu defino ao construir o site;
- gerir um **blog** e **listagens** (casas, por exemplo);
- gerir mensagens, imagens, SEO e menu;
- guardar rascunhos e **Publicar** quando quiser.

O cliente nunca vê código. Eu continuo responsável pela estrutura, design e criação de blocos novos.

Interface do painel em **PT e EN** (escolhida por cada pessoa). O conteúdo do site pode ter as línguas que o site quiser (a Reis tem PT/EN/ES/FR).

### Para quem não serve

| Caso | Solução |
|---|---|
| Loja online | Shopify |
| Cliente que quer desenhar livremente | Webflow |
| Imobiliária que já gere as casas num CRM | Importar do CRM, para não inserir a mesma casa duas vezes |

## 2. Decisões tomadas

| Tema | Decisão |
|---|---|
| Onde vive | Repo GitHub `valterosa/painel-astro`, instalado nos sites via `github:valterosa/painel-astro#vX.Y.Z` |
| Língua do painel | PT e EN |
| Reis | As 5 páginas atuais (Início, Imóveis, A Reis, Vender, Contacto) passam a ser feitas de blocos |
| Armazenamento | Ficheiros no repo do site (YAML/JSON/MD em `src/content`), rascunho num ramo git, Publicar = merge + rebuild |
| Dados pessoais | Mensagens dos formulários em D1, nunca no GitHub |
| Login | Cloudflare Access (JWT verificado no middleware); outros fornecedores ficam para mais tarde |
| Alojamento | Cloudflare Workers (adaptador `@astrojs/cloudflare`), modo local em `astro dev` |
| Versões | Cada site fixa uma tag; atualizar é um passo consciente |
| Estilos | O cliente não mexe em cores nem margens |

## 3. O que já existe (v0.13.0)

- **Base:** integração Astro, rotas `/painel/**`, middleware de acesso, configuração validada, interface PT/EN, menu lateral por grupos.
- **Armazém:** GitHub em produção (ramo `painel-rascunho`), com GitHub App ou token, ficheiros locais em `astro dev`.
- **Textos:** editor visual por cima da página publicada (`data-ed`), com verificação no build.
- **Coleções:** cada coleção do `content.config.ts` dá uma secção com lista e formulário.
- **Listagens:** coleção com galeria, capa, estado, destaque, preço, referência automática, procura e filtros, e componentes base para o site.
- **Publicação por item:** estado, publicar e descartar cada item, histórico com reversão, e papéis de administrador e editor.
- **Páginas:** blocos, biblioteca, reordenar, ocultar, duplicar, páginas novas, SEO por página, pré-visualização do rascunho em 3 ecrãs e em todas as línguas.
- **Menu do site:** "Mostrar no menu", nome no menu por língua e ordem das páginas (opcional, `paginas.menu`).
- **Utilizadores:** o administrador dá e retira acesso ao painel, com a lista em D1. Ligado na Reis desde a v0.11.0 (18/12/2026); falta confirmar em produção o login de uma pessoa da lista.
- **Apagar:** o administrador apaga entradas de qualquer coleção, exceto as que a config protege ou que outro conteúdo usa.
- **Mensagens:** caixa de entrada em D1, opcional, com receção de formulários protegida (Turnstile, limites) e limpeza diária.

**Específico da Reis:** desde a v0.10.0, a secção Imóveis é só configuração.

### Limites conhecidos

- Dar acesso em Utilizadores não muda a política do Cloudflare Access: se ela só aceitar certos emails, o novo tem de ser posto lá também.
- A página inicial não se apaga. As `_fixa` apagam-se (desde a v0.12.0), mas o site tem de tratar as ligações escritas no código.
- O corpo de um `.md` edita-se numa caixa de texto simples, sem formatação.
- Nas coleções, objetos e listas de objetos não se editam no formulário (ficam como estão no ficheiro).
- Os blocos não têm variantes nem campos de vídeo ou de ficheiro.
- Os filtros das listagens no site correm no browser e a lista vem toda na página: serve para dezenas ou poucas centenas de entradas, não para milhares.
- As páginas `.astro` do painel (listas, formulários e editores) não têm testes automáticos, só a verificação de que pedem login.

## 4. Arquitetura

### 4.1 O pacote é uma integração Astro

```js
// astro.config.mjs do site
import painel from 'painel-astro';
import configPainel from './painel.config.ts';

export default defineConfig({
  output: 'static',
  adapter: cloudflare(),
  integrations: [painel(configPainel)],
});
```

As páginas públicas são geradas no build. Só `/painel/**` e as rotas de formulários do site correm no Worker.

A integração injeta as rotas e o middleware, liga a ponte local em `astro dev`, verifica os textos antes do build e declara as variáveis `PAINEL_*`.

### 4.2 Configuração por site: `painel.config.ts`

Só dados, sem funções e sem segredos:

```ts
import { definirPainel } from 'painel-astro/config';

export default definirPainel({
  site: { nome: 'Reis Living Solutions', logotipo: '/logo.svg' },
  linguas: { conteudo: ['pt', 'en', 'es', 'fr'], principal: 'pt', painel: ['pt', 'en'] },
  textos: { pastas: ['paginas'] },
  paginas: {},                          // blocos em src/blocos, moldura em src/blocos/Moldura.astro
  mensagens: { binding: 'MENSAGENS' },
  colecoes: {
    consultores: { rotulo: { pt: 'Consultores', en: 'Consultants' } },
  },
});
```

A chave da GitHub App, o AUD do Access e a lista de emails são segredos do Worker. Lista completa no README.

### 4.3 Formulários automáticos

O pacote lê `.astro/collections/<nome>.schema.json` e gera o formulário. O que o esquema não diz (rótulos, ajuda, pasta das imagens, validações) vem das **pistas** na config. Casos especiais usam uma secção própria do site em `src/pages/painel/…`.

### 4.4 Blocos e páginas

**Bloco** = componente Astro + descrição dos campos (`definirBloco`, `campo.*`), em `src/blocos/index.ts` do site.

**Página** = um ficheiro em `src/content/paginas/<id>.yaml`, com `_nome`, `_caminho`, SEO e a lista `blocos`.

O pacote gera as páginas de todas as línguas no build. A pré-visualização é desenhada no Worker em `/painel/previsualizar/<id>`, a partir do rascunho ou do que está no editor por guardar. Não precisa de rebuild.

### 4.5 Guardar e publicar

- **Guardar** = um commit no ramo `painel-rascunho`.
- **Publicar** = merge no `main`; a Cloudflare reconstrói o site.
- **Descartar** = o rascunho volta a ser igual ao publicado.

Desde a fase 4B, Publicar e Descartar aceitam também um só item (`nucleo/itens.ts`):

- **Publicar um item** cria um commit no `main` apenas com os ficheiros dele (o texto, as imagens e os relacionados) e junta-o ao rascunho. Se o mesmo ficheiro mudou entretanto no `main`, ou se o site ficava com uma ligação partida, avisa e não publica.
- **Reverter uma publicação** cria um commit no `main` com os ficheiros como estavam antes dela. Não apaga histórico.
- O histórico lê-se das mensagens dos commits do `main`; não há outra base de dados.

### 4.6 Quando os ficheiros deixam de chegar

| Situação | Onde guardar |
|---|---|
| Até umas centenas de itens, poucas alterações por dia | Ficheiros no GitHub (hoje) |
| Muitas fotografias | R2, com os caminhos guardados no ficheiro do item |
| Muitos itens, alterações constantes ou vários editores | Listagem em D1 e fotografias em R2, com o mesmo painel |

O contrato `Armazem` já separa o painel do sítio onde grava, por isso o D1 entra como mais uma implementação. Não se faz antes de um cliente precisar. Os números são uma regra prática, não um limite técnico.

## 5. Fases

### Fases 1 e 2: feitas

Núcleo, login, rascunho, textos, mensagens e formulários automáticos. Detalhes no registo de alterações do Notion.

### Fase 3: construtor de páginas (feita)

- [x] Motor de blocos, secção Páginas e pré-visualização (v0.4.0).
- [x] Reis convertida para blocos e em `main` desde 8 de dezembro de 2026.
- [x] As 20 páginas comparadas com as anteriores: texto e HTML iguais (16/12/2026).
- [x] Página nova criada, publicada e apagada em produção, nas 4 línguas (16/12/2026).
- [x] Corrigido o CSS do site que entrava em Páginas e Textos do painel (v0.4.1).

**Pronto quando:** as 20 páginas da Reis (5 × 4 línguas) têm o mesmo texto e HTML visível que antes, e o cliente consegue criar, pré-visualizar e publicar uma página nova.

### Fase 4A: segurança e RGPD

**Alta prioridade**
- [x] `armazem/github.ts`: recusar caminhos fora de `armazem.pastas`, ao gravar **e** ao publicar.
- [x] Limpeza das mensagens antigas com um Cron Trigger diário (`painel-astro/worker`). Ligada na Reis desde a v0.5.0; execução das 4h UTC confirmada em produção em 18/12/2026.
- [x] Receção de formulários no pacote (`painel-astro/formularios`): Turnstile, validação, limites de tamanho e de pedidos. Na Reis desde a v0.5.0, com o Turnstile ligado e testado em produção em 18/12/2026.

**Média e baixa prioridade**
- [x] GitHub App com tokens de uma hora, em vez do token de longa duração (que continua a funcionar). Na Reis desde 17/12/2026, testada em produção (v0.6.0).
- [x] Cabeçalhos CSP e `nosniff` no painel; modelo de `_headers` para o site (`exemplo/public/_headers`). Na Reis desde a v0.7.0.
- [x] Impedir HTML, scripts e ligações `javascript:` no corpo dos `.md`: passam a texto na build e o painel recusa-os ao guardar. Na Reis desde a v0.8.0, também no formulário dos Imóveis.
- [x] Voltar a pedir as chaves do Access quando o `kid` for desconhecido, no máximo uma vez por minuto. Antes, uma chave nova podia ser recusada durante uma hora. Na Reis desde a v0.8.1.
- [x] Testes automáticos do login, das rotas e dos caminhos (`npm test`), e do login no runtime da Cloudflare (`npm run test:worker`). Correm no GitHub Actions em cada push e em cada versão.
- [x] Atualizar as dependências com alertas no `npm audit`: os 4 altos (`ws`) estão resolvidos, também na Reis (v0.8.2). Ficam 5 moderados do `css-what`, que vem do `svgo` do Astro e ainda não tem correção compatível. Só corre na build e os sites não usam essa otimização de SVG. Rever quando sair um `svgo` novo.

**Pronto quando:** os testes passam; gravar ou publicar fora das pastas de conteúdo dá erro; uma mensagem fora do prazo desaparece sem ninguém abrir o painel; e `/painel` continua a pedir login depois de o resto da Reis ficar público.

### Fase 4B: publicação por item e papéis (feita)

- [x] Estado por item na lista: publicado, alterado, novo, apagado.
- [x] Publicar e descartar só um item (ver §4.5), também numa página "Por publicar" com tudo o que está no rascunho.
- [x] Papéis: **administrador** (eu) e **editor** (cliente), pela variável `PAINEL_ADMINS`. O editor não apaga páginas, não reverte nem mexe no que a config marca com `soAdmin`.
- [x] Histórico: ver publicações anteriores e reverter (só o administrador).
- [x] Instalar a v0.9.0 na Reis: `itens` na config para os Imóveis levarem as fotografias, e `EstadoItem` na lista e na ficha.
- [x] Definir `PAINEL_ADMINS` no Worker da Reis e confirmar em produção o que o editor não pode fazer (18/12/2026).
- [x] Testar em produção na Reis (17/12/2026): publicada uma casa com outra em rascunho, descartada a segunda e revertida a publicação.

**Pronto quando:** com um artigo a meio e uma casa pronta, o cliente publica a casa e o artigo continua em rascunho.

### Fase 4C: módulo de listagens (feita)

- [x] Passar os Imóveis da Reis para um módulo do pacote, configurável (pista `listagem` de uma coleção).
- [x] Galeria com ordem e fotografia de capa.
- [x] Estado (disponível, reservado, vendido) e destaque.
- [x] Procura e filtros na lista do painel.
- [x] Componentes base para o site: lista, filtros e ficha.
- [x] Listagem de bicicletas no `exemplo/`, só com configuração.
- [x] Instalar a v0.10.0 na Reis (18/12/2026): as 81 páginas públicas mantêm o mesmo HTML, exceto os estilos, e saem 8 ficheiros próprios (865 linhas).
- [x] Confirmar em produção na Reis (18/12/2026): lista, miniaturas, carregar 2 fotografias, mudar a capa, guardar a ordem e descartar.
- [x] Confirmar em produção na Reis (18/12/2026): publicado um imóvel com uma fotografia nova, visto no site e revertida a publicação.

**Pronto quando:** a Reis usa o módulo sem perder funções, e o `exemplo/` tem uma listagem que não é de casas, só com configuração.

### Fase 4D: módulo de blog

- [ ] Editor com títulos, negrito, listas, ligações e imagens, que grava Markdown.
- [ ] Categorias, autor, resumo e imagem de capa.
- [ ] Data de publicação. Agendar obriga a um rebuild automático, porque o site é estático.
- [ ] RSS, sitemap e dados estruturados (SEO e AEO).

**Pronto quando:** o cliente escreve, pré-visualiza e publica um artigo com imagens sem ver Markdown.

### Fase 4E: extras

Menu de navegação editável (cabeçalho e rodapé), biblioteca de média, variantes de blocos, campos de vídeo e de ficheiro. Prioridade definida pelos pedidos dos clientes.

### Depois: outros clientes

1. Reis no ar durante um ou dois meses, como caso real.
2. Guia de instalação testado num site novo, do zero.
3. Atualização dos sites automatizada, antes do terceiro cliente.
4. Só então, migrar clientes do Webflow, a começar por um site pequeno.

## 6. Como se entrega a um cliente

**Contas** (em nome do cliente, comigo como membro)
- Domínio e conta Cloudflare: Worker, Access, D1 e R2.
- Repositório do site, com cópia em nome do cliente ou transferência prevista no contrato.

**Antes de abrir ao público**
- [ ] `/painel` protegido pelo Access no domínio final e em `workers.dev`.
- [ ] URLs de pré-visualização desligados ou atrás do Access.
- [ ] GitHub App do cliente instalada só neste repositório, e o token antigo revogado.
- [ ] 2FA ou passkey no GitHub, na Cloudflare, no email e no registo do domínio.
- [ ] Formulários testados, com política de privacidade e prazo de conservação certos.
- [ ] Publicar e reverter testados uma vez em produção.

**Custos de plataforma** (preços consultados em 16/12/2026)
- Workers pago: 5 $/mês por conta. O plano grátis só dá 10 ms de CPU por pedido, o que pode ser pouco para o painel. A confirmar com medições na Reis.
- Access: grátis até 50 utilizadores.
- R2: grátis até 10 GB por mês.

**Manutenção mensal, no contrato:** atualizações do Astro e do painel, cópia de segurança da D1 e suporte. Com o painel há código a correr no servidor, por isso as atualizações de segurança não podem esperar.

## 7. Riscos e cuidados

- **Sou o único a manter o painel.** Conteúdo em ficheiros normais, que qualquer programador Astro consegue usar, e contas em nome do cliente.
- **Não partir sites em produção:** cada mudança entra num ramo, é testada em modo local e na pré-visualização da Cloudflare, e só depois vai para `main`.
- **Uma falha no pacote afeta todos os sites.** É preciso saber que versão cada um tem (Notion → Sites) e conseguir atualizar todos depressa.
- **Segredos:** nada de tokens no repo; o cliente nunca vê tokens.
- **Adaptador 15 da Cloudflare:** troca o `wrangler.jsonc` por `cloudflare.config.ts` e o `wrangler` pelo `cf`. O pacote fica no 14 até ser adaptado e testado.
- **npm 12:** bloqueia pacotes instalados a partir do GitHub. É preciso `--allow-git=root` na instalação, também no build da Cloudflare.
- **Desempenho do site público:** os blocos não podem trazer JS do painel para o site.
- **Simplicidade para o cliente:** poucos campos e nomes claros. É isto que separa o painel do Webflow.

## 8. Decisões em aberto

| Decisão | Opções | Sugestão |
|---|---|---|
| Ordem da fase 4 | Listagens ou blog primeiro | Listagens, porque a Reis já as usa |
| Repositório do pacote | Público (como está) ou privado | Decidir antes do segundo cliente. Se for privado, o build da Cloudflare precisa de credenciais para o instalar. |
| Licença | `UNLICENSED` (como está) ou aberta | Depende da decisão anterior |
| Contas dos clientes | Em nome deles ou na minha | Em nome deles |
| Abrir a Reis ao público | Antes ou depois da fase 4A | Depois dos três pontos de alta prioridade |

## 9. Estrutura do repositório

```
painel-astro/
  index.js                # a integração Astro (rotas, middleware, ponte local, verificação no build)
  config.js, config.d.ts  # definirPainel, validação e tipos da config
  src/
    middleware.ts         # acesso, origem dos pedidos, cabeçalhos (nucleo/cabecalhos.ts)
    nucleo/               # acesso, armazém (github, local), itens, coleções, listagens, páginas, textos, imagens
    blocos/               # definirBloco, campo.*, RenderBlocos, Imagem, rota das páginas
    listagens/            # componentes e leitura das listagens para o site
    textos/               # marca(), textosPagina()
    modulos/              # módulos opcionais em D1: mensagens, utilizadores
    rotas/                # páginas e API injetadas (/painel/**)
    ui/                   # moldura, formulários, editores, CSS
    i18n/                 # textos da interface (PT/EN)
    ponte-local.js        # gravação nos ficheiros em `astro dev`
  scripts/verificar-textos.mjs
  testes/                 # npm test; testes/worker corre o exemplo/ no runtime da Cloudflare
  exemplo/                # site mínimo para testar o pacote
```

Escrito em TypeScript e distribuído como fontes `.ts`/`.astro`: o Astro compila no site, sem passo de build próprio.

## 10. Referências

- Registo central (pedidos, versões, sites): [Notion](https://app.notion.com/p/42f90d5ddd2581a2a25ffaf2818578f3)
- Reis: `reis-site/PAINEL.md` · [site de teste](https://reis-living-site.valterosa.workers.dev)
- Astro: Integration API (`injectRoute`, `addMiddleware`), Content Collections JSON Schema (`.astro/collections`)
