import { api } from './api.js';
import { heading, escape as e, link, empty, confirmAction } from './ui.js';
import { rememberInitialValues, resourcePayload } from './forms.js';
import { loginView, registerView, accountView, adminView } from './account-views.js';
import { catalogView, programView, activityView, mineView, notificationsView, registrationView } from './event-views.js';
import { organizerView, manageEventView, editorView, rosterView, historyView, historyEventView } from './manage-views.js';

const main = document.querySelector('main');
const notice = document.querySelector('#notice');
let currentUser = null;
let pendingRender;
let renderVersion = 0;

const id = '([a-f0-9-]+)';
const routes = [
  { path: /^\/eventos$/, view: catalogView },
  { path: new RegExp('^/eventos/' + id + '$'), view: programView },
  { path: new RegExp('^/eventos/' + id + '/atividades/' + id + '$'), view: activityView },
  { path: /^\/entrar$/, view: loginView },
  { path: /^\/cadastro$/, view: registerView },
  { path: /^\/conta$/, view: accountView, role: 'authenticated' },
  { path: /^\/admin$/, view: adminView, role: 'admin' },
  { path: /^\/inscricoes$/, view: mineView, role: 'aluno' },
  { path: new RegExp('^/inscricoes/' + id + '$'), view: registrationView, role: 'aluno' },
  { path: /^\/notificacoes$/, view: notificationsView, role: 'aluno' },
  { path: /^\/organizador$/, view: organizerView, role: 'organizador' },
  { path: /^\/organizador\/historico$/, view: historyView, role: 'organizador' },
  { path: new RegExp('^/organizador/historico/eventos/' + id + '$'), view: historyEventView, role: 'organizador' },
  { path: /^\/organizador\/eventos\/novo$/, view: editorView, role: 'organizador' },
  { path: new RegExp('^/organizador/eventos/' + id + '/editar$'), view: (context) => editorView({ ...context, editing: true }), role: 'organizador' },
  { path: new RegExp('^/organizador/eventos/' + id + '/atividades/nova$'), view: (context) => editorView({ ...context, activity: true }), role: 'organizador' },
  { path: new RegExp('^/organizador/eventos/' + id + '/atividades/' + id + '/editar$'), view: (context) => editorView({ ...context, activity: true, editing: true }), role: 'organizador' },
  { path: new RegExp('^/organizador/eventos/' + id + '/atividades/' + id + '/inscritos$'), view: rosterView, role: 'organizador' },
  { path: new RegExp('^/organizador/eventos/' + id + '$'), view: manageEventView, role: 'organizador' },
];

function navigation() {
  const path = (location.hash.slice(1) || '/eventos').split('?')[0];
  const items = [['/eventos', 'Eventos']];
  if (currentUser?.perfil === 'aluno') items.push(['/inscricoes', 'Inscrições'], ['/notificacoes', 'Notificações']);
  if (currentUser?.perfil === 'organizador') items.push(['/organizador', 'Meus eventos']);
  if (currentUser?.perfil === 'admin') items.push(['/admin', 'Administração']);
  if (currentUser) items.push(['/conta', 'Minha conta']);
  document.querySelector('#navigation').innerHTML = items.map(([href, text]) =>
    '<a href="#' + href + '"' + (path.startsWith(href) ? ' aria-current="page"' : '') + '>' + text + '</a>').join('') +
    (currentUser ? '<button data-action="logout">Sair</button>' : '<a class="nav-login" href="#/entrar">Entrar</a>');
}

function showNotice(message, type = '') {
  notice.textContent = message;
  notice.className = 'notice global-notice ' + type;
  notice.hidden = !message;
}

function navigate(path) {
  if (location.hash === '#' + path) render();
  else location.hash = path;
}

function homeForUser() {
  if (currentUser?.perfil === 'admin') return '/admin';
  if (currentUser?.perfil === 'organizador') return '/organizador';
  return '/eventos';
}

async function refreshUser() {
  try {
    currentUser = (await api('/auth/me')).dados;
  } catch (error) {
    if (error.status !== 401) throw error;
    currentUser = null;
  }
  navigation();
}

async function render() {
  const version = ++renderVersion;
  pendingRender?.abort();
  pendingRender = new AbortController();
  const raw = location.hash.slice(1) || '/eventos';
  const [path, search = ''] = raw.split('?');
  const route = routes.find((candidate) => candidate.path.test(path));
  navigation();
  main.setAttribute('aria-busy', 'true');
  main.innerHTML = '<p class="loading" role="status">Carregando…</p>';
  try {
    if (!route) {
      main.innerHTML = empty('Página não encontrada', 'Escolha um destino na navegação.', link('/eventos', 'Ver eventos'));
      return;
    }
    if (route.role && !currentUser) {
      main.innerHTML = empty('Entre para continuar', 'Esta área está disponível após acessar sua conta.',
        link('/entrar?retorno=' + encodeURIComponent(raw), 'Entrar', ''));
      return;
    }
    if (route.role && route.role !== 'authenticated' && currentUser.perfil !== route.role) {
      main.innerHTML = empty('Acesso indisponível', 'Seu perfil não tem permissão para acessar esta área.', link(homeForUser(), 'Voltar'));
      return;
    }
    const result = await route.view({
      user: currentUser, params: route.path.exec(path).slice(1),
      query: new URLSearchParams(search), signal: pendingRender.signal,
    });
    if (version !== renderVersion) return;
    main.innerHTML = result.html;
    const resourceForm = main.querySelector('form[data-form="resource"]');
    if (resourceForm) rememberInitialValues(resourceForm);
    document.title = result.title + ' · Central de Eventos do ICET';
    window.scrollTo({ top: 0 });
    main.focus({ preventScroll: true });
  } catch (error) {
    if (error.name === 'AbortError' || version !== renderVersion) return;
    if (error.status === 401) {
      currentUser = null;
      navigation();
    }
    main.innerHTML = heading('Não foi possível abrir esta página') +
      '<p class="notice error" role="alert">' + e(error.message) + '</p><div class="actions">' +
      '<button class="button secondary" data-action="retry">Tentar novamente</button>' +
      link(error.status === 401 ? '/entrar?retorno=' + encodeURIComponent(raw) : '/eventos', error.status === 401 ? 'Entrar' : 'Ver eventos') + '</div>';
  } finally {
    if (version === renderVersion) main.setAttribute('aria-busy', 'false');
  }
}

async function busy(control, task, form) {
  if (control.disabled) return;
  control.disabled = true;
  control.setAttribute('aria-busy', 'true');
  showNotice('');
  const feedback = form?.querySelector('.form-feedback');
  if (feedback) feedback.textContent = '';
  try {
    await task();
  } catch (error) {
    if (error.status === 401) {
      currentUser = null;
      navigation();
    }
    if (feedback) {
      feedback.textContent = error.message;
      feedback.focus();
    } else {
      showNotice(error.message, 'error');
      notice.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  } finally {
    control.disabled = false;
    control.removeAttribute('aria-busy');
  }
}

document.addEventListener('click', async (event) => {
  if (event.target.closest('.skip-link')) {
    event.preventDefault();
    main.focus();
    return;
  }
  if (event.target.closest('a[href^="#/"]')) showNotice('');
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  if (action === 'retry') return render();
  await busy(button, async () => {
    if (action === 'logout') {
      await api('/auth/logout', { method: 'POST' });
      currentUser = null;
      navigate('/eventos');
      showNotice('Você saiu da conta.');
    } else if (action === 'revoke-authorization') {
      const email = button.dataset.email;
      const answer = await confirmAction('Revogar autorização?', 'Remover a autorização de ' + email +
        '? Se o perfil já estiver ativo, a conta voltará a ser de aluno e suas sessões serão encerradas.', false, 'Revogar autorização');
      if (!answer) return;
      await api('/admin/organizadores/' + encodeURIComponent(email), { method: 'DELETE' });
      navigate('/admin');
      showNotice('Autorização revogada para ' + email + '.');
    } else if (action === 'send-code') {
      await api('/auth/organizador/solicitar-verificacao', { method: 'POST' });
      await refreshUser();
      await render();
      showNotice(currentUser?.codigo_organizador_temporario
        ? 'Use o código temporário ' + currentUser.codigo_organizador_temporario + ' para ativar seu acesso.'
        : 'Código enviado. Confira seu e-mail e informe o código abaixo.');
    } else if (action === 'enroll') {
      const result = await api('/eventos/' + button.dataset.event + '/atividades/' + button.dataset.activity + '/inscricoes', { method: 'POST' });
      await render();
      showNotice(result.dados.estado === 'em_espera'
        ? 'Sua solicitação entrou na lista de espera.' : 'Inscrição confirmada.');
    } else if (action === 'read-notification') {
      await api('/me/notificacoes/' + button.dataset.id, { method: 'PATCH', body: { lida: true } });
      await render();
      showNotice('Notificação marcada como lida.');
    } else if (action === 'cancel-registration') {
      const answer = await confirmAction('Cancelar inscrição?', 'Você deixará de participar de “' + button.dataset.title +
        '”. Se sua vaga estiver confirmada, ela será liberada.', true, 'Cancelar inscrição');
      if (!answer) return;
      await api('/me/inscricoes/' + button.dataset.id + '/cancelamento', { method: 'POST', body: answer });
      await render();
      showNotice('Inscrição cancelada.');
    } else if (action === 'publish') {
      await api(button.dataset.endpoint + '/publicacao', { method: 'POST' });
      await render();
      showNotice('Publicação concluída.');
    } else if (action === 'cancel-resource' || action === 'delete-resource') {
      const deleting = action === 'delete-resource';
      const answer = await confirmAction(deleting ? 'Excluir este registro?' : 'Cancelar este registro?',
        '“' + button.dataset.title + '” deixará de aceitar inscrições. As inscrições ativas vinculadas serão canceladas e o histórico será preservado.',
        !deleting, deleting ? 'Excluir' : 'Cancelar registro');
      if (!answer) return;
      await api(button.dataset.endpoint + (deleting ? '' : '/cancelamento'), { method: deleting ? 'DELETE' : 'POST', body: deleting ? undefined : answer });
      if (deleting && !button.dataset.endpoint.includes('/atividades/')) navigate('/organizador');
      else await render();
      showNotice(deleting ? 'Registro excluído.' : 'Cancelamento concluído.');
    }
  });
});

document.addEventListener('submit', async (event) => {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  await busy(button, async () => {
    const body = Object.fromEntries(new FormData(form));
    if (form.dataset.form === 'login') {
      await api('/auth/login', { method: 'POST', body: { email: body.email, senha: body.senha } });
      form.reset();
      await refreshUser();
      const target = form.dataset.return;
      navigate(target.startsWith('/') && !target.startsWith('//') ? target : homeForUser());
    } else if (form.dataset.form === 'register') {
      if (body.senha !== body.confirmacao) throw new Error('As senhas devem ser iguais.');
      await api('/auth/cadastro', { method: 'POST', body: { nome: body.nome, email: body.email, senha: body.senha } });
      form.reset();
      navigate('/entrar');
      showNotice('Conta criada. Entre com seu e-mail e senha.');
    } else if (form.dataset.form === 'authorize') {
      const result = await api('/admin/organizadores', { method: 'POST', body: { email: body.email } });
      navigate('/admin');
      showNotice('E-mail ' + result.dados.email + (result.dados.status === 'ativada'
        ? ' já possui autorização ativada.' : ' autorizado. O titular pode ativar o acesso na própria conta.'));
    } else if (form.dataset.form === 'activate') {
      await api('/auth/organizador/confirmar-email', { method: 'POST', body: { token: body.token.trim() } });
      currentUser = null;
      form.reset();
      navigate('/entrar');
      showNotice('Perfil de organizador ativado. Entre novamente para acessar seus eventos.');
    } else if (form.dataset.form === 'resource') {
      const payload = resourcePayload(form);
      if (!payload) {
        showNotice('Nenhuma alteração para salvar.');
        return;
      }
      const result = await api(form.dataset.endpoint, { method: form.dataset.method, body: payload });
      navigate('/organizador/eventos/' + (form.dataset.kind === 'atividade' ? form.dataset.event : result.dados.id));
      showNotice(form.dataset.method === 'POST' ? 'Cadastro concluído como rascunho.' : 'Alterações salvas.');
    }
  }, form);
});

document.addEventListener('change', (event) => {
  if (event.target.matches('[data-filter]')) {
    showNotice('');
    const [path, search = ''] = location.hash.slice(1).split('?');
    const params = new URLSearchParams(search);
    for (const key of [...params.keys()]) {
      if (key === 'pagina' || key.startsWith('pagina_')) params.delete(key);
    }
    if (event.target.value) params.set(event.target.dataset.filter, event.target.value);
    else params.delete(event.target.dataset.filter);
    navigate(path + (params.size ? '?' + params.toString() : ''));
  }
  if (event.target.name === 'sem_limite') {
    const capacity = event.target.form.elements.capacidade;
    capacity.disabled = event.target.checked;
    capacity.required = !event.target.checked;
  }
});

window.addEventListener('hashchange', () => {
  if (location.hash === '#conteudo') return;
  render();
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') notice.hidden = true;
});

try {
  await refreshUser();
} catch (error) {
  showNotice(error.message, 'error');
}
await render();
