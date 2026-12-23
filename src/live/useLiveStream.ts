import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useVideoPlayer, type VideoPlayer } from 'expo-video';
import {
  addImmiListener,
  requestMicPermission,
  startImmi,
  startTalk,
  stopImmi,
  stopTalk,
} from '../../modules/blink-immi/src';
import { endLiveview, startLiveview, type Camera, type LiveviewSession, type Session } from '../api/blink';

/**
 * connecting: no video yet (show the old thumbnail, dimmed and labelled).
 * live:       the player is actually playing.
 * stalled:    it was playing and stopped/buffers; the frozen frame stays but
 *             is labelled as not live.
 * error:      failed or the relay closed (back to the labelled thumbnail).
 */
export type LivePhase = 'connecting' | 'live' | 'stalled' | 'error';

export type LiveStream = {
  phase: LivePhase;
  message: string;
  player: VideoPlayer;
  localUrl: string | null;
  retry: () => void;
  /** 'off' | 'starting' (waiting for the camera) | 'on' (mic is live). */
  talk: TalkState;
  talkError: string | null;
  /** Hold-to-talk: call on press-in and press-out. */
  beginTalk: () => void;
  endTalk: () => void;
};

/** Holds shorter than this carry no usable speech. */
const MIN_TALK_MS = 700;
const TALK_NOTE_MS = 10000;
const TOO_SHORT = 'Too short to send. Keep holding until the button turns red, then speak.';

export type TalkState = 'off' | 'starting' | 'on';

type Options = {
  camera: Camera;
  /** Latest session (sessions rotate; never capture a stale one). */
  getSession: () => Session;
  onSession: (s: Session) => void;
  /** Delay before connecting, to stagger several cameras in the grid. */
  startDelayMs?: number;
  /** Play the camera's microphone audio (default: muted). */
  muted?: boolean;
};

/**
 * One camera's live stream: Blink liveview session -> native IMMI relay
 * (stream id `cam-<id>`, so several can run at once) -> loopback TS -> player.
 */
export function useLiveStream({
  camera,
  getSession,
  onSession,
  startDelayMs = 0,
  muted = true,
}: Options): LiveStream {
  const streamId = `cam-${camera.id}`;
  const [phase, setPhase] = useState<LivePhase>('connecting');
  const [message, setMessage] = useState('Connecting to the camera…');
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [talk, setTalk] = useState<TalkState>('off');
  const [talkError, setTalkError] = useState<string | null>(null);
  const holdRef = useRef(false);
  /** When the camera accepted talk (the mic opened), for judging short holds. */
  const talkOnAt = useRef(0);
  const phaseRef = useRef<LivePhase>('connecting');
  phaseRef.current = phase;
  const getSessionRef = useRef(getSession);
  getSessionRef.current = getSession;
  const onSessionRef = useRef(onSession);
  onSessionRef.current = onSession;

  const player = useVideoPlayer(localUrl, (p) => {
    p.loop = false;
    p.muted = true;
  });

  // Mute the camera while talking to it, so its speaker isn't fed back.
  useEffect(() => {
    player.muted = muted || talk !== 'off';
  }, [muted, talk, player]);

  useEffect(() => {
    if (localUrl) player.play();
  }, [localUrl, player]);

  // Android pauses every player whenever the app leaves the front (even
  // briefly, e.g. a system prompt) and never resumes them. Resume live video.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && localUrl) player.play();
    });
    return () => sub.remove();
  }, [localUrl, player]);

  useEffect(() => {
    const sub = player.addListener('playingChange', ({ isPlaying }) => {
      if (isPlaying) setPhase('live');
      else setPhase((p) => (p === 'live' ? 'stalled' : p));
    });
    return () => sub.remove();
  }, [player]);

  useEffect(() => {
    let cancelled = false;
    let live: LiveviewSession | null = null;
    setPhase('connecting');
    setMessage('Connecting to the camera…');
    setLocalUrl(null);

    const listener = addImmiListener(streamId, (event) => {
      if (cancelled) return;
      if (event.type === 'error') {
        setPhase('error');
        setMessage(`Live video did not arrive (${event.message}).`);
      }
      if (event.type === 'talkError') {
        setTalk('off');
        setTalkError(`Talk stopped (${event.message}).`);
      }
      if (event.type === 'talkStopped') {
        setTalk('off');
        if (Date.now() - talkOnAt.current < MIN_TALK_MS) {
          setTalkError(TOO_SHORT);
          return;
        }
        // Shown briefly after each hold, to tell a silent mic from a camera
        // that ignores the audio.
        const secs = ((event.frames ?? 0) * 1024) / 16000;
        const level = Math.round(((event.micPeak ?? 0) / 32767) * 100);
        setTalkError(
          `Sent ${secs.toFixed(1)} s of audio · mic level ${level}%` +
            (event.micSilenced
              ? ' (Android blocked the mic: check the microphone access switch)'
              : level < 2
                ? ' (the phone mic picked up nothing)'
                : '') +
            ` · camera sent ${event.videoKb ?? 0} KB meanwhile`,
        );
      }
      if (event.type === 'closed') {
        setTalk('off');
        setPhase('error');
        setMessage(
          phaseRef.current === 'connecting' ? 'The live connection was closed.' : 'Live view ended.',
        );
      }
    });

    const timer = setTimeout(async () => {
      try {
        const { session: s, live: lv } = await startLiveview(getSessionRef.current(), camera);
        onSessionRef.current(s);
        if (cancelled) {
          void endLiveview(s, lv);
          return;
        }
        live = lv;
        const { localUrl: url } = await startImmi(streamId, {
          host: lv.host,
          port: lv.port,
          serial: camera.serial,
          clientId: lv.clientId,
          liveviewToken: lv.liveviewToken,
          connId: lv.connId,
          blinkCert: lv.blinkCert,
        });
        if (cancelled) void stopImmi(streamId);
        else setLocalUrl(url);
      } catch (e) {
        if (!cancelled) {
          setPhase('error');
          setMessage(e instanceof Error ? e.message : 'Live view failed.');
        }
      }
    }, startDelayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      listener.remove();
      void stopImmi(streamId);
      if (live) void endLiveview(getSessionRef.current(), live);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera.id, attempt]);

  // Talk messages are temporary.
  useEffect(() => {
    if (!talkError) return;
    const timer = setTimeout(() => setTalkError(null), TALK_NOTE_MS);
    return () => clearTimeout(timer);
  }, [talkError]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  const beginTalk = useCallback(() => {
    holdRef.current = true;
    talkOnAt.current = Infinity;
    setTalkError(null);
    setTalk('starting');
    void (async () => {
      try {
        const perm = await requestMicPermission();
        if (!perm.granted) throw new Error('Allow microphone access to talk to the camera.');
        // Released while the permission prompt was up: don't start.
        if (!holdRef.current) {
          setTalk('off');
          setTalkError(TOO_SHORT);
          return;
        }
        await startTalk(streamId);
        talkOnAt.current = Date.now();
        if (holdRef.current) setTalk('on');
        else {
          await stopTalk(streamId);
          setTalk('off');
          setTalkError(TOO_SHORT);
        }
      } catch (e) {
        setTalk('off');
        setTalkError(e instanceof Error ? e.message : 'Talk failed.');
      }
    })();
  }, [streamId]);

  const endTalk = useCallback(() => {
    holdRef.current = false;
    void stopTalk(streamId).finally(() => setTalk('off'));
  }, [streamId]);

  return { phase, message, player, localUrl, retry, talk, talkError, beginTalk, endTalk };
}
