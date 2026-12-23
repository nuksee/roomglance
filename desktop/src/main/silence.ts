/**
 * Cameras stop sending sound while their speaker plays (push to talk), but
 * the player waits for sound before it shows the next picture. This adds
 * silent AAC to the MPEG-TS for as long as the sound is missing, so the
 * picture stays live. Everything else passes through unchanged.
 */
const PACKET = 188;
const CLOCK = 90_000;
/** Missing sound this long (in clock ticks) is a gap, not just late. */
const GAP = CLOCK * 0.3;
const WRAP = 2 ** 33;

const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
/** One silent AAC-LC frame, by channel count (from mpegts.js). */
const SILENT: Record<number, number[]> = {
  1: [0x00, 0xc8, 0x00, 0x80, 0x23, 0x80],
  2: [0x21, 0x00, 0x49, 0x90, 0x02, 0x19, 0x00, 0x23, 0x80],
};

export class SilenceFiller {
  private rest = Buffer.alloc(0);
  private talking = false;
  /** From the start of a talk until the camera's sound is back after it. */
  private watching = false;
  private filling = false;
  private pmtPid = -1;
  private audioPid = -1;
  private videoPid = -1;
  /** The latest sound: where it starts, and its AAC so far. */
  private audioPts: number | null = null;
  private audio: Buffer[] = [];
  private header: Buffer | null = null;
  private counter = 0;
  private renumber = false;

  setTalking(on: boolean) {
    this.talking = on;
    if (on) this.watching = true;
  }

  push(chunk: Buffer): Buffer {
    const data = Buffer.concat([this.rest, chunk]);
    const whole = data.length - (data.length % PACKET);
    this.rest = data.subarray(whole);
    const out: Buffer[] = [];
    for (let at = 0; at < whole; at += PACKET) this.packet(data.subarray(at, at + PACKET), out);
    return Buffer.concat(out);
  }

  private packet(p: Buffer, out: Buffer[]) {
    const pid = ((p[1] & 0x1f) << 8) | p[2];
    const start = !!(p[1] & 0x40);
    const payloadAt = 4 + (p[3] & 0x20 ? 1 + p[4] : 0);
    const hasPayload = !!(p[3] & 0x10) && payloadAt < PACKET;

    if (p[0] === 0x47 && hasPayload) {
      if (pid === 0 && start) this.readPat(p, payloadAt);
      else if (pid === this.pmtPid && start) this.readPmt(p, payloadAt);
      else if (pid === this.audioPid) this.readAudio(p, payloadAt, start);
      else if (pid === this.videoPid && start) this.fillUpTo(readPts(p, payloadAt), out);
    }
    out.push(p);
  }

  private readPat(p: Buffer, at: number) {
    const section = at + 1 + p[at];
    for (let i = section + 8; i + 4 <= PACKET - 4; i += 4) {
      if (p.readUInt16BE(i) === 0) continue;
      this.pmtPid = p.readUInt16BE(i + 2) & 0x1fff;
      return;
    }
  }

  private readPmt(p: Buffer, at: number) {
    const section = at + 1 + p[at];
    if (section + 12 > PACKET) return;
    const end = Math.min(section + 3 + (p.readUInt16BE(section + 1) & 0xfff) - 4, PACKET);
    let i = section + 12 + (p.readUInt16BE(section + 10) & 0xfff);
    this.audioPid = this.videoPid = -1;
    for (; i + 5 <= end; i += 5 + (p.readUInt16BE(i + 3) & 0xfff)) {
      const pid = p.readUInt16BE(i + 1) & 0x1fff;
      if (p[i] === 0x0f) this.audioPid = pid;
      if (p[i] === 0x1b || p[i] === 0x24) this.videoPid = pid;
    }
  }

  private readAudio(p: Buffer, at: number, start: boolean) {
    if (start) {
      const pts = readPts(p, at);
      if (pts !== null) {
        this.audioPts = pts;
        this.audio = [];
      }
      at += 9 + p[at + 8];
      this.filling = false;
      if (!this.talking) this.watching = false;
    }
    if (at < PACKET) this.audio.push(Buffer.from(p.subarray(at)));
    // Added packets shift the numbering of all later ones.
    if (this.renumber) p[3] = (p[3] & 0xf0) | this.counter;
    this.counter = ((p[3] & 0x0f) + 1) & 0x0f;
  }

  /** Where the sound so far ends, in clock ticks. */
  private soundEnd(): number | null {
    if (this.audioPts === null) return null;
    const aac = Buffer.concat(this.audio);
    let end = this.audioPts;
    for (let at = 0; at + 7 <= aac.length && aac[at] === 0xff; ) {
      this.header = aac.subarray(at, at + 7);
      const length = ((aac[at + 3] & 3) << 11) | (aac[at + 4] << 3) | (aac[at + 5] >> 5);
      if (length < 7) break;
      end += frameTicks(this.header);
      at += length;
    }
    return end;
  }

  private fillUpTo(pictureAt: number | null, out: Buffer[]) {
    if (!this.watching || pictureAt === null) return;
    const from = this.soundEnd();
    if (from === null || !this.header) return;
    const missing = ((pictureAt - from + WRAP * 1.5) % WRAP) - WRAP / 2;
    if (missing < (this.filling ? 0 : GAP) || missing > CLOCK * 10) return;
    const frame = silentFrame(this.header);
    const count = Math.floor(missing / frameTicks(this.header));
    if (!frame || count < 1) return;
    this.filling = true;
    this.renumber = true;
    const aac = Buffer.concat(Array<Buffer>(count).fill(frame));
    out.push(...this.packets(aac, Math.round(from) % WRAP));
    this.audioPts = from;
    this.audio = [aac];
  }

  private packets(aac: Buffer, pts: number): Buffer[] {
    const high = Math.floor(pts / 2 ** 30) & 7;
    const pes = Buffer.concat([
      Buffer.from([0, 0, 1, 0xc0, (aac.length + 8) >> 8, (aac.length + 8) & 0xff, 0x80, 0x80, 5]),
      Buffer.from([
        0x21 | (high << 1),
        (pts >> 22) & 0xff,
        ((pts >> 14) & 0xfe) | 1,
        (pts >> 7) & 0xff,
        ((pts << 1) & 0xfe) | 1,
      ]),
      aac,
    ]);
    const packets: Buffer[] = [];
    for (let at = 0; at < pes.length; ) {
      const size = Math.min(PACKET - 4, pes.length - at);
      const p = Buffer.alloc(PACKET, 0xff);
      const pad = PACKET - 4 - size;
      p[0] = 0x47;
      p[1] = (at === 0 ? 0x40 : 0) | (this.audioPid >> 8);
      p[2] = this.audioPid & 0xff;
      p[3] = (pad ? 0x30 : 0x10) | this.counter;
      if (pad) p[4] = pad - 1;
      if (pad > 1) p[5] = 0;
      pes.copy(p, 4 + pad, at, at + size);
      this.counter = (this.counter + 1) & 0x0f;
      packets.push(p);
      at += size;
    }
    return packets;
  }
}

/** The time in a PES header that starts at `at`, if it has one. */
function readPts(p: Buffer, at: number): number | null {
  if (at + 14 > PACKET || !(p[at + 7] & 0x80)) return null;
  const b = p.subarray(at + 9, at + 14);
  return ((b[0] >> 1) & 7) * 2 ** 30 + ((b[1] << 22) | ((b[2] >> 1) << 15) | (b[3] << 7) | (b[4] >> 1));
}

const frameTicks = (adts: Buffer) => (1024 * CLOCK) / (RATES[(adts[2] >> 2) & 0x0f] ?? 16000);

/** Silence in the same format as the camera's own sound. */
function silentFrame(like: Buffer): Buffer | null {
  const silent = SILENT[((like[2] & 1) << 2) | (like[3] >> 6)];
  if (!silent) return null;
  const length = 7 + silent.length;
  const header = Buffer.from(like.subarray(0, 7));
  header[1] |= 1; // no CRC
  header[3] = (header[3] & 0xfc) | (length >> 11);
  header[4] = (length >> 3) & 0xff;
  header[5] = ((length & 7) << 5) | 0x1f;
  header[6] = 0xfc;
  return Buffer.concat([header, Buffer.from(silent)]);
}
