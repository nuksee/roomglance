import { join } from 'node:path';
import { Worker } from 'node:worker_threads';

/**
 * AAC for push to talk: cameras want 16 kHz mono AAC-LC, which Windows' own
 * encoder can't make. This runs the FFmpeg-based encoder (WebAssembly) that
 * ships as a self-contained worker in @mediabunny/aac-encoder; the messages
 * are defined in that package's src/shared.ts, so its version is pinned.
 */
export const SAMPLE_RATE = 16_000;
export const FRAME_SAMPLES = 1024;
const BITRATE = 24_000;

type Result = { ctx: number; packets: { encodedData: ArrayBuffer }[] };
type Reply = { id: number; success: true; data: Result } | { id: number; success: false; error: unknown };

let worker: Worker | null = null;
let ready: Promise<number> | null = null;
let nextId = 0;
const waiting = new Map<number, { resolve: (r: Result) => void; reject: (e: unknown) => void }>();

function send(command: object): Promise<Result> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker?.postMessage({ id, command });
  });
}

/** Starts the encoder on first use; it is then kept for the next talk. */
function encoder(): Promise<number> {
  ready ??= (() => {
    const w = new Worker(join(__dirname, 'aac-worker.js'));
    w.unref();
    worker = w;
    w.on('message', (reply: Reply) => {
      const call = waiting.get(reply.id);
      waiting.delete(reply.id);
      if (reply.success) call?.resolve(reply.data);
      else call?.reject(reply.error);
    });
    w.on('error', (e) => {
      waiting.forEach((call) => call.reject(e));
      waiting.clear();
      ready = null;
    });
    const data = { numberOfChannels: 1, sampleRate: SAMPLE_RATE, bitrate: BITRATE };
    return send({ type: 'init', data }).then((r) => r.ctx);
  })();
  return ready;
}

/** Call before each talk: loads the encoder and forgets the last talk's sound. */
export async function resetEncoder(): Promise<void> {
  await send({ type: 'flush', data: { ctx: await encoder() } });
}

/** Encodes FRAME_SAMPLES samples; returns ADTS frames (none for the first call). */
export async function encodeFrame(samples: Float32Array, index: number): Promise<Buffer[]> {
  const ctx = await encoder();
  const audioData = new Float32Array(samples).buffer;
  const { packets } = await send({ type: 'encode', data: { ctx, audioData, timestamp: index * FRAME_SAMPLES } });
  return packets.map((p) => adts(Buffer.from(p.encodedData)));
}

/** 7-byte ADTS header: AAC-LC, 16 kHz (index 8), mono, no CRC. */
function adts(aac: Buffer): Buffer {
  const length = aac.length + 7;
  const header = [0xff, 0xf1, 0x60, 0x40 | (length >> 11), (length >> 3) & 0xff, ((length & 7) << 5) | 0x1f, 0xfc];
  return Buffer.concat([Buffer.from(header), aac]);
}
