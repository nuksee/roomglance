import { useEffect, useRef, useState } from 'react';
import mpegts from 'mpegts.js';
import { api, messageOf } from './api';

/**
 * connecting: no video yet.
 * live:       the player is actually playing.
 * stalled:    it was playing and stopped; the frozen frame is not live.
 * ended:      failed, or the relay closed.
 */
export type Phase = 'connecting' | 'live' | 'stalled' | 'ended';

/** No new picture for this long means the video is not live any more. */
const FROZEN_MS = 2500;
const FIRST_PICTURE_MS = 30_000;

mpegts.LoggingControl.enableAll = false;

/** One camera's live stream, played in the returned <video>. */
export function useLive(cameraId: number, demo: boolean, startDelayMs: number) {
  const delayRef = useRef(startDelayMs);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>('connecting');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [streamId, setStreamId] = useState<string | null>(null);

  useEffect(() => {
    const video = videoRef.current!;
    const streamId = crypto.randomUUID();
    let player: mpegts.Player | null = null;
    let over = false;
    let everLive = false;
    let lastTime = 0;
    let lastMoved = Date.now();
    setStreamId(streamId);
    setPhase('connecting');
    setMessage(demo ? 'Starting the demo video…' : 'Connecting to the camera…');

    const close = () => {
      over = true;
      clearTimeout(timer);
      clearInterval(watch);
      offEnded();
      player?.destroy();
      player = null;
      void api.stopLive(streamId).catch(() => undefined);
    };
    const end = (text: string) => {
      if (over) return;
      close();
      setPhase('ended');
      setMessage(text);
    };

    // "Live" follows the picture itself: only while playback time advances.
    const watch = setInterval(() => {
      const now = Date.now();
      if (video.currentTime !== lastTime) {
        const moving = video.currentTime > lastTime && video.videoWidth > 0;
        lastTime = video.currentTime;
        if (!moving) return;
        lastMoved = now;
        everLive = true;
        setPhase('live');
      } else if (everLive && now - lastMoved > FROZEN_MS) {
        setPhase('stalled');
      } else if (!everLive && now - lastMoved > FIRST_PICTURE_MS) {
        end('No video arrived from the camera.');
      }
    }, 250);

    const offEnded = window.blink.onLiveEnded((event) => {
      if (event.streamId !== streamId) return;
      if (event.error) end(`Live video stopped (${event.error}).`);
      else if (demo) end('The demo video ended.');
      else end(everLive ? 'Live view ended.' : 'The live connection was closed.');
    });

    // Only the first start is staggered, not "Watch again".
    const delay = delayRef.current;
    delayRef.current = 0;
    const timer = setTimeout(async () => {
      try {
        await api.startLive(streamId, cameraId);
        if (over) return;
        lastMoved = Date.now();
        player = mpegts.createPlayer(
          { type: 'mpegts', isLive: true, url: `${location.origin}/live/${streamId}` },
          {
            enableStashBuffer: false,
            liveSync: true,
            liveSyncTargetLatency: 1,
            liveSyncMaxLatency: 2.5,
            autoCleanupSourceBuffer: true,
          },
        );
        player.on(mpegts.Events.ERROR, (_type: string, detail: string) => end(`The video could not be played (${detail}).`));
        player.attachMediaElement(video);
        player.load();
        await player.play();
      } catch (e) {
        // close() interrupts play(); that is not an error.
        end(messageOf(e));
      }
    }, delay);

    return () => {
      if (!over) close();
    };
  }, [cameraId, demo, attempt]);

  return { videoRef, streamId, phase, message, retry: () => setAttempt((a) => a + 1) };
}
