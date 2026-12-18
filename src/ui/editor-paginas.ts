/*
 * Editor de páginas feitas de blocos (painel → Páginas → uma página).
 * O estado da página vive aqui; cada alteração redesenha a pré-visualização (um formulário envia-a
 * para /painel/previsualizar/<id>, dentro do iframe) e "Guardar" envia tudo para
 * /painel/api/paginas. Fotografias novas: blob: na pré-visualização, base64 ao guardar.
 */

type Dados = Record<string, unknown>;
interface Campo {
  nome: string;
  tipo: 'texto' | 'textoLongo' | 'imagem' | 'ligacao' | 'escolha' | 'numero' | 'caixa';
  rotulo: string;
  ajuda: string;
  traduzivel: boolean;
  obrigatorio: boolean;
  paragrafos: boolean;
  opcoes: { valor: string; nome: string }[];
}
interface Definicao {
  tipo: string;
  nome: string;
  descricao: string;
  icone: string;
  numerado: boolean;
  fixo: boolean;
  exemplo: Dados;
  campos: Campo[];
}
interface Config {
  id: string;
  ficheiro: string;
  pagina: Dados;
  definicoes: Definicao[];
  icones: Record<string, string>;
  linguas: string[];
  principal: string;
  nomesLinguas: Record<string, string>;
  caminhos: string[];
  /** O site faz o menu a partir das páginas (config paginas.menu). */
  menu: boolean;
  textos: Record<string, string>;
}
interface FotoNova {
  novo: true;
  base64: string;
  url: string;
}

const LARGURAS: Record<string, number | null> = { computador: null, tablet: 820, telemovel: 390 };
const MAX_FOTO = 12 * 1024 * 1024;
const ID_BLOCO = /^[a-z0-9][a-z0-9-]{0,39}$/;

const raiz = document.querySelector<HTMLElement>('[data-pg]');
if (raiz) iniciar(raiz);

function iniciar(raiz: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(s: string) => raiz.querySelector<T>(s)!;
  const cfg = JSON.parse($('[data-pg-dados]').textContent ?? '{}') as Config;
  const tx = (k: string, vars: Record<string, string> = {}) => (cfg.textos[k] ?? k).replace(/\{(\w+)\}/g, (_, v: string) => vars[v] ?? '');
  const defDe = (tipo: unknown) => cfg.definicoes.find((d) => d.tipo === tipo);

  let iframe = $<HTMLIFrameElement>('[data-pg-iframe]'); // muda a cada atualização da pré-visualização
  const palco = $('[data-pg-palco]');
  const moldura = $('[data-pg-moldura]');
  const carregar = $('[data-pg-carregar]');
  const listaEl = $('[data-pg-blocos]');
  const camposPagina = $('[data-pg-campos-pagina]');
  const botaoGuardar = $<HTMLButtonElement>('[data-pg-guardar]');
  const estadoEl = $('[data-pg-estado]');
  const avisoEl = $('[data-pg-aviso]');
  const biblioteca = $<HTMLDialogElement>('[data-pg-biblioteca]');

  // Estado
  const copia = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
  const pagina: Dados = copia(cfg.pagina);
  let blocos: Dados[] = Array.isArray(pagina.blocos) ? (pagina.blocos as Dados[]) : [];
  delete pagina.blocos;
  const fotos = new Map<string, FotoNova>(); // chave "bloco#campo" ou "#seo_imagem" → fotografia nova
  let lingua = raiz.dataset.lingua ?? cfg.principal;
  let ecra = raiz.dataset.ecra ?? 'computador';
  let aberto: string | null = null;
  let sujo = false;
  let rolarDepois = false; // depois da próxima pré-visualização, mostrar o bloco aberto

  /* ---------- utilitários ---------- */

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, atributos: Record<string, string | boolean | undefined> = {}, ...filhos: (Node | string | null | false)[]) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(atributos)) {
      if (v === undefined || v === false) continue;
      if (k === 'html') e.innerHTML = String(v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const f of filhos) if (f !== null && f !== false) e.append(f);
    return e;
  }
  const icone = (nome: string) => el('span', { class: 'pg-icone', 'aria-hidden': 'true', html: cfg.icones[nome] ?? cfg.icones.blocos ?? '' });

  function resolver(relativo: string): string {
    if (relativo.startsWith('src/')) return relativo;
    const partes = cfg.ficheiro.split('/').slice(0, -1);
    for (const p of relativo.split('/')) {
      if (p === '..') partes.pop();
      else if (p !== '.' && p !== '') partes.push(p);
    }
    return partes.join('/');
  }
  const urlImagem = (valor: unknown, chaveFoto: string) => {
    const nova = fotos.get(chaveFoto);
    if (nova) return nova.url;
    return typeof valor === 'string' && valor ? `/painel/ficheiro?caminho=${encodeURIComponent(resolver(valor))}` : '';
  };

  const chaveLingua = (nome: string, traduzivel: boolean) => (traduzivel && lingua !== cfg.principal ? `${nome}_${lingua}` : nome);

  function marcarSujo() {
    sujo = true;
    botaoGuardar.disabled = false;
    estadoEl.textContent = tx('pag.alteracoes');
    estadoEl.classList.add('com-alteracoes');
  }

  function mostrarErro(texto: string) {
    avisoEl.textContent = texto;
    avisoEl.hidden = !texto;
  }

  /** A página como o servidor a espera; fotografias novas como blob: (pré-visualização) ou base64 (gravar). */
  function montar(paraGravar: boolean): Dados {
    const foto = (chave: string, valor: unknown) => {
      const nova = fotos.get(chave);
      if (!nova) return valor;
      return paraGravar ? { base64: nova.base64 } : nova.url;
    };
    return {
      ...pagina,
      seo_imagem: foto('#seo_imagem', pagina.seo_imagem),
      blocos: blocos.map((b) => {
        const saida: Dados = { ...b };
        for (const c of defDe(b.tipo)?.campos ?? []) if (c.tipo === 'imagem') saida[c.nome] = foto(`${String(b.id)}#${c.nome}`, b[c.nome]);
        return saida;
      }),
    };
  }

  /* ---------- pré-visualização ---------- */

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

  // A página vai por um formulário cujo destino é o iframe, e não por fetch + srcdoc: assim a
  // pré-visualização tem a sua própria política de segurança (ver nucleo/cabecalhos.ts).
  const envio = el(
    'form',
    { method: 'post', enctype: 'multipart/form-data', action: `/painel/previsualizar/${encodeURIComponent(cfg.id)}`, hidden: true },
    el('input', { type: 'hidden', name: 'lingua' }),
    el('input', { type: 'hidden', name: 'pagina' }),
  );
  raiz.append(envio);

  let pausa: number | undefined;
  let numero = 0;
  let aCaminho: HTMLIFrameElement | null = null;
  const agendarPrevia = () => {
    clearTimeout(pausa);
    pausa = window.setTimeout(atualizarPrevia, 450);
  };

  /**
   * Cada atualização abre num iframe novo, escondido, que toma o lugar do anterior quando está pronto.
   * Enviar sempre para o mesmo juntava uma entrada ao histórico, e o botão Recuar não saía do editor.
   */
  function atualizarPrevia() {
    carregar.hidden = false;
    aCaminho?.remove();
    const novo = iframe.cloneNode() as HTMLIFrameElement;
    novo.name = `pg-previa-${++numero}`;
    Object.assign(novo.style, { position: 'absolute', inset: '0', visibility: 'hidden' });
    aCaminho = novo;
    iframe.after(novo);
    novo.addEventListener('load', () => {
      const doc = novo.contentDocument;
      if (novo !== aCaminho || doc?.URL === 'about:blank') return;
      aCaminho = null;
      carregar.hidden = true;
      // Os erros chegam como texto simples, como página de erro do painel ou de fora (o login do Access).
      if (!doc || doc.contentType !== 'text/html' || doc.documentElement.hasAttribute('data-painel-erro')) {
        novo.remove();
        mostrarErro(tx('pag.erroPrevia'));
        return;
      }
      const y = iframe.contentWindow?.scrollY ?? 0;
      iframe.remove();
      iframe = novo;
      Object.assign(novo.style, { position: '', inset: '', visibility: '' });
      ajustar();
      novo.contentWindow?.scrollTo(0, y);
      prepararIframe();
    });
    envio.target = novo.name;
    for (const [nome, valor] of Object.entries({ lingua, pagina: JSON.stringify(montar(false)) })) {
      envio.querySelector<HTMLInputElement>(`[name="${nome}"]`)!.value = valor;
    }
    envio.submit();
  }

  function prepararIframe() {
    const doc = iframe.contentDocument;
    if (!doc) return;
    doc.head.append(
      Object.assign(doc.createElement('style'), {
        textContent:
          '[data-painel-bloco]>*{cursor:pointer}[data-painel-bloco]:hover>*{outline:2px dashed rgb(193 142 92 / 70%);outline-offset:-2px}' +
          '[data-painel-bloco].pg-sel>*{outline:3px solid #c18e5c;outline-offset:-3px}',
      }),
    );
    // Ligações e formulários não funcionam na pré-visualização; um clique escolhe o bloco.
    doc.addEventListener('submit', (e) => e.preventDefault(), true);
    doc.addEventListener(
      'click',
      (e) => {
        const alvo = e.target as Element;
        if (alvo.closest('a, button[type="submit"]')) e.preventDefault();
        const bloco = alvo.closest<HTMLElement>('[data-painel-bloco]');
        if (bloco?.dataset.painelBloco) abrir(bloco.dataset.painelBloco, false);
      },
      true,
    );
    marcarNaPrevia(rolarDepois);
    rolarDepois = false;
  }

  function marcarNaPrevia(rolar: boolean) {
    const doc = iframe.contentDocument;
    if (!doc) return;
    for (const e of doc.querySelectorAll('.pg-sel')) e.classList.remove('pg-sel');
    if (!aberto) return;
    const alvo = doc.querySelector(`[data-painel-bloco="${CSS.escape(aberto)}"]`);
    alvo?.classList.add('pg-sel');
    if (rolar) alvo?.firstElementChild?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ---------- campos ---------- */

  function campoTexto(o: { id: string; rotulo: string; ajuda?: string; valor: string; base?: string; longo?: boolean; obrigatorio?: boolean; desligado?: boolean; lista?: string; aoMudar: (v: string) => void }) {
    const entrada = o.longo
      ? el('textarea', { id: o.id, rows: '4', disabled: o.desligado })
      : el('input', { id: o.id, type: 'text', disabled: o.desligado, list: o.lista });
    entrada.value = o.valor;
    if (o.base) entrada.placeholder = o.base;
    entrada.addEventListener('input', () => {
      o.aoMudar(entrada.value);
      marcarSujo();
      agendarPrevia();
    });
    return el('div', { class: 'pg-campo' }, el('label', { for: o.id }, o.rotulo, o.obrigatorio ? ' *' : ''), entrada, o.ajuda ? el('p', { class: 'ajuda' }, o.ajuda) : null);
  }

  function campoFoto(o: { id: string; rotulo: string; ajuda?: string; chave: string; valor: unknown; aoMudar: (v: unknown) => void }) {
    const url = urlImagem(o.valor, o.chave);
    const ficheiro = el('input', { id: o.id, type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true });
    const remover = el('button', { type: 'button', class: 'btn btn-texto btn-pequeno' }, tx('pag.fotoRemover'));
    const caixa = el(
      'div',
      { class: 'pg-campo pg-foto' },
      el('span', { class: 'rotulo' }, o.rotulo),
      el('div', { class: 'pg-foto-linha' }, url ? el('img', { src: url, alt: '' }) : el('span', { class: 'pg-foto-vazia' }, icone('imagem')), el('div', {}, el('label', { class: 'btn btn-pequeno', for: o.id }, url ? tx('pag.fotoMudar') : tx('pag.foto')), ficheiro, url ? remover : null)),
      o.ajuda ? el('p', { class: 'ajuda' }, o.ajuda) : null,
    );
    ficheiro.addEventListener('change', () => {
      const f = ficheiro.files?.[0];
      if (!f) return;
      if (f.size > MAX_FOTO) {
        mostrarErro(tx('pag.fotoGrande'));
        return;
      }
      const leitor = new FileReader();
      leitor.onload = () => {
        const base64 = String(leitor.result).replace(/^data:[^,]*,/, '');
        const antiga = fotos.get(o.chave);
        if (antiga) URL.revokeObjectURL(antiga.url);
        fotos.set(o.chave, { novo: true, base64, url: URL.createObjectURL(f) });
        mostrarErro('');
        marcarSujo();
        desenhar();
        agendarPrevia();
      };
      leitor.readAsDataURL(f);
    });
    remover.addEventListener('click', () => {
      fotos.delete(o.chave);
      o.aoMudar('');
      marcarSujo();
      desenhar();
      agendarPrevia();
    });
    return caixa;
  }

  function camposBloco(b: Dados, def: Definicao): HTMLElement {
    const caixa = el('div', { class: 'pg-bloco-campos ed-campos' });
    const id = String(b.id);
    for (const c of def.campos) {
      const domId = `pg-${id}-${c.nome}`;
      const ajudaLingua = c.traduzivel && lingua !== cfg.principal ? tx('pag.emLingua', { lingua: cfg.nomesLinguas[lingua] ?? lingua, principal: cfg.nomesLinguas[cfg.principal] ?? cfg.principal }) : '';
      const ajuda = [c.ajuda, c.paragrafos ? tx('col.textoAjuda') : '', ajudaLingua].filter(Boolean).join(' ');
      const rotulo = c.traduzivel && lingua !== cfg.principal ? `${c.rotulo} (${lingua.toUpperCase()})` : c.rotulo;
      if (c.tipo === 'texto' || c.tipo === 'textoLongo' || c.tipo === 'ligacao') {
        const k = chaveLingua(c.nome, c.traduzivel);
        caixa.append(
          campoTexto({
            id: domId,
            rotulo,
            ajuda,
            valor: String(b[k] ?? ''),
            base: k === c.nome ? '' : String(b[c.nome] ?? ''),
            longo: c.tipo === 'textoLongo',
            obrigatorio: c.obrigatorio && k === c.nome,
            lista: c.tipo === 'ligacao' ? 'pg-caminhos' : undefined,
            aoMudar: (v) => {
              if (v) b[k] = v;
              else delete b[k];
              if (c.nome === 'titulo' || c.nome === 'botao') atualizarResumo(id);
            },
          }),
        );
      } else if (c.tipo === 'imagem') {
        caixa.append(campoFoto({ id: domId, rotulo: c.rotulo, ajuda: c.ajuda, chave: `${id}#${c.nome}`, valor: b[c.nome], aoMudar: (v) => (v ? (b[c.nome] = v) : delete b[c.nome]) }));
      } else if (c.tipo === 'escolha') {
        const s = el('select', { id: domId }, el('option', { value: '' }, tx('col.escolher')), ...c.opcoes.map((o) => el('option', { value: o.valor, selected: b[c.nome] === o.valor }, o.nome)));
        s.addEventListener('change', () => {
          if (s.value) b[c.nome] = s.value;
          else delete b[c.nome];
          marcarSujo();
          agendarPrevia();
        });
        caixa.append(el('div', { class: 'pg-campo' }, el('label', { for: domId }, c.rotulo), s, c.ajuda ? el('p', { class: 'ajuda' }, c.ajuda) : null));
      } else if (c.tipo === 'numero') {
        const n = el('input', { id: domId, type: 'number', value: b[c.nome] === undefined ? '' : String(b[c.nome]) });
        n.addEventListener('input', () => {
          if (n.value === '' || !Number.isFinite(n.valueAsNumber)) delete b[c.nome];
          else b[c.nome] = n.valueAsNumber;
          marcarSujo();
          agendarPrevia();
        });
        caixa.append(el('div', { class: 'pg-campo' }, el('label', { for: domId }, c.rotulo), n, c.ajuda ? el('p', { class: 'ajuda' }, c.ajuda) : null));
      } else if (c.tipo === 'caixa') {
        const x = el('input', { id: domId, type: 'checkbox', checked: b[c.nome] === true });
        x.addEventListener('change', () => {
          if (x.checked) b[c.nome] = true;
          else delete b[c.nome];
          marcarSujo();
          agendarPrevia();
        });
        caixa.append(el('div', { class: 'pg-campo pg-caixa' }, el('label', { for: domId }, x, ' ', c.rotulo), c.ajuda ? el('p', { class: 'ajuda' }, c.ajuda) : null));
      }
    }
    return caixa;
  }

  /* ---------- lista de blocos ---------- */

  const resumo = (b: Dados) => {
    for (const k of ['titulo', 'botao', 'olho']) {
      const v = (lingua !== cfg.principal && b[`${k}_${lingua}`]) || b[k];
      if (typeof v === 'string' && v) return v.length > 60 ? v.slice(0, 58) + '…' : v;
    }
    return '';
  };
  function atualizarResumo(id: string) {
    const b = blocos.find((x) => x.id === id);
    const alvo = listaEl.querySelector(`[data-id="${CSS.escape(id)}"] .pg-bloco-resumo`);
    if (b && alvo) alvo.textContent = resumo(b);
  }

  function idNovo(tipo: string): string {
    const raizId = tipo.slice(0, 36);
    for (let n = 1; ; n++) {
      const id = n === 1 ? raizId : `${raizId}-${n}`;
      if (!blocos.some((b) => b.id === id) && ID_BLOCO.test(id)) return id;
    }
  }

  function botao(nomeIcone: string, rotulo: string, acao: () => void, desligado = false) {
    const b = el('button', { type: 'button', class: 'pg-acao', title: rotulo, 'aria-label': rotulo, disabled: desligado }, icone(nomeIcone));
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      acao();
    });
    return b;
  }

  function mexer(i: number, para: number) {
    if (para < 0 || para >= blocos.length) return;
    const [b] = blocos.splice(i, 1);
    blocos.splice(para, 0, b!);
    alterado();
  }
  function alterado() {
    marcarSujo();
    desenhar();
    agendarPrevia();
  }

  function desenharBlocos() {
    listaEl.replaceChildren(
      ...blocos.map((b, i) => {
        const def = defDe(b.tipo);
        const id = String(b.id);
        const nome = def?.nome ?? String(b.tipo);
        const estaAberto = aberto === id && !!def;
        const fixo = !!def?.fixo;
        const cabeca = el(
          'div',
          { class: 'pg-bloco-cab' },
          fixo ? el('span', { class: 'pg-pega', title: tx('pag.fixo') }, icone('cadeado')) : el('span', { class: 'pg-pega', title: tx('pag.arrastar') }, icone('arrastar')),
          el(
            'button',
            { type: 'button', class: 'pg-bloco-nome', 'aria-expanded': estaAberto ? 'true' : 'false' },
            icone(def?.icone ?? 'blocos'),
            el('span', {}, el('strong', {}, nome, b.oculto ? el('em', {}, ` · ${tx('pag.oculto')}`) : null), el('small', { class: 'pg-bloco-resumo' }, resumo(b))),
          ),
          fixo
            ? null
            : el(
                'span',
                { class: 'pg-bloco-acoes' },
                botao('cima', tx('pag.subir'), () => mexer(i, i - 1), i === 0),
                botao('baixo', tx('pag.descer'), () => mexer(i, i + 1), i === blocos.length - 1),
                botao(b.oculto ? 'oculto' : 'olho', b.oculto ? tx('pag.mostrar') : tx('pag.ocultar'), () => {
                  if (b.oculto) delete b.oculto;
                  else b.oculto = true;
                  alterado();
                }),
                botao('copiar', tx('pag.duplicarBloco'), () => {
                  const novo = { ...copia(b), id: idNovo(String(b.tipo)) };
                  for (const c of def?.campos ?? []) {
                    const f = fotos.get(`${id}#${c.nome}`);
                    if (c.tipo === 'imagem' && f) fotos.set(`${String(novo.id)}#${c.nome}`, f);
                  }
                  blocos.splice(i + 1, 0, novo);
                  aberto = String(novo.id);
                  rolarDepois = true;
                  alterado();
                }),
                botao('apagar', tx('pag.apagarBloco'), () => {
                  if (!confirm(tx('pag.apagarBlocoConfirmar', { nome }))) return;
                  blocos.splice(i, 1);
                  if (aberto === id) aberto = null;
                  alterado();
                }),
              ),
        );
        cabeca.querySelector('.pg-bloco-nome')!.addEventListener('click', () => abrir(aberto === id ? null : id, true));
        const li = el('li', { class: `pg-bloco${estaAberto ? ' aberto' : ''}${b.oculto ? ' oculto' : ''}${fixo ? ' fixo' : ''}`, 'data-id': id, draggable: fixo ? undefined : 'true' }, cabeca);
        if (estaAberto && def) li.append(camposBloco(b, def));
        return li;
      }),
    );
  }

  function abrir(id: string | null, rolarPrevia: boolean) {
    aberto = id;
    mostrarSeparador('blocos');
    desenharBlocos();
    if (id) listaEl.querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    marcarNaPrevia(rolarPrevia);
  }

  // Arrastar para mudar a ordem (os fixos não se arrastam, mas os outros podem passar por eles).
  let arrastado: HTMLElement | null = null;
  listaEl.addEventListener('dragstart', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('.pg-bloco');
    if (!li || li.classList.contains('fixo') || (e.target as HTMLElement).closest('input, textarea, select')) return;
    arrastado = li;
    li.classList.add('a-arrastar');
    e.dataTransfer?.setData('text/plain', li.dataset.id ?? '');
  });
  listaEl.addEventListener('dragover', (e) => {
    if (!arrastado) return;
    e.preventDefault();
    const alvo = (e.target as HTMLElement).closest<HTMLElement>('.pg-bloco');
    if (!alvo || alvo === arrastado) return;
    const r = alvo.getBoundingClientRect();
    if (e.clientY > r.top + r.height / 2) alvo.after(arrastado);
    else alvo.before(arrastado);
  });
  listaEl.addEventListener('drop', (e) => e.preventDefault());
  listaEl.addEventListener('dragend', () => {
    if (!arrastado) return;
    arrastado.classList.remove('a-arrastar');
    arrastado = null;
    const ordem = [...listaEl.querySelectorAll<HTMLElement>('.pg-bloco')].map((li) => li.dataset.id);
    const novos = ordem.map((id) => blocos.find((b) => b.id === id)!).filter(Boolean);
    if (novos.map((b) => b.id).join() !== blocos.map((b) => b.id).join()) {
      blocos = novos;
      alterado();
    }
  });

  /* ---------- biblioteca ---------- */

  $('[data-pg-cartoes]').replaceChildren(
    ...cfg.definicoes
      .filter((d) => !d.fixo)
      .map((d) => {
        const cartao = el('button', { type: 'button', class: 'pg-cartao' }, icone(d.icone), el('strong', {}, d.nome), d.descricao ? el('small', {}, d.descricao) : null);
        cartao.addEventListener('click', () => {
          const novo: Dados = { tipo: d.tipo, id: idNovo(d.tipo), ...copia(d.exemplo) };
          const i = aberto ? blocos.findIndex((b) => b.id === aberto) : -1;
          blocos.splice(i >= 0 ? i + 1 : blocos.length, 0, novo);
          aberto = String(novo.id);
          rolarDepois = true;
          biblioteca.close();
          alterado();
          listaEl.querySelector(`[data-id="${CSS.escape(aberto)}"]`)?.scrollIntoView({ block: 'nearest' });
        });
        return cartao;
      }),
  );
  $('[data-pg-acrescentar]').addEventListener('click', () => biblioteca.showModal());
  $('[data-pg-fechar]').addEventListener('click', () => biblioteca.close());
  biblioteca.addEventListener('click', (e) => {
    if (e.target === biblioteca) biblioteca.close();
  });

  /* ---------- separador Página ---------- */

  const fixa = cfg.pagina._fixa === true || cfg.pagina._caminho === '/';
  /** "Mostrar no menu" e, quando está ligado, o nome no menu. */
  function camposMenu(chave: string, sufixo: string, ajudaLingua: string) {
    const x = el('input', { id: 'pg-menu', type: 'checkbox', checked: pagina._menu === true });
    x.addEventListener('change', () => {
      if (x.checked) pagina._menu = true;
      else delete pagina._menu;
      marcarSujo();
      desenharPagina();
      document.getElementById('pg-menu')?.focus();
    });
    const caixa = el('div', { class: 'pg-campo pg-caixa' }, el('label', { for: 'pg-menu' }, x, ' ', tx('pag.menu')), el('p', { class: 'ajuda' }, tx('pag.menuAjuda')));
    if (pagina._menu !== true) return [caixa];
    const base = String((chave === '_menu_nome' ? '' : pagina._menu_nome) || pagina._nome || '');
    const nome = campoTexto({ id: 'pg-menu-nome', rotulo: tx('pag.menuNome') + sufixo, ajuda: ajudaLingua || tx('pag.menuNomeAjuda'), valor: String(pagina[chave] ?? ''), base, aoMudar: (v) => (v ? (pagina[chave] = v) : delete pagina[chave]) });
    nome.querySelector('input')!.maxLength = 40;
    return [caixa, nome];
  }

  function desenharPagina() {
    const traduzido = lingua !== cfg.principal;
    const k = (nome: string) => (traduzido ? `${nome}_${lingua}` : nome);
    const sufixo = traduzido ? ` (${lingua.toUpperCase()})` : '';
    const ajudaLingua = traduzido ? tx('pag.emLingua', { lingua: cfg.nomesLinguas[lingua] ?? lingua, principal: cfg.nomesLinguas[cfg.principal] ?? cfg.principal }) : '';
    camposPagina.replaceChildren(
      campoTexto({
        id: 'pg-nome',
        rotulo: tx('pag.nome'),
        valor: String(pagina._nome ?? ''),
        obrigatorio: true,
        aoMudar: (v) => {
          pagina._nome = v;
          $('[data-pg-titulo]').textContent = v;
        },
      }),
      campoTexto({ id: 'pg-caminho', rotulo: tx('pag.caminho'), ajuda: fixa ? tx('pag.caminhoFixo') : tx('pag.caminhoAjuda'), valor: String(pagina._caminho ?? ''), desligado: fixa, aoMudar: (v) => (pagina._caminho = v) }),
      ...(cfg.menu ? camposMenu(k('_menu_nome'), sufixo, ajudaLingua) : []),
      campoTexto({
        id: 'pg-seo-titulo',
        rotulo: tx('pag.seoTitulo') + sufixo,
        ajuda: ajudaLingua,
        valor: String(pagina[k('seo_titulo')] ?? ''),
        base: traduzido ? String(pagina.seo_titulo ?? '') : '',
        obrigatorio: !traduzido,
        aoMudar: (v) => (v ? (pagina[k('seo_titulo')] = v) : delete pagina[k('seo_titulo')]),
      }),
      campoTexto({
        id: 'pg-seo-descricao',
        rotulo: tx('pag.seoDescricao') + sufixo,
        ajuda: ajudaLingua,
        valor: String(pagina[k('seo_descricao')] ?? ''),
        base: traduzido ? String(pagina.seo_descricao ?? '') : '',
        longo: true,
        aoMudar: (v) => (v ? (pagina[k('seo_descricao')] = v) : delete pagina[k('seo_descricao')]),
      }),
      campoFoto({ id: 'pg-seo-imagem', rotulo: tx('pag.seoImagem'), chave: '#seo_imagem', valor: pagina.seo_imagem, aoMudar: (v) => (v ? (pagina.seo_imagem = v) : delete pagina.seo_imagem) }),
    );
  }

  function mostrarSeparador(qual: string) {
    for (const b of raiz.querySelectorAll<HTMLElement>('[data-pg-separador]')) b.setAttribute('aria-selected', b.dataset.pgSeparador === qual ? 'true' : 'false');
    for (const p of raiz.querySelectorAll<HTMLElement>('[data-pg-painel]')) p.hidden = p.dataset.pgPainel !== qual;
  }
  for (const b of raiz.querySelectorAll<HTMLElement>('[data-pg-separador]')) b.addEventListener('click', () => mostrarSeparador(b.dataset.pgSeparador ?? 'blocos'));

  function desenhar() {
    desenharBlocos();
    desenharPagina();
  }

  /* ---------- barra: língua, ecrã, guardar ---------- */

  function atualizarUrl() {
    const u = new URL(location.href);
    u.searchParams.set('lingua', lingua);
    u.searchParams.set('ecra', ecra);
    u.searchParams.delete('aviso');
    history.replaceState(null, '', u);
    $<HTMLAnchorElement>('[data-pg-rascunho]').href = `/painel/previsualizar/${encodeURIComponent(cfg.id)}?lingua=${lingua}`;
  }
  for (const b of raiz.querySelectorAll<HTMLElement>('[data-pg-lingua]')) {
    b.addEventListener('click', () => {
      lingua = b.dataset.pgLingua ?? cfg.principal;
      for (const x of raiz.querySelectorAll<HTMLElement>('[data-pg-lingua]')) x.setAttribute('aria-pressed', x === b ? 'true' : 'false');
      atualizarUrl();
      desenhar();
      atualizarPrevia();
    });
  }
  for (const b of raiz.querySelectorAll<HTMLElement>('[data-pg-ecra]')) {
    b.addEventListener('click', () => {
      ecra = b.dataset.pgEcra ?? 'computador';
      for (const x of raiz.querySelectorAll<HTMLElement>('[data-pg-ecra]')) x.setAttribute('aria-pressed', x === b ? 'true' : 'false');
      atualizarUrl();
      ajustar();
    });
  }

  botaoGuardar.addEventListener('click', async () => {
    botaoGuardar.disabled = true;
    estadoEl.textContent = tx('pag.guardando');
    mostrarErro('');
    try {
      const r = await fetch('/painel/api/paginas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: cfg.id, pagina: montar(true) }),
      });
      const resposta = (await r.json().catch(() => ({}))) as { ok?: boolean; erro?: string };
      if (!r.ok || !resposta.ok) throw new Error(resposta.erro || tx('pag.erro.guardar'));
      sujo = false;
      const u = new URL(location.href);
      u.searchParams.set('aviso', 'guardado');
      location.href = u.toString();
    } catch (e) {
      mostrarErro(e instanceof Error ? e.message : tx('pag.erro.guardar'));
      estadoEl.textContent = tx('pag.alteracoes');
      botaoGuardar.disabled = false;
    }
  });

  addEventListener('beforeunload', (e) => {
    if (sujo) e.preventDefault();
  });

  // Endereços das outras páginas, para os campos de ligação.
  raiz.append(el('datalist', { id: 'pg-caminhos' }, ...cfg.caminhos.map((c) => el('option', { value: c }))));

  estadoEl.textContent = tx('pag.semAlteracoes');
  desenhar();
  ajustar();
  atualizarPrevia();
}
