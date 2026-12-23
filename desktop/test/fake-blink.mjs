/**
 * A pretend Blink (sign-in, REST, live relay) to try the desktop app without
 * an account. Listens on 443 for the real host names, so it needs:
 *   - api.oauth.blink.com and rest-prod.immedia-semi.com -> 127.0.0.1 in hosts
 *   - test/fake-blink.pem + .key, a certificate for both names and the
 *     address 127.0.0.1 (the relay), and the app
 *     started with NODE_EXTRA_CA_CERTS=test/fake-blink.pem
 *   - ffmpeg on PATH
 * Sign in with any email, password "right", code "123456".
 * What you say to a camera lands in /tmp/fake-blink-talk.aac.
 * Camera 1 streams; 2 is refused by the relay; 3 freezes after 6 s; 4 drops
 * the connection after 6 s.
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import tls from 'node:tls';

const dir = new URL('.', import.meta.url);
const cert = readFileSync(new URL('fake-blink.pem', dir));
const key = readFileSync(new URL('fake-blink.key', dir));
const RELAY_PORT = 8443;
const motion = {};
const photoAt = {};
const NAMES = { 1: 'Living room', 2: 'Kitchen', 3: 'Hallway', 4: 'Front door' };
const log = (...a) => console.log(...a);

const photo = await new Promise((resolve) => {
  const out = [];
  const p = spawn('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'smptebars=s=640x360', '-frames:v', '1', '-f', 'mjpeg', '-']);
  p.stdout.on('data', (c) => out.push(c));
  p.on('close', () => resolve(Buffer.concat(out)));
});

https
  .createServer({ cert, key }, async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const url = new URL(req.url, `https://${req.headers.host}`);
    const json = (status, value, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      res.end(JSON.stringify(value));
    };
    const to = (location, headers = {}) => res.writeHead(302, { Location: location, ...headers }).end();
    const cookies = req.headers.cookie ?? '';
    log(req.method, url.pathname);

    if (url.host === 'api.oauth.blink.com') {
      const form = new URLSearchParams(body);
      if (url.pathname === '/oauth/v2/authorize') {
        if (url.searchParams.has('code_challenge'))
          return to('/oauth/v2/signin', { 'Set-Cookie': ['sid=abc; Path=/; HttpOnly', 'lb=1; Expires=Wed, 01 Jan 2031 00:00:00 GMT'] });
        if (!cookies.includes('auth=done')) return json(400, { error: 'not signed in' });
        return to('immedia-blink://applinks.blink.com/signin/callback?code=the%2Bcode');
      }
      // The cookie was set on the redirect: a client that drops it fails here.
      if (!cookies.includes('sid=abc')) return json(400, { error: 'no session cookie' });
      if (url.pathname === '/oauth/v2/signin' && req.method === 'GET')
        return res.end('<script id="oauth-args" type="application/json">{"csrf-token":"tok"}</script>');
      if (url.pathname === '/oauth/v2/signin')
        return form.get('password') === 'right' && form.get('csrf-token') === 'tok' ? json(412, {}) : json(401, {});
      if (url.pathname === '/oauth/v2/2fa/verify')
        return form.get('2fa_code') === '123456'
          ? json(201, { status: 'auth-completed' }, { 'Set-Cookie': 'auth=done; Path=/' })
          : json(400, {});
    }
    if (url.pathname === '/oauth/token') {
      const form = new URLSearchParams(body);
      const ok = form.get('grant_type') === 'refresh_token' ? form.get('refresh_token') === 'refresh' : form.get('code') === 'the+code';
      return ok ? json(200, { access_token: 'access', refresh_token: 'refresh', expires_in: 3600 }) : json(400, {});
    }
    if (req.headers.authorization !== 'Bearer access') return json(401, {});
    if (url.pathname.endsWith('/tier_info')) return json(200, { account_id: 7, tier: 'prod' });
    if (url.pathname.endsWith('/homescreen'))
      return json(200, {
        networks: [{ id: 5 }],
        owls: Object.entries(NAMES).map(([id, name]) => ({
          id: Number(id),
          name,
          serial: `SERIAL${id}`,
          network_id: 5,
          status: id === '4' ? 'offline' : 'online',
          enabled: motion[id] ?? true,
          thumbnail: `/media/${id}.jpg?ts=${photoAt[id] ?? Math.floor(Date.now() / 1000) - 7200}&ext=`,
        })),
      });
    if (url.pathname.startsWith('/media/')) return res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end(photo);
    const owl = /\/owls\/(\d+)\/(thumbnail|config)$/.exec(url.pathname);
    if (owl?.[2] === 'config') {
      motion[owl[1]] = JSON.parse(body).enabled;
      return json(202, { id: 78 });
    }
    if (owl?.[2] === 'thumbnail') {
      photoAt[owl[1]] = Math.floor(Date.now() / 1000);
      return json(200, { id: 77 });
    }
    if (/\/command\/77$/.test(url.pathname)) return json(200, { complete: true });
    if (url.pathname.endsWith('/media/changed'))
      return json(200, {
        media: [3, 1, 2].map((h) => ({ id: h, device_name: NAMES[h], created_at: new Date(Date.now() - h * 5e6).toISOString() })),
      });
    const live = /\/owls\/(\d+)\/liveview$/.exec(url.pathname);
    if (live)
      return json(200, {
        server: `immis://127.0.0.1:${RELAY_PORT}/conn${live[1]}__IMDS_x?client_id=42`,
        liveview_token: 'live-token',
        command_id: 900 + Number(live[1]),
      });
    json(200, {});
  })
  .listen(443, () => log('ready'));

const frame = (type, payload) => {
  const h = Buffer.alloc(9);
  h.writeUInt8(type, 0);
  h.writeUInt32BE(payload.length, 5);
  return Buffer.concat([h, payload]);
};

tls
  .createServer({ cert, key }, (socket) => {
    let got = Buffer.alloc(0);
    let ffmpeg = null;
    const counts = {};
    // While its speaker is open, a camera sends no sound (pid 0x101).
    let speaker = false;
    const talk = [];
    const withoutSound = (ts) => {
      const packets = [];
      for (let i = 0; i < ts.length; i += 188) if ((ts.readUInt16BE(i + 1) & 0x1fff) !== 0x101) packets.push(ts.subarray(i, i + 188));
      return Buffer.concat(packets);
    };
    socket.on('error', () => undefined);
    socket.on('close', () => {
      ffmpeg?.kill();
      log('relay closed; packets from app by type', JSON.stringify(counts));
    });
    socket.on('data', (chunk) => {
      got = Buffer.concat([got, chunk]);
      if (!ffmpeg) {
        if (got.length < 122) return;
        const h = got.subarray(0, 122);
        const text = (from, to) => h.toString('latin1', from, to).replace(/\0+$/, '');
        const id = text(102, 118).replace('conn', '');
        const valid =
          h.readUInt32BE(0) === 0x28 && h.readUInt32BE(4) === 16 && text(8, 24) === `SERIAL${id}` &&
          h.readUInt32BE(24) === 42 && h.readUInt16BE(28) === 0x0108 && h.readUInt32BE(30) === 64 &&
          text(34, 98) === 'live-token' && h.readUInt32BE(98) === 16 && h.readUInt32BE(118) === 1;
        log('relay auth header', valid ? 'valid' : 'INVALID', 'camera', id);
        got = got.subarray(122);
        if (!valid || id === '2') return socket.end(frame(0x08, Buffer.alloc(4)));
        ffmpeg = spawn('ffmpeg', [
          '-v', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=15', '-f', 'lavfi', '-i', 'sine=440:r=16000',
          '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p', '-g', '30', '-b:v', '1M',
          '-c:a', 'aac', '-ac', '1', '-f', 'mpegts', '-flush_packets', '1', '-',
        ]);
        let rest = Buffer.alloc(0);
        ffmpeg.stdout.on('data', (chunk) => {
          let d = Buffer.concat([rest, chunk]);
          rest = d.subarray(d.length - (d.length % 188));
          d = d.subarray(0, d.length - (d.length % 188));
          if (speaker) d = withoutSound(d);
          // Uneven packets, and other message types in between, like the real relay.
          for (let i = 0; i < d.length; i += 1316) socket.write(frame(0x00, d.subarray(i, i + 1316)));
          socket.write(frame(0x0a, Buffer.alloc(0)));
        });
        if (id === '3') setTimeout(() => ffmpeg.kill('SIGSTOP'), 6000);
        if (id === '4') setTimeout(() => socket.end(), 6000);
        socket.on('close', () => ffmpeg.kill('SIGKILL'));
      }
      while (got.length >= 9 && got.length >= 9 + got.readUInt32BE(5)) {
        const type = `0x${got.readUInt8(0).toString(16)}`;
        counts[type] = (counts[type] ?? 0) + 1;
        const sequence = got.readUInt32BE(1);
        if (type === '0x17' && sequence === 3) {
          speaker = true;
          socket.write(frame(0x18, Buffer.alloc(0)));
        }
        if (type === '0x5') {
          if (sequence !== talk.length) log('talk frame out of order', sequence);
          talk.push(got.subarray(9, 9 + got.readUInt32BE(5)));
        }
        if (type === '0x17' && sequence === 4) {
          speaker = false;
          log('talk ended; frames', talk.length);
          writeFileSync('/tmp/fake-blink-talk.aac', Buffer.concat(talk.splice(0)));
        }
        got = got.subarray(9 + got.readUInt32BE(5));
      }
    });
  })
  .listen(RELAY_PORT);
