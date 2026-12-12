/**
 * Hand-written HTTP client (no codegen in the MVP).
 * - Base URL "/api": same origin (Vite proxy in dev, Vercel rewrite in production).
 * - Access token kept in memory only; refresh token is an httpOnly cookie.
 * - Double-submit CSRF: the readable rollup_csrf cookie is echoed in x-csrf-token on mutations.
 */

export interface ApiErrorBody {
  statusCode: number;
  errorCode: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
  details?: Record<string, unknown>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly errorCode: string;
  readonly fieldErrors?: Record<string, string[]>;
  readonly details?: Record<string, unknown>;

  constructor(body: ApiErrorBody) {
    super(body.message);
    this.status = body.statusCode;
    this.errorCode = body.errorCode;
    this.fieldErrors = body.fieldErrors;
    this.details = body.details;
  }
}

const BASE = '/api';
let accessToken: string | null = null;
let refreshing: Promise<string | null> | null = null;
let onSessionExpired: (() => void) | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function setSessionExpiredHandler(handler: (() => void) | null) {
  onSessionExpired = handler;
}

function csrfToken(): string | null {
  const match = document.cookie.match(/(?:^|;\s*)rollup_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** A list goes as the same key repeated (?uf=CE&uf=PE). */
  query?: Record<string, string | number | boolean | readonly string[] | null | undefined>;
  form?: FormData;
  auth?: boolean;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: RequestOptions['query']) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (Array.isArray(value)) for (const v of value) params.append(key, v);
    else if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return `${BASE}${path}${qs ? `?${qs}` : ''}`;
}

async function raw(path: string, options: RequestOptions): Promise<Response> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.auth !== false && accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (method !== 'GET') {
    const csrf = csrfToken();
    if (csrf) headers['x-csrf-token'] = csrf;
  }
  return fetch(buildUrl(path, options.query), {
    method,
    headers,
    body: options.form ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
    credentials: 'same-origin',
    signal: options.signal,
  });
}

async function toError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as ApiErrorBody;
    if (body && typeof body.message === 'string') return new ApiError({ ...body, statusCode: res.status });
  } catch {
    /* non-JSON error */
  }
  return new ApiError({
    statusCode: res.status,
    errorCode: res.status >= 500 ? 'INTERNAL_ERROR' : 'HTTP_ERROR',
    message: res.status === 0 ? 'Sem conexão com o servidor.' : 'Não foi possível concluir a operação.',
  });
}

export async function refreshSession(): Promise<{
  accessToken: string;
  user: SessionUser;
} | null> {
  // The CSRF cookie only exists while a session does; without it there is nothing to refresh.
  if (!csrfToken()) return null;
  const res = await raw('/auth/refresh', { method: 'POST', auth: false });
  if (!res.ok) return null;
  const data = (await res.json()) as { accessToken: string; user: SessionUser };
  setAccessToken(data.accessToken);
  return data;
}

async function refreshOnce(): Promise<string | null> {
  if (!refreshing) {
    refreshing = refreshSession()
      .then((r) => r?.accessToken ?? null)
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let res: Response;
  try {
    res = await raw(path, options);
  } catch {
    throw new ApiError({
      statusCode: 0,
      errorCode: 'NETWORK',
      message: 'Sem conexão. Verifique a internet e tente novamente.',
    });
  }
  if (res.status === 401 && options.auth !== false && accessToken) {
    const token = await refreshOnce();
    if (token) res = await raw(path, options);
    else {
      setAccessToken(null);
      onSessionExpired?.();
    }
  }
  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Authenticated file download (CSV exports, receipts) without exposing tokens in URLs. */
export async function download(path: string, query?: RequestOptions['query'], filename?: string) {
  let res = await raw(path, { query });
  if (res.status === 401 && (await refreshOnce())) res = await raw(path, { query });
  if (!res.ok) throw await toError(res);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  // Without a name from the caller, the one the API gave (Content-Disposition).
  const given = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1];
  a.download = filename ?? given ?? 'arquivo';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Opens a private file (receipt) in a new tab through a blob URL. */
export async function openPrivateFile(path: string) {
  // The tab is opened synchronously inside the click (before any await) so Safari/Firefox don't
  // block it as a pop-up; the blob URL is assigned once the authenticated download finishes.
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  try {
    let res = await raw(path, {});
    if (res.status === 401 && (await refreshOnce())) res = await raw(path, {});
    if (!res.ok) throw await toError(res);
    const url = URL.createObjectURL(await res.blob());
    if (tab) tab.location.href = url;
    else window.location.assign(url);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    tab?.close();
    throw error;
  }
}

export type Role = 'ADMIN' | 'PARTNER' | 'PMO';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  /** Partner company (PARTNER users only). */
  partner: { id: string; name: string } | null;
  /** An admin flagged as superadmin: manages the AI (Gestão de IA) and creates projects. */
  superAdmin: boolean;
  /** Temporary password (set by the admin): the app only offers "Trocar senha" until it changes. */
  mustChangePassword: boolean;
  /** The guided tour already opened once for this account (it opens by itself only the first time). */
  tutorialSeen: boolean;
}

export const api = {
  get: <T>(path: string, query?: RequestOptions['query']) => request<T>(path, { query }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body ?? {} }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string, body?: unknown) => request<T>(path, { method: 'DELETE', body }),
  upload: <T>(path: string, form: FormData) => request<T>(path, { method: 'POST', form, auth: false }),
  publicGet: <T>(path: string) => request<T>(path, { auth: false }),
  publicPost: <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body, auth: false }),
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Não foi possível concluir a operação.';
}
