import { api } from './api.js';
import { heading, escape as e, link, back, badge, vacancies, day, when, period, empty, pager, localInput } from './ui.js';
import { eventCard, stateFilter, activityImage } from './event-views.js';

export async function organizerView({ query, signal }) {
  const state = query.get('estado') || '';
  const params = new URLSearchParams({ pagina: query.get('pagina') || '1' });
  if (state) params.set('estado', state);
  const result = await api('/organizador/eventos?' + params, { signal });
  return {
    title: 'Meus eventos',
    html: '<div class="row">' + heading('Meus eventos', 'Organize a programação e acompanhe os participantes.', 'Organizador') +
      '<div class="actions">' + link('/organizador/historico', 'Histórico') + link('/organizador/eventos/novo', 'Criar evento', '') + '</div></div>' +
      '<label class="filter">Situação<select data-filter="estado">' +
      [['', 'Todos os eventos'], ['rascunho', 'Rascunhos'], ['publicado', 'Publicados'], ['cancelado', 'Cancelados']].map(([value, label]) =>
        '<option value="' + value + '"' + (state === value ? ' selected' : '') + '>' + label + '</option>').join('') +
      '</select></label><div class="section-heading"><h2>Eventos sob sua gestão</h2></div>' +
      (result.dados.length ? '<div class="grid catalog">' + result.dados.map((event) => eventCard(event, true)).join('') + '</div>' :
        empty('Nenhum evento encontrado', 'Crie um evento para começar a organizar sua programação.')) +
      pager(result.paginacao, '/organizador', state ? { estado: state } : {}),
  };
}

export async function historyView({ query, signal }) {
  const result = await api('/organizador/historico/eventos?pagina=' + encodeURIComponent(query.get('pagina') || '1'), { signal });
  return {
    title: 'Histórico de eventos',
    html: back('/organizador', 'Meus eventos') +
      heading('Histórico de eventos', 'Consulte seus eventos e inscrições, incluindo os registros cancelados e excluídos.') +
      (result.dados.length ? '<div class="grid catalog">' + result.dados.map((event) => eventCard(event, true, true)).join('') + '</div>' :
        empty('Nenhum evento no histórico', 'Os eventos que você criar poderão ser consultados aqui.')) +
      pager(result.paginacao, '/organizador/historico'),
  };
}

export async function historyEventView({ params, query, signal }) {
  const eventId = params[0];
  const endpoint = '/organizador/historico/eventos/' + eventId;
  const [eventResult, activityResult] = await Promise.all([
    api(endpoint, { signal }),
    api(endpoint + '/atividades?pagina=' + encodeURIComponent(query.get('pagina') || '1'), { signal }),
  ]);
  const event = eventResult.dados;
  return {
    title: 'Histórico · ' + event.titulo,
    html: back('/organizador/historico', 'Histórico de eventos') + heading(event.titulo,
      day(event.inicio_em) + ' a ' + day(event.fim_em), 'Histórico') +
      '<section class="panel">' + badge(event.estado) +
      (event.excluido_em ? '<p class="meta" style="margin-top:1rem">Excluído em ' + e(when(event.excluido_em)) + '</p>' : '') +
      '<p class="body-copy" style="margin-top:1rem">' + e(event.descricao) + '</p></section>' +
      '<div class="section-heading"><h2>Atividades e inscrições</h2></div>' +
      (activityResult.dados.length ? '<div class="list-stack">' + activityResult.dados.map((activity) =>
        '<article class="card">' + badge(activity.estado) + '<h3>' + e(activity.titulo) + '</h3><p class="meta">' +
        e(period(activity.inicio_em, activity.fim_em)) + ' · ' + e(activity.local) + '</p>' +
        (activity.excluido_em ? '<p class="meta">Excluída em ' + e(when(activity.excluido_em)) + '</p>' : '') +
        '<div class="actions">' + link('/organizador/eventos/' + eventId + '/atividades/' + activity.id + '/inscritos?estado=todas&historico=1',
          'Consultar inscritos') + '</div></article>').join('') + '</div>' :
        empty('Sem atividades registradas', 'Este evento não possui atividades para consultar.')) +
      pager(activityResult.paginacao, endpoint),
  };
}

function managementActions(endpoint, state, title, event = false) {
  return '<div class="actions">' +
    (state === 'rascunho' ? '<button class="button" data-action="publish" data-endpoint="' + e(endpoint) + '">Publicar ' + (event ? 'evento' : 'atividade') + '</button>' : '') +
    (state !== 'cancelado' ? '<button class="button danger" data-action="cancel-resource" data-endpoint="' + e(endpoint) +
      '" data-title="' + e(title) + '">Cancelar ' + (event ? 'evento' : 'atividade') + '</button>' : '') +
    '<button class="button danger" data-action="delete-resource" data-endpoint="' + e(endpoint) + '" data-title="' + e(title) + '">Excluir</button></div>';
}

export async function manageEventView({ params, query, signal }) {
  const eventId = params[0];
  const endpoint = '/organizador/eventos/' + eventId;
  const [eventResult, activityResult, summary] = await Promise.all([
    api(endpoint, { signal }),
    api(endpoint + '/atividades?pagina=' + encodeURIComponent(query.get('pagina') || '1'), { signal }),
    api(endpoint + '/resumo-inscricoes', { signal }),
  ]);
  const event = eventResult.dados;
  return {
    title: event.titulo,
    html: back('/organizador', 'Meus eventos') + '<div class="row">' + heading(event.titulo, day(event.inicio_em) + ' a ' + day(event.fim_em)) +
      badge(event.estado) + '</div><section class="panel"><p class="body-copy">' + e(event.descricao) +
      '</p><p class="meta" style="margin-top:1rem">' + summary.dados.participantes_distintos +
      (summary.dados.participantes_distintos === 1 ? ' participante distinto confirmado' : ' participantes distintos confirmados') + '</p>' +
      (event.estado !== 'cancelado' ? '<div class="actions">' + link(endpoint + '/editar', 'Editar evento') +
        link(endpoint + '/atividades/nova', 'Adicionar atividade') + '</div>' : '') +
      managementActions(endpoint, event.estado, event.titulo, true) + '</section>' +
      '<div class="section-heading"><h2>Atividades</h2><span class="meta">' + activityResult.paginacao.total + ' no evento</span></div>' +
      (activityResult.dados.length ? '<div class="list-stack">' + activityResult.dados.map((activity) => {
        const path = endpoint + '/atividades/' + activity.id;
        const image = activityImage(activity, event, true);
        return '<article class="card event-card">' +
          (image ? '<div class="event-cover"><img src="' + e(image) + '" alt="Imagem de ' + e(activity.titulo) + '" loading="lazy"></div>' : '') +
          '<div class="event-body">' + badge(activity.estado) + '<h3>' + e(activity.titulo) +
          '</h3><p class="meta">' + e(period(activity.inicio_em, activity.fim_em)) + ' · ' + e(activity.local) +
          '</p><p>' + e(vacancies(activity)) + '</p><div class="actions">' +
          link(path + '/inscritos', 'Inscritos e lista de espera') +
          (activity.estado !== 'cancelado' && event.estado !== 'cancelado' ? link(path + '/editar', 'Editar atividade') : '') + '</div>' +
          (event.estado !== 'cancelado' ? managementActions(path, activity.estado, activity.titulo) : '') + '</div></article>';
      }).join('') + '</div>' : empty('Adicione a programação', 'O evento precisa de uma atividade publicada para ser publicado.')) +
      pager(activityResult.paginacao, endpoint),
  };
}

function textField(name, label, value, max, required = true) {
  return '<label>' + label + '<input name="' + name + '" value="' + e(value) + '"' + (required ? ' required' : '') +
    (max ? ' maxlength="' + max + '"' : '') + '></label>';
}

function dateField(name, label, value) {
  return '<label>' + label + '<input type="datetime-local" step="60" min="0001-01-01T00:00" max="9999-12-31T23:59" name="' + name + '" value="' + e(localInput(value).slice(0, 16)) + '" required></label>';
}

export async function editorView({ params, signal, activity = false, editing = false }) {
  const eventId = params[0];
  const activityId = params[1];
  const endpoint = activity ? '/organizador/eventos/' + eventId + '/atividades' + (editing ? '/' + activityId : '')
    : '/organizador/eventos' + (editing ? '/' + eventId : '');
  const row = editing ? (await api(endpoint, { signal })).dados : {};
  const parent = activity ? (await api('/organizador/eventos/' + eventId, { signal })).dados : null;
  const returnPath = eventId ? '/organizador/eventos/' + eventId : '/organizador';
  const noun = activity ? 'atividade' : 'evento';
  const readonly = row.estado === 'cancelado' || parent?.estado === 'cancelado';
  if (readonly) {
    return { title: 'Edição indisponível', html: back(returnPath, 'Voltar ao evento') + empty('Este registro foi cancelado', 'Você pode consultar os dados na área de gestão.') };
  }
  const imageFlag = activity ? row.possui_imagem : row.possui_logo;
  const previewImage = activity ? activityImage(row, parent, true) : editing && imageFlag ? '/api/v1' + endpoint + '/logo' : '';
  const currentImage = previewImage ? '<img class="detail-image" src="' + e(previewImage) + '" alt="Imagem atual">' : '';
  return {
    title: (editing ? 'Editar ' : 'Criar ') + noun,
    html: back(returnPath, activity || editing ? 'Voltar ao evento' : 'Meus eventos') +
      '<section class="panel form-panel">' + heading((editing ? 'Editar ' : 'Criar ') + noun, parent?.titulo || 'Preencha os dados do seu evento.') +
      '<form data-form="resource" data-kind="' + noun + '" data-method="' + (editing ? 'PATCH' : 'POST') +
      '" data-endpoint="' + e(endpoint) + '" data-event="' + e(eventId || '') + '">' +
      textField('titulo', 'Título', row.titulo || '', 160) +
      '<label>Descrição<textarea name="descricao" rows="5" required>' + e(row.descricao || '') + '</textarea></label>' +
      (activity ? '<div class="form-grid">' + textField('tipo', 'Tipo de atividade', row.tipo || '', 60) +
        textField('ministrante', 'Responsável ou ministrante', row.ministrante || '', 120) + '</div>' +
        textField('local', 'Local', row.local || '', 160) : '') +
      '<p class="hint">Informe os horários de Manaus (UTC−4).</p><div class="form-grid">' +
      dateField('inicio_em', 'Início ' + (activity ? 'da atividade' : 'do evento'), row.inicio_em) +
      dateField('fim_em', 'Término ' + (activity ? 'da atividade' : 'do evento'), row.fim_em) + '</div>' +
      (parent ? '<p class="hint">Período do evento: ' + e(when(parent.inicio_em)) + ' até ' + e(when(parent.fim_em)) + '.</p>' : '') +
      (activity ? '<h2>Inscrições</h2><div class="form-grid">' +
        dateField('inscricoes_abrem_em', 'Abertura das inscrições', row.inscricoes_abrem_em) +
        dateField('inscricoes_encerram_em', 'Encerramento das inscrições', row.inscricoes_encerram_em) + '</div>' +
        '<p class="hint">As inscrições podem terminar até o horário de início da atividade.</p>' +
        '<label class="check"><input name="sem_limite" type="checkbox"' + (editing && row.capacidade === null ? ' checked' : '') + '>Atividade aberta, sem limite de participantes</label>' +
        '<label>Capacidade<input type="number" name="capacidade" min="1" max="2147483647" step="1" value="' + e(row.capacidade ?? '') +
        '"' + (editing && row.capacidade === null ? ' disabled' : ' required') + '></label>' +
        '<p class="hint">Ao ampliar as vagas, as solicitações em espera são atendidas automaticamente.</p>' : '') +
      '<h2>' + (activity ? 'Foto ou logo' : 'Logo do evento') + ' <span class="meta">(opcional)</span></h2>' + currentImage +
      (activity && parent.possui_logo && !imageFlag ? '<p class="hint">A logo do evento será exibida enquanto a atividade estiver sem imagem própria.</p>' : '') +
      '<label>Arquivo de imagem<input type="file" name="arquivo" accept="image/jpeg,image/png,.jpg,.jpeg,.png"><small>Formatos JPEG e PNG.</small></label>' +
      (imageFlag ? '<label class="check"><input type="checkbox" name="remover">Remover imagem atual</label>' : '') +
      '<p class="form-feedback" role="alert" tabindex="-1"></p><div class="actions"><button class="button" type="submit">' +
      (editing ? 'Salvar alterações' : 'Criar ' + noun) + '</button>' + link(returnPath, 'Voltar') + '</div></form></section>',
  };
}

const rosterGroups = [
  { state: 'confirmada', title: 'Inscrições confirmadas', emptyText: 'Nenhuma inscrição confirmada.' },
  { state: 'em_espera', title: 'Lista de espera', emptyText: 'Ninguém está aguardando uma vaga.' },
  { state: 'cancelada', title: 'Inscrições canceladas', emptyText: 'Nenhuma inscrição cancelada.' },
  { state: 'encerrada', title: 'Solicitações encerradas', emptyText: 'Nenhuma solicitação encerrada.' },
];

function rosterSection(group, result, route, query, pageKey) {
  const { pagina, limite, total } = result.paginacao;
  const waiting = group.state === 'em_espera';
  const rows = result.dados.map((item, index) => '<tr>' +
    (waiting ? '<td>' + ((pagina - 1) * limite + index + 1) + 'º</td>' : '') +
    '<td>' + e(item.aluno.nome) + '</td><td class="identifier">' + e(item.aluno.id) +
    '</td><td>' + e(when(item.criado_em)) + '</td></tr>').join('');
  const label = 'grupo-' + group.state;
  return '<section aria-labelledby="' + label + '"><div class="section-heading"><h2 id="' + label + '">' +
    group.title + ' (' + total + ')</h2></div>' +
    (rows ? '<div class="table-wrap"><table aria-labelledby="' + label + '"><thead><tr>' +
      (waiting ? '<th scope="col">Posição na fila</th>' : '') +
      '<th scope="col">Aluno</th><th scope="col">ID do aluno</th><th scope="col">Solicitação</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p class="muted">' + group.emptyText + '</p>') +
    (total > limite ? pager(result.paginacao, route, query, pageKey) : '') + '</section>';
}

export async function rosterView({ params, query, signal }) {
  const [eventId, activityId] = params;
  const endpoint = '/organizador/eventos/' + eventId + '/atividades/' + activityId;
  const state = query.get('estado') || 'todas';
  const historical = query.get('historico') === '1';
  const groups = state === 'todas' ? rosterGroups : rosterGroups.filter(group => group.state === state);
  if (!groups.length) throw new Error('Situação de inscrição inválida.');
  const sections = await Promise.all(groups.map(async group => {
    const pageKey = state === 'todas' ? 'pagina_' + group.state : 'pagina';
    const result = await api(endpoint + '/inscricoes?' + new URLSearchParams({
      estado: group.state, pagina: query.get(pageKey) || '1',
    }), { signal });
    if (state === 'todas' && !result.paginacao.total && ['cancelada', 'encerrada'].includes(group.state)) return '';
    return rosterSection(group, result, endpoint + '/inscritos', query, pageKey);
  }));
  return {
    title: 'Inscritos e lista de espera',
    html: back((historical ? '/organizador/historico/eventos/' : '/organizador/eventos/') + eventId,
      historical ? 'Voltar ao histórico do evento' : 'Voltar ao evento') +
      heading('Inscritos e lista de espera', 'Participantes da atividade selecionada.') +
      stateFilter(state, 'owner') + sections.join(''),
  };
}
