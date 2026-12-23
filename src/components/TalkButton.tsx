import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { LiveStream } from '../live/useLiveStream';
import { Icon } from '../ui/controls';
import { color, TOUCH } from '../ui/theme';

export function talkLabel(stream: LiveStream) {
  if (stream.talk === 'on') return 'Talking…';
  if (stream.talk === 'starting') return 'Connecting…';
  return 'Hold to talk';
}

/**
 * Hold-to-talk: press and hold to speak through the camera's speaker,
 * release to stop. Red while the phone's microphone is open.
 */
export default function TalkButton({
  stream,
  size = 88,
  filled = true,
}: {
  stream: LiveStream;
  size?: number;
  /** Grid captions use a bare icon. */
  filled?: boolean;
}) {
  const live = stream.phase === 'live' || stream.phase === 'stalled';
  const { talk } = stream;
  return (
    <Pressable
      onPressIn={stream.beginTalk}
      onPressOut={stream.endTalk}
      disabled={!live}
      accessibilityRole="button"
      accessibilityLabel="Hold to talk through the camera"
      accessibilityState={{ disabled: !live, busy: talk === 'starting' }}
      hitSlop={Math.max(0, (TOUCH - size) / 2)}
      style={[
        styles.button,
        { width: size, height: size, borderRadius: size / 2 },
        filled && styles.filled,
        talk === 'starting' && styles.starting,
        talk === 'on' && styles.on,
        !live && styles.disabled,
      ]}
    >
      <Icon name="mic" size={Math.max(20, Math.round(size * 0.42))} />
    </Pressable>
  );
}

/** Talk result or error over fullscreen video, if any (clears itself). */
export function TalkError({ stream }: { stream: LiveStream }) {
  if (!stream.talkError) return null;
  return (
    <View style={styles.errorWrap} pointerEvents="none">
      <Text style={styles.errorText} numberOfLines={3}>
        {stream.talkError}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  button: { alignItems: 'center', justifyContent: 'center' },
  filled: { backgroundColor: color.raised },
  on: { backgroundColor: color.talk },
  starting: { backgroundColor: '#8a4b08' },
  disabled: { opacity: 0.4 },
  errorWrap: { position: 'absolute', bottom: 8, left: 8, right: 8, alignItems: 'center' },
  errorText: {
    color: color.warn,
    backgroundColor: color.scrim,
    borderRadius: 10,
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 4,
    fontSize: 12,
    textAlign: 'center',
  },
});
