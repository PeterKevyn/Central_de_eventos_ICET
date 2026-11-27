export class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api(path, { method = 'GET', body, signal } = {}) {
  const form = body instanceof FormData;
  let response;
  try {
    response = await fetch('/api/v1' + path, {
      method, signal, credentials: 'same-origin',
      headers: body !== undefined && !form ? { 'Content-Type': 'application/json' } : {},
      body: body === undefined || form ? body : JSON.stringify(body),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError(0, 'Não foi possível conectar. Confira sua conexão e tente novamente.');
  }
  const data = response.headers.get('Content-Type')?.includes('application/json') ? await response.json() : null;
  if (!response.ok) {
    throw new ApiError(response.status, data?.erro?.mensagem || 'Não foi possível concluir a operação.', data?.erro?.codigo);
  }
  return data;
}
