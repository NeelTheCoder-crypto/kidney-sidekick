import { fetch as expoFetch } from "expo/fetch";
import { ApiError } from "./apiError";
import { Platform } from "react-native";

// Published browsers use their own website origin, never a temporary Expo
// tunnel or workspace URL. Native builds and the separate Metro web preview
// use EXPO_PUBLIC_API_URL (which may be local HTTP, e.g. http://localhost:4000)
// or else the HTTPS domain supplied by their build/dev launcher.
const _baseUrl: string = Platform.OS === "web" && !__DEV__
  ? (typeof window === "undefined" ? "" : window.location.origin)
  : process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, "") ?? `https://${process.env.EXPO_PUBLIC_DOMAIN}`;
let _tokenGetter: (() => string | null) | null = null;
let _onUnauthorized: (() => void) | null = null;

export function configureApiClient(opts: {
  tokenGetter: () => string | null;
  onUnauthorized: () => void;
}) {
  _tokenGetter = opts.tokenGetter;
  _onUnauthorized = opts.onUnauthorized;
}

export function getApiBaseUrl(): string {
  return _baseUrl;
}

export function getApiToken(): string | null {
  return _tokenGetter?.() ?? null;
}

function handleUnauthorized(requestToken: string | null): void {
  // A request made before sign-in (or under an older session) must not erase
  // the session that was restored or established while it was in flight.
  if (requestToken && _tokenGetter?.() === requestToken) {
    _onUnauthorized?.();
  }
}

export async function apiFetchMultipart<T = unknown>(
  path: string,
  body: FormData
): Promise<T> {
  const token = _tokenGetter?.() ?? null;
  const url = path.startsWith("http") ? path : `${_baseUrl}${path}`;
  const headers: Record<string, string> = {};
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const res = await expoFetch(url, { method: "POST", headers, body });
  if (res.status === 401) {
    handleUnauthorized(token);
    throw new Error("Unauthorized");
  }
  if (!res.ok) {
    let errBody: { error?: string } = {};
    try { errBody = await res.json(); } catch {}
    throw new Error(errBody.error ?? `Request failed (${res.status})`);
  }
  const text = await res.text();
  if (!text) return undefined as unknown as T;
  return JSON.parse(text) as T;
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
    handleUnauthorized(token);
    throw new Error("Unauthorized");
  }

  if (!res.ok) {
    let body: { error?: string; details?: unknown } = {};
    try { body = await res.json(); } catch {}
    throw new ApiError(body.error ?? `Request failed (${res.status})`, res.status, body.details);
  }

  const text = await res.text();
  if (!text) return undefined as unknown as T;
  return JSON.parse(text) as T;
}
