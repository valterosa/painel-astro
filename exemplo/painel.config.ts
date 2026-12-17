import { definirPainel } from 'painel-astro/config';

/* Configuração mínima: editor de textos, páginas feitas de blocos e mensagens, com o site em português e inglês. */
export default definirPainel({
  site: { nome: 'Site de exemplo', curto: 'Exemplo' },
  linguas: { conteudo: ['pt', 'en'], principal: 'pt' },
  textos: { pastas: ['paginas'], componentes: 'src/blocos', permitidos: ['Painel'] },
  paginas: {},
  // Em `astro dev` usa-se a chave de teste do Turnstile; num site real, aqui fica a chave pública dele.
  mensagens: { turnstile: '1x00000000000000000000AA', limite: 'LIMITE_FORMULARIOS' },
});
