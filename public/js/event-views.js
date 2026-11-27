import { api } from './api.js';
import { heading, escape as e, link, back, badge, vacancies, period, when, day, time, empty, pager } from './ui.js';

export function eventCard(event, owner = false, historical = false) {
  const path = (historical ? '/organizador/historico/eventos/' : owner ? '/organizador/eventos/' : '/eventos/') + event.id;
  const image = '/api/v1' + (owner ? '/organizador' : '') + '/eventos/' + event.id + '/logo';
  return '<article class="card event-card">' +
    (event.possui_logo && !event.excluido_em ? '<div class="event-cover"><img src="' + e(image) + '" alt="Logo de ' + e(event.titulo) + '" loading="lazy"></div>' : '') +
    '<div class="event-body">' + (owner ? badge(event.estado) : '') +
    (historical && event.excluido_em ? '<p class="meta">Excluído em ' + e(when(event.excluido_em)) + '</p>' : '') +
    '<h3>' + e(event.titulo) + '</h3><p class="meta">' + e(day(event.inicio_em)) + ' a ' + e(day(event.fim_em)) +
    '</p><p class="card-description">' + e(event.descricao) + '</p><div class="actions">' +
    link(path, historical ? 'Consultar histórico' : owner ? 'Gerenciar evento' : 'Ver programação') + '</div></div></article>';
}

export async function catalogView({ query, signal }) {
  const page = query.get('pagina') || '1';
  const result = await api('/eventos?pagina=' + encodeURIComponent(page), { signal });
  return {
    title: 'Eventos',
    html: '<section class="hero"><p class="eyebrow">Central de Eventos · ICET</p><h1>Conhecimento que conecta.</h1>' +
      '<p>Encontre a programação dos eventos acadêmicos do ICET e participe das atividades.</p></section>' +
      '<div class="section-heading"><h2>Explore os eventos</h2><span class="meta">Presenciais e gratuitos</span></div>' +
      (result.dados.length ? '<div class="grid catalog">' + result.dados.map((event) => eventCard(event)).join('') + '</div>' :
        empty('Nenhum evento nesta página', 'Os eventos publicados aparecerão aqui.')) +
      pager(result.paginacao, '/eventos'),
  };
}

export function activityImage(activity, event, owner = false) {
  const base = '/api/v1' + (owner ? '/organizador' : '') + '/eventos/' + event.id;
  if (activity.possui_imagem) return base + '/atividades/' + activity.id + '/imagem';
  return event.possui_logo ? base + '/logo' : '';
}

export function activityCard(activity, event) {
  const image = activityImage(activity, event);
  return '<article class="card event-card">' +
    (image ? '<div class="event-cover"><img src="' + e(image) + '" alt="Imagem de ' + e(activity.titulo) + '" loading="lazy"></div>' : '') +
    '<div class="event-body"><span class="badge">' + e(activity.tipo) + '</span><h3>' + e(activity.titulo) +
    '</h3><p class="meta">' + e(time(activity.inicio_em)) + '–' + e(time(activity.fim_em)) + ' · ' + e(activity.local) +
    '</p><p class="meta">Com ' + e(activity.ministrante) + '</p><p>' + e(vacancies(activity)) +
    '</p><div class="actions">' + link('/eventos/' + event.id + '/atividades/' + activity.id, 'Ver atividade') + '</div></div></article>';
}

export async function programView({ params, query, signal }) {
  const eventId = params[0];
  const [eventResult, activities] = await Promise.all([
    api('/eventos/' + eventId, { signal }),
    api('/eventos/' + eventId + '/atividades?pagina=' + encodeURIComponent(query.get('pagina') || '1'), { signal }),
  ]);
  const event = eventResult.dados;
  const groups = new Map();
  for (const activity of activities.dados) {
    const key = day(activity.inicio_em);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(activity);
  }
  return {
    title: event.titulo,
    html: back('/eventos', 'Todos os eventos') + heading(event.titulo, day(event.inicio_em) + ' a ' + day(event.fim_em), 'Presencial · Gratuito') +
      '<p class="body-copy">' + e(event.descricao) + '</p><div class="section-heading"><h2>Programação</h2><span class="meta">Horário de Manaus</span></div>' +
      (groups.size ? [...groups].map(([date, rows]) => '<h3 class="day-heading">' + e(date) + '</h3><div class="grid">' +
        rows.map((activity) => activityCard(activity, event)).join('') + '</div>').join('') :
        empty('Sem atividades disponíveis', 'A programação será exibida aqui quando estiver disponível.')) +
      pager(activities.paginacao, '/eventos/' + eventId),
  };
}

async function findActiveRegistration(activityId, signal) {
  for (const state of ['confirmada', 'em_espera']) {
    let page = 1;
    let total;
    do {
      const result = await api('/me/inscricoes?limite=100&estado=' + state + '&pagina=' + page, { signal });
      const found = result.dados.find((item) => item.atividade.id === activityId);
      if (found) return found;
      total = result.paginacao.total;
      page++;
    } while ((page - 1) * 100 < total);
  }
  return null;
}

export async function activityView({ params, user, signal }) {
  const [eventId, activityId] = params;
  const [activityResult, eventResult, registration] = await Promise.all([
    api('/eventos/' + eventId + '/atividades/' + activityId, { signal }),
    api('/eventos/' + eventId, { signal }),
    user?.perfil === 'aluno' ? findActiveRegistration(activityId, signal) : null,
  ]);
  const activity = activityResult.dados;
  const image = activityImage(activity, eventResult.dados);
  const now = Date.now();
  const open = now >= Date.parse(activity.inscricoes_abrem_em) && now < Date.parse(activity.inscricoes_encerram_em)
    && now < Date.parse(activity.inicio_em);
  let action;
  if (registration) {
    action = badge(registration.estado) + '<p style="margin-top:1rem">' +
      (registration.estado === 'em_espera' ? 'Você está na lista de espera. A confirmação será informada em suas notificações.' : 'Sua inscrição está confirmada.') +
      '</p>' + link('/inscricoes', 'Ver minhas inscrições');
  } else if (!open) {
    action = '<p class="notice warning">' + (now < Date.parse(activity.inscricoes_abrem_em)
      ? 'As inscrições ainda não começaram.' : 'O período de inscrição está encerrado.') + '</p>';
  } else if (!user) {
    action = link('/entrar?retorno=' + encodeURIComponent('/eventos/' + eventId + '/atividades/' + activityId), 'Entrar para participar', '');
  } else if (user.perfil !== 'aluno') {
    action = '<p class="muted">As inscrições são destinadas às contas de aluno.</p>';
  } else {
    action = '<button class="button" data-action="enroll" data-event="' + e(eventId) + '" data-activity="' + e(activityId) + '">' +
      (activity.vagas_disponiveis === 0 ? 'Entrar na lista de espera' : 'Confirmar inscrição') + '</button>';
  }
  return {
    title: activity.titulo,
    html: back('/eventos/' + eventId, 'Programação do evento') + heading(activity.titulo, eventResult.dados.titulo, activity.tipo) +
      '<div class="detail-layout"><section>' +
      (image ? '<img class="detail-image" src="' + e(image) + '" alt="Imagem de ' + e(activity.titulo) + '">' : '') +
      '<dl class="facts"><div><dt>Data e horário</dt><dd>' + e(period(activity.inicio_em, activity.fim_em)) +
      '</dd></div><div><dt>Local</dt><dd>' + e(activity.local) + '</dd></div><div><dt>Responsável</dt><dd>' + e(activity.ministrante) +
      '</dd></div><div><dt>Participação</dt><dd>' + e(vacancies(activity)) + '</dd></div></dl><h2>Sobre a atividade</h2><p class="body-copy" style="margin-top:1rem">' +
      e(activity.descricao) + '</p></section><aside class="panel registration-box"><h2>Inscrições</h2><dl class="facts"><div><dt>Início</dt><dd>' +
      e(when(activity.inscricoes_abrem_em)) + '</dd></div><div><dt>Encerramento</dt><dd>' + e(when(activity.inscricoes_encerram_em)) +
      '</dd></div></dl>' + action + '</aside></div>',
  };
}

export function stateFilter(current, type = 'mine') {
  const values = type === 'owner' ? ['todas', 'confirmada', 'em_espera', 'cancelada', 'encerrada'] : ['', 'confirmada', 'em_espera', 'cancelada', 'encerrada'];
  const names = { '': 'Todas as inscrições', todas: 'Todas as inscrições', confirmada: 'Confirmadas', em_espera: 'Lista de espera', cancelada: 'Canceladas', encerrada: 'Encerradas' };
  return '<label class="filter">Situação<select data-filter="estado">' + values.map((value) => '<option value="' + e(value) + '"' +
    (current === value ? ' selected' : '') + '>' + names[value] + '</option>').join('') + '</select></label>';
}

export async function mineView({ query, signal }) {
  const filter = query.get('estado') || '';
  const params = new URLSearchParams({ pagina: query.get('pagina') || '1' });
  if (filter) params.set('estado', filter);
  const result = await api('/me/inscricoes?' + params, { signal });
  return {
    title: 'Minhas inscrições',
    html: heading('Minhas inscrições', 'Acompanhe suas confirmações e solicitações em espera.') + stateFilter(filter) +
      '<div class="section-heading"><h2>Suas atividades</h2></div>' +
      (result.dados.length ? '<div class="grid">' + result.dados.map((item) => '<article class="card">' +
        badge(item.estado) + '<h3>' + e(item.atividade.titulo) + '</h3><p class="meta">' + e(item.evento.titulo) +
        '</p><p>' + e(period(item.atividade.inicio_em, item.atividade.fim_em)) + '</p><p class="meta">' + e(item.atividade.local) +
        '</p>' + (item.motivo_encerramento ? '<p class="meta">' +
          (item.motivo_encerramento === 'CONFLITO_DE_HORARIO' ? 'Solicitação encerrada por conflito de horário.' : 'A atividade começou e a solicitação foi encerrada.') + '</p>' : '') +
        (item.motivo_cancelamento ? '<p class="meta">' + e(item.motivo_cancelamento) + '</p>' : '') +
        '<div class="actions">' + link('/inscricoes/' + item.id, 'Ver inscrição') +
        (['confirmada', 'em_espera'].includes(item.estado) && Date.now() < Date.parse(item.atividade.inicio_em)
          ? '<button class="button danger" data-action="cancel-registration" data-id="' + e(item.id) + '" data-title="' + e(item.atividade.titulo) + '">Cancelar inscrição</button>' : '') +
        '</div></article>').join('') + '</div>' : empty('Nenhuma inscrição encontrada', 'Explore a programação para escolher sua próxima atividade.', link('/eventos', 'Explorar eventos'))) +
      pager(result.paginacao, '/inscricoes', filter ? { estado: filter } : {}),
  };
}

export async function registrationView({ params, signal }) {
  const item = (await api('/me/inscricoes/' + params[0], { signal })).dados;
  return {
    title: 'Minha inscrição',
    html: back('/inscricoes', 'Minhas inscrições') + heading(item.atividade.titulo, item.evento.titulo) +
      '<section class="panel">' + badge(item.estado) + '<dl class="facts"><div><dt>Data e horário</dt><dd>' +
      e(period(item.atividade.inicio_em, item.atividade.fim_em)) + '</dd></div><div><dt>Local</dt><dd>' + e(item.atividade.local) +
      '</dd></div><div><dt>Solicitação registrada</dt><dd>' + e(when(item.criado_em)) + '</dd></div>' +
      (item.confirmado_em ? '<div><dt>Confirmação</dt><dd>' + e(when(item.confirmado_em)) + '</dd></div>' : '') + '</dl>' +
      (item.motivo_cancelamento ? '<p>' + e(item.motivo_cancelamento) + '</p>' : '') +
      (item.motivo_encerramento ? '<p>' + (item.motivo_encerramento === 'ATIVIDADE_INICIADA' ? 'A atividade começou e a solicitação em espera foi encerrada.' : 'Solicitação encerrada por conflito de horário.') + '</p>' : '') +
      (['confirmada', 'em_espera'].includes(item.estado) && Date.now() < Date.parse(item.atividade.inicio_em)
        ? '<div class="actions"><button class="button danger" data-action="cancel-registration" data-id="' + e(item.id) +
          '" data-title="' + e(item.atividade.titulo) + '">Cancelar inscrição</button></div>' : '') + '</section>',
  };
}

export async function notificationsView({ query, signal }) {
  const result = await api('/me/notificacoes?pagina=' + encodeURIComponent(query.get('pagina') || '1'), { signal });
  return {
    title: 'Notificações',
    html: heading('Notificações', 'Novidades sobre suas solicitações em espera.') +
      (result.dados.length ? '<div class="list-stack">' + result.dados.map((item) => '<article class="card' + (item.lido_em ? '' : ' not-read') +
        '"><h2>Sua vaga foi confirmada</h2><p>Uma vaga foi liberada e sua inscrição saiu da lista de espera.</p><p class="meta">' +
        e(when(item.criado_em)) + (item.lido_em ? ' · Lida' : ' · Não lida') + '</p><div class="actions">' +
        link('/inscricoes/' + item.inscricao_id, 'Ver inscrição') +
        (!item.lido_em ? '<button class="button secondary" data-action="read-notification" data-id="' + e(item.id) + '">Marcar como lida</button>' : '') +
        '</div></article>').join('') + '</div>' : empty('Tudo em dia', 'Quando uma vaga da lista de espera for sua, a confirmação aparecerá aqui.')) +
      pager(result.paginacao, '/notificacoes'),
  };
}
