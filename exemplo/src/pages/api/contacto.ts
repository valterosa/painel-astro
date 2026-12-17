import type { APIRoute } from 'astro';
import { receberFormulario } from 'painel-astro/formularios';

export const prerender = false;

/** Formulário de contacto do site de exemplo. Um site real redireciona para as suas páginas de sucesso e de erro. */
export const POST: APIRoute = async ({ request }) => {
  const r = await receberFormulario(request);
  if (r.tipo === 'recusado') return Response.json({ motivo: r.motivo, campos: r.campos }, { status: r.estado });
  if (r.tipo === 'recebido' && r.numero === null) return Response.json({ motivo: 'gravacao' }, { status: 500 });
  return Response.json({ enviado: true });
};
