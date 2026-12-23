/** What the window can ask the main process for (exposed by preload.ts). */
export type CameraInfo = {
  id: number;
  name: string;
  online: boolean;
  motionEnabled: boolean;
  thumbnailAt: string | null;
};

export type ClipInfo = {
  id: number;
  cameraName: string;
  createdAt: string;
};

export type Api = {
  restore(): Promise<{ email: string } | null>;
  login(email: string, password: string): Promise<'ok' | '2fa'>;
  verify(code: string): Promise<void>;
  /** Made-up cameras instead of an account. */
  startDemo(): Promise<void>;
  signOut(): Promise<void>;
  cameras(): Promise<CameraInfo[]>;
  photo(cameraId: number): Promise<string | null>;
  /** Asks the camera for a new photo; it is there once this resolves. */
  takePhoto(cameraId: number): Promise<void>;
  setMotion(cameraId: number, enabled: boolean): Promise<void>;
  /** What the cameras recorded in the last 30 days, newest first. */
  clips(): Promise<ClipInfo[]>;
  startLive(streamId: string, cameraId: number): Promise<void>;
  stopLive(streamId: string): Promise<void>;
  /** Resolves once the camera listens. */
  startTalk(streamId: string): Promise<void>;
  /** 1024 samples of 16 kHz mono sound. */
  talkAudio(streamId: string, samples: Float32Array): Promise<void>;
  stopTalk(streamId: string): Promise<void>;
};

export type Method = keyof Api;

/** Errors cross as text: Electron would wrap a thrown one in its own words. */
export type Reply = { ok: true; value: unknown } | { ok: false; message: string };

export type LiveEnded = { streamId: string; error: string | null };

export type Bridge = {
  call(method: Method, ...args: unknown[]): Promise<Reply>;
  onLiveEnded(listener: (event: LiveEnded) => void): () => void;
};

export const METHODS: Method[] = [
  'restore',
  'login',
  'verify',
  'startDemo',
  'signOut',
  'cameras',
  'photo',
  'takePhoto',
  'setMotion',
  'clips',
  'startLive',
  'stopLive',
  'startTalk',
  'talkAudio',
  'stopTalk',
];
