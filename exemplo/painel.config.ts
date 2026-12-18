import { definirPainel } from 'painel-astro/config';

/* Configuração de exemplo: textos, páginas feitas de blocos, mensagens e uma listagem, com o site em português e inglês. */
export default definirPainel({
  site: { nome: 'Site de exemplo', curto: 'Exemplo' },
  linguas: { conteudo: ['pt', 'en'], principal: 'pt' },
  textos: { pastas: ['paginas'], componentes: 'src/blocos', permitidos: ['Painel'] },
  paginas: { reservados: ['/bicicletas/'], menu: true },
  colecoes: {
    // Uma listagem: só esta configuração e as duas coleções de content.config.ts.
    bicicletas: {
      rotulo: { pt: 'Bicicletas', en: 'Bikes' },
      icone: 'etiqueta',
      novo: { pt: 'Nova bicicleta', en: 'New bike' },
      titulo: 'modelo',
      verNoSite: '/bicicletas/{id}',
      resumo: ['tipo', 'quadro'],
      apagar: true,
      campos: {
        modelo: { rotulo: { pt: 'Modelo', en: 'Model' } },
        tipo: { opcoes: { estrada: { pt: 'Estrada', en: 'Road' }, montanha: { pt: 'Montanha', en: 'Mountain' }, cidade: { pt: 'Cidade', en: 'City' } }, rotulo: { pt: 'Tipo', en: 'Type' }, largura: 'terco' },
        quadro: { rotulo: { pt: 'Quadro', en: 'Frame size' }, largura: 'terco' },
        peso: { rotulo: { pt: 'Peso', en: 'Weight' }, unidade: 'kg', minimo: 1, largura: 'terco' },
        preco: { rotulo: { pt: 'Preço', en: 'Price' }, unidade: '€', inteiro: true, minimo: 1 },
        equipamento: {
          rotulo: { pt: 'Equipamento', en: 'Equipment' },
          tipo: 'escolhas',
          opcoes: { luzes: { pt: 'Luzes', en: 'Lights' }, cesto: { pt: 'Cesto', en: 'Basket' }, suspensao: { pt: 'Suspensão', en: 'Suspension' } },
        },
        descricao: { rotulo: { pt: 'Descrição', en: 'Description' }, tipo: 'texto-longo' },
        situacao: { rotulo: { pt: 'Estado', en: 'Status' }, opcoes: { reservada: { pt: 'Reservada', en: 'Reserved' }, vendida: { pt: 'Vendida', en: 'Sold' } } },
        visivel: { rotulo: { pt: 'Mostrar no site', en: 'Show on the website' }, ajuda: { pt: 'Desligado, só se vê no painel.', en: 'When off, it only shows in the dashboard.' } },
        destaque: { rotulo: { pt: 'Destaque', en: 'Featured' }, ajuda: { pt: 'Aparece primeiro na lista.', en: 'Comes first in the list.' } },
      },
      seccoes: [
        { titulo: { pt: 'A bicicleta', en: 'The bike' }, campos: ['modelo', 'preco', 'tipo', 'quadro', 'peso', 'equipamento', 'descricao'] },
        { titulo: { pt: 'No site', en: 'On the website' }, campos: ['situacao', 'visivel', 'destaque'] },
      ],
      listagem: {
        galeria: { colecao: 'fotos_bicicletas', campo: 'bicicleta' },
        referencia: { campo: 'referencia', prefixo: 'BIC-' },
        data: 'entrada',
        visivel: 'visivel',
        destaque: 'destaque',
        estado: { campo: 'situacao', cores: { reservada: 'ouro', vendida: 'vermelho' } },
        preco: { campo: 'preco' },
        filtros: ['tipo', 'quadro', 'situacao'],
      },
    },
  },
  // Painel → Utilizadores, na mesma base D1 das mensagens.
  utilizadores: {},
  // Em `astro dev` usa-se a chave de teste do Turnstile; num site real, aqui fica a chave pública dele.
  mensagens: { turnstile: '1x00000000000000000000AA', limite: 'LIMITE_FORMULARIOS' },
});
