let _baseUrl: string = `https://${process.env.EXPO_PUBLIC_DOMAIN}`;
let _tokenGetter: (() => string | null) | null = null;
let _onUnauthorized: (() => void) | null = null;

export function configureApiClient(opts: {
  tokenGetter: () => string | null;
  onUnauthorized: () => void;
}) {
  _tokenGetter = opts.tokenGetter;
  _onUnauthorized = opts.onUnauthorized;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = _tokenGetter?.() ?? null;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const url = path.startsWith("http") ? path : `${_baseUrl}${path}`;

  const res = await fetch(url, { ...options, headers });

  if (res.status === 401) {
    _onUnauthorized?.();
    throw new Error("Unauthorized");
  }

  if (!res.ok) {
    let body: { error?: string } = {};
    try { body = await res.json(); } catch {}
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }

  const text = await res.text();
  if (!text) return undefined as unknown as T;
  return JSON.parse(text) as T;
}
