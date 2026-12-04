import { definirPainel } from 'painel-astro/config';

/* Configuração mínima: só o editor de textos, com o site em português e inglês. */
export default definirPainel({
  site: { nome: 'Site de exemplo', curto: 'Exemplo' },
  linguas: { conteudo: ['pt', 'en'], principal: 'pt' },
  textos: { pastas: ['paginas'] },
});
