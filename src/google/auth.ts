import { clientId, redirectUri, SCOPES } from './config';

/**
 * Inicio de sesión con Google por redirección (no por ventana emergente).
 *
 * La app se va a la página de Google y Google la devuelve con un permiso
 * temporal (access token) en la dirección. Se usa redirección porque las
 * ventanas emergentes fallan a menudo en la app instalada en iPad/iPhone.
 * El permiso dura una hora; después basta con tocar "Reconectar".
 */

type Token = { accessToken: string; expiresAt: number; scopes?: string[] };

const TOKEN_KEY = 'google:token';
const STATE_KEY = 'google:state';
const EMAIL_KEY = 'google:email';

const listeners = new Set<() => void>();
export function onAuthChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = () => listeners.forEach((fn) => fn());

function readToken(): Token | undefined {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as Token | null;
    return t ?? undefined;
  } catch {
    return undefined;
  }
}

/** Permiso vigente (con un minuto de margen), o nada. */
export function accessToken(): string | undefined {
  const t = readToken();
  // Un permiso de antes (sin los permisos actuales) cuenta como vencido: hay que reconectar.
  const hasScopes = SCOPES.every((s) => t?.scopes?.includes(s));
  return t && hasScopes && t.expiresAt - 60_000 > Date.now() ? t.accessToken : undefined;
}

export type AuthState = 'unconfigured' | 'signedOut' | 'expired' | 'signedIn';

export function authState(): AuthState {
  if (!clientId()) return 'unconfigured';
  if (accessToken()) return 'signedIn';
  return readToken() ? 'expired' : 'signedOut';
}

export function signedInEmail(): string | undefined {
  return localStorage.getItem(EMAIL_KEY) ?? undefined;
}
export function rememberEmail(email: string) {
  localStorage.setItem(EMAIL_KEY, email);
}

/** Marca el permiso como vencido (por ejemplo, si Drive responde 401). */
export function expireToken() {
  const t = readToken();
  if (t) localStorage.setItem(TOKEN_KEY, JSON.stringify({ ...t, expiresAt: 0 }));
  emit();
}

export function signOut() {
  const token = readToken()?.accessToken;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(EMAIL_KEY);
  if (token) fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});
  emit();
}

/** Lleva a la página de Google. Al volver, `consumeRedirect` guarda el permiso. */
export function signIn() {
  const state = crypto.randomUUID();
  localStorage.setItem(STATE_KEY, state);
  const params = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPES.join(' '),
    include_granted_scopes: 'true',
    state,
  });
  const email = signedInEmail();
  if (email) params.set('login_hint', email);
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
}

/**
 * Se llama al arrancar. Si la dirección trae la respuesta de Google,
 * guarda el permiso y limpia la dirección. Devuelve un mensaje para mostrar (éxito o error).
 */
export function consumeRedirect(): string | undefined {
  if (!location.hash.includes('access_token=') && !location.hash.includes('error=')) return undefined;
  const p = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  const expected = localStorage.getItem(STATE_KEY);
  localStorage.removeItem(STATE_KEY);
  if (!expected || p.get('state') !== expected) return 'La respuesta de Google no coincide. Intenta conectar de nuevo.';
  const error = p.get('error');
  if (error) return error === 'access_denied' ? 'No se dio permiso a la app en Google.' : `Google respondió: ${error}`;
  const granted = (p.get('scope') ?? '').split(' ');
  if (!SCOPES.every((s) => granted.includes(s))) return 'Falta marcar el permiso para tu Drive. Conecta de nuevo y acéptalo.';
  const accessToken = p.get('access_token')!;
  const expiresIn = Number(p.get('expires_in') ?? '3600');
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ accessToken, expiresAt: Date.now() + expiresIn * 1000, scopes: granted } satisfies Token));
  return 'Conectado con Google';
}
