import React, { useEffect, useState } from 'react';
import { BackHandler, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Camera, Session } from '../api/blink';
import { useImmersive } from '../live/useImmersive';
import { useLiveStream } from '../live/useLiveStream';
import { IconButton, TopBar } from '../ui/controls';
import { color, GUTTER } from '../ui/theme';
import { photoLabel } from '../ui/time';
import LiveStage, { LiveBadge } from './LiveStage';
import TalkButton, { talkLabel } from './TalkButton';

type Props = {
  getSession: () => Session;
  camera: Camera;
  /** All cameras, for the switcher under the controls. */
  cameras: Camera[];
  thumbs: Record<number, string>;
  onSession: (s: Session) => void;
  onSelect: (camera: Camera) => void;
  onClose: () => void;
};

/**
 * One camera live. Controls sit below the video, never on it. Mount with
 * `key={camera.id}` so switching cameras starts a fresh stream.
 */
export default function LiveView({ getSession, camera, cameras, thumbs, onSession, onSelect, onClose }: Props) {
  const [muted, setMuted] = useState(true);
  const stream = useLiveStream({ camera, getSession, onSession, muted });
  const [fullscreen, setFullscreen] = useState(false);
  const insets = useSafeAreaInsets();
  useImmersive(fullscreen);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (fullscreen) setFullscreen(false);
      else onClose();
      return true;
    });
    return () => sub.remove();
  }, [fullscreen, onClose]);

  const toggleSound = () => setMuted((m) => !m);
  const others = cameras.filter((c) => c.id !== camera.id);
  const hidden = fullscreen && styles.hidden;

  // Same tree in both modes (only styles change), so the video view and
  // stream are never torn down when toggling fullscreen.
  return (
    <View
      style={[
        styles.container,
        fullscreen ? styles.containerFull : { paddingTop: insets.top, paddingBottom: insets.bottom },
      ]}
    >
      <View style={hidden}>
        <TopBar title={camera.name} onBack={onClose}>
          <LiveBadge stream={stream} />
        </TopBar>
      </View>

      <LiveStage
        stream={stream}
        camera={camera}
        thumbnailDataUri={thumbs[camera.id] ?? null}
        zoomable
        style={fullscreen ? styles.stageFull : styles.stage}
        fullscreen={fullscreen ? { muted, onToggleSound: toggleSound, onExit: () => setFullscreen(false) } : null}
      />

      <Text style={[styles.hint, hidden]}>Pinch or double-tap the picture to zoom</Text>

      <View style={[styles.middle, hidden]}>
        <View style={styles.controls}>
          <View style={styles.control}>
            <IconButton
              icon={muted ? 'volume-off' : 'volume-up'}
              label={muted ? 'Turn sound on' : 'Turn sound off'}
              onPress={toggleSound}
              size={60}
              iconSize={26}
              filled
              on={!muted}
            />
            <Text style={styles.controlLabel}>{muted ? 'Sound off' : 'Sound on'}</Text>
          </View>
          <View style={styles.control}>
            <TalkButton stream={stream} />
            <Text style={styles.controlLabel}>{talkLabel(stream)}</Text>
          </View>
          <View style={styles.control}>
            <IconButton
              icon="fullscreen"
              label="Fullscreen"
              onPress={() => setFullscreen(true)}
              size={60}
              iconSize={30}
              filled
            />
            <Text style={styles.controlLabel}>Fullscreen</Text>
          </View>
        </View>
        {stream.talkError ? (
          <Text style={styles.talkNote} accessibilityLiveRegion="polite">
            {stream.talkError}
          </Text>
        ) : null}
      </View>

      {others.length ? (
        <View style={[styles.switcher, hidden]}>
          <Text style={styles.switcherTitle}>Switch camera</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
            {others.map((c) => (
              <Pressable
                key={c.id}
                onPress={() => onSelect(c)}
                accessibilityRole="button"
                accessibilityLabel={`Watch ${c.name} live`}
                style={({ pressed }) => [styles.other, pressed && styles.pressed]}
              >
                {thumbs[c.id] ? (
                  <Image source={{ uri: thumbs[c.id] }} style={styles.otherImage} />
                ) : (
                  <View style={styles.otherImage} />
                )}
                <Text style={styles.otherName} numberOfLines={1}>
                  {c.name}
                </Text>
                <Text style={styles.otherTime} numberOfLines={1}>
                  {!c.online ? 'Offline' : photoLabel(!!thumbs[c.id], c.thumbnailAt)}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: color.bg },
  containerFull: { backgroundColor: '#000' },
  hidden: { display: 'none' },
  stage: { width: '100%', aspectRatio: 16 / 9 },
  stageFull: { flex: 1 },
  hint: { color: color.muted, textAlign: 'center', fontSize: 13, paddingTop: 12, paddingHorizontal: GUTTER },
  middle: { flex: 1, justifyContent: 'center', gap: 16, paddingHorizontal: GUTTER },
  controls: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', gap: 12 },
  control: { width: 100, alignItems: 'center', gap: 10 },
  controlLabel: { color: color.text, fontSize: 13 },
  talkNote: { color: color.warn, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  switcher: { gap: 10, paddingBottom: 16 },
  switcherTitle: { color: color.text, fontSize: 15, fontWeight: '700', paddingHorizontal: GUTTER },
  strip: { gap: 12, paddingHorizontal: GUTTER },
  other: { width: 148 },
  otherImage: { width: 148, height: 83, borderRadius: 12, backgroundColor: color.raised, marginBottom: 6 },
  otherName: { color: color.text, fontSize: 13, fontWeight: '700' },
  otherTime: { color: color.muted, fontSize: 12 },
  pressed: { opacity: 0.6 },
});
