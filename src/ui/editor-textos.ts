/*
 * Editor visual de textos (painel → Textos).
 *
 * Abre a página do site numa moldura (mesmo domínio, por isso o painel consegue mexer nela) e torna
 * editáveis os elementos marcados com data-ed="<ficheiro>#<campo>". Por cima do site publicado
 * mostra o que está no rascunho e o que ainda não foi guardado. "Guardar" manda tudo para
 * /painel/api/textos, que grava num só commit.
 *
 * Tipos de texto:
 *  - simples: um elemento (ou vários iguais, ex.: "Ver imóveis deste tipo" repetido) → uma linha;
 *  - parágrafos (data-ed-tipo="paragrafos"): vários <p> seguidos com a mesma marca → Enter cria
 *    um parágrafo novo, Backspace no início junta ao anterior.
 */

type Dados = Record<string, unknown>;
interface PaginaEditavel {
  id: string;
  nome: string;
  caminho: string;
}
interface Pendente {
  ficheiro: string;
  campo: string; // já com o sufixo da língua
  valor: string;
  pagina: string;
}

import { linguaDoDocumento, tradutor } from '../i18n';

type Lingua = string;
const t = tradutor(linguaDoDocumento());
const LARGURAS: Record<string, number | null> = { computador: null, tablet: 820, telemovel: 390 };

const raiz = document.querySelector<HTMLElement>('[data-editor]');
if (raiz) iniciar(raiz);

function iniciar(raiz: HTMLElement) {
  // Línguas do conteúdo e nomes dos campos vêm da config do site (ver rotas/textos.astro).
  const cfg = JSON.parse(raiz.dataset.config ?? '{}') as {
    linguas: string[];
    principal: string;
    nomePrincipal: string;
    pastaPaginas: string;
    rotulos: Record<string, string>;
  };
  const PRINCIPAL = cfg.principal;
  const OUTRAS = cfg.linguas.filter((l) => l !== PRINCIPAL);
  const SUFIXO = new RegExp(`_(${OUTRAS.join('|') || '$^'})$`);
  const ficheiroDaPagina = (id: string) => `src/content/${cfg.pastaPaginas}/${id}.yaml`;
  const paginas = JSON.parse(raiz.dataset.paginas ?? '[]') as PaginaEditavel[];
  const iframe = raiz.querySelector<HTMLIFrameElement>('[data-ed-iframe]')!;
  const palco = raiz.querySelector<HTMLElement>('[data-ed-palco]')!;
  const moldura = raiz.querySelector<HTMLElement>('[data-ed-moldura]')!;
  const seletorPagina = raiz.querySelector<HTMLSelectElement>('[data-ed-pagina]')!;
  const estadoTexto = raiz.querySelector<HTMLElement>('[data-ed-estado]')!;
  const botaoGuardar = raiz.querySelector<HTMLButtonElement>('[data-ed-guardar]')!;
  const botaoAnular = raiz.querySelector<HTMLButtonElement>('[data-ed-anular]')!;
  const botaoOutros = raiz.querySelector<HTMLButtonElement>('[data-ed-outros]')!;
  const lado = raiz.querySelector<HTMLElement>('[data-ed-lado]')!;
  const listaOutros = raiz.querySelector<HTMLElement>('[data-ed-campos]')!;
  const aviso = raiz.querySelector<HTMLElement>('[data-ed-aviso]')!;

  let pagina: PaginaEditavel | undefined = paginas.find((p) => p.id === raiz.dataset.pagina) ?? paginas[0];
  let lingua = (raiz.dataset.lingua as Lingua) || PRINCIPAL;
  let ecra = raiz.dataset.ecra ?? 'computador';
  let modo: 'editar' | 'navegar' = 'editar';
  let scrollInicial = Number(new URLSearchParams(location.search).get('y') ?? 0) || 0;

  /** Textos do rascunho, por ficheiro (o que está guardado, publicado ou não). */
  const rascunho = new Map<string, Dados>();
  /** Alterações ainda não guardadas, por "<ficheiro>#<campo com língua>". */
  const pendentes = new Map<string, Pendente>();
  let doc: Document | null = null;
  let aGuardar = false;

  const suportaTextoSimples = (() => {
    try {
      const d = document.createElement('div');
      d.contentEditable = 'plaintext-only';
      return d.contentEditable === 'plaintext-only';
    } catch {
      return false;
    }
  })();

  /* ---------- endereços ---------- */

  const caminhoNaLingua = (caminho: string, l: Lingua) => (l === PRINCIPAL ? caminho : caminho === '/' ? `/${l}` : `/${l}${caminho}`);
  function lerEndereco(pathname: string): { pagina?: PaginaEditavel; lingua: Lingua } {
    const m = OUTRAS.length ? pathname.match(new RegExp(`^/(${OUTRAS.join('|')})(/.*)?$`)) : null;
    const l = (m?.[1] as Lingua | undefined) ?? PRINCIPAL;
    let resto = (m ? m[2] : pathname) || '/';
    if (resto.length > 1) resto = resto.replace(/\/+$/, '');
    return { pagina: paginas.find((p) => p.caminho === resto), lingua: l };
  }

  function abrir() {
    if (!pagina) return;
    const destino = caminhoNaLingua(pagina.caminho, lingua);
    if (iframe.contentWindow && doc && lerEndereco(iframe.contentWindow.location.pathname).pagina === pagina && lerEndereco(iframe.contentWindow.location.pathname).lingua === lingua) return;
    mostrarAviso(t('textos.aAbrir'));
    iframe.src = destino;
    atualizarUrl();
  }

  function atualizarUrl() {
    const q = new URLSearchParams();
    if (pagina) q.set('pagina', pagina.id);
    q.set('lingua', lingua);
    q.set('ecra', ecra);
    history.replaceState(null, '', `${location.pathname}?${q}`);
  }

  /* ---------- tamanho do ecrã ---------- */

  function ajustar() {
    const largura = LARGURAS[ecra] ?? null;
    const estilo = getComputedStyle(palco);
    const w = palco.clientWidth - parseFloat(estilo.paddingLeft) - parseFloat(estilo.paddingRight);
    const h = palco.clientHeight - parseFloat(estilo.paddingTop) - parseFloat(estilo.paddingBottom);
    moldura.dataset.ecra = ecra;
    if (!largura) {
      Object.assign(moldura.style, { width: '100%', height: `${h}px` });
      Object.assign(iframe.style, { width: '100%', height: '100%', transform: '' });
      return;
    }
    const escala = Math.min(1, w / largura);
    Object.assign(moldura.style, { width: `${largura * escala}px`, height: `${h}px` });
    Object.assign(iframe.style, { width: `${largura}px`, height: `${h / escala}px`, transform: escala < 1 ? `scale(${escala})` : '' });
  }
  new ResizeObserver(ajustar).observe(palco);

  /* ---------- valores ---------- */

  const chave = (ficheiro: string, campo: string) => `${ficheiro}#${campo}`;
  const campoNaLingua = (campo: string) => (lingua === PRINCIPAL ? campo : `${campo}_${lingua}`);
  const normalizar = (s: string) => s.replace(/[ \t\r\n]+/g, ' ').trim();

  /** O que o site mostra neste momento para um campo (rascunho, com o português por defeito). */
  function valorGuardado(ficheiro: string, campo: string): string {
    const d = rascunho.get(ficheiro) ?? {};
    const traduzido = lingua === PRINCIPAL ? undefined : d[`${campo}_${lingua}`];
    return String(traduzido || d[campo] || '');
  }
  function valorAtual(ficheiro: string, campo: string): string {
    return pendentes.get(chave(ficheiro, campoNaLingua(campo)))?.valor ?? valorGuardado(ficheiro, campo);
  }

  function marcaDe(el: Element): { ficheiro: string; campo: string } | null {
    const [ficheiro, campo] = (el.getAttribute('data-ed') ?? '').split('#');
    return ficheiro && campo ? { ficheiro, campo } : null;
  }
  function elementos(ficheiro: string, campo: string): HTMLElement[] {
    if (!doc) return [];
    return [...doc.querySelectorAll<HTMLElement>('[data-ed]')].filter((e) => e.getAttribute('data-ed') === `${ficheiro}#${campo}`);
  }
  const eParagrafos = (el: Element) => el.getAttribute('data-ed-tipo') === 'paragrafos';

  /** Lê o texto de um campo a partir da página (parágrafos juntos com uma linha em branco). */
  function lerDaPagina(el: HTMLElement): string {
    const m = marcaDe(el)!;
    if (!eParagrafos(el)) return normalizar(el.textContent ?? '');
    return elementos(m.ficheiro, m.campo)
      .map((p) => normalizar(p.textContent ?? ''))
      .filter(Boolean)
      .join('\n\n');
  }

  /** Mostra um valor na página (sem mexer no elemento onde se está a escrever). */
  function mostrarNaPagina(ficheiro: string, campo: string, valor: string, exceto?: Element | null) {
    const els = elementos(ficheiro, campo);
    if (els.length === 0) return;
    if (!eParagrafos(els[0]!)) {
      for (const el of els) if (el !== exceto && el.textContent !== valor) el.textContent = valor;
      return;
    }
    if (exceto && els.includes(exceto as HTMLElement)) return;
    const partes = valor.split(/\n\s*\n/).filter(Boolean);
    if (partes.length === 0) partes.push('');
    // Ajusta o número de parágrafos: copia o primeiro (mesma classe e marca) ou retira os que sobram.
    while (els.length < partes.length) {
      const novo = els[els.length - 1]!.cloneNode(false) as HTMLElement;
      els[els.length - 1]!.after(novo);
      els.push(novo);
    }
    while (els.length > partes.length) els.pop()!.remove();
    els.forEach((el, i) => {
      if (el.textContent !== partes[i]) el.textContent = partes[i]!;
    });
  }

  function registar(ficheiro: string, campo: string, valor: string) {
    const c = campoNaLingua(campo);
    const k = chave(ficheiro, c);
    if (valor === valorGuardado(ficheiro, campo)) pendentes.delete(k);
    else pendentes.set(k, { ficheiro, campo: c, valor, pagina: pagina?.nome ?? '' });
    marcarAlterados();
    atualizarEstado();
  }

  function marcarAlterados() {
    if (!doc) return;
    for (const el of doc.querySelectorAll<HTMLElement>('[data-ed]')) {
      const m = marcaDe(el);
      el.classList.toggle('ed-alterado', Boolean(m && pendentes.has(chave(m.ficheiro, campoNaLingua(m.campo)))));
    }
  }

  function atualizarEstado() {
    const n = pendentes.size;
    const vazioPt = [...pendentes.values()].some((p) => !SUFIXO.test(p.campo) && !p.valor.trim());
    botaoGuardar.disabled = n === 0 || aGuardar || vazioPt;
    botaoAnular.disabled = n === 0 || aGuardar;
    if (aGuardar) estadoTexto.textContent = t('textos.aGuardar');
    else if (vazioPt) estadoTexto.textContent = t('textos.vazioPrincipal', { lingua: cfg.nomePrincipal });
    else estadoTexto.textContent = n === 0 ? t('textos.semAlteracoes') : n === 1 ? t('textos.alteracao1') : t('textos.alteracoes', { n });
    estadoTexto.classList.toggle('com-alteracoes', n > 0);
  }

  /* ---------- a página dentro da moldura ---------- */

  iframe.addEventListener('load', async () => {
    let novo: Document | null = null;
    try {
      novo = iframe.contentDocument;
    } catch {
      novo = null;
    }
    if (!novo || !iframe.contentWindow) {
      mostrarAviso(t('textos.naoAbriu'));
      return;
    }
    doc = novo;
    const endereco = lerEndereco(iframe.contentWindow.location.pathname);
    lingua = endereco.lingua;
    pagina = endereco.pagina;
    seletorPagina.value = pagina?.id ?? '';
    marcarBotoes();
    atualizarUrl();
    prepararPagina(doc);
    if (!pagina) {
      mostrarAviso(t('textos.semTextos'));
    } else if (!doc.querySelector('[data-ed]')) {
      mostrarAviso(t('textos.aindaNao'));
    } else {
      mostrarAviso('');
    }
    await carregarRascunho();
    if (scrollInicial) {
      iframe.contentWindow.scrollTo(0, scrollInicial);
      scrollInicial = 0;
    }
  });

  async function carregarRascunho() {
    if (!doc) return;
    const ficheiros = new Set<string>();
    for (const el of doc.querySelectorAll('[data-ed]')) {
      const m = marcaDe(el);
      if (m) ficheiros.add(m.ficheiro);
    }
    if (pagina) ficheiros.add(ficheiroDaPagina(pagina.id));
    const faltam = [...ficheiros].filter((f) => !rascunho.has(f));
    if (faltam.length > 0) {
      try {
        const q = new URLSearchParams();
        for (const f of faltam) q.append('f', f);
        const r = await fetch(`/painel/api/textos?${q}`, { headers: { Accept: 'application/json' } });
        const dados = (await r.json()) as { ficheiros?: Record<string, Dados>; rotulos?: Record<string, string>; erro?: string };
        if (!r.ok) throw new Error(dados.erro ?? 'Erro');
        for (const [f, d] of Object.entries(dados.ficheiros ?? {})) rascunho.set(f, d);
        // Nomes dos campos dos blocos em "Outros textos" (ex.: "Venda · Descrição da fotografia").
        Object.assign(cfg.rotulos, dados.rotulos ?? {});
      } catch (e) {
        mostrarAviso(t('textos.naoLeu', { erro: (e as Error).message }));
      }
    }
    aplicarValores();
  }

  /** Mostra na página o rascunho e as alterações por guardar (o site na moldura é o publicado). */
  function aplicarValores() {
    if (!doc) return;
    const vistos = new Set<string>();
    for (const el of doc.querySelectorAll<HTMLElement>('[data-ed]')) {
      const m = marcaDe(el);
      if (!m || vistos.has(chave(m.ficheiro, m.campo))) continue;
      vistos.add(chave(m.ficheiro, m.campo));
      if (!rascunho.has(m.ficheiro)) continue;
      const valor = valorAtual(m.ficheiro, m.campo);
      if (valor) mostrarNaPagina(m.ficheiro, m.campo, valor, doc.activeElement);
    }
    marcarAlterados();
    desenharOutros();
    atualizarEstado();
  }

  function prepararPagina(d: Document) {
    const estilo = d.createElement('style');
    estilo.textContent = `
      html.ed-a-editar [data-ed] { cursor: text; outline: 1px dashed rgb(201 168 106 / 45%); outline-offset: 3px; border-radius: 2px; transition: outline-color .12s, background-color .12s; }
      html.ed-a-editar [data-ed]:hover { outline: 1px dashed #c9a86a; background-color: rgb(201 168 106 / 10%); }
      html.ed-a-editar [data-ed]:focus { outline: 2px solid #c9a86a; background-color: rgb(201 168 106 / 14%); }
      html.ed-a-editar [data-ed].ed-alterado { outline: 2px solid #e0a72e; }
      html.ed-a-editar a { -webkit-user-drag: none; }
      html.ed-a-editar [data-ed]:empty::before { content: '${t('textos.escrevaAqui').replace(/'/g, '')}'; opacity: .5; }
      .ed-toast { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); z-index: 2147483647; background: #18182a; color: #fff; font: 600 14px/1.3 system-ui, sans-serif; padding: 10px 16px; border-radius: 10px; box-shadow: 0 6px 24px rgb(0 0 0 / 25%); }
    `;
    d.head.append(estilo);
    aplicarModo();

    // Na pré-visualização nada é enviado nem se sai do site.
    d.addEventListener('submit', (e) => {
      e.preventDefault();
      toast(t('textos.formularios'));
    }, true);

    d.addEventListener('click', (e) => {
      const ligacao = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!ligacao) return;
      if (modo === 'editar') {
        e.preventDefault();
        if (!(e.target as Element).closest('[data-ed]')) toast(t('textos.paraNavegar'));
        return;
      }
      const url = new URL(ligacao.href, d.baseURI);
      if (url.origin !== location.origin) return; // redes sociais, mapas: abrem noutro separador
      if (/^\/(painel|cdn-cgi)(\/|$)/.test(url.pathname)) e.preventDefault();
    }, true);

    d.addEventListener('input', (e) => {
      const el = (e.target as Element).closest?.('[data-ed]') as HTMLElement | null;
      if (!el) return;
      const m = marcaDe(el)!;
      const valor = lerDaPagina(el);
      if (!eParagrafos(el)) mostrarNaPagina(m.ficheiro, m.campo, valor, el); // repetições do mesmo texto
      registar(m.ficheiro, m.campo, valor);
    });

    d.addEventListener('keydown', (e) => {
      const el = (e.target as Element).closest?.('[data-ed]') as HTMLElement | null;
      if (!el || modo !== 'editar') return;
      if (e.key === 'Escape') {
        el.blur();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (eParagrafos(el)) partirParagrafo(d, el);
        else el.blur();
        return;
      }
      if (e.key === 'Backspace' && eParagrafos(el) && posicaoCursor(d, el) === 0) {
        const anterior = el.previousElementSibling as HTMLElement | null;
        if (anterior && anterior.getAttribute('data-ed') === el.getAttribute('data-ed')) {
          e.preventDefault();
          const n = (anterior.textContent ?? '').length;
          anterior.textContent = (anterior.textContent ?? '') + (el.textContent ?? '');
          el.remove();
          colocarCursor(d, anterior, n);
          anterior.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    });

    // Colar só texto simples (sem letras, cores ou ligações de outro sítio).
    d.addEventListener('paste', (e) => {
      const el = (e.target as Element).closest?.('[data-ed]');
      if (!el) return;
      e.preventDefault();
      const texto = (e.clipboardData?.getData('text/plain') ?? '').replace(/\s*\n\s*/g, ' ');
      d.execCommand('insertText', false, texto);
    });
    d.addEventListener('drop', (e) => {
      if ((e.target as Element).closest?.('[data-ed]')) e.preventDefault();
    });
  }

  function aplicarModo() {
    if (!doc) return;
    doc.documentElement.classList.toggle('ed-a-editar', modo === 'editar');
    for (const el of doc.querySelectorAll<HTMLElement>('[data-ed]')) {
      if (modo === 'editar') {
        el.setAttribute('contenteditable', suportaTextoSimples ? 'plaintext-only' : 'true');
        el.spellcheck = true;
        el.lang = lingua === 'pt' ? 'pt-PT' : lingua;
      } else {
        el.removeAttribute('contenteditable');
      }
    }
  }

  function posicaoCursor(d: Document, el: HTMLElement): number {
    const sel = d.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return -1;
    const r = sel.getRangeAt(0);
    const antes = d.createRange();
    antes.selectNodeContents(el);
    antes.setEnd(r.startContainer, r.startOffset);
    return antes.toString().length;
  }

  function colocarCursor(d: Document, el: HTMLElement, posicao: number) {
    el.focus();
    const texto = el.firstChild;
    const r = d.createRange();
    if (texto && texto.nodeType === Node.TEXT_NODE) r.setStart(texto, Math.min(posicao, texto.textContent?.length ?? 0));
    else r.setStart(el, 0);
    r.collapse(true);
    const sel = d.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(r);
  }

  function partirParagrafo(d: Document, el: HTMLElement) {
    const sel = d.getSelection();
    if (sel && !sel.isCollapsed) sel.deleteFromDocument();
    const pos = Math.max(0, posicaoCursor(d, el));
    const texto = el.textContent ?? '';
    el.textContent = texto.slice(0, pos).trimEnd();
    const novo = el.cloneNode(false) as HTMLElement;
    novo.textContent = texto.slice(pos).trimStart();
    el.after(novo);
    colocarCursor(d, novo, 0);
    novo.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /* ---------- outros textos (não se veem na página) ---------- */

  function rotulo(campo: string): string {
    const nomes = cfg.rotulos;
    if (nomes[campo]) return nomes[campo]!;
    if (campo.endsWith('_alt')) return t('textos.fotoAlt', { nome: campo.replace(/_alt$/, '').replace(/_/g, ' ') });
    return campo.replace(/_/g, ' ');
  }

  function desenharOutros() {
    if (!pagina || !doc) {
      botaoOutros.hidden = true;
      return;
    }
    const ficheiro = ficheiroDaPagina(pagina.id);
    const dados = rascunho.get(ficheiro);
    if (!dados) return;
    const visiveis = new Set<string>();
    for (const el of doc.querySelectorAll<HTMLElement>('[data-ed]')) {
      const m = marcaDe(el);
      if (m?.ficheiro === ficheiro && el.getClientRects().length > 0) visiveis.add(m.campo);
    }
    // Os campos começados por _ são dados do painel (nome no menu, endereço), não textos do site.
    const campos = Object.keys(dados).filter((c) => !c.startsWith('_') && !SUFIXO.test(c) && !visiveis.has(c));
    botaoOutros.hidden = campos.length === 0;
    botaoOutros.textContent = t('textos.outrosN', { n: campos.length });
    const ativo = document.activeElement as HTMLElement | null;
    const emEdicao = ativo?.closest('[data-ed-campos]') ? ativo.getAttribute('data-campo') : null;
    listaOutros.replaceChildren(
      ...campos.map((campo) => {
        const id = `outro-${campo}`;
        const caixa = document.createElement('div');
        caixa.className = 'campo';
        const label = document.createElement('label');
        label.htmlFor = id;
        label.textContent = rotulo(campo);
        const area = document.createElement('textarea');
        area.id = id;
        area.rows = campo === 'seo_descricao' ? 4 : 2;
        area.dataset.campo = campo;
        area.value = valorAtual(ficheiro, campo);
        if (lingua !== PRINCIPAL) area.placeholder = String(dados[campo] ?? '');
        area.classList.toggle('alterado', pendentes.has(chave(ficheiro, campoNaLingua(campo))));
        area.addEventListener('input', () => {
          registar(ficheiro, campo, normalizar(area.value));
          area.classList.toggle('alterado', pendentes.has(chave(ficheiro, campoNaLingua(campo))));
        });
        caixa.append(label, area);
        if (campo === 'seo_titulo' || campo === 'seo_descricao') {
          const ajuda = document.createElement('p');
          ajuda.className = 'ajuda';
          ajuda.textContent = campo === 'seo_titulo' ? t('textos.ajudaSeoTitulo') : t('textos.ajudaSeoDescricao');
          caixa.append(ajuda);
        }
        return caixa;
      }),
    );
    if (emEdicao) listaOutros.querySelector<HTMLTextAreaElement>(`[data-campo="${emEdicao}"]`)?.focus();
  }

  botaoOutros.addEventListener('click', () => {
    lado.hidden = !lado.hidden;
    botaoOutros.setAttribute('aria-expanded', String(!lado.hidden));
    requestAnimationFrame(ajustar);
  });
  raiz.querySelector('[data-ed-fechar-lado]')?.addEventListener('click', () => {
    lado.hidden = true;
    botaoOutros.setAttribute('aria-expanded', 'false');
    requestAnimationFrame(ajustar);
  });

  /* ---------- barra de ferramentas ---------- */

  function marcarBotoes() {
    for (const b of raiz.querySelectorAll<HTMLButtonElement>('[data-ed-lingua]')) b.setAttribute('aria-pressed', String(b.dataset.edLingua === lingua));
    for (const b of raiz.querySelectorAll<HTMLButtonElement>('[data-ed-ecra]')) b.setAttribute('aria-pressed', String(b.dataset.edEcra === ecra));
    for (const b of raiz.querySelectorAll<HTMLButtonElement>('[data-ed-modo]')) b.setAttribute('aria-pressed', String(b.dataset.edModo === modo));
  }

  seletorPagina.addEventListener('change', () => {
    pagina = paginas.find((p) => p.id === seletorPagina.value) ?? pagina;
    abrir();
  });
  for (const b of raiz.querySelectorAll<HTMLButtonElement>('[data-ed-lingua]')) {
    b.addEventListener('click', () => {
      lingua = b.dataset.edLingua as Lingua;
      marcarBotoes();
      abrir();
    });
  }
  for (const b of raiz.querySelectorAll<HTMLButtonElement>('[data-ed-ecra]')) {
    b.addEventListener('click', () => {
      ecra = b.dataset.edEcra ?? 'computador';
      marcarBotoes();
      ajustar();
      atualizarUrl();
    });
  }
  for (const b of raiz.querySelectorAll<HTMLButtonElement>('[data-ed-modo]')) {
    b.addEventListener('click', () => {
      modo = b.dataset.edModo === 'navegar' ? 'navegar' : 'editar';
      marcarBotoes();
      aplicarModo();
    });
  }

  botaoAnular.addEventListener('click', () => {
    if (!confirm(t('textos.anularConfirmar'))) return;
    pendentes.clear();
    (doc?.activeElement as HTMLElement | null)?.blur();
    aplicarValores();
  });

  botaoGuardar.addEventListener('click', async () => {
    if (pendentes.size === 0) return;
    aGuardar = true;
    atualizarEstado();
    const lista = [...pendentes.values()];
    const nomes = [...new Set(lista.map((p) => p.pagina).filter(Boolean))];
    const linguas = [...new Set(lista.map((p) => (p.campo.match(SUFIXO)?.[1] ?? PRINCIPAL).toUpperCase()))];
    try {
      const r = await fetch('/painel/api/textos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          alteracoes: lista.map(({ ficheiro, campo, valor }) => ({ ficheiro, campo, valor })),
          descricao: `${nomes.join(', ') || 'páginas'} (${linguas.join(', ')})`,
        }),
      });
      const resposta = (await r.json().catch(() => ({}))) as { erro?: string };
      if (!r.ok) throw new Error(resposta.erro ?? t('textos.naoGuardou'));
      pendentes.clear();
      // Recarrega o painel (atualiza "alterações por publicar") e volta ao mesmo sítio da página.
      const q = new URLSearchParams({ pagina: pagina?.id ?? '', lingua, ecra, aviso: 'textos' });
      const y = Math.round(iframe.contentWindow?.scrollY ?? 0);
      if (y) q.set('y', String(y));
      location.href = `${location.pathname}?${q}`;
    } catch (e) {
      aGuardar = false;
      atualizarEstado();
      alert((e as Error).message);
    }
  });

  addEventListener('beforeunload', (e) => {
    if (pendentes.size > 0 && !aGuardar) e.preventDefault();
  });

  /* ---------- avisos ---------- */

  function mostrarAviso(texto: string) {
    aviso.textContent = texto;
    aviso.hidden = !texto;
  }

  let temporizador: number | undefined;
  function toast(texto: string) {
    if (!doc) return;
    doc.querySelector('.ed-toast')?.remove();
    const t = doc.createElement('div');
    t.className = 'ed-toast';
    t.textContent = texto;
    doc.body.append(t);
    clearTimeout(temporizador);
    temporizador = window.setTimeout(() => t.remove(), 2600);
  }

  const dica = raiz.querySelector<HTMLElement>('[data-ed-dica]');
  try {
    if (dica && localStorage.getItem('painel-dica-textos') === 'vista') dica.hidden = true;
  } catch {
    /* sem armazenamento: a dica continua visível */
  }
  dica?.querySelector('button')?.addEventListener('click', () => {
    dica.hidden = true;
    requestAnimationFrame(ajustar);
    try {
      localStorage.setItem('painel-dica-textos', 'vista');
    } catch {
      /* ignora */
    }
  });

  marcarBotoes();
  atualizarEstado();
  ajustar();
  abrir();
}
