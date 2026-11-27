import { toInstant } from './ui.js';

export function rememberInitialValues(form) {
  for (const input of form.elements) {
    if (input.name) input.dataset.initialValue = input.value;
  }
}

export function resourcePayload(form) {
  const activity = form.dataset.kind === 'atividade';
  const editing = form.dataset.method === 'PATCH';
  const dates = ['inicio_em', 'fim_em', ...(activity ? ['inscricoes_abrem_em', 'inscricoes_encerram_em'] : [])];
  const fields = ['titulo', 'descricao', ...dates, ...(activity ? ['tipo', 'local', 'ministrante'] : [])];
  const data = {};
  for (const name of fields) {
    const input = form.elements[name];
    if (!editing || input.value !== input.dataset.initialValue) {
      data[name] = dates.includes(name) ? toInstant(input.value) : input.value;
    }
  }
  if (activity) {
    const unlimited = form.elements.sem_limite;
    const capacity = form.elements.capacidade;
    if (!editing || unlimited.checked !== unlimited.defaultChecked
        || (!unlimited.checked && capacity.value !== capacity.dataset.initialValue)) {
      data.capacidade = unlimited.checked ? null : Number(capacity.value);
    }
  }
  const remove = Boolean(form.elements.remover?.checked);
  const file = form.elements.arquivo.files[0];
  if (remove && file) throw new Error('Escolha remover a imagem ou enviar uma substituição.');
  if (remove) data[activity ? 'remover_imagem' : 'remover_logo'] = true;
  if (!file) return Object.keys(data).length ? data : null;
  const multipart = new FormData();
  multipart.append('dados', JSON.stringify(data));
  multipart.append(activity ? 'imagem' : 'logo', file);
  return multipart;
}
