const { HttpError } = require('../../utils/http');

const eventFields = { titulo: 160, descricao: Infinity, inicio_em: 'date', fim_em: 'date' };
const activityFields = {
  ...eventFields,
  tipo: 60, local: 160, ministrante: 120, capacidade: 'capacity',
  inscricoes_abrem_em: 'date', inscricoes_encerram_em: 'date',
};

function invalid(message) {
  return new HttpError(422, 'DADOS_INVALIDOS', message);
}

function validateFields(body, activity, patch) {
  const fields = activity ? activityFields : eventFields;
  const removeField = activity ? 'remover_imagem' : 'remover_logo';
  if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some((key) => !Object.hasOwn(fields, key) && !(patch && key === removeField))
      || (!patch && Object.keys(fields).some((key) => !Object.hasOwn(body, key)))) {
    throw invalid('Confira os campos obrigatórios do formulário.');
  }
  const result = {};
  for (const [key, value] of Object.entries(body)) {
    if (key === removeField) {
      if (value !== true) throw invalid('A remoção de imagem deve receber true.');
    } else if (fields[key] === 'date') {
      if (typeof value !== 'string'
          || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(value)
          || !Number.isFinite(Date.parse(value))) {
        throw invalid('Informe datas válidas com horário e fuso explícito.');
      }
      const year = Number(value.slice(0, 4));
      const month = Number(value.slice(5, 7));
      const day = Number(value.slice(8, 10));
      const calendar = new Date(0);
      calendar.setUTCFullYear(year, month, 0);
      if (year < 1 || month < 1 || month > 12 || day < 1 || day > calendar.getUTCDate()) {
        throw invalid('Informe um dia válido no calendário.');
      }
      result[key] = new Date(value);
    } else if (fields[key] === 'capacity') {
      if (value !== null && (!Number.isInteger(value) || value < 1 || value > 2147483647)) {
        throw invalid('A capacidade deve ser um inteiro positivo ou null para atividade aberta.');
      }
      result[key] = value;
    } else {
      if (typeof value !== 'string' || !value.trim() || value.trim().length > fields[key]) {
        throw invalid('Preencha os textos obrigatórios dentro dos limites permitidos.');
      }
      result[key] = value.trim();
    }
  }
  return result;
}

function validatePeriod(record, event) {
  if (record.inicio_em >= record.fim_em) throw invalid('O início deve ser anterior ao término.');
  if (event && (record.inicio_em < event.inicio_em || record.fim_em > event.fim_em)) {
    throw invalid('A atividade deve estar dentro do período do evento.');
  }
  if (event && (record.inscricoes_abrem_em >= record.inscricoes_encerram_em
      || record.inscricoes_encerram_em > record.inicio_em)) {
    throw invalid('Confira o período de inscrição. Ele deve terminar até o início da atividade.');
  }
}

function uuid(value) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)) {
    throw new HttpError(400, 'REQUISICAO_INVALIDA', 'Identificador inválido.');
  }
  return value;
}

function pagination(query, owner, states = ['rascunho', 'publicado', 'cancelado']) {
  const allowed = owner ? ['pagina', 'limite', 'estado'] : ['pagina', 'limite'];
  if (Object.keys(query).some((key) => !allowed.includes(key))) {
    throw new HttpError(400, 'REQUISICAO_INVALIDA', 'Filtro desconhecido.');
  }
  const page = query.pagina === undefined ? 1 : Number(query.pagina);
  const limit = query.limite === undefined ? 20 : Number(query.limite);
  if ((query.pagina !== undefined && !/^[1-9]\d*$/.test(query.pagina))
      || (query.limite !== undefined && !/^[1-9]\d*$/.test(query.limite))
      || !Number.isSafeInteger(page) || !Number.isInteger(limit) || limit < 1 || limit > 100
      || !Number.isSafeInteger((page - 1) * limit)) {
    throw new HttpError(400, 'REQUISICAO_INVALIDA', 'Paginação inválida.');
  }
  if (query.estado !== undefined && !states.includes(query.estado)) {
    throw new HttpError(400, 'REQUISICAO_INVALIDA', 'Estado inválido.');
  }
  return { page, limit, state: query.estado };
}

module.exports = { validateFields, validatePeriod, uuid, pagination, invalid };
