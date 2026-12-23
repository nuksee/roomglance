/** What the window can ask the main process for (exposed by preload.ts). */
export type CameraInfo = {
  id: number;
  name: string;
  online: boolean;
  thumbnailAt: string | null;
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
  startLive(streamId: string, cameraId: number): Promise<void>;
  stopLive(streamId: string): Promise<void>;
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
  'startLive',
  'stopLive',
];
