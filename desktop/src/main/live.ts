import type { LiveviewSession } from '../../../src/api/blink';
import { closeLive, inDemo, openLive } from './account';
import { DemoStream, demoVideo } from './demo';
import { ImmiStream } from './immi';

/**
 * Open live streams, keyed by an id the window chooses. The window reads each
 * one from `blink://app/live/<id>` (see main.ts), so no network port is
 * opened on the laptop.
 */
type Stream = {
  cancelled: boolean;
  live?: LiveviewSession;
  /** Where the video comes from: a camera's relay, or the demo. */
  source?: ImmiStream | DemoStream;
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
  const stream: Stream = { cancelled: false };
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
      onVideo: (ts: Uint8Array) => {
        if ((stream.controller?.desiredSize ?? 0) <= 0) return ended('the player could not keep up');
        // Copy: `ts` is a view into a buffer the source keeps using.
        stream.controller?.enqueue(new Uint8Array(ts));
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

export async function stopAllLive(): Promise<void> {
  await Promise.all([...streams.keys()].map(stopLive));
}
