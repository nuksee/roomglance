import type { IncomingMessage } from 'node:http';
import { request } from 'node:https';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';

/**
 * A `fetch` that behaves like React Native's on Android, which is what
 * src/api/blink.ts was written against. Node's own fetch differs in ways that
 * break the Blink sign-in: it fails on the redirect to `immedia-blink://`
 * (where the sign-in code is), and it drops cookies set along a redirect.
 */
const MAX_REDIRECTS = 10;
const TIMEOUT_MS = 30_000;

type Jar = Map<string, string>;
/** Cookies per host. Only the sign-in host uses them. */
const jars = new Map<string, Jar>();

export function clearCookies() {
  jars.clear();
}

function cookieHeader(jar: Jar, explicit: string | null): string {
  const all: Jar = new Map();
  for (const part of (explicit ?? '').split('; ')) {
    const i = part.indexOf('=');
    if (i > 0) all.set(part.slice(0, i), part.slice(i + 1));
  }
  // The jar has seen every response, so it wins over the caller's copy.
  for (const [k, v] of jar) all.set(k, v);
  return [...all].map(([k, v]) => `${k}=${v}`).join('; ');
}

function storeCookies(jar: Jar, res: IncomingMessage) {
  for (const line of res.headers['set-cookie'] ?? []) {
    const pair = line.split(';')[0];
    const i = pair.indexOf('=');
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}

function send(url: URL, method: string, headers: Record<string, string>, body: string | null) {
  return new Promise<{ res: IncomingMessage; body: Buffer }>((resolve, reject) => {
    const req = request(url, { method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('error', reject);
      res.on('end', () => resolve({ res, body: Buffer.concat(chunks) }));
    });
    req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error('Blink did not answer in time.')));
    req.on('error', reject);
    req.end(body ?? undefined);
  });
}

function decode(res: IncomingMessage, body: Buffer): Buffer {
  if (!body.length) return body;
  switch (res.headers['content-encoding']) {
    case 'gzip':
      return gunzipSync(body);
    case 'deflate':
      return inflateSync(body);
    case 'br':
      return brotliDecompressSync(body);
    default:
      return body;
  }
}

function friendly(e: unknown): Error {
  const code = (e as NodeJS.ErrnoException).code;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'ENETUNREACH' || code === 'ECONNREFUSED')
    return new Error('Could not reach Blink. Check the internet connection.');
  return e instanceof Error ? e : new Error(String(e));
}

export async function blinkFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  let url = new URL(String(input));
  let method = init.method ?? 'GET';
  let body = init.body == null ? null : String(init.body);
  const given = new Headers(init.headers);

  for (let hop = 0; ; hop++) {
    if (url.protocol !== 'https:') throw new Error('Blink sent an insecure address.');
    const jar = jars.get(url.host) ?? new Map<string, string>();
    jars.set(url.host, jar);

    const headers: Record<string, string> = { 'Accept-Encoding': 'gzip' };
    given.forEach((value, name) => {
      if (name !== 'cookie') headers[name] = value;
    });
    const cookie = cookieHeader(jar, hop === 0 ? given.get('cookie') : null);
    if (cookie) headers.Cookie = cookie;
    if (body !== null) headers['Content-Length'] = String(Buffer.byteLength(body));

    const { res, body: raw } = await send(url, method, headers, body).catch((e) => {
      throw friendly(e);
    });
    storeCookies(jar, res);

    const status = res.statusCode ?? 500;
    const location = res.headers.location;
    const next = status >= 300 && status < 400 && location ? new URL(location, url) : null;
    if (!next || next.protocol !== 'https:') {
      const out = new Headers();
      for (let i = 0; i < res.rawHeaders.length; i += 2) out.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
      out.delete('content-encoding');
      out.delete('content-length');
      const empty = status === 204 || status === 205 || status === 304;
      return new Response(empty ? null : new Uint8Array(decode(res, raw)), { status, headers: out });
    }

    if (hop >= MAX_REDIRECTS) throw new Error('Blink redirected too many times.');
    if (next.host !== url.host) given.delete('authorization');
    if (status === 303 || ((status === 301 || status === 302) && method === 'POST')) {
      method = 'GET';
      body = null;
      given.delete('content-type');
    }
    url = next;
  }
}
