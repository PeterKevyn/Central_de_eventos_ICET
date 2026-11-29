export function escape(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

const dateFormatter = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Manaus', day: '2-digit', month: 'short', year: 'numeric' });
const timeFormatter = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Manaus', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const day = (value) => dateFormatter.format(new Date(value));
export const time = (value) => timeFormatter.format(new Date(value));
export const when = (value) => day(value) + ' · ' + time(value);
export const period = (start, end) => day(start) + ' · ' + time(start) + '–' + time(end);
export const labels = {
  rascunho: 'Rascunho', publicado: 'Publicado', cancelado: 'Cancelado',
  confirmada: 'Confirmada', em_espera: 'Lista de espera', cancelada: 'Cancelada', encerrada: 'Encerrada',
  aluno: 'Aluno', organizador: 'Organizador', admin: 'Administrador',
};
export const badge = (state) => '<span class="badge ' + escape(state) + '">' + escape(labels[state] || state) + '</span>';
export const vacancies = (activity) => activity.capacidade === null
  ? 'Sem limite de participantes'
  : 'Vagas ' + activity.capacidade + '/' + (activity.capacidade - activity.vagas_disponiveis) +
    (activity.vagas_disponiveis === 0 ? ' · lista de espera' : '');
export const link = (url, text, style = 'secondary') => '<a class="button ' + style + '" href="#' + escape(url) + '">' + escape(text) + '</a>';
export const back = (url, text) => '<a class="back" href="#' + escape(url) + '">' + escape(text) + '</a>';
export const empty = (title, text, action = '') => '<div class="empty"><h2>' + escape(title) + '</h2><p class="muted">' + escape(text) + '</p>' + (action ? '<div class="actions">' + action + '</div>' : '') + '</div>';
export const heading = (title, sub = '', eyebrow = '') => '<div class="page-heading">' +
  (eyebrow ? '<p class="eyebrow">' + escape(eyebrow) + '</p>' : '') +
  '<h1>' + escape(title) + '</h1>' + (sub ? '<p class="sub">' + escape(sub) + '</p>' : '') + '</div>';

export function pageLink(route, query, page, pageKey = 'pagina') {
  const params = new URLSearchParams(query);
  params.set(pageKey, page);
  return route + '?' + params.toString();
}

export function pager(pagination, route, query = {}, pageKey = 'pagina') {
  const { pagina, limite, total } = pagination;
  if (!total) return '';
  return '<div class="pager"><p class="meta">' + Math.min((pagina - 1) * limite + 1, total) + '–' +
    Math.min(pagina * limite, total) + ' de ' + total + '</p><div class="actions">' +
    (pagina > 1 ? link(pageLink(route, query, pagina - 1, pageKey), 'Página anterior') : '') +
    (pagina * limite < total ? link(pageLink(route, query, pagina + 1, pageKey), 'Próxima página') : '') + '</div></div>';
}

export function localInput(value) {
  if (!value) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Manaus', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const get = (name) => parts.find((part) => part.type === name).value;
  return get('year') + '-' + get('month') + '-' + get('day') + 'T' +
    get('hour') + ':' + get('minute') + ':' + get('second');
}

export function toInstant(value) {
  return value + (value.length === 16 ? ':00' : '') + '-04:00';
}

export function confirmAction(title, message, reason = false, actionLabel = 'Confirmar') {
  const dialog = document.querySelector('#confirmation');
  const form = dialog.querySelector('form');
  form.reset();
  document.querySelector('#confirmation-title').textContent = title;
  document.querySelector('#confirmation-message').textContent = message;
  document.querySelector('#confirmation-reason').hidden = !reason;
  document.querySelector('#confirmation-submit').textContent = actionLabel;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirmar'
      ? { motivo: form.elements.motivo.value } : null), { once: true });
  });
}
