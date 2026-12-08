import { config } from 'virtual:painel/config';
import { marca, paragrafos } from '../textos';
import { resolver } from '../nucleo/conteudo';
import type { Bloco, DefinicaoBloco, ImagemBloco, PropsBloco } from './index';

/*
 * Do YAML de uma página aos componentes dos blocos, com as props de cada um (ver PropsBloco).
 * Usado pelas páginas do site (no build) e pela pré-visualização do painel (no Worker).
 */

export interface BlocoPronto {
  id: string;
  tipo: string;
  Componente: unknown;
  props: PropsBloco;
}

/** Endereço de uma fotografia do rascunho, para a pré-visualização (rota /painel/ficheiro). */
export function urlRascunho(ficheiro: string, valor: string): string {
  if (/^(data:|blob:|https?:|\/painel\/)/.test(valor)) return valor;
  const caminho = valor.startsWith('src/') ? valor : resolver(ficheiro, valor);
  return `/painel/ficheiro?caminho=${encodeURIComponent(caminho)}`;
}

export async function prepararBlocos(o: {
  definicoes: readonly DefinicaoBloco[];
  blocos: readonly Bloco[];
  lang: string;
  pagina: { id: string; caminho: string };
  ficheiro: string;
  previsualizacao?: boolean;
}): Promise<BlocoPronto[]> {
  const principal = config.linguas.principal;
  const previsualizacao = o.previsualizacao ?? false;
  const prontos: BlocoPronto[] = [];
  let contador = 0;
  for (const b of o.blocos) {
    if (b.oculto) continue;
    const def = o.definicoes.find((d) => d.tipo === b.tipo);
    if (!def) {
      if (previsualizacao) continue;
      throw new Error(`[painel-astro] ${o.ficheiro}: bloco "${b.id}" de tipo desconhecido "${b.tipo}"`);
    }
    const traduzivel = (campo: string) => def.campos[campo]?.traduzivel === true;
    const v = (campo: string): string => {
      const traduzido = o.lang !== principal && traduzivel(campo) ? b[`${campo}_${o.lang}`] : undefined;
      const valor = (typeof traduzido === 'string' && traduzido) || b[campo];
      return typeof valor === 'string' ? valor : valor === undefined || valor === null ? '' : String(valor);
    };
    const img = (campo: string): ImagemBloco | undefined => {
      const valor = b[campo];
      if (!valor) return undefined;
      if (typeof valor === 'string') return previsualizacao ? urlRascunho(o.ficheiro, valor) : valor;
      return valor as ImagemBloco;
    };
    let numero: string | undefined;
    if (def.numerado && !b.semNumero) numero = String(++contador).padStart(2, '0');
    const modulo = await def.componente();
    prontos.push({
      id: b.id,
      tipo: b.tipo,
      Componente: modulo.default,
      props: {
        v,
        p: (campo) => paragrafos(v(campo)),
        m: (campo, tipo) => marca(o.ficheiro, `blocos.${b.id}.${campo}`, tipo),
        img,
        valor: (campo) => b[campo],
        lang: o.lang,
        numero,
        id: b.id,
        pagina: o.pagina,
        previsualizacao,
      },
    });
  }
  return prontos;
}
