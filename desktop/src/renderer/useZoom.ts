import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';

const MAX = 6;
const DOUBLE_CLICK = 2.5;

type View = { scale: number; x: number; y: number };
const WHOLE: View = { scale: 1, x: 0, y: 0 };

/** Wheel, touchpad pinch, double-click and drag to look closer at a picture. */
export function useZoom(enabled: boolean) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(WHOLE);

  /** Zoom by `factor`, keeping the picture under (px, py) in place. */
  const zoomBy = useCallback((factor: number, px?: number, py?: number) => {
    setView((v) => {
      const { clientWidth: w, clientHeight: h } = stageRef.current!;
      const scale = Math.min(Math.max(v.scale * factor, 1), MAX);
      const [cx, cy] = [px ?? w / 2, py ?? h / 2];
      const k = scale / v.scale;
      return clamp({ scale, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }, w, h);
    });
  }, []);
  const reset = useCallback(() => setView(WHOLE), []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!enabled || !stage) return reset();
    let drag: { x: number; y: number } | null = null;
    const at = (e: MouseEvent) => {
      const box = stage.getBoundingClientRect();
      return [e.clientX - box.left, e.clientY - box.top] as const;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // A touchpad pinch arrives as small ctrl+wheel steps.
      zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), ...at(e));
    };
    const onDouble = (e: MouseEvent) => {
      const [x, y] = at(e);
      setView((v) => {
        if (v.scale > 1) return WHOLE;
        const to = { scale: DOUBLE_CLICK, x: x * (1 - DOUBLE_CLICK), y: y * (1 - DOUBLE_CLICK) };
        return clamp(to, stage.clientWidth, stage.clientHeight);
      });
    };
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY };
      stage.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
      drag = { x: e.clientX, y: e.clientY };
      setView((v) => clamp({ ...v, x: v.x + dx, y: v.y + dy }, stage.clientWidth, stage.clientHeight));
    };
    const onUp = () => (drag = null);
    const resized = new ResizeObserver(() => setView((v) => clamp(v, stage.clientWidth, stage.clientHeight)));
    resized.observe(stage);
    stage.addEventListener('wheel', onWheel, { passive: false });
    stage.addEventListener('dblclick', onDouble);
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('pointerup', onUp);
    stage.addEventListener('pointercancel', onUp);
    return () => {
      resized.disconnect();
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('dblclick', onDouble);
      stage.removeEventListener('pointerdown', onDown);
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerup', onUp);
      stage.removeEventListener('pointercancel', onUp);
    };
  }, [enabled, zoomBy, reset]);

  const zoomed = view.scale > 1;
  const style: CSSProperties | undefined = zoomed
    ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }
    : undefined;
  return { stageRef, style, zoomed, zoomBy, reset };
}

/** Never drag the picture's edge past the edge of its area. */
function clamp(v: View, w: number, h: number): View {
  if (v.scale <= 1.01) return WHOLE;
  return {
    scale: v.scale,
    x: Math.min(0, Math.max(w * (1 - v.scale), v.x)),
    y: Math.min(0, Math.max(h * (1 - v.scale), v.y)),
  };
}
