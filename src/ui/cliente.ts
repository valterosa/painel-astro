/*
 * Comportamento do painel no browser: confirmações, procura, separadores, aviso de alterações
 * por guardar e gestão das fotografias (reduzir, carregar, ordenar, apagar).
 *
 * Galeria de fotografias (ui/Galeria.astro): <div data-fotos data-api data-colecao data-entrada="<id>">. O pedido
 * leva { acao, colecao, <data-campo-entrada ou "imovel">: id, ... }. Um site com secção própria pode ter a sua API.
 */
import { linguaDoDocumento, tradutor } from '../i18n';

const t = tradutor(linguaDoDocumento());

const $ = <T extends Element>(sel: string, raiz: ParentNode = document) => raiz.querySelector<T>(sel);
const $$ = <T extends Element>(sel: string, raiz: ParentNode = document) => [...raiz.querySelectorAll<T>(sel)];

let porGuardar = false;
window.addEventListener('beforeunload', (e) => {
  if (porGuardar) e.preventDefault();
});

/* ---------- confirmações ---------- */
for (const form of $$<HTMLFormElement>('form[data-confirmar]')) {
  form.addEventListener('submit', (e) => {
    // Publica-se o que está guardado: com campos por guardar, a pessoa perdia-os sem dar por isso.
    if (porGuardar && form.hasAttribute('data-publicar')) {
      e.preventDefault();
      alert(t('topo.guardarPrimeiro'));
      return;
    }
    if (!confirm(form.dataset.confirmar ?? t('form.confirmar'))) e.preventDefault();
    else porGuardar = false;
  });
}

/* ---------- procura na lista ---------- */
for (const campo of $$<HTMLInputElement>('input[data-procura]')) {
  campo.addEventListener('input', () => {
    const termo = campo.value.trim().toLowerCase();
    for (const linha of $$<HTMLElement>(campo.dataset.procura ?? '')) {
      linha.hidden = termo !== '' && !(linha.dataset.texto ?? '').includes(termo);
    }
  });
}

/* ---------- procura e filtros de uma listagem (ficam no endereço, para o botão Voltar os manter) ---------- */
const simples = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
for (const barra of $$<HTMLFormElement>('form[data-filtrar]')) {
  const linhas = $$<HTMLElement>(barra.dataset.filtrar ?? '').map((el) => ({ el, texto: simples(el.dataset.texto ?? ''), valores: JSON.parse(el.dataset.filtros ?? '{}') as Record<string, string[]> }));
  const campos = $$<HTMLInputElement | HTMLSelectElement>('[name]', barra);
  const conta = $<HTMLElement>('[data-conta]');
  const vazio = $<HTMLElement>('[data-sem-resultados]');
  const filtrar = () => {
    const ativos = campos.filter((c) => c.value.trim() !== '');
    const termos = simples(campos.find((c) => c.name === 'q')?.value ?? '').split(/\s+/).filter(Boolean);
    let n = 0;
    for (const { el, texto, valores } of linhas) {
      const passa = termos.every((x) => texto.includes(x)) && ativos.every((c) => c.name === 'q' || (valores[c.name] ?? []).includes(c.value));
      el.hidden = !passa;
      if (passa) n++;
    }
    if (vazio) vazio.hidden = n > 0;
    if (conta) {
      conta.hidden = ativos.length === 0;
      const texto = $('span', conta);
      if (texto) texto.textContent = t('lst.mostra', { n, total: linhas.length });
    }
    const url = new URL(location.href);
    for (const c of campos) {
      if (c.value.trim()) url.searchParams.set(`f.${c.name}`, c.value.trim());
      else url.searchParams.delete(`f.${c.name}`);
    }
    history.replaceState(null, '', url);
  };
  const guardados = new URL(location.href).searchParams;
  for (const c of campos) {
    const v = guardados.get(`f.${c.name}`);
    // Um valor que já não existe deixava o <select> em branco.
    if (v && (c instanceof HTMLInputElement || [...c.options].some((o) => o.value === v))) c.value = v;
  }
  barra.addEventListener('input', filtrar);
  barra.addEventListener('submit', (e) => e.preventDefault());
  $('[data-limpar]')?.addEventListener('click', () => {
    for (const c of campos) c.value = '';
    filtrar();
    campos[0]?.focus();
  });
  if (campos.some((c) => c.value)) filtrar();
}

/* ---------- separadores ---------- */
const separadores = $$<HTMLButtonElement>('[role="tab"]');
function mostrar(sep: HTMLButtonElement) {
  for (const s of separadores) {
    const ativo = s === sep;
    s.setAttribute('aria-selected', String(ativo));
    const painel = document.getElementById(s.getAttribute('aria-controls') ?? '');
    if (painel) painel.hidden = !ativo;
  }
  // O botão Guardar não se aplica às fotografias (essas gravam-se logo).
  const rodape = $<HTMLElement>('[data-rodape]');
  if (rodape) rodape.hidden = sep.id === 'sep-fotos';
  history.replaceState(null, '', `#${sep.id.replace('sep-', '')}`);
}
for (const s of separadores) s.addEventListener('click', () => mostrar(s));
const inicial = separadores.find((s) => s.id === `sep-${location.hash.slice(1)}`);
if (inicial) mostrar(inicial);
// Com erros no formulário, abre o separador onde está o primeiro.
const primeiroErro = $('.com-erro');
const painelErro = primeiroErro?.closest('[role="tabpanel"]');
if (painelErro) {
  const sep = separadores.find((s) => s.getAttribute('aria-controls') === painelErro.id);
  if (sep) mostrar(sep);
}

/* ---------- formulário: alterações por guardar ---------- */
const form = $<HTMLFormElement>('form[data-avisar-saida]');
if (form) {
  const estado = $<HTMLElement>('[data-estado-form]');
  form.addEventListener('input', () => {
    porGuardar = true;
    if (estado) estado.textContent = t('form.porGuardar');
  });
  form.addEventListener('submit', () => {
    porGuardar = false;
    const botao = form.id ? $<HTMLButtonElement>(`button[type="submit"][form="${form.id}"]`) : $<HTMLButtonElement>('button[type="submit"]', form);
    if (botao) {
      botao.disabled = true;
      botao.textContent = t('form.aGuardar');
    }
  });
}

/* Reduz a fotografia no browser (lado maior até `maximo` px, JPEG): envio rápido e repositório leve. */
async function reduzir(ficheiro: File, maximo = 2000): Promise<string> {
  const imagem = await createImageBitmap(ficheiro, { imageOrientation: 'from-image' });
  const escala = Math.min(1, maximo / Math.max(imagem.width, imagem.height));
  const tela = document.createElement('canvas');
  tela.width = Math.round(imagem.width * escala);
  tela.height = Math.round(imagem.height * escala);
  const ctx = tela.getContext('2d');
  if (!ctx) throw new Error('O browser não conseguiu processar a imagem');
  ctx.drawImage(imagem, 0, 0, tela.width, tela.height);
  imagem.close();
  const blob = await new Promise<Blob | null>((ok) => tela.toBlob(ok, 'image/jpeg', 0.85));
  if (!blob) throw new Error('O browser não conseguiu processar a imagem');
  const url = await new Promise<string>((ok, falha) => {
    const leitor = new FileReader();
    leitor.onload = () => ok(String(leitor.result));
    leitor.onerror = () => falha(new Error('Leitura falhou'));
    leitor.readAsDataURL(blob);
  });
  return url.slice(url.indexOf(',') + 1);
}

/* ---------- fotografia única (consultor) ---------- */
for (const caixa of $$<HTMLElement>('[data-foto-unica]')) {
  const escolher = $<HTMLInputElement>('[data-escolher-foto]', caixa);
  const destino = $<HTMLInputElement>('[data-foto-base64]', caixa);
  const previsao = $<HTMLImageElement>('img[data-previsao]', caixa);
  const vazia = $<HTMLElement>('[data-previsao-vazia]', caixa);
  escolher?.addEventListener('change', async () => {
    const ficheiro = escolher.files?.[0];
    if (!ficheiro || !destino || !previsao) return;
    try {
      const base64 = await reduzir(ficheiro, 1200);
      destino.value = base64;
      previsao.src = `data:image/jpeg;base64,${base64}`;
      previsao.hidden = false;
      if (vazia) vazia.hidden = true;
      porGuardar = true;
      const estado = $<HTMLElement>('[data-estado-form]');
      if (estado) estado.textContent = t('form.fotoPorGuardar');
    } catch {
      alert(t('form.imagemInvalida'));
    }
    escolher.value = '';
  });
}

/* ---------- fotografias ---------- */
const galeria = $<HTMLElement>('[data-fotos]');
if (galeria) iniciarFotos(galeria);

function iniciarFotos(galeria: HTMLElement) {
  const api = galeria.dataset.api ?? '/painel/api/fotos';
  const campoEntrada = galeria.dataset.campoEntrada ?? 'imovel';
  const entrada = galeria.dataset.entrada ?? galeria.dataset.imovel ?? '';
  const lista = $<HTMLElement>('[data-lista]', galeria);
  const zona = $<HTMLElement>('[data-zona]', galeria);
  const escolher = $<HTMLInputElement>('[data-escolher]', galeria);
  const progresso = $<HTMLElement>('[data-progresso]', galeria);
  const barra = $<HTMLElement>('[data-barra]', galeria);
  if (!lista || !zona || !escolher || !progresso || !barra) return;

  const dizer = (texto: string) => (progresso.textContent = texto);
  const fotosPorGuardar = (sim: boolean) => {
    barra.hidden = !sim;
    porGuardar = sim;
  };

  async function enviar(corpo: object): Promise<Record<string, unknown>> {
    const r = await fetch(api, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [campoEntrada]: entrada, colecao: galeria.dataset.colecao, ...corpo }),
    });
    const dados = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (!r.ok) throw new Error(typeof dados.erro === 'string' ? dados.erro : `${r.status}`);
    return dados;
  }

  const carregar = async (ficheiros: File[]) => {
    const imagens = ficheiros.filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(f.name));
    if (imagens.length === 0) return;
    if (!barra.hidden && !confirm(t('fotos.perderOrdem'))) return;
    const prontas: string[] = [];
    const falhadas: string[] = [];
    for (const [i, f] of imagens.entries()) {
      dizer(t('fotos.aPreparar', { i: i + 1, n: imagens.length }));
      try {
        prontas.push(await reduzir(f));
      } catch {
        falhadas.push(f.name);
      }
    }
    try {
      // Grupos pequenos: cada pedido fica abaixo dos limites e é um só registo no histórico.
      for (let i = 0; i < prontas.length; i += 10) {
        dizer(t('fotos.aEnviar', { i: Math.min(i + 10, prontas.length), n: prontas.length }));
        await enviar({ acao: 'carregar', ficheiros: prontas.slice(i, i + 10).map((base64) => ({ base64 })) });
      }
    } catch (e) {
      dizer(t('fotos.naoEnviou', { erro: (e as Error).message }));
      return;
    }
    if (falhadas.length > 0) {
      alert(t('fotos.falhadas', { lista: falhadas.join('\n') }));
    }
    porGuardar = false;
    dizer(t('fotos.carregadas'));
    location.hash = 'fotos';
    location.reload();
  };

  escolher.addEventListener('change', () => {
    void carregar([...(escolher.files ?? [])]);
    escolher.value = '';
  });
  zona.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    zona.classList.add('por-cima');
  });
  zona.addEventListener('dragleave', () => zona.classList.remove('por-cima'));
  zona.addEventListener('drop', (e) => {
    e.preventDefault();
    zona.classList.remove('por-cima');
    void carregar([...(e.dataTransfer?.files ?? [])]);
  });

  /* Numeração (a nº 1 é a capa). */
  const renumerar = () => {
    $$<HTMLElement>('.foto', lista).forEach((cartao, i) => {
      const n = $<HTMLElement>('.numero', cartao);
      if (!n) return;
      n.textContent = i === 0 ? t('fotos.capa') : String(i + 1);
      n.classList.toggle('capa', i === 0);
    });
    const conta = $('#sep-fotos .conta');
    if (conta) conta.textContent = String($$('.foto', lista).length);
  };

  /* Arrastar para ordenar. */
  let arrastada: HTMLElement | null = null;
  lista.addEventListener('dragstart', (e) => {
    arrastada = (e.target as HTMLElement).closest('.foto');
    arrastada?.classList.add('a-arrastar');
    e.dataTransfer?.setData('text/plain', arrastada?.dataset.id ?? '');
  });
  lista.addEventListener('dragend', () => {
    arrastada?.classList.remove('a-arrastar');
    arrastada = null;
    $$('.alvo', lista).forEach((el) => el.classList.remove('alvo'));
  });
  lista.addEventListener('dragover', (e) => {
    const alvo = (e.target as HTMLElement).closest<HTMLElement>('.foto');
    if (!arrastada || !alvo || alvo === arrastada) return;
    e.preventDefault();
    const caixa = alvo.getBoundingClientRect();
    const depois = e.clientX > caixa.left + caixa.width / 2;
    if (depois) alvo.after(arrastada);
    else alvo.before(arrastada);
    renumerar();
    fotosPorGuardar(true);
  });
  lista.addEventListener('drop', (e) => e.preventDefault());

  lista.addEventListener('click', (e) => {
    const botao = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
    const cartao = botao?.closest<HTMLElement>('.foto');
    if (!botao || !cartao) return;
    if (botao.dataset.mover) {
      const vizinho = Number(botao.dataset.mover) < 0 ? cartao.previousElementSibling : cartao.nextElementSibling;
      if (!vizinho) return;
      if (Number(botao.dataset.mover) < 0) vizinho.before(cartao);
      else vizinho.after(cartao);
      renumerar();
      fotosPorGuardar(true);
      botao.focus();
    }
    if ('capa' in botao.dataset && cartao !== lista.firstElementChild) {
      lista.prepend(cartao);
      renumerar();
      fotosPorGuardar(true);
      cartao.scrollIntoView({ block: 'nearest' });
    }
    if ('apagar' in botao.dataset) void apagar(cartao, botao);
  });

  lista.addEventListener('input', () => fotosPorGuardar(true));

  async function apagar(cartao: HTMLElement, botao: HTMLButtonElement) {
    if (!confirm(t('fotos.apagarConfirmar'))) return;
    botao.disabled = true;
    try {
      await enviar({ acao: 'apagar', id: cartao.dataset.id });
      cartao.remove();
      renumerar();
      dizer(t('fotos.apagada'));
    } catch (e) {
      botao.disabled = false;
      dizer(t('fotos.naoApagou', { erro: (e as Error).message }));
    }
  }

  $<HTMLButtonElement>('[data-gravar-ordem]', galeria)?.addEventListener('click', async (e) => {
    const botao = e.currentTarget as HTMLButtonElement;
    const fotos = $$<HTMLElement>('.foto', lista).map((cartao) => {
      // Todas as descrições do cartão (alt e as traduções alt_en, alt_es…), pelo nome em data-alt.
      const alts = Object.fromEntries($$<HTMLInputElement>('[data-alt]', cartao).map((c) => [c.dataset.alt ?? '', c.value]));
      return { id: cartao.dataset.id, ...alts };
    });
    botao.disabled = true;
    dizer(t('form.aGuardar'));
    try {
      await enviar({ acao: 'ordenar', fotos });
      fotosPorGuardar(false);
      dizer(t('fotos.guardadas'));
    } catch (err) {
      dizer(t('fotos.naoGuardou', { erro: (err as Error).message }));
    } finally {
      botao.disabled = false;
    }
  });
}

/* ---------- menu da conta: fecha ao clicar fora ou com Esc ---------- */
document.addEventListener('click', (e) => {
  for (const d of document.querySelectorAll<HTMLDetailsElement>('details.conta[open]')) {
    if (!d.contains(e.target as Node)) d.open = false;
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  for (const d of document.querySelectorAll<HTMLDetailsElement>('details.conta[open]')) {
    d.open = false;
    d.querySelector('summary')?.focus();
  }
});

/* ---------- menu lateral em ecrãs estreitos: abre por cima da página ---------- */
{
  const botao = $<HTMLButtonElement>('.abrir-menu');
  const lateral = $<HTMLElement>('#lateral');
  if (botao && lateral) {
    const definir = (aberto: boolean, devolverFoco = true) => {
      document.body.classList.toggle('menu-aberto', aberto);
      botao.setAttribute('aria-expanded', String(aberto));
      if (aberto) $<HTMLElement>('.fechar-menu', lateral)?.focus();
      else if (devolverFoco) botao.focus();
    };
    botao.addEventListener('click', () => definir(true));
    $('.fechar-menu', lateral)?.addEventListener('click', () => definir(false));
    $('[data-fechar-menu]')?.addEventListener('click', () => definir(false));
    lateral.addEventListener('click', (e) => {
      if ((e.target as Element).closest('a')) definir(false, false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && document.body.classList.contains('menu-aberto')) definir(false);
    });
    // Ao alargar a janela o menu volta ao lado e deixa de estar "aberto".
    matchMedia('(min-width: 901px)').addEventListener('change', (e) => {
      if (e.matches) definir(false, false);
    });
  }
}
