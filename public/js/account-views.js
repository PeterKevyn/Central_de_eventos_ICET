import { api } from './api.js';
import { heading, escape as e, link, labels, when, pager } from './ui.js';

const feedback = '<p class="form-feedback" role="alert" tabindex="-1"></p>';

export function loginView({ query }) {
  return {
    title: 'Entrar',
    html: '<section class="panel auth-panel">' + heading('Entre na sua conta', 'Acesse suas inscrições e seus eventos.') +
      '<form data-form="login" data-return="' + e(query.get('retorno') || '') + '">' +
      '<label>E-mail<input name="email" type="email" required autocomplete="email" maxlength="254"></label>' +
      '<label>Senha<input name="senha" type="password" required autocomplete="current-password" maxlength="128"></label>' +
      feedback + '<button class="button" type="submit">Entrar</button></form>' +
      '<p class="auth-footer">Primeiro acesso? <a href="#/cadastro">Crie sua conta</a>.</p></section>',
  };
}

export function registerView() {
  return {
    title: 'Criar conta',
    html: '<section class="panel auth-panel">' + heading('Crie sua conta', 'Participe das atividades do ICET.', 'Conta de aluno') +
      '<form data-form="register"><label>Nome completo<input name="nome" required maxlength="120" autocomplete="name"></label>' +
      '<label>E-mail<input name="email" type="email" required maxlength="254" autocomplete="email"></label>' +
      '<label>Senha<input name="senha" type="password" required minlength="6" maxlength="12" autocomplete="new-password"><small>De 6 a 12 caracteres.</small></label>' +
      '<label>Confirmar senha<input name="confirmacao" type="password" required minlength="6" maxlength="12" autocomplete="new-password"></label>' +
      feedback + '<button class="button" type="submit">Criar conta</button></form>' +
      '<p class="auth-footer">Já tem uma conta? <a href="#/entrar">Entrar</a>.</p></section>',
  };
}

export function accountView({ user }) {
  const temporaryCode = user.codigo_organizador_temporario;
  const activation = user.ativacao_organizador_disponivel
    ? '<section class="panel"><h2>Ativar acesso de organizador</h2>' +
      (temporaryCode
        ? '<p class="notice" style="margin-top:1rem">Use o código temporário <strong>' + e(temporaryCode) + '</strong> para ativar seu acesso.</p>'
        : '<p class="muted">Seu e-mail foi autorizado. Solicite um código e confirme o endereço para ativar suas funções.</p>' +
          '<div class="actions"><button class="button secondary" data-action="send-code">Enviar código por e-mail</button></div>') +
      '<form data-form="activate" style="margin-top:1.5rem"><label>Código de ativação<input name="token" required autocomplete="one-time-code" spellcheck="false" maxlength="64"></label>' +
      feedback + '<button class="button" type="submit">' + (temporaryCode ? 'Ativar perfil de organizador' : 'Confirmar e-mail e ativar') + '</button></form></section>'
    : '';
  return {
    title: 'Minha conta',
    html: heading('Minha conta') + '<div class="detail-layout"><section class="panel account-summary"><h2>' +
      e(user.nome) + '</h2><p>' + e(user.email) + '</p><p class="muted">' + e(labels[user.perfil]) + '</p>' +
      (user.perfil === 'organizador' ? link('/organizador', 'Gerenciar meus eventos') : '') +
      (user.perfil === 'admin' ? link('/admin', 'Autorizar organizadores') : '') + '</section>' + activation + '</div>',
  };
}

export async function adminView({ query, signal }) {
  const page = query.get('pagina') || '1';
  const { dados, paginacao } = await api('/admin/organizadores?pagina=' + encodeURIComponent(page), { signal });
  const list = dados.map((item) =>
    '<li class="card"><strong>' + e(item.email) + '</strong><p>' +
    (item.status === 'ativada' ? 'Ativada' : 'Pendente de ativação') + ' · ' + e(when(item.autorizado_em)) +
    '</p><button type="button" class="button danger" data-action="revoke-authorization" data-email="' +
    e(item.email) + '" aria-label="Revogar autorização de ' + e(item.email) + '">Revogar autorização</button></li>'
  ).join('');

  return {
    title: 'Administração',
    html: heading('Autorizar organizador', 'Informe o e-mail da pessoa que poderá gerenciar eventos.', 'Administração') +
      '<section class="panel form-panel"><form data-form="authorize"><label>E-mail do organizador<input name="email" type="email" required maxlength="254" autocomplete="off"></label>' +
      '<p class="hint">A pessoa poderá ativar o perfil na própria conta, após confirmar o e-mail.</p>' + feedback +
      '<button class="button" type="submit">Autorizar e-mail</button></form></section>' +
      '<section class="panel"><h2>E-mails que autorizei</h2>' + (list ? '<ul class="list-stack">' + list + '</ul>' :
        '<p>Nenhuma autorização nesta página.</p>') + pager(paginacao, '/admin') + '</section>',
  };
}
