import type { APIRoute } from 'astro';
import { acrescentarUtilizador, ehPapel, limparEmail, mudarPapel, retirarUtilizador } from '../../modulos/utilizadores';
import { utilizadoresFixos } from '../../nucleo/acesso';
import { ehAdmin, interfacePainel } from '../../nucleo/config';
import { comAviso } from '../../nucleo/pagina';

/*
 * Gerir quem entra no painel (só o administrador): POST com `acao` = acrescentar | papel | retirar.
 * Ninguém muda o seu próprio acesso, para um administrador não se fechar do lado de fora.
 */
export const prerender = false;

export const POST: APIRoute = async ({ request, locals, redirect }) => {
  if (!ehAdmin(locals)) return new Response(interfacePainel(locals).t('papel.soAdmin'), { status: 403 });
  const voltar = (aviso: string) => redirect(comAviso('/painel/utilizadores', aviso), 303);
  const form = await request.formData();
  const acao = form.get('acao');
  const papel = form.get('papel');
  const email = limparEmail(form.get('email'));
  const eu = locals.painel?.email ?? '';
  if (!email) return voltar('util-email');
  if (email === eu) return voltar('util-proprio');
  // Os administradores do Worker mudam-se no Worker: um papel aqui não teria efeito.
  if (utilizadoresFixos().some((u) => u.email === email && u.papel === 'administrador')) return voltar('util-fixo');
  try {
    if (acao === 'retirar') return voltar((await retirarUtilizador(email)) ? 'util-retirado' : 'util-falta');
    if (!ehPapel(papel)) return new Response(null, { status: 400 });
    if (acao === 'papel') return voltar((await mudarPapel(email, papel)) ? 'util-papel' : 'util-falta');
    if (acao === 'acrescentar') {
      const nome = String(form.get('nome') ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      return voltar((await acrescentarUtilizador({ email, nome, papel, criado_por: eu })) ? 'util-criado' : 'util-existe');
    }
  } catch (e) {
    console.error('[painel] utilizadores', e);
    return voltar('erro');
  }
  return new Response(null, { status: 400 });
};
