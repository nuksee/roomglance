import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CameraInfo } from '../ipc';

/**
 * The demo: made-up cameras for trying the app without a Blink account (the
 * Microsoft Store's testers need this). It never contacts Blink. The window
 * labels it as a demo everywhere and never shows its video as live.
 */
const CAMERAS: { id: number; name: string; file: string | null; photoAgeMin: number }[] = [
  { id: 1, name: 'Living room', file: 'living-room', photoAgeMin: 12 },
  { id: 2, name: 'Front garden', file: 'front-garden', photoAgeMin: 47 },
  { id: 3, name: 'Garage', file: null, photoAgeMin: 0 },
];

const asset = (name: string) => readFile(join(__dirname, 'demo', name));

export function demoCameras(): CameraInfo[] {
  return CAMERAS.map(({ id, name, file, photoAgeMin }) => ({
    id,
    name,
    online: !!file,
    thumbnailAt: file && new Date(Date.now() - photoAgeMin * 60_000).toISOString(),
  }));
}

export async function demoPhoto(cameraId: number): Promise<string | null> {
  const file = CAMERAS.find((c) => c.id === cameraId)?.file;
  return file ? `data:image/jpeg;base64,${(await asset(`${file}.jpg`)).toString('base64')}` : null;
}

export async function demoVideo(cameraId: number): Promise<Buffer> {
  const file = CAMERAS.find((c) => c.id === cameraId)?.file;
  if (!file) throw new Error('This demo camera is offline.');
  return asset(`${file}.ts`);
}

const PACKET = 188;

/** The clock in an MPEG-TS packet, in ms, if it carries one. */
function clockOf(packet: Buffer): number | null {
  const hasClock = packet[3] & 0x20 && packet[4] > 0 && packet[5] & 0x10;
  return hasClock ? (packet.readUInt32BE(6) * 2 + (packet[10] >> 7)) / 90 : null;
}

/** Plays a recorded MPEG-TS at its own speed, in place of a camera's ImmiStream. */
export class DemoStream {
  private offset = 0;
  private readonly startedAt = Date.now();
  private firstClock: number | null = null;
  private readonly timer: NodeJS.Timeout;

  constructor(
    private readonly video: Buffer,
    private readonly on: { onVideo: (ts: Buffer) => void; onEnd: (error: string | null) => void },
  ) {
    this.timer = setInterval(() => this.send(), 40);
  }

  /** Sends every packet that is due by now. */
  private send() {
    const from = this.offset;
    for (; this.offset < this.video.length; this.offset += PACKET) {
      const clock = clockOf(this.video.subarray(this.offset, this.offset + PACKET));
      if (clock === null) continue;
      this.firstClock ??= clock;
      if (clock - this.firstClock > Date.now() - this.startedAt) break;
    }
    if (this.offset > from) return this.on.onVideo(this.video.subarray(from, this.offset));
    if (this.offset >= this.video.length) {
      this.stop();
      this.on.onEnd(null);
    }
  }

  stop() {
    clearInterval(this.timer);
  }
}
