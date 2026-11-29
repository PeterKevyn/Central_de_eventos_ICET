const { test } = require('node:test');
const assert = require('node:assert/strict');

test('formulário preserva horários não alterados e envia imagem com os dados', async () => {
  const { resourcePayload, rememberInitialValues } = await import('../public/js/forms.js');
  const { toInstant, escape } = await import('../public/js/ui.js');
  const values = {
    titulo: 'Palestra', descricao: 'Descrição', tipo: 'Palestra', local: 'Sala 1', ministrante: 'Pessoa',
    inicio_em: '2027-03-18T09:00', fim_em: '2027-03-18T10:00',
    inscricoes_abrem_em: '2027-03-01T08:00', inscricoes_encerram_em: '2027-03-18T09:00',
    capacidade: '20', sem_limite: 'on', arquivo: '',
  };
  const elements = Object.entries(values).map(([name, value]) => ({
    name, value, defaultValue: value, dataset: {}, files: [], checked: false, defaultChecked: false,
  }));
  for (const input of elements) elements[input.name] = input;
  // O navegador normaliza os segundos zero ao abrir um input datetime-local.
  elements.inicio_em.defaultValue = '2027-03-18T09:00:00';
  const form = { dataset: { kind: 'atividade', method: 'PATCH' }, elements };
  rememberInitialValues(form);
  assert.equal(resourcePayload(form), null);
  elements.capacidade.value = '22';
  assert.deepEqual(resourcePayload(form), { capacidade: 22 });
  elements.inicio_em.value = '2027-03-18T09:30';
  assert.deepEqual(resourcePayload(form), { capacidade: 22, inicio_em: '2027-03-18T09:30:00-04:00' });
  elements.sem_limite.checked = true;
  assert.equal(resourcePayload(form).capacidade, null);
  elements.arquivo.files = [new File([Buffer.from('arquivo-de-teste')], 'palestra.png', { type: 'image/png' })];
  const multipart = resourcePayload(form);
  assert.ok(multipart instanceof FormData);
  assert.equal(multipart.get('imagem').name, 'palestra.png');
  assert.equal(JSON.parse(multipart.get('dados')).capacidade, null);
  elements.remover = { checked: true };
  assert.throws(() => resourcePayload(form), /remover a imagem ou enviar uma substituição/);
  assert.equal(toInstant('2027-03-18T09:00:45'), '2027-03-18T09:00:45-04:00');
  assert.equal(escape('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
});

test('a conta autorizada mostra o código temporário sem exigir envio de e-mail', async () => {
  const { accountView } = await import('../public/js/account-views.js');
  const user = {
    nome: 'Aluno', email: 'aluno@example.test', perfil: 'aluno',
    ativacao_organizador_disponivel: true, codigo_organizador_temporario: 'org123',
  };
  const temporary = accountView({ user }).html;
  assert.match(temporary, /org123/);
  assert.doesNotMatch(temporary, /data-action="send-code"/);
  const normal = accountView({ user: { ...user, codigo_organizador_temporario: null } }).html;
  assert.match(normal, /data-action="send-code"/);
  assert.doesNotMatch(normal, /org123/);
});

test('cartões omitem capas vazias e atividades priorizam imagem própria ou logo do evento', async () => {
  const { eventCard, activityCard, activityImage, activityView } = await import('../public/js/event-views.js');
  const event = {
    id: 'evento-teste', titulo: 'Evento', descricao: 'Descrição',
    inicio_em: '2027-03-18T08:00:00Z', fim_em: '2027-03-18T18:00:00Z', possui_logo: false,
  };
  const activity = {
    id: 'atividade-teste', titulo: 'Palestra', descricao: 'Descrição', tipo: 'Palestra',
    local: 'Sala', ministrante: 'Pessoa', inicio_em: '2027-03-18T09:00:00Z',
    fim_em: '2027-03-18T10:00:00Z', inscricoes_abrem_em: '2027-03-01T08:00:00Z',
    inscricoes_encerram_em: '2027-03-18T09:00:00Z', capacidade: null, possui_imagem: false,
  };
  assert.doesNotMatch(eventCard(event), /event-cover|<img/);
  assert.doesNotMatch(activityCard(activity, event), /event-cover|<img/);
  const withLogo = { ...event, possui_logo: true };
  assert.match(eventCard(withLogo), /event-cover/);
  assert.equal(activityImage(activity, withLogo), '/api/v1/eventos/evento-teste/logo');
  assert.match(activityCard(activity, withLogo), /src="\/api\/v1\/eventos\/evento-teste\/logo"/);
  assert.equal(activityImage({ ...activity, possui_imagem: true }, withLogo),
    '/api/v1/eventos/evento-teste/atividades/atividade-teste/imagem');
  assert.equal(activityImage(activity, withLogo, true), '/api/v1/organizador/eventos/evento-teste/logo');
  const originalFetch = global.fetch;
  try {
    let currentEvent = withLogo;
    let currentActivity = activity;
    global.fetch = async (url) => new Response(JSON.stringify({
      dados: url.includes('/atividades/') ? currentActivity : currentEvent,
    }), { headers: { 'Content-Type': 'application/json' } });
    const context = { params: [event.id, activity.id], user: null };
    assert.match((await activityView(context)).html, /src="\/api\/v1\/eventos\/evento-teste\/logo"/);
    currentActivity = { ...activity, possui_imagem: true };
    assert.match((await activityView(context)).html, /src="\/api\/v1\/eventos\/evento-teste\/atividades\/atividade-teste\/imagem"/);
    currentActivity = activity;
    currentEvent = event;
    assert.doesNotMatch((await activityView(context)).html, /<img/);
  } finally {
    global.fetch = originalFetch;
  }
});

test('histórico oferece acesso aos inscritos e mantém a navegação de retorno', async () => {
  const { eventCard } = await import('../public/js/event-views.js');
  const { historyEventView, rosterView } = await import('../public/js/manage-views.js');
  const event = {
    id: 'evento-teste', titulo: 'Evento excluído', descricao: 'Descrição', estado: 'cancelado',
    inicio_em: '2027-03-18T08:00:00Z', fim_em: '2027-03-18T18:00:00Z',
    excluido_em: '2027-03-19T08:00:00Z', possui_logo: true,
  };
  const activity = {
    id: 'atividade-teste', titulo: 'Atividade excluída', estado: 'cancelado', local: 'Auditório',
    inicio_em: event.inicio_em, fim_em: event.fim_em, excluido_em: event.excluido_em,
  };
  const card = eventCard(event, true, true);
  assert.match(card, /#\/organizador\/historico\/eventos\/evento-teste/);
  assert.match(card, /Excluído em/);
  assert.doesNotMatch(card, /<img/);
  const originalFetch = global.fetch;
  try {
    global.fetch = async (url) => {
      let result = { dados: event };
      if (url.includes('/atividades')) {
        result = { dados: [activity], paginacao: { pagina: 1, limite: 20, total: 1 } };
      }
      if (url.includes('/inscricoes')) {
        const search = new URL(url, 'http://localhost').searchParams;
        const state = search.get('estado');
        const page = Number(search.get('pagina'));
        result = {
          dados: [{ aluno: { id: 'aluno', nome: 'Pessoa ' + state }, estado: state, criado_em: event.inicio_em }],
          paginacao: { pagina: page, limite: 20, total: state === 'em_espera' ? 45 : 1 },
        };
      }
      return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } });
    };
    const historical = await historyEventView({ params: [event.id], query: new URLSearchParams() });
    assert.match(historical.html, /Consultar inscritos/);
    assert.match(historical.html, /estado=todas&amp;historico=1/);
    assert.doesNotMatch(historical.html, /data-action=|\/editar/);
    const roster = await rosterView({ params: [event.id, activity.id], query: new URLSearchParams('historico=1&estado=todas&pagina_em_espera=2') });
    assert.match(roster.html, /Voltar ao histórico do evento/);
    assert.match(roster.html, /#\/organizador\/historico\/eventos\/evento-teste/);
    assert.match(roster.html, /Inscrições confirmadas \(1\).*Pessoa confirmada.*Lista de espera \(45\).*21º.*Pessoa em_espera/s);
    assert.match(roster.html, /historico=1&amp;estado=todas&amp;pagina_em_espera=3/);
    assert.match(roster.html, /Inscrições canceladas \(1\).*Pessoa cancelada/s);
  } finally {
    global.fetch = originalFetch;
  }
});
