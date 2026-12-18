# painel-astro

Painel `/painel` reutilizável para os sites Astro que eu faço. Com ele, o cliente edita textos e conteúdos sem tocar em código, guarda rascunhos e carrega em **Publicar**. O plano completo está em [PLANO.md](PLANO.md).

A interface está em **português e inglês**, e cada pessoa escolhe a língua no menu da conta (a bola no canto). As línguas do conteúdo são as que o site quiser.

## O que traz

- **Moldura do painel:** menu lateral por grupos, com ícones; barra de topo com o estado do rascunho, **Publicar tudo**, **Descartar tudo**, conta e terminar sessão. Em ecrãs estreitos o menu abre com o botão **Menu**; no editor de textos fica só com os ícones.
- **Login:** Cloudflare Access. O middleware verifica o JWT (assinatura, AUD, emissor, validade) e, se `PAINEL_EMAILS` estiver definido, confirma também a lista de emails.
- **Armazém:**
  - em produção, GitHub: cada "Guardar" é um commit no ramo `painel-rascunho` e "Publicar" faz merge no ramo do site;
  - em `astro dev`, modo local: grava diretamente nos ficheiros.
- **Publicação por item:** cada página ou entrada mostra se está publicada, nova, alterada ou apagada, e publica-se ou descarta-se sozinha. Há um histórico, com reversão.
- **Papéis:** administrador e editor.
- **Utilizadores (opcional):** página onde o administrador dá e retira acesso ao painel e escolhe o papel de cada pessoa.
- **Textos (editor visual):** a página do site aparece numa moldura e escreve-se por cima dos elementos com `data-ed`.
- **Páginas feitas de blocos (opcional):** cada página é uma lista de blocos que o cliente reordena, esconde, duplica e apaga; também cria páginas novas, com pré-visualização do rascunho em 3 tamanhos de ecrã e em todas as línguas.
- **Coleções (formulários automáticos):** cada coleção do `content.config.ts` passa a ser uma secção do painel, com lista e formulário, sem código de painel.
- **Listagens:** casas, bicicletas, máquinas… Uma coleção com galeria de fotografias, estado, destaque, preço, procura e filtros, só com configuração. Traz componentes base para o site.
- **Mensagens (opcional):** caixa dos formulários do site numa base D1.
- **Verificação dos textos:** corre antes de cada build e faz a build falhar se uma página tiver texto escrito no código.
- **Peças para as secções próprias do site:** `Painel.astro`, armazém, avisos, formulários e galeria de fotografias.

## Instalar num site

O site tem de usar o adaptador `@astrojs/cloudflare` 14 (`npm install @astrojs/cloudflare@14`). O 15 troca o `wrangler.jsonc` por `cloudflare.config.ts` e o painel ainda não o suporta.

```bash
npm install github:valterosa/painel-astro#v0.13.0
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
| `PAINEL_GITHUB_REPO` | `conta/repositorio` |
| `PAINEL_GITHUB_APP_ID` | o App ID (ou Client ID) da GitHub App |
| `PAINEL_GITHUB_APP_CHAVE` | a chave privada da App: o conteúdo completo do ficheiro `.pem` |
| `PAINEL_GITHUB_TOKEN` | alternativa à App: token fine-grained, só o repositório do site, "Contents: Read and write" |
| `PAINEL_GITHUB_RAMO` | `main` (opcional) |
| `PAINEL_ACCESS_EQUIPA` | `<equipa>.cloudflareaccess.com` |
| `PAINEL_ACCESS_AUD` | a AUD tag da aplicação do Access |
| `PAINEL_EMAILS` | opcional: emails autorizados, separados por vírgula |
| `PAINEL_ADMINS` | opcional: emails dos administradores, separados por vírgula. As outras pessoas são editoras. Sem esta variável, todas são administradoras |
| `PAINEL_TURNSTILE_SEGREDO` | o segredo do Turnstile, obrigatório com `mensagens.turnstile` na config |

Sem estas variáveis, o painel só abre em `astro dev`, no próprio computador.

### GitHub App

Com a App, o painel pede ao GitHub um token que dura uma hora, só para o repositório do site e só para conteúdos. Não há um token para renovar à mão. A chave privada não expira: quem a tiver pode pedir tokens, por isso fica só no Worker.

1. No GitHub, na conta dona do repositório: **Settings → Developer settings → GitHub Apps → New GitHub App**. Desligue **Webhook → Active** e, em **Repository permissions**, escolha só **Contents: Read and write**. Em "Where can this GitHub App be installed?", deixe **Only on this account**.
2. Copie o **App ID** e, em **Credentials → Key pairs**, gere uma chave privada (não é o "New secret"): o GitHub descarrega um ficheiro `.pem`.
3. Em **Install App**, instale-a com **Only select repositories** e escolha só o repositório do site.
4. Na pasta do site, guarde os dois segredos no Worker:

```bash
npx wrangler secret put PAINEL_GITHUB_APP_ID
```

```bash
npx wrangler secret put PAINEL_GITHUB_APP_CHAVE < caminho/da/chave.pem
```

Entre um comando e o outro o painel dá erro, porque a App está incompleta. O site público não é afetado.

5. Abra o painel, guarde e publique uma alteração. Confirme que a Cloudflare reconstruiu o site.
6. Só depois, apague `PAINEL_GITHUB_TOKEN` do Worker, revogue o token no GitHub e apague o ficheiro `.pem` do computador.

Com a App e o token configurados ao mesmo tempo, usa-se a App. Se o ramo do site tiver regras de proteção, a App tem de poder escrever nele. Use uma App por cliente, para que uma chave só abra o site desse cliente. Para trocar a chave, gere outra na App, guarde-a no Worker e apague a antiga.

## Publicar por item

Em **Por publicar** (o número de alterações, no topo) estão todos os itens do rascunho. Cada um publica-se ou descarta-se sozinho, ali, na lista das páginas, no editor ou no formulário da entrada. **Publicar tudo** continua no topo.

Um item é o ficheiro principal (uma página, uma entrada de uma coleção) mais as imagens que ele usa. Publicar um item cria um commit no ramo do site só com esses ficheiros e junta-o depois ao rascunho. O painel avisa e não publica quando:

- o programador mudou o mesmo ficheiro no ramo do site;
- o site ficava com uma ligação partida: uma referência a uma entrada que ainda não está publicada, uma entrada apagada que ainda é usada, ou duas páginas com o mesmo endereço.

As referências vêm do esquema das coleções. Se o painel não adivinhar a coleção de destino pelo nome do campo, diga-a com a pista `referencia`; sem ela, essa ligação não é verificada.

**Secções próprias do site.** As coleções, as listagens e as páginas funcionam sem configuração. Numa secção própria, diga que ficheiros formam cada item:

```ts
itens: {
  'src/content/imoveis': {
    rotulo: { pt: 'Imóveis' },
    url: '/painel/imoveis/{id}',
    relacionados: [{ pasta: 'src/content/fotografias', campo: 'imovel' }],  // ficheiros com o id do imóvel em `imovel`
    referencias: { consultor: 'src/content/consultores' },                  // o consultor tem de estar publicado
  },
},
```

Para mostrar o estado e os botões nas páginas dessa secção:

```astro
---
import EstadoItem from 'painel-astro/EstadoItem.astro';
import { itensSeguros } from 'painel-astro/nucleo';
const itens = await itensSeguros(armazem, estado, lingua);
---
<EstadoItem estado={estado} item={itens.find((i) => i.caminho === caminho)} acoes />
```

Sem `acoes`, mostra só a etiqueta (para as listas, onde a linha já é uma ligação).

**Histórico** (`/painel/historico`): as últimas 30 publicações feitas no painel. Reverter repõe os ficheiros dessa publicação como estavam antes, no site e no rascunho. É recusado se os mesmos ficheiros mudaram depois, se têm alterações por publicar ou se outro conteúdo já depende deles. As alterações feitas diretamente no GitHub não aparecem.

Em `astro dev` não há rascunho, por isso nada disto aparece.

## Papéis

Com `PAINEL_ADMINS` definida, quem não está na lista é **editor**: edita, publica e descarta conteúdos, mas não apaga páginas nem entradas (salvo nas coleções com `apagar: true`), não reverte publicações e não mexe no que a config marcar com `soAdmin`:

```ts
colecoes: {
  integracoes: { soAdmin: true },                         // a secção inteira
  definicoes: { campos: { mapa: { soAdmin: true } } },    // só um campo
},
```

- Um campo `soAdmin` não aparece ao editor e mantém o valor do ficheiro. Se for obrigatório, aparece ao criar uma entrada nova.
- **Publicar tudo** e **Descartar tudo** incluem o rascunho inteiro, também o que for `soAdmin`.
- Um administrador entra mesmo que não esteja em `PAINEL_EMAILS`. Tem sempre de passar pelo Access.
- Nas secções próprias do site, use `ehAdmin(Astro.locals)` de `painel-astro/nucleo`.

## Utilizadores

Com `utilizadores: {}` na config, o administrador tem a página **Utilizadores** (`/painel/utilizadores`): dá acesso a um email, muda o papel e retira o acesso. O efeito é imediato.

```ts
utilizadores: {},   // { binding, tabela }: por omissão a base D1 das mensagens e a tabela `utilizadores`
```

A lista fica numa base D1, nunca no GitHub, e a tabela é criada sozinha. Um site sem mensagens precisa de uma ligação D1 (por omissão `PAINEL`) no `wrangler.jsonc`.

- **`PAINEL_ADMINS` é obrigatória.** Esses administradores entram sempre, mesmo que a base falhe, e não se mudam no painel. Sem a variável, a lista não se aplica e a página avisa.
- **Ao ligar o módulo num site com `PAINEL_ADMINS`, só entra quem está em `PAINEL_ADMINS`, em `PAINEL_EMAILS` ou na lista.** Quem era editor só por passar no Access fica de fora até ser acrescentado. Quem está em `PAINEL_EMAILS` é editor e só se retira no Worker.
- **O Cloudflare Access continua a fazer o login.** Se a política do Access só aceitar certos emails, um email novo também tem de ser posto lá. Para não o fazer pessoa a pessoa, a política da aplicação de `/painel` pode aceitar qualquer email com código (One-time PIN), e é esta lista que decide quem entra. Não o faça numa aplicação do Access que proteja também outras partes do site: o resto ficava aberto.
- Ninguém muda o seu próprio acesso.

O item aparece no fim do menu, só para administradores. Para o pôr noutro lugar, use `'utilizadores'` em `menu`.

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

## Páginas e blocos

Com `paginas: {}` na config, cada ficheiro de `src/content/paginas/` passa a ser uma página do site feita de blocos, e o painel ganha a secção **Páginas** (menu: `'paginas'`).

**1. Os blocos do site** (`src/blocos/index.ts`), um por componente:

```ts
import { campo, definirBloco } from 'painel-astro/blocos';
export default [
  definirBloco({
    tipo: 'texto',
    nome: { pt: 'Texto', en: 'Text' },              // o que o cliente vê na biblioteca
    descricao: { pt: 'Título e parágrafos.' },
    icone: 'textos',                                // ícone do painel (src/ui/icones.js)
    componente: () => import('./Texto.astro'),      // importado só quando é preciso
    campos: {
      titulo: campo.texto({ traduzivel: true, obrigatorio: true, rotulo: { pt: 'Título' } }),
      texto: campo.textoLongo({ traduzivel: true, paragrafos: true }),
      foto: campo.imagem(),                          // carregada no próprio bloco
      ligacao: campo.ligacao(),                      // /contacto, #ancora ou https://
    },
    numerado: true,   // recebe "01", "02"… pela ordem na página (semNumero: true no YAML tira-o)
    fixo: false,      // true: não se move, não se apaga, não se esconde e não está na biblioteca
    exemplo: { titulo: 'Título' },                   // valores ao acrescentar o bloco
  }),
];
```

Campos: `texto`, `textoLongo`, `imagem`, `ligacao`, `escolha(opcoes)`, `numero`, `caixa`. Os traduzíveis ganham `_en`, `_es`… no YAML.

**2. O componente de cada bloco** recebe `PropsBloco`:

```astro
---
import type { PropsBloco } from 'painel-astro/blocos';
import Imagem from 'painel-astro/Imagem.astro';   // <Image> no build, <img> na pré-visualização
type Props = PropsBloco;
const { v, p, m, img, valor, numero, lang } = Astro.props;
---
<section>
  <h2 {...m('titulo')}>{v('titulo')}</h2>
  {p('texto').map((t) => <p {...m('texto', 'paragrafos')}>{t}</p>)}
  <Imagem src={img('foto')} alt="" widths={[800, 1600]} sizes="100vw" />
</section>
```

`v` dá o texto na língua da página (cai para a principal), `m` a marca do editor de textos, `img` a fotografia, `valor` os outros campos.

**3. A moldura** (`src/blocos/Moldura.astro`): o layout do site à volta dos blocos, com as props `id`, `dados` (o YAML da página, com `seo_titulo`, `seo_descricao`, `seo_imagem`), `lang` e `previsualizacao`.

**4. A coleção** no `content.config.ts`:

```ts
import { esquemaPaginas } from 'painel-astro/blocos';
import blocos from './blocos';
const paginas = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/paginas' }),
  schema: ({ image }) => esquemaPaginas({ blocos, image, linguas: ['pt', 'en'] }),
});
```

**5. O YAML de cada página:**

```yaml
_nome: "Sobre"          # nome no painel
_caminho: "/sobre"      # endereço na língua principal (/en/sobre nas outras)
_ordem: "2"
_menu: true             # opcional: aparece no menu (ver abaixo)
_menu_nome: "Sobre nós" # opcional: nome no menu (_menu_nome_en…); vazio = _nome
_fixa: true             # opcional: não muda de endereço
seo_titulo: "Sobre nós"
blocos:
  - tipo: "texto"
    id: "texto"
    titulo: "Sobre nós"
```

O pacote gera as rotas (`/[...caminho]`, no build) para todas as páginas e línguas; o site não tem `src/pages/` para elas. As outras rotas do site (ex.: `/imoveis/[slug]`) têm prioridade sobre uma página com o mesmo endereço: ponha-as em `paginas.reservados` (ex.: `['/imoveis/', '/favoritos']`; terminado em `/` reserva tudo por baixo) para o painel não as deixar usar.

No painel, **Guardar** valida a página (blocos conhecidos, ligações, fixos no lugar, endereço livre) e grava o YAML e as fotografias novas (`paginas.pastaImagens`, por omissão `src/assets/paginas`) num só commit. O ficheiro é alterado bloco a bloco: o que não muda fica igual. A pré-visualização é desenhada no momento (`/painel/previsualizar/<id>`), com o rascunho.

O administrador pode apagar qualquer página, exceto a inicial (`/`). Numa página `_fixa`, o painel avisa que os menus e botões do site podem contar com ela: o código do site deve esconder as ligações para páginas que já não existem. Uma página apagada e publicada recupera-se no Histórico.

**Menu do site.** Com `paginas: { menu: true }`, cada página tem **Mostrar no menu** e o nome a usar, por língua, e a lista tem setas para mudar a ordem. O site faz o menu com `itensMenu`:

```astro
import { itensMenu } from 'painel-astro/blocos';
const itens = itensMenu(await getCollection('paginas'), lang); // [{ nome, caminho }]
```

Sem `menu: true`, o painel não mostra estas opções. Uma página nova ou duplicada começa fora do menu.

Opções: `paginas: { blocos, moldura, colecao, pastaImagens, reservados, menu }` (todas com valores por omissão).

## Coleções (formulários automáticos)

Cada coleção do `content.config.ts` aparece no painel em `/painel/c/<coleção>`, com uma lista e um formulário. Os campos vêm do esquema que o Astro gera (`.astro/collections/<coleção>.schema.json`). Basta acrescentar a coleção ao site; não é preciso código de painel.

| No esquema | No formulário |
|---|---|
| `z.string()` | texto (longo se os valores tiverem parágrafos ou mais de 120 caracteres) |
| `z.enum([...])` | lista de escolha |
| `z.number()` | número |
| `z.boolean()` | caixa de seleção |
| `z.array(z.string())` | caixa de texto, um por linha |
| `z.coerce.date()` | data |
| `reference('outra')` | lista de escolha com as entradas da outra coleção |
| `image()` | fotografia (reduzida no browser e gravada em `src/assets/<coleção>/<id>.<ext>`) |
| corpo de um `.md` | "Texto" |

- Campos com o sufixo de uma língua do conteúdo (`cargo_en`, `cargo_es`) vão para o separador **Traduções**.
- Os obrigatórios vêm do esquema.
- Ao gravar, só os campos que mudam são reescritos. Gravar sem mexer deixa o ficheiro igual.
- Ficheiros em subpastas (ex.: `perguntas/pt/01.md`) aparecem agrupados. Uma entrada nova pede a subpasta.
- Uma entrada nova recebe o número seguinte (`07.yaml`) se os ficheiros forem numerados. Caso contrário, o nome vem do título. Depois o nome do ficheiro nunca muda.
- O administrador pode apagar entradas. Com `apagar: true` o editor também pode; com `apagar: false`, ninguém. Use `false` quando o código do site conta com certas entradas (ex.: páginas legais com ligação fixa no rodapé). Uma coleção `unico` nunca se apaga.
- Uma entrada usada por outro conteúdo (ex.: o consultor de um imóvel) não se apaga: o painel diz onde é usada.
- O texto de um `.md` não aceita HTML (ver [HTML nos ficheiros .md](#html-nos-ficheiros-md)).

O que o esquema não diz vai em **pistas** na `painel.config.ts`. Tudo é opcional:

```ts
colecoes: {
  excluir: ['tecnica'],                // coleções com secção própria (a pasta das páginas de Textos já fica de fora)
  equipa: {
    rotulo: { pt: 'Equipa', en: 'Team' },
    novo: { pt: 'Nova pessoa', en: 'New person' },
    descricao: { pt: 'Aparecem na página Sobre.' },
    caminho: '/painel/equipa',         // endereço no painel (por omissão /painel/c/equipa)
    titulo: 'nome', resumo: ['cargo'], miniatura: 'foto', ordem: 'ordem',
    idDe: 'nome',                      // nome do ficheiro de uma entrada nova; também ['titulo', 'localidade']
    verNoSite: '/equipa/{id}',
    apagar: true,                      // o editor também apaga; por omissão só o administrador
    campos: {
      foto: { tipo: 'imagem', pasta: 'src/assets/equipa' },
      bio: { tipo: 'texto-longo', rotulo: { pt: 'Apresentação' }, ajuda: { pt: 'Uma linha em branco entre parágrafos.' } },
      telefone: { tipo: 'telefone', indicativo: '+351' },
      email: { tipo: 'email' },
      site: { tipo: 'url' },           // tem de começar por https://
      nif: { limpar: 'espacos', padrao: '^\\d{9}$', erro: { pt: 'O NIF tem 9 algarismos.' } },
      nomeCurto: { seVazio: { campo: 'nome', palavras: 2 } },
      quota: { unidade: '€', inteiro: true, minimo: 1, largura: 'terco' },   // "1.500" conta como 1500
      turno: { opcoes: { manha: { pt: 'Manhã', en: 'Morning' }, tarde: { pt: 'Tarde' } } },   // nomes das opções de um z.enum
      linguas: { tipo: 'escolhas', opcoes: ['Português', 'Inglês'] },        // caixas para um z.array(z.string())
    },
    seccoes: [                         // formulário com títulos; "corpo" é o texto do .md, e o que faltar fica no fim
      { titulo: { pt: 'A pessoa' }, campos: ['foto', 'nome', 'bio'] },
      { titulo: { pt: 'Contactos' }, campos: ['telefone', 'email'] },
    ],
  },
  definicoes: { unico: 'site', caminho: '/painel/definicoes' },   // um só ficheiro: abre o formulário direto
},
menu: ['equipa', 'textos', 'definicoes'],   // nomes de coleções no menu
```

Sem `menu` na config, o menu lateral mostra Textos e Mensagens, depois as coleções no grupo "Conteúdo" e as coleções de um só ficheiro no grupo "Definições". Uma pista para um campo que não existe no esquema faz a build falhar com uma mensagem clara.

Nos endereços do painel, as subpastas aparecem com `~` (`/painel/c/perguntas/pt~01`). Um segmento `/pt/` seria apanhado pelo i18n do Astro.

## Listagens

Uma listagem é uma coleção com a pista `listagem`. O formulário, as traduções, as referências, o rascunho e a publicação por item são os das outras coleções. A mais, tem:

- lista com capa, etiquetas, preço, procura e filtros (ficam no endereço, para o botão Voltar os manter);
- galeria em cada entrada: carregar várias fotografias, arrastar para ordenar, escolher a capa, descrever em cada língua e apagar. Publicam-se com a entrada;
- referência e data de entrada dadas pelo painel.

```ts
// painel.config.ts
colecoes: {
  bicicletas: {
    titulo: 'modelo', resumo: ['tipo', 'quadro'], verNoSite: '/bicicletas/{id}', apagar: true,
    campos: { situacao: { opcoes: { reservada: { pt: 'Reservada', en: 'Reserved' }, vendida: { pt: 'Vendida', en: 'Sold' } } } },
    listagem: {                                          // tudo é opcional
      galeria: { colecao: 'fotos_bicicletas', campo: 'bicicleta' },   // pasta: 'src/assets/bicicletas' por omissão
      referencia: { campo: 'referencia', prefixo: 'BIC-' },           // BIC-0001, BIC-0002…
      data: 'entrada',                                   // dia em que foi criada
      visivel: 'visivel',                                // z.boolean(): mostra ou esconde no site
      destaque: 'destaque',                              // z.boolean()
      estado: { campo: 'situacao', cores: { reservada: 'ouro', vendida: 'vermelho' } },   // vazio = "Disponível"
      preco: { campo: 'preco' },                         // vazio = "Sob consulta"; moeda: 'EUR' por omissão
      procura: ['referencia', 'modelo'],                 // por omissão, título, referência e resumo
      filtros: ['tipo', 'quadro', 'situacao'],           // no painel e no site
    },
  },
},
```

A galeria é uma segunda coleção, com um ficheiro por fotografia. Não aparece no menu:

```ts
// content.config.ts
const fotos_bicicletas = defineCollection({
  loader: glob({ pattern: '**/*.yaml', base: './src/content/fotos_bicicletas' }),
  schema: ({ image }) =>
    z.object({ bicicleta: reference('bicicletas'), ordem: z.number(), imagem: image(), alt: z.string(), alt_en: z.string().optional() }),
});
```

Um filtro só aparece quando há pelo menos dois valores por onde escolher. Apagar uma entrada apaga as suas fotografias.

### No site

Três componentes com aspeto mínimo, para o CSS do site mudar (classes `pl-*`; as regras do pacote estão em `:where()` e perdem sempre). Só mostram as entradas visíveis. Os nomes dos campos e das opções vêm da config.

```astro
---
import Listagem from 'painel-astro/Listagem.astro';
---
<Listagem colecao="bicicletas" lang={lang} />                          <!-- com filtros -->
<Listagem colecao="bicicletas" lang={lang} destaques limite={3} filtros={false} />
<Listagem colecao="bicicletas" lang={lang}>{(item) => <Cartao bicicleta={item} />}</Listagem>
```

A ficha, em `src/pages/bicicletas/[id].astro`:

```astro
---
import FichaListagem from 'painel-astro/FichaListagem.astro';
import { caminhosListagem, lerListagem } from 'painel-astro/listagens';
export const getStaticPaths = () => caminhosListagem('bicicletas');
const item = (await lerListagem('bicicletas', 'pt')).itens.find((i) => i.id === Astro.params.id)!;
---
<FichaListagem item={item} campos={['tipo', 'quadro', 'peso']} textos={['descricao']}>…</FichaListagem>
```

- `lerListagem(colecao, lang)` dá `{ itens, filtros }`, com capa, fotografias, estado, preço e endereço de cada item. Um site com desenho próprio pode usar só isto, ou ler as coleções como sempre (é o que a Reis faz).
- Os filtros correm no browser, com um script pequeno e sem o código do painel. Sem JavaScript, a lista mostra tudo.
- Para línguas além de PT e EN, passe `traduzir={(texto, lang) => …}`: recebe os nomes da config e as frases dos componentes em português.
- Um campo `soAdmin` nunca aparece nestes componentes.
- Se o site tiver páginas de blocos, reserve os endereços das fichas: `paginas: { reservados: ['/bicicletas/'] }`.

O `exemplo/` tem esta listagem completa.

## Menu

O menu fica do lado esquerdo, em grupos com título. Cada item tem um ícone (`icone`, ver `src/ui/icones.js`: casa, edificio, mensagens, textos, pessoas, perguntas, categorias, livro, medalha, empresa, documento, definicoes, pasta, imagem, etiqueta, calendario).

```ts
menu: [
  { grupo: { pt: 'Dia a dia', en: 'Day to day' }, itens: ['bicicletas', 'mensagens'] },
  { grupo: { pt: 'Conteúdo do site' }, itens: ['textos', 'equipa'] },
  { grupo: { pt: 'Empresa' }, itens: ['definicoes'] },
],
colecoes: { equipa: { icone: 'pessoas' } },
```

Itens fora de um grupo ficam num grupo sem título. Uma coleção sem `icone` usa "pasta" (ou "definicoes", se for de um só ficheiro). Ícones desconhecidos fazem a build falhar.

## Secções próprias do site

Quando uma coleção ou uma listagem não chega, um site pode ter páginas suas em `src/pages/painel/…`. Usam a mesma moldura e aparecem no menu pela config (`menu: [{ caminho: '/painel/reservas', rotulo: { pt: 'Reservas', en: 'Bookings' } }, 'textos']`).

```astro
---
import Painel from 'painel-astro/Painel.astro';
import { obterArmazem, estadoSeguro, avisoDoUrl, interfacePainel } from 'painel-astro/nucleo';
export const prerender = false;
const armazem = obterArmazem(Astro.url);
const estado = await estadoSeguro(armazem);
const { lingua, t } = interfacePainel(Astro.locals);
---
<Painel titulo="Reservas" estado={estado} aviso={avisoDoUrl(Astro.url, lingua)}>…</Painel>
```

O script do painel (confirmações, procura, separadores, aviso de alterações por guardar, fotografia única e galeria) já vem na moldura. A galeria usa `<div data-fotos data-api="/painel/api/…" data-entrada="<id>" data-campo-entrada="imovel">`.

## Cabeçalhos de segurança

**No painel**, o middleware põe a CSP, `nosniff` e os outros cabeçalhos. Não é preciso configurar nada. Nas secções próprias do site em `/painel/…`, a CSP obriga a que:

- os scripts estejam em ficheiros do site. Atributos como `onclick="…"` não funcionam;
- um script inline leve o nonce do pedido: `<script is:inline nonce={Astro.locals.painel?.nonce}>`. O Astro põe inline, na build, os `<script>` com menos de 4 KB; nesses casos use também `is:inline` com o nonce. Em `astro dev` esses scripts funcionam na mesma, por isso confirme na build;
- imagens, pedidos e iframes venham do próprio site (as imagens também podem ser `data:` e `blob:`).

A pré-visualização das páginas (`/painel/previsualizar/…`) tem uma política própria, que deixa passar os scripts, mapas e vídeos do site.

**No site**, copie [exemplo/public/_headers](exemplo/public/_headers) para `public/_headers`. Vale para as páginas e ficheiros estáticos, não para o que corre no Worker. Mantenha `SAMEORIGIN` e `frame-ancestors 'self'`: com `DENY` ou `'none'`, o editor de textos deixa de abrir. Se um formulário do site enviar para outro domínio, acrescente-o a `form-action`. O modelo não limita os scripts do site, porque isso depende do que cada site usa.

## HTML nos ficheiros .md

O Astro põe na página o HTML que estiver escrito num `.md`, incluindo `<script>`. O pacote impede-o nos ficheiros de `armazem.pastas` (por omissão `src/content/` e `src/assets/`), sem configurar nada:

- **Na build e em `astro dev`:** o HTML aparece como texto (`<b>` fica à vista) e os comentários desaparecem. As ligações e imagens só podem ter endereços relativos, `http(s)`, `mailto`, `tel` ou `sms`; as outras, como `javascript:`, ficam sem destino. Vale também para ficheiros alterados diretamente no GitHub.
- **Ao guardar numa coleção:** o painel recusa o texto e explica porquê. Se o ficheiro já tinha HTML, os outros campos continuam a poder ser guardados.

Os `.md` fora dessas pastas e o HTML criado por plugins de Markdown do site não mudam. Funciona com o processador por omissão do Astro (Sätteri) e com o `unified()`; com outro, a build avisa que não há proteção. Os `.mdx` não se editam no painel e não são abrangidos.

Numa secção própria que grave `.md`, use `temHtml(texto)` de `painel-astro/nucleo` para avisar quem escreve. A proteção da build vale na mesma.

## Mensagens

```ts
mensagens: {
  binding: 'MENSAGENS',                // ligação D1 em wrangler.jsonc
  extras: { imovel: { pt: 'Imóvel', en: 'Property' } },   // colunas além das base
  resumo: ['imovel'],
  turnstile: '0x4AAA…',                // chave pública do Turnstile (o segredo é PAINEL_TURNSTILE_SEGREDO)
  limite: 'LIMITE_FORMULARIOS',        // Rate Limiting binding em wrangler.jsonc
},
```

A tabela é criada sozinha.

**Receber um formulário.** A rota da API do site chama `receberFormulario()`, que valida, protege e grava, e depois responde ao visitante:

```ts
// src/pages/api/contacto.ts
import { receberFormulario } from 'painel-astro/formularios';
export const prerender = false;

export const POST: APIRoute = async ({ request, redirect }) => {
  const r = await receberFormulario(request);
  const prefixo = r.lingua === 'pt' ? '' : `/${r.lingua}`;
  // numero null: não ficou gravada. Sem um email de aviso como alternativa, é um erro para o visitante.
  const correuBem = r.tipo === 'robo' || (r.tipo === 'recebido' && r.numero !== null);
  return redirect(`${prefixo}/${correuBem ? 'enviado' : 'erro'}`, 303);
};
```

```astro
<form method="post" action="/api/contacto">
  <input type="hidden" name="lingua" value={lang} />
  <input name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-999rem" />
  … nome, email, telefone, mensagem …
  <Turnstile lang={lang} />   <!-- import Turnstile from 'painel-astro/Turnstile.astro' -->
</form>
```

- **Campos:** os nomes são os das colunas (`origem`, `assunto`, `nome`, `telefone`, `email`, `mensagem`, `lingua` e os `extras`). O resto é ignorado. É preciso o nome e um telefone ou email.
- **Tamanhos:** 4000 caracteres na mensagem, 200 nos extras, os outros em `LIMITES`. Ponha o mesmo `maxlength` no formulário: um campo maior é recusado, não é cortado. O pedido inteiro tem no máximo 64 KB, por isso não aceita ficheiros.
- **Recusas:** `r.motivo` é `pedido`, `origem`, `limite`, `tamanho`, `campos` (com a lista em `r.campos`) ou `verificacao`, e `r.estado` é o código HTTP adequado.
- **Opções:** `receberFormulario(request, { obrigatorios, limites, armadilha, preparar })`. `preparar(dados)` muda os dados antes de gravar.
- **Turnstile:** crie o widget na Cloudflare com o domínio do site. Sem o segredo no Worker, ou se a Cloudflare não responder, os formulários são recusados. Precisa de JavaScript no browser. Em `astro dev` usa-se sempre a chave de teste. Mencione-o na política de privacidade do site.
- **Limite de pedidos**, por visitante (IP), em `wrangler.jsonc`. É contado em cada centro de dados da Cloudflare, por isso é aproximado. Se o binding faltar, os pedidos passam e o erro fica nos registos:

```jsonc
"ratelimits": [{ "name": "LIMITE_FORMULARIOS", "namespace_id": "1001", "simple": { "limit": 5, "period": 60 } }]
```

`guardarMensagem()` (de `painel-astro/mensagens`) grava sem validar: só para dados que o site já verificou.

**Limpeza diária (obrigatória por causa do RGPD).** As mensagens com mais de `diasConservacao` dias (por omissão 730) são apagadas por um Cron Trigger, que se liga no `wrangler.jsonc` do site:

```jsonc
"main": "painel-astro/worker",            // a entrada do adaptador mais a limpeza
"triggers": { "crons": ["0 4 * * *"] }    // todos os dias às 4h (UTC)
```

Sem estas duas linhas, as mensagens antigas só são apagadas quando alguém abre a lista no painel. Se o site já tiver a sua própria entrada do Worker, chame `limparMensagens()` (de `painel-astro/mensagens`) no `scheduled()` dela.

Para testar em `astro dev`: `curl "http://localhost:4321/cdn-cgi/mf/scheduled?cron=0+4+*+*+*"`. O número de mensagens apagadas aparece no terminal e, em produção, nos registos do Worker.

## Desenvolver o pacote

```bash
npm install && npm test                    # login, papéis, rotas, publicação por item, caminhos e proteção dos .md
cd exemplo && npm install && npm run dev   # http://localhost:4321/painel
```

Os testes carregam o código do pacote no Node, com o Access e o GitHub simulados (`testes/ajuda/`). Há ainda um teste com o site de exemplo a correr no runtime da Cloudflare, que confirma que nenhuma forma de escrever o endereço passa ao lado do login: `npm run exemplo:build && npm run test:worker`. O GitHub Actions corre tudo em cada push e em cada tag (`.github/workflows/testes.yml`). Os testes precisam do Node 24.

O `exemplo/` instala o pacote a partir da pasta acima (`file:..`) e tem páginas feitas de blocos, uma listagem de bicicletas e um formulário de contacto, com a caixa de mensagens numa base D1 local. Para testar num site de cliente sem publicar uma versão, copie o pacote para o `node_modules` do site (`rsync -a --exclude node_modules --exclude .git --exclude exemplo ./ ../site/node_modules/painel-astro/`). Uma ligação simbólica também serve, na build e em `astro dev`: a integração deixa o Vite ler a pasta `src` do pacote, que nesse caso fica fora da pasta do site.

**Versões:** cada site fixa uma tag (`#v0.1.0`). Para publicar uma versão nova:
1. muda-se `version` no `package.json`;
2. `git tag vX.Y.Z && git push --tags`;
3. confirma-se que os testes da tag passaram no GitHub Actions;
4. em cada site, atualiza-se a tag.
