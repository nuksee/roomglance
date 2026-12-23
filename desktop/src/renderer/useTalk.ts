import { useCallback, useEffect, useRef, useState } from 'react';
import { api, messageOf } from './api';

/** 'starting': waiting for the microphone and the camera. 'on': it hears you. */
export type TalkState = 'off' | 'starting' | 'on';

/** Holds shorter than this carry no usable speech. */
const MIN_TALK_MS = 700;
const NOTE_MS = 8000;
const TOO_SHORT = 'Too short to send. Keep holding until the button turns red, then speak.';

type Mic = { close: () => void; peak: () => number };

/** Opens the microphone only for as long as the button is held. */
async function openMic(onBlock: (samples: Float32Array) => void): Promise<Mic> {
  const stream = await navigator.mediaDevices
    .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
    .catch((e: DOMException) => {
      if (e.name === 'NotFoundError') throw new Error('No microphone was found on this PC.');
      if (e.name === 'NotAllowedError')
        throw new Error('Windows is blocking the microphone. Allow it in Settings > Privacy & security > Microphone.');
      throw new Error('The microphone could not be opened. Another app may be using it.');
    });
  const context = new AudioContext({ sampleRate: 16_000 });
  const close = () => {
    stream.getTracks().forEach((t) => t.stop());
    void context.close();
  };
  try {
    await context.audioWorklet.addModule('mic-worklet.js');
    let peak = 0;
    const blocks = new AudioWorkletNode(context, 'mic-blocks', { numberOfOutputs: 0 });
    blocks.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      for (const s of data) peak = Math.max(peak, Math.abs(s));
      onBlock(data);
    };
    context.createMediaStreamSource(stream).connect(blocks);
    return { close, peak: () => peak };
  } catch (e) {
    close();
    throw e;
  }
}

/** Hold to talk: this PC's microphone to the camera's speaker. */
export function useTalk(streamId: string | null, live: boolean) {
  const [state, setState] = useState<TalkState>('off');
  const [note, setNote] = useState<string | null>(null);
  /** Ends the hold in progress. */
  const releaseRef = useRef<(() => void) | null>(null);

  const release = useCallback(() => releaseRef.current?.(), []);

  const hold = useCallback(async () => {
    if (!streamId || releaseRef.current) return;
    let held = true;
    let onRelease = () => {};
    const released = new Promise<void>((r) => (onRelease = r));
    releaseRef.current = () => {
      held = false;
      onRelease();
    };
    setNote(null);
    setState('starting');

    let accepted = false;
    let mic: Mic | null = null;
    let problem: string | null = null;
    try {
      mic = await openMic((samples) => {
        if (accepted && held)
          api.talkAudio(streamId, samples).catch((e) => {
            problem ??= messageOf(e);
            onRelease();
          });
      });
      if (held) {
        await api.startTalk(streamId);
        accepted = true;
      }
      const since = Date.now();
      if (held) {
        setState('on');
        await released;
      }
      if (!problem && (!accepted || Date.now() - since < MIN_TALK_MS)) problem = TOO_SHORT;
      else if (!problem && mic.peak() < 0.01) problem = 'The microphone picked up nothing. Check that it isn’t muted.';
    } catch (e) {
      problem = messageOf(e);
    }
    mic?.close();
    if (accepted) await api.stopTalk(streamId).catch(() => undefined);
    releaseRef.current = null;
    setState('off');
    setNote(problem);
  }, [streamId]);

  // Letting go anywhere ends it, also when the window loses the mouse or the
  // video stops: the microphone must never stay open by accident.
  useEffect(() => {
    if (state === 'off') return;
    if (!live) release();
    const events = ['pointerup', 'pointercancel', 'blur'] as const;
    events.forEach((e) => window.addEventListener(e, release));
    return () => events.forEach((e) => window.removeEventListener(e, release));
  }, [state, live, release]);
  useEffect(() => release, [release]);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);

  return { state, note, hold, release };
}
