import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { VideoView } from 'expo-video';
import type { Camera } from '../api/blink';
import type { LiveStream } from '../live/useLiveStream';
import { Button, IconButton } from '../ui/controls';
import { color } from '../ui/theme';
import { shortTime } from '../ui/time';
import TalkButton, { TalkError } from './TalkButton';
import ZoomableView from './ZoomableView';

/** Is the player really showing moving pictures right now? */
export function isPlayingLive(stream: LiveStream) {
  return stream.phase === 'live' && !!stream.localUrl;
}

/** "Live", shown only during real playback; otherwise nothing. */
export function LiveBadge({ stream, dotOnly = false }: { stream: LiveStream; dotOnly?: boolean }) {
  if (!isPlayingLive(stream)) return null;
  return (
    <View style={styles.live} accessible accessibilityLabel="Live">
      <View style={styles.liveDot} />
      {dotOnly ? null : <Text style={styles.liveText}>Live</Text>}
    </View>
  );
}

type Props = {
  stream: LiveStream;
  camera: Camera;
  thumbnailDataUri: string | null;
  style?: StyleProp<ViewStyle>;
  /** Pinch/pan/double-tap zoom on the live video. */
  zoomable?: boolean;
  /** Shorter labels for grid tiles; the tile's caption offers the retry. */
  compact?: boolean;
  /** Set while fullscreen: draws the controls beside the picture. */
  fullscreen?: { muted: boolean; onToggleSound: () => void; onExit: () => void } | null;
};

/**
 * The video area with honest state labelling: until the player is actually
 * playing, the stale thumbnail is shown dimmed and labelled as a previous
 * photo — never as live. Nothing sits on top of a playing picture; the host
 * screen shows `LiveBadge` and the controls outside it.
 */
export default function LiveStage({
  stream,
  camera,
  thumbnailDataUri,
  style,
  zoomable = false,
  compact = false,
  fullscreen = null,
}: Props) {
  const { phase, message, player, localUrl, retry } = stream;
  const showVideo = (phase === 'live' || phase === 'stalled') && localUrl;
  const [chrome, setChrome] = useState(true);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const isFullscreen = !!fullscreen;

  useEffect(() => {
    if (isFullscreen) setChrome(true);
  }, [isFullscreen]);

  const time = camera.thumbnailAt ? shortTime(camera.thumbnailAt) : '';
  // Very small tiles only have room for the "not live" label and one more line.
  const tiny = compact && size.h > 0 && size.h < 80;
  const notLive = !thumbnailDataUri
    ? 'Not live'
    : compact
      ? `Not live${time ? ` · photo ${time}` : ' · old photo'}`
      : `Previous camera photo — not live${time ? ` · ${time} (Toronto)` : ''}`;

  return (
    <View
      style={[styles.stage, style]}
      onLayout={(e: LayoutChangeEvent) =>
        setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })
      }
    >
      {showVideo ? (
        <ZoomableView
          style={StyleSheet.absoluteFill}
          enabled={zoomable}
          onTap={isFullscreen ? () => setChrome((c) => !c) : undefined}
        >
          <VideoView player={player} style={styles.fill} contentFit="contain" nativeControls={false} />
        </ZoomableView>
      ) : thumbnailDataUri ? (
        <Image source={{ uri: thumbnailDataUri }} style={[styles.fill, styles.dimmed]} resizeMode="contain" />
      ) : (
        <View style={styles.fill} />
      )}

      {!showVideo && (
        <View style={[styles.overlay, compact && styles.overlayCompact]} pointerEvents="box-none">
          {phase === 'connecting' ? (
            <ActivityIndicator color={color.text} size={compact ? 'small' : 'large'} />
          ) : null}
          {!compact || (phase === 'error' && !tiny) ? (
            <Text style={[styles.overlayText, compact && styles.small]} numberOfLines={compact ? 2 : 4}>
              {message}
            </Text>
          ) : null}
          <Text style={[styles.badge, compact && styles.badgeCompact]} numberOfLines={2}>
            {notLive}
          </Text>
          {phase === 'error' && !compact ? <Button title="Try again" onPress={retry} /> : null}
        </View>
      )}

      {phase === 'stalled' && showVideo ? (
        <View style={styles.stalled} pointerEvents="none">
          <Text style={[styles.badge, compact && styles.badgeCompact]}>Picture paused — not live</Text>
        </View>
      ) : null}

      {fullscreen && (chrome || !showVideo) ? (
        <FullscreenControls
          stream={stream}
          name={camera.name}
          rail={Math.max(RAIL_MIN, (size.w - (size.h * 16) / 9) / 2)}
          {...fullscreen}
        />
      ) : null}
      {fullscreen ? <TalkError stream={stream} /> : null}
    </View>
  );
}

const RAIL_MIN = 68;

/**
 * Phones are wider than 16:9, so a fullscreen picture leaves a black strip on
 * each side. The controls live there instead of on the picture.
 */
function FullscreenControls({
  stream,
  name,
  rail,
  muted,
  onToggleSound,
  onExit,
}: {
  stream: LiveStream;
  name: string;
  rail: number;
  muted: boolean;
  onToggleSound: () => void;
  onExit: () => void;
}) {
  return (
    <>
      <View style={[styles.rail, styles.railLeft, { width: rail }]} pointerEvents="box-none">
        <IconButton icon="fullscreen-exit" iconSize={28} label="Exit fullscreen" onPress={onExit} filled />
        <Text style={styles.railName} numberOfLines={3}>
          {name}
        </Text>
      </View>
      <View style={[styles.rail, styles.railRight, { width: rail }]} pointerEvents="box-none">
        <View style={[styles.railBadge, isPlayingLive(stream) && styles.railBadgeOn]} pointerEvents="none">
          <LiveBadge stream={stream} />
        </View>
        <View style={styles.railGroup} pointerEvents="box-none">
          <IconButton
            icon={muted ? 'volume-off' : 'volume-up'}
            label={muted ? 'Turn sound on' : 'Turn sound off'}
            onPress={onToggleSound}
            filled
            on={!muted}
          />
          <TalkButton stream={stream} size={60} />
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  stage: { backgroundColor: '#000', overflow: 'hidden' },
  fill: { width: '100%', height: '100%' },
  dimmed: { opacity: 0.4 },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 16,
  },
  overlayCompact: { gap: 4, padding: 4 },
  overlayText: { color: color.text, textAlign: 'center', fontSize: 15, maxWidth: 420 },
  small: { fontSize: 11 },
  badge: {
    color: color.warn,
    backgroundColor: color.scrim,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 5,
    overflow: 'hidden',
    textAlign: 'center',
    fontSize: 13,
  },
  badgeCompact: { fontSize: 11, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
  stalled: { position: 'absolute', top: 8, left: 8, right: 8, alignItems: 'center' },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.live },
  liveText: { color: color.live, fontSize: 14, fontWeight: '700' },
  rail: { position: 'absolute', top: 0, bottom: 0, alignItems: 'center', paddingVertical: 14 },
  railLeft: { left: 0, gap: 10 },
  railRight: { right: 0, justifyContent: 'space-between' },
  railBadge: { minHeight: 24, borderRadius: 12, paddingHorizontal: 6, justifyContent: 'center' },
  railBadgeOn: { backgroundColor: color.scrim },
  railGroup: { alignItems: 'center', gap: 14 },
  railName: {
    color: color.text,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
    paddingHorizontal: 4,
    textShadowColor: '#000',
    textShadowRadius: 4,
  },
});
