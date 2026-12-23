import type { LiveviewSession } from '../../../src/api/blink';
import { closeLive, inDemo, openLive } from './account';
import { DemoStream, demoVideo } from './demo';
import { encodeFrame, FRAME_SAMPLES, resetEncoder } from './aac';
import { ImmiStream } from './immi';
import { SilenceFiller } from './silence';

/**
 * Open live streams, keyed by an id the window chooses. The window reads each
 * one from `blink://app/live/<id>` (see main.ts), so no network port is
 * opened on the laptop.
 */
type Talk = {
  /** Sound blocks received, and AAC frames sent. */
  blocks: number;
  frames: number;
  /** Finishes when everything received so far has been sent. */
  sent: Promise<void>;
};

type Stream = {
  cancelled: boolean;
  live?: LiveviewSession;
  /** Where the video comes from: a camera's relay, or the demo. */
  source?: ImmiStream | DemoStream;
  silence: SilenceFiller;
  talk?: Talk;
  body?: ReadableStream<Uint8Array>;
  controller?: ReadableStreamDefaultController<Uint8Array>;
};

/** Unread video kept for a stuck player before giving up (~30 s of video). */
const MAX_BACKLOG = 8 * 1024 * 1024;

const streams = new Map<string, Stream>();

export async function startLive(
  id: string,
  cameraId: number,
  onEnded: (error: string | null) => void,
): Promise<void> {
  const stream: Stream = { cancelled: false, silence: new SilenceFiller() };
  streams.set(id, stream);
  try {
    const demo = inDemo() ? await demoVideo(cameraId) : null;
    const opened = demo ? null : await openLive(cameraId);
    stream.live = opened?.live;
    if (stream.cancelled) {
      if (stream.live) await closeLive(stream.live);
      return;
    }
    stream.body = new ReadableStream<Uint8Array>(
      { start: (c) => void (stream.controller = c) },
      new ByteLengthQueuingStrategy({ highWaterMark: MAX_BACKLOG }),
    );
    const ended = (error: string | null) => {
      void stopLive(id);
      onEnded(error);
    };
    const on = {
      onVideo: (ts: Buffer) => {
        if ((stream.controller?.desiredSize ?? 0) <= 0) return ended('the player could not keep up');
        stream.controller?.enqueue(new Uint8Array(stream.silence.push(ts)));
      },
      onEnd: ended,
    };
    if (demo) stream.source = new DemoStream(demo, on);
    else if (opened) stream.source = new ImmiStream({ ...opened.live, serial: opened.serial }, on);
  } catch (e) {
    streams.delete(id);
    throw e;
  }
}

/** The stream's bytes; each stream can be read once. */
export function takeBody(id: string): ReadableStream<Uint8Array> | null {
  const stream = streams.get(id);
  const body = stream?.body;
  if (!stream || !body) return null;
  stream.body = undefined;
  return body;
}

export async function stopLive(id: string): Promise<void> {
  const stream = streams.get(id);
  if (!stream) return;
  streams.delete(id);
  stream.cancelled = true;
  stream.source?.stop();
  try {
    stream.controller?.close();
  } catch {
    // The player already dropped it.
  }
  // Before `source` exists, startLive sees `cancelled` and ends it itself.
  if (stream.source && stream.live) await closeLive(stream.live);
}

export async function startTalk(id: string): Promise<void> {
  const stream = streams.get(id);
  if (!(stream?.source instanceof ImmiStream)) throw new Error('Live view is not open.');
  await resetEncoder();
  stream.silence.setTalking(true);
  try {
    await stream.source.startTalk();
    stream.talk = { blocks: 0, frames: 0, sent: Promise.resolve() };
  } catch (e) {
    stream.silence.setTalking(false);
    throw e;
  }
}

export async function talkAudio(id: string, samples: Float32Array): Promise<void> {
  const stream = streams.get(id);
  const talk = stream?.talk;
  if (!talk || !(samples instanceof Float32Array) || samples.length !== FRAME_SAMPLES) return;
  const block = talk.blocks++;
  // Calls can overlap; the camera needs the frames in order.
  talk.sent = talk.sent.then(async () => {
    for (const frame of await encodeFrame(samples, block)) {
      if (stream.source instanceof ImmiStream) stream.source.sendTalk(frame, talk.frames++);
    }
  });
  await talk.sent;
}

export async function stopTalk(id: string): Promise<void> {
  const stream = streams.get(id);
  const talk = stream?.talk;
  if (!stream || !talk) return;
  stream.talk = undefined;
  await talk.sent.catch(() => undefined);
  if (stream.source instanceof ImmiStream) stream.source.stopTalk();
  stream.silence.setTalking(false);
}

export async function stopAllLive(): Promise<void> {
  await Promise.all([...streams.keys()].map(stopLive));
}
