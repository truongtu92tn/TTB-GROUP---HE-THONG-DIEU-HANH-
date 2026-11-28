export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: string[],
    public readonly traceId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const rawBase = import.meta.env.BASE_URL || '/';
export const BASE_PATH = rawBase === '/' ? '' : rawBase.replace(/\/+$/, '');

let csrfToken = '';

export function setCsrfToken(token: string): void {
  csrfToken = token || '';
}

export function getCsrfToken(): string {
  return csrfToken;
}

export function apiUrl(path: string): string {
  const clean = path.replace(/^\/+/, '');
  return `${BASE_PATH}/api/${clean}`;
}

export async function apiRequest<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(apiUrl(path), {
    method: body !== undefined ? 'POST' : 'GET',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // non-json response
  }

  if (!res.ok) {
    const errMsg = typeof json.error === 'string' ? json.error : `Lỗi HTTP ${res.status}`;
    const errCode = typeof json.code === 'string' ? json.code : `HTTP_${res.status}`;
    const details = Array.isArray(json.details) ? (json.details as string[]) : undefined;
    const traceId = typeof json.traceId === 'string' ? json.traceId : undefined;
    throw new ApiError(res.status, errCode, errMsg, details, traceId);
  }

  return json as T;
}
