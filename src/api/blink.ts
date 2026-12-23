import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

/**
 * Blink private API client (unofficial, reverse-engineered; same flow as
 * blinkpy). Password is used once for the OAuth sign-in POST and never
 * stored. Only tokens + account/tier metadata go to SecureStore.
 */

const OAUTH_BASE = 'https://api.oauth.blink.com';
const AUTHORIZE_URL = `${OAUTH_BASE}/oauth/v2/authorize`;
const SIGNIN_URL = `${OAUTH_BASE}/oauth/v2/signin`;
// OAuth v2 constants, matching blinkpy 0.26 (helpers/constants.py).
const CLIENT_ID = 'ios';
const REDIRECT_URI = 'immedia-blink://applinks.blink.com/signin/callback';
const SCOPE = 'client';
const STORE_KEY = 'blink-session-v1';
const OAUTH_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const TOKEN_UA = 'Blink/2511191620 CFNetwork/3860.200.71 Darwin/25.1.0';
const UA = '27.0ANDROID_28373244';

export type Session = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  accountId: number;
  tier: string;
  email: string;
  /** Device id sent with token requests; must stay the same for refresh. */
  hardwareId?: string;
};

export type Camera = {
  id: number;
  networkId: number;
  name: string;
  serial: string;
  type: 'owl' | 'camera';
  online: boolean;
  motionEnabled: boolean;
  thumbnailUrl: string | null;
  thumbnailAt: string | null;
};

export type Clip = {
  id: number;
  cameraName: string;
  createdAt: string;
  thumbnailUrl: string | null;
  videoUrl: string | null;
};

export type LiveviewSession = {
  host: string;
  port: number;
  clientId: number;
  connId: string;
  liveviewToken: string;
  commandId: number;
  networkId: number;
  blinkCert: boolean;
  relayKind: string;
};

export class BlinkError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

// ---------- session storage ----------

export async function loadSession(): Promise<Session | null> {
  const raw = await SecureStore.getItemAsync(STORE_KEY);
  return raw ? (JSON.parse(raw) as Session) : null;
}

async function saveSession(session: Session) {
  await SecureStore.setItemAsync(STORE_KEY, JSON.stringify(session));
}

export async function clearSession() {
  await SecureStore.deleteItemAsync(STORE_KEY);
}

// ---------- OAuth login (PKCE + hosted sign-in page scrape, as blinkpy) ----------

type PendingLogin = {
  verifier: string;
  csrf: string;
  cookies: string;
  email: string;
  hardwareId: string;
};

let pending: PendingLogin | null = null;

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Base64Url(input: string): Promise<string> {
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  return digest.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function collectCookies(res: Response, jar: string): string {
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) return jar;
  const pairs = setCookie
    .split(/,(?=[^;]+?=)/)
    .map((c) => c.split(';')[0].trim())
    .filter(Boolean);
  const map = new Map<string, string>();
  for (const part of [...jar.split('; '), ...pairs]) {
    const idx = part.indexOf('=');
    if (idx > 0) map.set(part.slice(0, idx), part.slice(idx + 1));
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function extractCsrf(html: string): string | null {
  // blinkpy reads "csrf-token" from <script id="oauth-args" type="application/json">.
  const match =
    html.match(/"csrf-token"\s*:\s*"([^"]+)"/) ??
    html.match(/name="csrf-token"\s+value="([^"]+)"/) ??
    html.match(/csrfToken["']?\s*[:=]\s*["']([^"']+)["']/);
  return match ? match[1] : null;
}

function extractAuthCode(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = url.match(/[?&]code=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

const isRedirect = (status: number) => status >= 300 && status < 400;

/**
 * After sign-in (and 2FA, if any) the auth code comes from a second GET to
 * /authorize, which redirects to the immedia-blink:// callback. OkHttp can't
 * follow a custom scheme, so the 3xx comes back to us with the code in
 * Location (blinkpy: oauth_get_authorization_code).
 */
async function fetchAuthCode(): Promise<string | null> {
  if (!pending) return null;
  const res = await fetch(AUTHORIZE_URL, {
    headers: { 'User-Agent': OAUTH_UA, Accept: '*/*', Referer: SIGNIN_URL, Cookie: pending.cookies },
  });
  pending.cookies = collectCookies(res, pending.cookies);
  return extractAuthCode(res.headers.get('location')) ?? extractAuthCode(res.url);
}

/**
 * Step 1: email + password. Returns 'ok' when signed in, or '2fa' when Blink
 * sent a verification code (call verifyTwoFactor next). Password is not kept.
 */
export async function login(email: string, password: string): Promise<'ok' | '2fa'> {
  const verifier = base64Url(await Crypto.getRandomBytesAsync(64));
  const challenge = await sha256Base64Url(verifier);
  const hardwareId = Crypto.randomUUID().toUpperCase();

  const authorizeUrl =
    `${AUTHORIZE_URL}?` +
    new URLSearchParams({
      app_brand: 'blink',
      app_version: '50.1',
      client_id: CLIENT_ID,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      device_brand: 'Apple',
      device_model: 'iPhone16,1',
      device_os_version: '26.1',
      hardware_id: hardwareId,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: SCOPE,
    }).toString();
  const htmlHeaders = {
    'User-Agent': OAUTH_UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
  };

  let cookies = '';
  let res = await fetch(authorizeUrl, { headers: htmlHeaders });
  cookies = collectCookies(res, cookies);
  let html = await res.text();
  let csrf = extractCsrf(html);

  if (!csrf) {
    res = await fetch(SIGNIN_URL, { headers: { ...htmlHeaders, Cookie: cookies } });
    cookies = collectCookies(res, cookies);
    html = await res.text();
    csrf = extractCsrf(html);
  }
  if (!csrf) throw new BlinkError('Could not open the Blink sign-in page. Please try again.');

  pending = { verifier, csrf, cookies, email, hardwareId };

  res = await fetch(SIGNIN_URL, {
    method: 'POST',
    headers: {
      'User-Agent': OAUTH_UA,
      Accept: '*/*',
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: OAUTH_BASE,
      Referer: SIGNIN_URL,
      Cookie: cookies,
    },
    body: new URLSearchParams({ username: email, password, 'csrf-token': csrf }).toString(),
  });
  pending.cookies = collectCookies(res, pending.cookies);

  // blinkpy: 412, or 202 with tsv_* fields, means a code was sent.
  if (res.status === 412) return '2fa';
  if (res.status === 202) {
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.tsv_state || body.tsv_methods || body.next_time_in_secs) return '2fa';
  }
  if (res.status === 406)
    throw new BlinkError('Blink rejected the sign-in (406). Wait a few minutes and try again.', 406);
  if (res.status === 401 || res.status === 400 || res.status === 403)
    throw new BlinkError('Wrong email or password.', res.status);
  if (!res.ok && !isRedirect(res.status))
    throw new BlinkError('Signing in to Blink failed.', res.status);

  // Success (blinkpy sees a 3xx; fetch may already have followed it).
  const code =
    extractAuthCode(res.headers.get('location')) ?? extractAuthCode(res.url) ?? (await fetchAuthCode());
  if (!code) throw new BlinkError('Sign-in did not complete. Please try again.');
  await exchangeCode(code);
  return 'ok';
}

/** Step 2 (only when login returned '2fa'): submit the code Blink sent. */
export async function verifyTwoFactor(code: string): Promise<void> {
  if (!pending) throw new BlinkError('Please sign in again first.');
  const res = await fetch(`${OAUTH_BASE}/oauth/v2/2fa/verify`, {
    method: 'POST',
    headers: {
      'User-Agent': OAUTH_UA,
      Accept: '*/*',
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: OAUTH_BASE,
      Referer: SIGNIN_URL,
      Cookie: pending.cookies,
    },
    body: new URLSearchParams({
      '2fa_code': code,
      'csrf-token': pending.csrf,
      remember_me: 'false',
    }).toString(),
  });
  pending.cookies = collectCookies(res, pending.cookies);
  // blinkpy: 201 with {"status": "auth-completed"}.
  const body = (await res.json().catch(() => ({}))) as { status?: string };
  if (res.status !== 201 || body.status !== 'auth-completed')
    throw new BlinkError('The verification code is wrong or expired.', res.status);
  const authCode = await fetchAuthCode();
  if (!authCode) throw new BlinkError('Sign-in did not complete. Please try again.');
  await exchangeCode(authCode);
}

type TokenResponse = { access_token: string; refresh_token: string; expires_in?: number };

async function exchangeCode(code: string): Promise<Session> {
  if (!pending) throw new BlinkError('Please sign in again first.');
  const res = await fetch(`${OAUTH_BASE}/oauth/token`, {
    method: 'POST',
    headers: {
      'User-Agent': TOKEN_UA,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: '*/*',
    },
    body: new URLSearchParams({
      app_brand: 'blink',
      client_id: CLIENT_ID,
      code,
      code_verifier: pending.verifier,
      grant_type: 'authorization_code',
      hardware_id: pending.hardwareId,
      redirect_uri: REDIRECT_URI,
      scope: SCOPE,
    }).toString(),
  });
  if (!res.ok) throw new BlinkError('Could not get a token from Blink.', res.status);
  const tokens = (await res.json()) as TokenResponse;
  const { email, hardwareId } = pending;
  pending = null;
  const { accountId, tier } = await fetchTierInfo(tokens.access_token);
  const session: Session = {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
    accountId,
    tier,
    email,
    hardwareId,
  };
  await saveSession(session);
  return session;
}

async function fetchTierInfo(accessToken: string): Promise<{ accountId: number; tier: string }> {
  // Tier selects the REST host; try the known production defaults.
  for (const tier of ['prod', 'prde', 'prsg', 'a001']) {
    const res = await fetch(`https://rest-${tier}.immedia-semi.com/api/v1/users/tier_info`, {
      headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': UA },
    });
    if (res.ok) {
      const data = (await res.json()) as { account_id: number; tier: string };
      return { accountId: data.account_id, tier: data.tier || tier };
    }
  }
  throw new BlinkError('Could not get the account ID from Blink.');
}

// One refresh at a time: Blink may rotate the refresh token, so parallel
// refreshes with the same old token would log the user out.
let refreshing: { token: string; promise: Promise<Session> } | null = null;

function refresh(session: Session): Promise<Session> {
  if (refreshing && refreshing.token === session.refreshToken) return refreshing.promise;
  const promise = doRefresh(session).finally(() => {
    if (refreshing?.promise === promise) refreshing = null;
  });
  refreshing = { token: session.refreshToken, promise };
  return promise;
}

async function doRefresh(session: Session): Promise<Session> {
  const params: Record<string, string> = {
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
    client_id: CLIENT_ID,
    scope: SCOPE,
  };
  if (session.hardwareId) params.hardware_id = session.hardwareId;
  const res = await fetch(`${OAUTH_BASE}/oauth/token`, {
    method: 'POST',
    headers: {
      'User-Agent': TOKEN_UA,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: '*/*',
    },
    body: new URLSearchParams(params).toString(),
  });
  if (!res.ok) throw new BlinkError('Session expired; please sign in again.', res.status);
  const tokens = (await res.json()) as TokenResponse;
  const next: Session = {
    ...session,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || session.refreshToken,
    expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
  };
  await saveSession(next);
  return next;
}

// ---------- REST ----------

function base(session: Session): string {
  return `https://rest-${session.tier}.immedia-semi.com`;
}

async function api<T>(
  session: Session,
  path: string,
  init: RequestInit = {},
): Promise<{ session: Session; data: T; status: number }> {
  let current = session;
  if (Date.now() > current.expiresAt - 60_000) current = await refresh(current);
  const doFetch = (s: Session) =>
    fetch(`${base(s)}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${s.accessToken}`,
        'User-Agent': UA,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
  let res = await doFetch(current);
  if (res.status === 401) {
    current = await refresh(current);
    res = await doFetch(current);
  }
  const text = await res.text();
  let data: T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    data = text as T;
  }
  return { session: current, data, status: res.status };
}

type Homescreen = {
  owls?: Array<Record<string, unknown>>;
  cameras?: Array<Record<string, unknown>>;
  networks?: Array<{ id: number }>;
};

/** When the thumbnail was taken: its own field, or the `ts` (epoch) in its URL. */
function thumbnailTime(raw: Record<string, unknown>): string | null {
  if (typeof raw.thumbnail_updated_at === 'string') return raw.thumbnail_updated_at;
  const ts = typeof raw.thumbnail === 'string' ? /[?&]ts=(\d{10,13})(?:&|$)/.exec(raw.thumbnail) : null;
  if (!ts) return null;
  const n = Number(ts[1]);
  return new Date(n < 1e12 ? n * 1000 : n).toISOString();
}

function mediaUrl(session: Session, path: unknown): string | null {
  if (typeof path !== 'string' || !path) return null;
  return path.startsWith('http') ? path : `${base(session)}${path}`;
}

export async function fetchCameras(
  session: Session,
): Promise<{ session: Session; cameras: Camera[] }> {
  const { session: s, data, status } = await api<Homescreen>(
    session,
    `/api/v3/accounts/${session.accountId}/homescreen`,
  );
  if (status !== 200) throw new BlinkError('Could not load the camera list.', status);
  const fallbackNetwork = data.networks?.[0]?.id ?? 0;
  const map = (raw: Record<string, unknown>, type: Camera['type']): Camera => ({
    id: Number(raw.id),
    networkId: Number(raw.network_id ?? fallbackNetwork),
    name: String(raw.name ?? 'Camera'),
    serial: String(raw.serial ?? ''),
    type,
    online: raw.status === 'online' || raw.online === true,
    motionEnabled: raw.enabled === true || raw.motion_detection === true,
    thumbnailUrl: mediaUrl(s, raw.thumbnail),
    thumbnailAt: thumbnailTime(raw),
  });
  return {
    session: s,
    cameras: [
      ...(data.owls ?? []).map((o) => map(o, 'owl')),
      ...(data.cameras ?? []).map((c) => map(c, 'camera')),
    ],
  };
}

/** Authenticated image fetch -> data URI (thumbnails need the bearer token). */
export async function fetchImageDataUri(session: Session, url: string): Promise<string | null> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${session.accessToken}`, 'User-Agent': UA },
  });
  if (!res.ok) return null;
  const buffer = await res.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:image/jpeg;base64,${btoa(binary)}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Request a fresh snapshot; 409 = camera busy, retry with backoff. */
export async function requestSnapshot(session: Session, camera: Camera): Promise<Session> {
  const path =
    camera.type === 'owl'
      ? `/api/v1/accounts/${session.accountId}/networks/${camera.networkId}/owls/${camera.id}/thumbnail`
      : `/network/${camera.networkId}/camera/${camera.id}/thumbnail`;
  let current = session;
  for (let attempt = 0; attempt < 4; attempt++) {
    const { session: s, data, status } = await api<{ id?: number; command_id?: number }>(
      current,
      path,
      { method: 'POST', body: '{}' },
    );
    current = s;
    if (status === 409) {
      await sleep(2000 * (attempt + 1));
      continue;
    }
    if (status !== 200) throw new BlinkError('Taking a snapshot failed.', status);
    const commandId = data.id ?? data.command_id;
    if (commandId) await pollCommand(current, camera.networkId, commandId);
    return current;
  }
  throw new BlinkError('The camera is busy; try again in a few seconds.', 409);
}

async function pollCommand(session: Session, networkId: number, commandId: number) {
  for (let i = 0; i < 30; i++) {
    const { data } = await api<{ complete?: boolean; status_code?: number }>(
      session,
      `/network/${networkId}/command/${commandId}`,
    );
    if (data.complete || data.status_code === 908) return;
    await sleep(1000);
  }
}

export async function setMotionEnabled(
  session: Session,
  camera: Camera,
  enabled: boolean,
): Promise<Session> {
  const path =
    camera.type === 'owl'
      ? `/api/v1/accounts/${session.accountId}/networks/${camera.networkId}/owls/${camera.id}/config`
      : `/network/${camera.networkId}/camera/${camera.id}/${enabled ? 'enable' : 'disable'}`;
  const init = { method: 'POST', body: JSON.stringify(camera.type === 'owl' ? { enabled } : {}) };
  let res = await api<{ message?: string }>(session, path, init);
  for (let attempt = 0; res.status === 409 && attempt < 3; attempt++) {
    await sleep(2000 * (attempt + 1));
    res = await api<{ message?: string }>(res.session, path, init);
  }
  // Blink may answer with another success code than 200 (the change is only queued for the camera).
  if (res.status >= 200 && res.status < 300) return res.session;

  // Before calling it a failure, look at what the setting is now.
  const now = await fetchCameras(res.session).catch(() => null);
  const found = now?.cameras.find((c) => c.id === camera.id && c.type === camera.type);
  if (now && found?.motionEnabled === enabled) return now.session;

  const reason = typeof res.data?.message === 'string' ? `${res.data.message}, ` : '';
  throw new BlinkError(`Changing motion detection failed. Blink said: ${reason}code ${res.status}.`, res.status);
}

export async function fetchClips(
  session: Session,
): Promise<{ session: Session; clips: Clip[] }> {
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const { session: s, data, status } = await api<{
    media?: Array<Record<string, unknown>>;
  }>(
    session,
    `/api/v1/accounts/${session.accountId}/media/changed?since=${encodeURIComponent(since)}&page=1`,
  );
  if (status !== 200) throw new BlinkError('Could not load the clip list.', status);
  const clips = (data.media ?? []).map((m) => ({
    id: Number(m.id),
    cameraName: String(m.device_name ?? m.camera_name ?? 'Camera'),
    createdAt: String(m.created_at ?? ''),
    thumbnailUrl: mediaUrl(s, m.thumbnail),
    videoUrl: mediaUrl(s, m.media),
  }));
  return { session: s, clips };
}

/** Create a live-view session and parse the IMMI relay coordinates. */
export async function startLiveview(
  session: Session,
  camera: Camera,
): Promise<{ session: Session; live: LiveviewSession }> {
  const path =
    camera.type === 'owl'
      ? `/api/v2/accounts/${session.accountId}/networks/${camera.networkId}/owls/${camera.id}/liveview`
      : `/api/v6/accounts/${session.accountId}/networks/${camera.networkId}/cameras/${camera.id}/liveview`;
  const { session: s, data, status } = await api<{
    server?: string;
    liveview_token?: string;
    command_id?: number;
    id?: number;
  }>(session, path, {
    method: 'POST',
    body: JSON.stringify({ intent: 'liveview', motion_event_start_time: null }),
  });
  if (status !== 200 || !data.server || !data.liveview_token)
    throw new BlinkError('Could not start a live view session.', status);

  // immis://host:443/<conn>__IMDS_<...>?client_id=N
  const match = data.server.match(/^immis:\/\/([^/:]+)(?::(\d+))?\/([^?]*)(?:\?(.*))?$/);
  if (!match) throw new BlinkError('Unrecognized Blink relay address.');
  const host = match[1];
  const port = match[2] ? Number(match[2]) : 443;
  const connId = match[3].split('__')[0];
  const clientId = Number(new URLSearchParams(match[4] ?? '').get('client_id') ?? 0);
  const isRms = host.endsWith('.blink.amazon.dev');
  const isIp = /^\d+\.\d+\.\d+\.\d+$/.test(host);
  return {
    session: s,
    live: {
      host,
      port,
      clientId,
      connId,
      liveviewToken: data.liveview_token,
      commandId: Number(data.command_id ?? data.id ?? 0),
      networkId: camera.networkId,
      // Classic IP/immedia relays use Blink's own self-signed certificate.
      blinkCert: !isRms,
      relayKind: isRms ? 'rms' : isIp ? 'IP' : 'immedia',
    },
  };
}

export async function endLiveview(session: Session, live: LiveviewSession): Promise<void> {
  if (!live.commandId) return;
  await api(session, `/network/${live.networkId}/command/${live.commandId}/done/`, {
    method: 'POST',
    body: '{}',
  }).catch(() => undefined);
}
