/* Blocos do site de exemplo: o painel → Páginas mostra-os na biblioteca. */
import { campo, definirBloco } from 'painel-astro/blocos';

export default [
  definirBloco({
    tipo: 'texto',
    nome: { pt: 'Texto', en: 'Text' },
    descricao: { pt: 'Título e parágrafos.', en: 'Title and paragraphs.' },
    icone: 'textos',
    componente: () => import('./Texto.astro'),
    campos: {
      titulo: campo.texto({ traduzivel: true, obrigatorio: true, rotulo: { pt: 'Título', en: 'Title' } }),
      texto: campo.textoLongo({ traduzivel: true, paragrafos: true, rotulo: { pt: 'Texto', en: 'Text' } }),
      foto: campo.imagem({ rotulo: { pt: 'Fotografia', en: 'Photo' } }),
    },
    exemplo: { titulo: 'Título', texto: 'Escreva aqui o texto.' },
  }),
  definirBloco({
    tipo: 'equipa',
    nome: { pt: 'Equipa', en: 'Team' },
    descricao: { pt: 'As pessoas da equipa (painel → Equipa).', en: 'The team members (dashboard → Team).' },
    icone: 'pessoas',
    numerado: true,
    componente: () => import('./Equipa.astro'),
    campos: { titulo: campo.texto({ traduzivel: true, rotulo: { pt: 'Título', en: 'Title' } }) },
    exemplo: { titulo: 'A nossa equipa' },
  }),
  definirBloco({
    tipo: 'bicicletas',
    nome: { pt: 'Lista de bicicletas', en: 'Bike list' },
    descricao: { pt: 'As bicicletas visíveis (painel → Bicicletas), com filtros.', en: 'The visible bikes (dashboard → Bikes), with filters.' },
    icone: 'lista',
    componente: () => import('./Bicicletas.astro'),
    campos: { titulo: campo.texto({ traduzivel: true, obrigatorio: true, rotulo: { pt: 'Título', en: 'Title' } }) },
    exemplo: { titulo: 'Bicicletas' },
  }),
  definirBloco({
    tipo: 'contacto',
    nome: { pt: 'Formulário de contacto', en: 'Contact form' },
    descricao: { pt: 'As respostas aparecem em Mensagens.', en: 'Replies appear in Messages.' },
    icone: 'mensagens',
    componente: () => import('./Contacto.astro'),
    campos: {
      titulo: campo.texto({ traduzivel: true, obrigatorio: true, rotulo: { pt: 'Título', en: 'Title' } }),
      nome: campo.texto({ traduzivel: true, obrigatorio: true, rotulo: { pt: 'Legenda do nome', en: 'Name label' } }),
      email: campo.texto({ traduzivel: true, obrigatorio: true, rotulo: { pt: 'Legenda do email', en: 'Email label' } }),
      mensagem: campo.texto({ traduzivel: true, obrigatorio: true, rotulo: { pt: 'Legenda da mensagem', en: 'Message label' } }),
      botao: campo.texto({ traduzivel: true, obrigatorio: true, rotulo: { pt: 'Botão', en: 'Button' } }),
    },
    exemplo: { titulo: 'Fale connosco', nome: 'Nome', email: 'Email', mensagem: 'Mensagem', botao: 'Enviar' },
  }),
];
