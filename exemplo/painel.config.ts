import { definirPainel } from 'painel-astro/config';

/* Configuração mínima: editor de textos e páginas feitas de blocos, com o site em português e inglês. */
export default definirPainel({
  site: { nome: 'Site de exemplo', curto: 'Exemplo' },
  linguas: { conteudo: ['pt', 'en'], principal: 'pt' },
  textos: { pastas: ['paginas'], componentes: 'src/blocos', permitidos: ['Painel'] },
  paginas: {},
});
