import { connect, type TLSSocket } from 'node:tls';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';

/**
 * Blink IMMI live-view relay client: the desktop twin of
 * modules/blink-immi (Kotlin). Protocol notes are there and in blinkpy's
 * API.md. Keep the two in step when changing the header or framing.
 */
export type ImmiOptions = {
  host: string;
  port: number;
  serial: string;
  clientId: number;
  liveviewToken: string;
  connId: string;
  /** Also accept the certificate of Blink's classic relays (see BLINK_RELAY_KEY_SHA256). */
  blinkCert: boolean;
};

type Handlers = {
  /** One MPEG-TS payload. */
  onVideo: (ts: Buffer) => void;
  /** Called once when the relay goes away by itself, never after stop(). */
  onEnd: (error: string | null) => void;
};

/**
 * SHA-256 of the public key in the self-signed certificate of Blink's classic
 * relays. Same value, and where it comes from, in BlinkImmiModule.kt.
 */
const BLINK_RELAY_KEY_SHA256 = '661394beadc70ca404e45a3a74a26a3adedd557869e9d10467e154b9ecd5c456';

const HEADER = 9;
const MAX_PAYLOAD = 4_000_000;
const CONNECT_TIMEOUT_MS = 15_000;
const IDLE_TIMEOUT_MS = 30_000;
const TALK_TIMEOUT_MS = 3_000;

export function packetHeader(type: number, payloadLength: number, sequence: number): Buffer {
  const buf = Buffer.alloc(HEADER);
  buf.writeUInt8(type, 0);
  buf.writeUInt32BE(sequence, 1);
  buf.writeUInt32BE(payloadLength, 5);
  return buf;
}

/** 122-byte auth header; layout per blinkpy API.md. */
export function authHeader(o: ImmiOptions): Buffer {
  const u32 = (v: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(v >>> 0);
    return b;
  };
  const padded = (value: string, size: number) => {
    const b = Buffer.alloc(size);
    Buffer.from(value, 'utf8').copy(b, 0, 0, size);
    return Buffer.concat([u32(size), b]);
  };
  return Buffer.concat([
    u32(0x28),
    padded(o.serial, 16),
    u32(o.clientId),
    Buffer.from([0x01, 0x08]),
    padded(o.liveviewToken, 64),
    padded(o.connId, 16),
    u32(1),
  ]);
}

export class ImmiStream {
  private socket: TLSSocket;
  private timers: NodeJS.Timeout[] = [];
  private done = false;
  private pending: Buffer[] = [];
  private pendingBytes = 0;
  private talkAccepted: (() => void) | null = null;

  constructor(
    options: ImmiOptions,
    private handlers: Handlers,
  ) {
    this.socket = connect({
      host: options.host,
      port: options.port,
      servername: isIP(options.host) ? undefined : options.host,
      // Checked in isBlink() instead, before anything is sent.
      rejectUnauthorized: false,
    });
    this.socket.setTimeout(CONNECT_TIMEOUT_MS, () => this.end('the camera relay stopped answering'));
    this.socket.on('secureConnect', () => {
      if (this.isBlink(options)) this.onConnected(options);
      else this.end("could not confirm that this is Blink's video server");
    });
    this.socket.on('data', (chunk) => this.onData(chunk));
    this.socket.on('error', (e: NodeJS.ErrnoException) => this.end(e.code ?? e.message));
    this.socket.on('close', () => this.end(null));
  }

  stop() {
    this.done = true;
    this.cleanup();
  }

  /**
   * Push to talk, as in the Kotlin twin: 0x17 with sequence 3 opens the
   * camera's speaker and 0x18 accepts; then one ADTS AAC frame (16 kHz mono)
   * per 0x05 packet, counted from 0; 0x17 with sequence 4 closes it.
   */
  startTalk(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.talkAccepted = null;
        reject(new Error('The camera did not accept talk. Try again.'));
      }, TALK_TIMEOUT_MS);
      this.talkAccepted = () => {
        clearTimeout(timer);
        this.talkAccepted = null;
        resolve();
      };
      this.write(packetHeader(0x17, 0, 3));
    });
  }

  sendTalk(adts: Buffer, sequence: number) {
    this.write(Buffer.concat([packetHeader(0x05, adts.length, sequence), adts]));
  }

  stopTalk() {
    this.write(packetHeader(0x17, 0, 4));
  }

  private write(packet: Buffer) {
    if (!this.done) this.socket.write(packet);
  }

  /** An ordinary certificate valid for the host, or Blink's own on classic relays. */
  private isBlink(options: ImmiOptions) {
    if (this.socket.authorized) return true;
    const key = this.socket.getPeerX509Certificate()?.publicKey.export({ type: 'spki', format: 'der' });
    return options.blinkCert && !!key && createHash('sha256').update(key).digest('hex') === BLINK_RELAY_KEY_SHA256;
  }

  private onConnected(options: ImmiOptions) {
    this.socket.setNoDelay(true);
    this.socket.setTimeout(IDLE_TIMEOUT_MS);
    this.socket.write(Buffer.concat([authHeader(options), packetHeader(0x0a, 0, 0)]));

    // Relays drop silent consumers after ~15 s: keepalive every 10 s and
    // latency-stats (sequence 1000, 24 zero bytes) every second.
    let sequence = 0;
    const keepalive = () => this.socket.write(packetHeader(0x0a, 0, ++sequence));
    const stats = Buffer.concat([packetHeader(0x12, 24, 1000), Buffer.alloc(24)]);
    const latency = () => this.socket.write(stats);
    keepalive();
    latency();
    this.timers.push(setInterval(keepalive, 10_000), setInterval(latency, 1_000));
  }

  private onData(chunk: Buffer) {
    this.pending.push(chunk);
    this.pendingBytes += chunk.length;
    if (this.pendingBytes < HEADER) return;

    let buf = this.pending.length === 1 ? this.pending[0] : Buffer.concat(this.pending);
    while (!this.done && buf.length >= HEADER) {
      const type = buf.readUInt8(0);
      const length = buf.readUInt32BE(5);
      if (length > MAX_PAYLOAD) return this.end('unreadable data from the camera relay');
      if (buf.length < HEADER + length) break;
      const payload = buf.subarray(HEADER, HEADER + length);
      buf = buf.subarray(HEADER + length);
      // 0x08: the relay refused this session (new rms relays, blinkpy #1375).
      if (type === 0x08) return this.end('the relay rejected the session');
      if (type === 0x18) this.talkAccepted?.();
      if (type === 0x00 && length > 0 && payload[0] === 0x47) this.handlers.onVideo(payload);
    }
    this.pending = buf.length ? [buf] : [];
    this.pendingBytes = buf.length;
  }

  private end(error: string | null) {
    if (this.done) return;
    this.done = true;
    this.cleanup();
    this.handlers.onEnd(error);
  }

  private cleanup() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.pending = [];
    this.socket.destroy();
  }
}
