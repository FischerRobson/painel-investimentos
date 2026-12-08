// API client: login (Cognito + Google, authorization code with PKCE), the token on every /api/* call, demo mode and the
// offline notice. localStorage keys are the ones from version 1, so whoever was logged in stays logged in.
// The redirect_uri is the root ("/"), the only callback URL registered in Cognito: the app exchanges ?code= for the token there
// and goes back to the page the login started from (pkce.back, e.g. /ferramentas#comparador).
import { DEMO, store } from "./store";

type AuthConfig = { enabled: false } | { enabled: true; domain: string; clientId: string };

let auth: AuthConfig = { enabled: false };
let accessToken: string | null = null;
let tokenExp = 0;
let refreshing: Promise<void> | null = null;
let offlineNow = false; // the last login refresh failed for lack of internet

const b64url = (buffer: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const randomStr = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const redirectUri = () => location.origin + "/";
function jwtPayload(t: string): Record<string, unknown> {
  try { return JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); } catch { return {}; }
}
const never = () => new Promise<never>(() => {}); // the page is about to leave (redirect)
// Separate so tests can stub it: jsdom does not allow replacing location.assign
export const navigation = { go: (url: string) => location.assign(url) };

function cognito(): { domain: string; clientId: string } {
  if (!auth.enabled) throw new Error("login desligado");
  return auth;
}

async function tokenRequest(params: Record<string, string>): Promise<void> {
  const { domain, clientId } = cognito();
  const r = await fetch(domain + "/oauth2/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, ...params }),
  });
  if (!r.ok) throw new Error("token " + r.status);
  const t = await r.json();
  accessToken = t.access_token;
  tokenExp = Date.now() + (t.expires_in || 3600) * 1000;
  if (t.refresh_token) store.set("auth_refresh", t.refresh_token);
  if (t.id_token) store.set("auth_email", String(jwtPayload(t.id_token).email || ""));
}

async function login(): Promise<never> {
  const { domain, clientId } = cognito();
  const verifier = randomStr(48), state = randomStr(16);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  sessionStorage.setItem("pkce", JSON.stringify({ verifier, state, back: location.pathname + location.search + location.hash }));
  navigation.go(domain + "/oauth2/authorize?" + new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: redirectUri(), identity_provider: "Google",
    scope: "openid email profile", state, code_challenge: challenge, code_challenge_method: "S256",
  }));
  return never();
}

export function logout(): void {
  store.set("auth_refresh", "");
  store.set("auth_email", "");
  navigator.serviceWorker?.controller?.postMessage("limpar-dados");
  if (!auth.enabled) return location.reload();
  navigation.go(auth.domain + "/logout?" + new URLSearchParams({ client_id: auth.clientId, logout_uri: redirectUri() }));
}

function refreshTokens(): Promise<void> {
  const rt = store.get("auth_refresh", "");
  if (!rt) { accessToken = null; return Promise.resolve(); }
  refreshing ??= tokenRequest({ grant_type: "refresh_token", refresh_token: rt })
    .then(() => { offlineNow = false; })
    .catch(e => {
      accessToken = null;
      // TypeError = no internet: keep the stored login and use the saved data
      if (e instanceof TypeError) offlineNow = true; else store.set("auth_refresh", "");
    })
    .finally(() => { refreshing = null; });
  return refreshing;
}

export type Session = { loggedIn: boolean; email: string };

// Runs before mounting the app. Without login (local) it returns at once; with login it ensures a token or redirects to Cognito.
export async function startSession(): Promise<Session> {
  auth = await (await fetch("/api/auth/config")).json();
  if (!auth.enabled) return { loggedIn: false, email: "" };
  const url = new URL(location.href), code = url.searchParams.get("code");
  if (code) {
    const saved = JSON.parse(sessionStorage.getItem("pkce") || "{}");
    sessionStorage.removeItem("pkce");
    if (saved.state !== url.searchParams.get("state")) throw new Error("login inválido (state)");
    await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri(), code_verifier: saved.verifier });
    if (saved.back && saved.back !== location.pathname) { location.replace(saved.back); return never(); }
    history.replaceState(null, "", location.pathname);
  }
  if (!accessToken) await refreshTokens();
  if (!accessToken && !offlineNow) return login();
  return { loggedIn: true, email: store.get("auth_email", "") };
}

// The service worker answers with the last saved data and the X-Painel-Offline header (the date it was saved; empty if unknown).
type Offline = { savedAt: Date | null } | null;
let offline: Offline = null;
const listeners = new Set<() => void>();
export const offlineStore = {
  get: (): Offline => offline,
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
};
function markOffline(r: Response): void {
  const savedAt = r.headers.get("X-Painel-Offline");
  const newItem: Offline = savedAt === null ? null : { savedAt: savedAt ? new Date(savedAt) : null };
  if (newItem === null && offline === null) return;
  offline = newItem;
  listeners.forEach(fn => fn());
}

// Every /api/* call carries the token; on 401 it refreshes and retries once.
// Without internet the request goes out without a token and the service worker answers with the last saved data.
export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (DEMO) headers.set("X-Painel-Demo", "1");
  const r = await request(url, { ...init, headers });
  markOffline(r);
  return r;
}

async function request(url: string, init: RequestInit & { headers: Headers }): Promise<Response> {
  if (!auth.enabled || url.startsWith("/api/auth/")) return fetch(url, init);
  if (!accessToken || Date.now() > tokenExp - 60_000) await refreshTokens();
  if (!accessToken) return offlineNow ? fetch(url, init) : login();
  const call = () => { init.headers.set("Authorization", "Bearer " + accessToken); return fetch(url, init); };
  let r = await call();
  if (r.status === 401) {
    await refreshTokens();
    if (!accessToken) return offlineNow ? r : login();
    r = await call();
  }
  return r;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function errorText(r: Response): Promise<string> {
  const j = await r.json().catch(() => ({}));
  if (j.error) return j.error;
  if (j.violations?.length) {
    return j.violations.map((v: { field: string; message: string }) => `${v.field.split(".").slice(2).join(".")}: ${v.message}`).join("; ");
  }
  return "HTTP " + r.status;
}

// GET that returns JSON or throws ApiError; the TanStack Query queries use it.
// An external source failure (fx, costs, brapi...) arrives as HTTP 200 with {error} (ErrorResponse in the backend): also an ApiError.
export async function getJson<T>(url: string): Promise<T> {
  const r = await apiFetch(url);
  if (!r.ok) throw new ApiError(await errorText(r), r.status);
  const j = await r.json();
  if (j && typeof j === "object" && !Array.isArray(j) && typeof j.error === "string" && Object.keys(j).length === 1) {
    throw new ApiError(j.error, r.status);
  }
  return j as T;
}
