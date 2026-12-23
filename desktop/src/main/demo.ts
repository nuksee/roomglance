import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CameraInfo, ClipInfo } from '../ipc';

/**
 * The demo: made-up cameras for trying the app without a Blink account (the
 * Microsoft Store's testers need this). It never contacts Blink. The window
 * labels it as a demo everywhere and never shows its video as live.
 */
type DemoCamera = { id: number; name: string; file: string | null; motion: boolean; photoAt: number };

let cameras: DemoCamera[] = [];

const MINUTE = 60_000;

/** The demo starts the same way every time. */
export function resetDemo() {
  const now = Date.now();
  cameras = [
    { id: 1, name: 'Living room', file: 'living-room', motion: true, photoAt: now - 12 * MINUTE },
    { id: 2, name: 'Front garden', file: 'front-garden', motion: true, photoAt: now - 47 * MINUTE },
    { id: 3, name: 'Kitchen', file: 'kitchen', motion: false, photoAt: now - 25 * MINUTE },
    { id: 4, name: 'Back garden', file: 'back-garden', motion: true, photoAt: now - 190 * MINUTE },
    { id: 5, name: 'Garage', file: null, motion: false, photoAt: 0 },
  ];
}

const asset = (name: string) => readFile(join(__dirname, 'demo', name));

function online(cameraId: number): DemoCamera & { file: string } {
  const camera = cameras.find((c) => c.id === cameraId);
  if (!camera?.file) throw new Error('This demo camera is offline.');
  return camera as DemoCamera & { file: string };
}

export function demoCameras(): CameraInfo[] {
  return cameras.map(({ id, name, file, motion, photoAt }) => ({
    id,
    name,
    online: !!file,
    motionEnabled: motion,
    thumbnailAt: file && new Date(photoAt).toISOString(),
  }));
}

/** The same picture with a new time. */
export async function takeDemoPhoto(cameraId: number): Promise<void> {
  const camera = online(cameraId);
  await new Promise((r) => setTimeout(r, 1200));
  camera.photoAt = Date.now();
}

export function setDemoMotion(cameraId: number, enabled: boolean) {
  online(cameraId).motion = enabled;
}

export function demoClips(): ClipInfo[] {
  const names = ['Front garden', 'Back garden', 'Living room', 'Front garden', 'Back garden'];
  return [47, 190, 610, 1500, 2900].map((minutes, i) => ({
    id: i + 1,
    cameraName: names[i],
    createdAt: new Date(Date.now() - minutes * MINUTE).toISOString(),
  }));
}

export async function demoPhoto(cameraId: number): Promise<string | null> {
  const file = cameras.find((c) => c.id === cameraId)?.file;
  return file ? `data:image/jpeg;base64,${(await asset(`${file}.jpg`)).toString('base64')}` : null;
}

export async function demoVideo(cameraId: number): Promise<Buffer> {
  return asset(`${online(cameraId).file}.ts`);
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
