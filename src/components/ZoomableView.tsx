import React, { useEffect, useMemo, useRef } from 'react';
import {
  Animated,
  PanResponder,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

type Props = {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** When false, gestures are ignored and the content snaps back to 1x. */
  enabled?: boolean;
  maxScale?: number;
  /** Zoom level a double tap jumps to (double tap again to reset). */
  doubleTapScale?: number;
  /** Single tap (fires once it is clear that no second tap follows). */
  onTap?: () => void;
};

type Point = { x: number; y: number };

/**
 * Pinch-to-zoom, one-finger pan (while zoomed) and double-tap zoom, in plain
 * React Native (PanResponder + Animated), no gesture library.
 *
 * Touches land on a transparent overlay that is never transformed, so touch
 * coordinates are always relative to the visible frame. Transform math: with
 * `[translate(t), scale(s)]` applied around the centre, a content point `p`
 * (relative to the centre) is drawn at `t + s * p`.
 *
 * The video must render to a TextureView for the transform to apply on
 * Android; expo-video is patched for that (patches/expo-video+*.patch).
 */
export default function ZoomableView({
  children,
  style,
  enabled = true,
  maxScale = 6,
  doubleTapScale = 2.5,
  onTap,
}: Props) {
  const scale = useRef(new Animated.Value(1)).current;
  const tx = useRef(new Animated.Value(0)).current;
  const ty = useRef(new Animated.Value(0)).current;
  const size = useRef({ w: 1, h: 1 });
  const current = useRef({ s: 1, x: 0, y: 0 });
  const gesture = useRef({
    mode: 'none' as 'none' | 'pan' | 'pinch',
    s0: 1,
    t0: { x: 0, y: 0 } as Point,
    f0: { x: 0, y: 0 } as Point,
    d0: 1,
    moved: false,
    startedAt: 0,
  });
  const lastTap = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onTapRef = useRef(onTap);
  onTapRef.current = onTap;
  useEffect(() => () => clearTimeout(tapTimer.current), []);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  function clamp(s: number, x: number, y: number) {
    const cs = Math.min(Math.max(s, 1), maxScale);
    const maxX = ((cs - 1) * size.current.w) / 2;
    const maxY = ((cs - 1) * size.current.h) / 2;
    return {
      s: cs,
      x: Math.min(Math.max(x, -maxX), maxX),
      y: Math.min(Math.max(y, -maxY), maxY),
    };
  }

  function apply(s: number, x: number, y: number) {
    const c = clamp(s, x, y);
    current.current = c;
    scale.setValue(c.s);
    tx.setValue(c.x);
    ty.setValue(c.y);
  }

  function animateTo(s: number, x: number, y: number) {
    const c = clamp(s, x, y);
    current.current = c;
    Animated.parallel([
      Animated.timing(scale, { toValue: c.s, duration: 200, useNativeDriver: false }),
      Animated.timing(tx, { toValue: c.x, duration: 200, useNativeDriver: false }),
      Animated.timing(ty, { toValue: c.y, duration: 200, useNativeDriver: false }),
    ]).start();
  }

  useEffect(() => {
    if (!enabled) animateTo(1, 0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  /** Touch points relative to the centre of the frame. */
  function points(e: GestureResponderEvent): Point[] {
    const touches = e.nativeEvent.touches;
    const list = touches && touches.length ? touches : [e.nativeEvent];
    return list.map((t) => ({
      x: t.locationX - size.current.w / 2,
      y: t.locationY - size.current.h / 2,
    }));
  }

  function begin(pts: Point[]) {
    const g = gesture.current;
    g.s0 = current.current.s;
    g.t0 = { x: current.current.x, y: current.current.y };
    if (pts.length >= 2) {
      g.mode = 'pinch';
      g.f0 = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      g.d0 = Math.max(Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), 1);
    } else {
      g.mode = 'pan';
      g.f0 = pts[0];
    }
  }

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => enabledRef.current,
        onMoveShouldSetPanResponder: () => enabledRef.current,
        // Keep the gesture while zoomed (don't let a parent steal it).
        onPanResponderTerminationRequest: () => current.current.s <= 1.01,
        onPanResponderGrant: (e) => {
          gesture.current.moved = false;
          gesture.current.startedAt = Date.now();
          begin(points(e));
        },
        onPanResponderMove: (e, gs) => {
          const g = gesture.current;
          const pts = points(e);
          if (Math.abs(gs.dx) > 6 || Math.abs(gs.dy) > 6 || pts.length >= 2) g.moved = true;
          if (pts.length >= 2) {
            if (g.mode !== 'pinch') begin(pts);
            const f = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
            const d = Math.max(Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), 1);
            const s = Math.min(Math.max((g.s0 * d) / g.d0, 1), maxScale);
            // Keep the content point that was under the fingers under them.
            const px = (g.f0.x - g.t0.x) / g.s0;
            const py = (g.f0.y - g.t0.y) / g.s0;
            apply(s, f.x - s * px, f.y - s * py);
          } else {
            // One finger left after a pinch: continue as a pan from here.
            if (g.mode !== 'pan') begin(pts);
            apply(g.s0, g.t0.x + pts[0].x - g.f0.x, g.t0.y + pts[0].y - g.f0.y);
          }
        },
        onPanResponderRelease: (e) => {
          const g = gesture.current;
          g.mode = 'none';
          if (g.moved || Date.now() - g.startedAt > 300) return;
          const now = Date.now();
          if (now - lastTap.current < 300) {
            lastTap.current = 0;
            clearTimeout(tapTimer.current);
            const { s, x, y } = current.current;
            if (s > 1.01) {
              animateTo(1, 0, 0);
            } else {
              const [p] = points(e);
              const px = (p.x - x) / s;
              const py = (p.y - y) / s;
              animateTo(doubleTapScale, p.x - doubleTapScale * px, p.y - doubleTapScale * py);
            }
          } else {
            lastTap.current = now;
            tapTimer.current = setTimeout(() => onTapRef.current?.(), 300);
          }
        },
        onPanResponderTerminate: () => {
          gesture.current.mode = 'none';
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [maxScale, doubleTapScale],
  );

  function onLayout(e: LayoutChangeEvent) {
    const { width, height } = e.nativeEvent.layout;
    size.current = { w: width || 1, h: height || 1 };
    // Frame changed (e.g. rotated to fullscreen): keep the zoom inside it.
    const { s, x, y } = current.current;
    apply(s, x, y);
  }

  return (
    <View style={[styles.frame, style]} onLayout={onLayout}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { transform: [{ translateX: tx }, { translateY: ty }, { scale }] },
        ]}
      >
        {children}
      </Animated.View>
      {/*
        Always keep an RN view on top of the video, even when zoom is off.
        Touches that land on expo-video's native PlayerView children get a
        target tag React Native doesn't know, so they never reach a parent
        Pressable (grid tile tap) or the grid's pinch handler. collapsable
        must be false: otherwise the old architecture drops this
        style-only view from the native tree and touches fall through again.
      */}
      <View
        collapsable={false}
        style={StyleSheet.absoluteFill}
        {...(enabled ? responder.panHandlers : {})}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden' },
});
