/*
 * Entrada do Worker para sites com Mensagens: a do adaptador da Cloudflare mais a tarefa diária
 * que apaga as mensagens fora do prazo. No wrangler.jsonc do site:
 *
 *   "main": "painel-astro/worker",
 *   "triggers": { "crons": ["0 4 * * *"] }
 *
 * Um site com a sua própria entrada chama limparMensagens() (painel-astro/mensagens) no seu scheduled().
 */
import { handle } from '@astrojs/cloudflare/handler';
import { limparMensagens } from './modulos/mensagens';

export default {
  fetch: handle,
  /** Um erro aqui aparece como execução falhada nos Cron Triggers da Cloudflare. */
  async scheduled() {
    const apagadas = await limparMensagens();
    console.log(`[painel] limpeza das mensagens: ${apagadas} apagada(s)`);
  },
};
