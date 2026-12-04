/* Datas no fuso de Portugal continental, na língua do painel. */
import type { LinguaPainel } from '../i18n';

const LOCAL: Record<LinguaPainel, string> = { pt: 'pt-PT', en: 'en-GB' };
const ZONA = 'Europe/Lisbon';
const formatos = (l: LinguaPainel) => ({
  hora: new Intl.DateTimeFormat(LOCAL[l], { hour: '2-digit', minute: '2-digit', timeZone: ZONA }),
  dia: new Intl.DateTimeFormat(LOCAL[l], { day: 'numeric', month: 'short', timeZone: ZONA }),
  diaAno: new Intl.DateTimeFormat(LOCAL[l], { day: 'numeric', month: 'short', year: 'numeric', timeZone: ZONA }),
  completa: new Intl.DateTimeFormat(LOCAL[l], { dateStyle: 'full', timeStyle: 'short', timeZone: ZONA }),
});
const FORMATOS = { pt: formatos('pt'), en: formatos('en') };
const CHAVE = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }); // AAAA-MM-DD

/** "14:05" hoje, "ontem", "3 dez." este ano, "3 dez. 2025" antes. */
export function dataCurta(iso: string, agora = new Date(), lingua: LinguaPainel = 'pt'): string {
  const f = FORMATOS[lingua];
  const d = new Date(iso);
  const dia = CHAVE.format(d);
  if (dia === CHAVE.format(agora)) return f.hora.format(d);
  if (dia === CHAVE.format(new Date(agora.getTime() - 86_400_000))) return lingua === 'en' ? 'yesterday' : 'ontem';
  return dia.slice(0, 4) === CHAVE.format(agora).slice(0, 4) ? f.dia.format(d) : f.diaAno.format(d);
}

export function dataCompleta(iso: string, lingua: LinguaPainel = 'pt'): string {
  return FORMATOS[lingua].completa.format(new Date(iso));
}
