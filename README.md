# painel-astro

Painel `/painel` reutilizável para os sites Astro que eu faço. Com ele, o cliente edita textos e conteúdos sem tocar em código, guarda rascunhos e carrega em **Publicar**. O plano completo está em [PLANO.md](PLANO.md).

A interface está em **português e inglês**, e cada pessoa escolhe a língua no menu da conta (a bola no canto). As línguas do conteúdo são as que o site quiser.

## O que traz

- **Moldura do painel:** barra de topo com menu, estado do rascunho, **Publicar**, **Descartar**, conta e terminar sessão.
- **Login:** Cloudflare Access. O middleware verifica o JWT (assinatura, AUD, emissor, validade) e, se `PAINEL_EMAILS` estiver definido, confirma também a lista de emails.
- **Armazém:**
  - em produção, GitHub: cada "Guardar" é um commit no ramo `painel-rascunho` e "Publicar" faz merge no ramo do site;
  - em `astro dev`, modo local: grava diretamente nos ficheiros.
- **Textos (editor visual):** a página do site aparece numa moldura e escreve-se por cima dos elementos com `data-ed`.
- **Mensagens (opcional):** caixa dos formulários do site numa base D1.
- **Verificação dos textos:** corre antes de cada build e faz a build falhar se uma página tiver texto escrito no código.
- **Peças para as secções próprias do site:** `Painel.astro`, armazém, avisos, formulários e galeria de fotografias.

## Instalar num site

O site tem de usar o adaptador `@astrojs/cloudflare`.

```bash
npm install github:valterosa/painel-astro#v0.1.0
```

```js
// astro.config.mjs
import painel from 'painel-astro';
import configPainel from './painel.config.ts';

export default defineConfig({
  output: 'static',
  adapter: cloudflare(),
  integrations: [painel(configPainel)],
});
```

```ts
// painel.config.ts
import { definirPainel } from 'painel-astro/config';

export default definirPainel({
  site: { nome: 'Empresa', curto: 'Empresa', logotipo: '/logo.png' },
  linguas: { conteudo: ['pt', 'en'], principal: 'pt', painel: ['pt', 'en'] },
  textos: { pastas: ['paginas'] },
});
```

A integração injeta as rotas `/painel/**` e o middleware e declara as variáveis `PAINEL_*` no `astro:env`. O site não precisa de `src/middleware.ts` para o painel.

Todas as opções estão em [config.d.ts](config.d.ts). A configuração é só dados, sem funções.

## Segredos (variáveis do Worker, como *Secret*)

| Nome | Valor |
|---|---|
| `PAINEL_GITHUB_TOKEN` | token fine-grained, só o repositório do site, "Contents: Read and write" |
| `PAINEL_GITHUB_REPO` | `conta/repositorio` |
| `PAINEL_GITHUB_RAMO` | `main` (opcional) |
| `PAINEL_ACCESS_EQUIPA` | `<equipa>.cloudflareaccess.com` |
| `PAINEL_ACCESS_AUD` | a AUD tag da aplicação do Access |
| `PAINEL_EMAILS` | opcional: emails autorizados, separados por vírgula |

Sem estas variáveis, o painel só abre em `astro dev`, no próprio computador.

## Textos das páginas

Cada página tem um ficheiro `src/content/paginas/<id>.yaml` com:
- `_nome`, `_caminho` e `_ordem`;
- os textos na língua principal;
- as traduções com sufixo (`titulo_en`).

No componente da página:

```astro
---
import { textosPagina } from 'painel-astro/textos';
const { v, p, m } = await textosPagina('inicio', lang);
---
<h1 {...m('titulo')}>{v('titulo')}</h1>
{p('texto').map((t) => <p {...m('texto', 'paragrafos')}>{t}</p>)}
```

Para textos de outros ficheiros (ex.: `src/content/pilares/01.yaml`), usa-se `marca(ficheiro, campo)`. A pasta tem de estar em `textos.pastas`.

## Secções próprias do site

Um site pode ter páginas suas em `src/pages/painel/…`, como os Imóveis da Reis. Usam a mesma moldura e aparecem no menu pela config (`menu: [{ caminho: '/painel/imoveis', rotulo: { pt: 'Imóveis', en: 'Properties' } }, 'textos']`).

```astro
---
import Painel from 'painel-astro/Painel.astro';
import { obterArmazem, estadoSeguro, avisoDoUrl, interfacePainel } from 'painel-astro/nucleo';
export const prerender = false;
const armazem = obterArmazem(Astro.url);
const estado = await estadoSeguro(armazem);
const { lingua, t } = interfacePainel(Astro.locals);
---
<Painel titulo="Imóveis" estado={estado} aviso={avisoDoUrl(Astro.url, lingua)}>…</Painel>
```

O script do painel (confirmações, procura, separadores, aviso de alterações por guardar, fotografia única e galeria) já vem na moldura. A galeria usa `<div data-fotos data-api="/painel/api/…" data-entrada="<id>" data-campo-entrada="imovel">`.

## Mensagens

```ts
mensagens: {
  binding: 'MENSAGENS',                // ligação D1 em wrangler.jsonc
  extras: { imovel: { pt: 'Imóvel', en: 'Property' } },   // colunas além das base
  resumo: ['imovel'],
},
```

A rota da API do formulário do site grava com `guardarMensagem({ origem, assunto, nome, telefone, email, mensagem, lingua, ...extras })`, importado de `painel-astro/mensagens`. A tabela é criada sozinha. Os pedidos mais antigos do que `diasConservacao` (por omissão 730) são apagados.

## Desenvolver o pacote

```bash
cd exemplo && npm install && npm run dev   # http://localhost:4321/painel
```

O `exemplo/` instala o pacote a partir da pasta acima (`file:..`). Para testar num site de cliente sem publicar uma versão, também se pode instalar a partir da pasta local: `npm install ../caminho/painel-astro`.

**Versões:** cada site fixa uma tag (`#v0.1.0`). Para publicar uma versão nova:
1. muda-se `version` no `package.json`;
2. `git tag vX.Y.Z && git push --tags`;
3. em cada site, atualiza-se a tag.
