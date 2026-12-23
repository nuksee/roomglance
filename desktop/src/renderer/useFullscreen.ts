import { useCallback, useEffect, useRef, useState } from 'react';

const IDLE_MS = 2500;

/**
 * Fullscreen for one element (button, F11 or F; Esc leaves). `idle` turns
 * true when the mouse rests, so controls can get out of the picture's way.
 */
export function useFullscreen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [on, setOn] = useState(false);
  const [idle, setIdle] = useState(false);

  const toggle = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void ref.current?.requestFullscreen().catch(() => undefined);
  }, []);

  useEffect(() => {
    const onChange = () => setOn(!!document.fullscreenElement);
    const onKey = (e: KeyboardEvent) => {
      const f = e.key === 'F11' || (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.altKey && !e.metaKey);
      const typing = e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement;
      if (!f || e.repeat || typing || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      toggle();
    };
    document.addEventListener('fullscreenchange', onChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [toggle]);

  useEffect(() => {
    if (!on) return setIdle(false);
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), IDLE_MS);
    };
    wake();
    const events = ['pointermove', 'pointerdown', 'keydown'] as const;
    events.forEach((e) => window.addEventListener(e, wake));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, wake));
    };
  }, [on]);

  return { ref, on, idle, toggle };
}
