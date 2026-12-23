import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import {
  clearSession,
  fetchCameras,
  fetchClips,
  fetchImageDataUri,
  requestSnapshot,
  setMotionEnabled,
  type Camera,
  type Clip,
  type Session,
} from '../api/blink';
import Constants from 'expo-constants';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LiveView from '../components/LiveView';
import MultiLiveView from '../components/MultiLiveView';
import { Button, ErrorNote, Icon } from '../ui/controls';
import { color, GUTTER } from '../ui/theme';
import { photoLabel, shortTime } from '../ui/time';

/** From site/config.json; Google Play asks for a link inside the app too. */
const PRIVACY_URL = 'https://roomglance.trixo.ai/privacy.html';

export default function HomeScreen({
  initialSession,
  onLogout,
}: {
  initialSession: Session;
  onLogout: () => void;
}) {
  const [session, setSessionState] = useState(initialSession);
  // Latest session for async callbacks; a refreshed token must not be lost to
  // a stale closure (Blink may rotate the refresh token).
  const sessionRef = useRef(initialSession);
  const setSession = useCallback((s: Session) => {
    sessionRef.current = s;
    setSessionState(s);
  }, []);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [clips, setClips] = useState<Clip[] | null>(null);
  const [clipsFailed, setClipsFailed] = useState(false);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyCamera, setBusyCamera] = useState<number | null>(null);
  const [liveCamera, setLiveCamera] = useState<Camera | null>(null);
  const [liveAll, setLiveAll] = useState(false);
  const insets = useSafeAreaInsets();
  const getSession = useCallback(() => sessionRef.current, []);
  const closeLive = useCallback(() => {
    setLiveCamera(null);
    setLiveAll(false);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { session: s1, cameras: cams } = await fetchCameras(sessionRef.current);
      setSession(s1);
      setCameras(cams);
      const entries = await Promise.all(
        cams.map(async (c) => {
          if (!c.thumbnailUrl) return null;
          const uri = await fetchImageDataUri(s1, c.thumbnailUrl);
          return uri ? ([c.id, uri] as const) : null;
        }),
      );
      setThumbs(Object.fromEntries(entries.filter(Boolean) as Array<readonly [number, string]>));
      try {
        const { session: s2, clips: recent } = await fetchClips(s1);
        setSession(s2);
        setClips(recent);
        setClipsFailed(false);
      } catch {
        setClipsFailed(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function snapshot(camera: Camera) {
    setBusyCamera(camera.id);
    setError(null);
    try {
      const s = await requestSnapshot(sessionRef.current, camera);
      setSession(s);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Taking a snapshot failed.');
    } finally {
      setBusyCamera(null);
    }
  }

  async function toggleMotion(camera: Camera, enabled: boolean) {
    setCameras((prev) => prev.map((c) => (c.id === camera.id ? { ...c, motionEnabled: enabled } : c)));
    try {
      setSession(await setMotionEnabled(sessionRef.current, camera, enabled));
    } catch (e) {
      setCameras((prev) =>
        prev.map((c) => (c.id === camera.id ? { ...c, motionEnabled: !enabled } : c)),
      );
      setError(e instanceof Error ? e.message : 'Changing motion detection failed.');
    }
  }

  if (liveAll) {
    return (
      <MultiLiveView
        cameras={cameras}
        thumbs={thumbs}
        getSession={getSession}
        onSession={setSession}
        onClose={closeLive}
      />
    );
  }

  if (liveCamera) {
    return (
      <LiveView
        key={liveCamera.id}
        getSession={getSession}
        camera={liveCamera}
        cameras={cameras}
        thumbs={thumbs}
        onSession={setSession}
        onSelect={setLiveCamera}
        onClose={closeLive}
      />
    );
  }

  function confirmSignOut() {
    Alert.alert('Sign out?', 'You will need your Blink password and a verification code to sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => void clearSession().then(onLogout),
      },
    ]);
  }

  const online = cameras.filter((c) => c.online).length;
  const firstLoad = loading && cameras.length === 0;
  const status = firstLoad
    ? 'Loading your cameras…'
    : cameras.length === 0
      ? error
        ? 'Not connected'
        : 'No cameras on this account'
      : online === cameras.length
        ? cameras.length === 1
          ? 'Online'
          : `All ${online} online`
        : `${online} of ${cameras.length} online`;

  return (
    <FlatList
      style={styles.list}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={loading && !firstLoad}
          onRefresh={load}
          colors={[color.onAccent]}
          progressBackgroundColor={color.accent}
          progressViewOffset={insets.top}
        />
      }
      ListHeaderComponent={
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header">
            Cameras
          </Text>
          <Text style={styles.subtitle}>{status}</Text>
          {cameras.length > 1 ? (
            <Button
              title="Watch all cameras live"
              icon="grid-view"
              primary
              onPress={() => setLiveAll(true)}
              style={styles.watchAll}
            />
          ) : null}
          {error ? <ErrorNote message={error} onRetry={load} /> : null}
          {firstLoad ? (
            <>
              <View style={styles.skeleton} />
              <View style={styles.skeleton} />
            </>
          ) : null}
        </View>
      }
      data={cameras}
      keyExtractor={(c) => String(c.id)}
      renderItem={({ item: camera }) => (
        <CameraCard
          camera={camera}
          thumb={thumbs[camera.id]}
          busy={busyCamera === camera.id}
          onWatch={() => setLiveCamera(camera)}
          onSnapshot={() => snapshot(camera)}
          onMotion={(v) => toggleMotion(camera, v)}
        />
      )}
      ListFooterComponent={
        <View style={styles.footer}>
          {clips || clipsFailed ? (
            <Text style={styles.sectionTitle} accessibilityRole="header">
              Recent motion
            </Text>
          ) : null}
          {clipsFailed ? (
            <Text style={styles.subtitle}>Could not load recent motion. Pull down to try again.</Text>
          ) : !clips ? null : clips.length === 0 ? (
            <Text style={styles.subtitle}>Nothing recorded in the last 30 days.</Text>
          ) : (
            <View>
              {clips.slice(0, 20).map((clip) => (
                <View key={clip.id} style={styles.clip}>
                  <Text style={styles.clipName} numberOfLines={1}>
                    {clip.cameraName}
                  </Text>
                  <Text style={styles.subtitle}>{shortTime(clip.createdAt)}</Text>
                </View>
              ))}
            </View>
          )}
          <View style={styles.account}>
            <Text style={styles.subtitle} numberOfLines={1}>
              Signed in as {session.email}
            </Text>
            <Text style={styles.subtitle}>
              Times are Toronto time · version {Constants.expoConfig?.version ?? '?'}
            </Text>
            <Pressable
              onPress={() => void Linking.openURL(PRIVACY_URL).catch(() => undefined)}
              accessibilityRole="link"
              style={styles.accountLink}
            >
              <Icon name="privacy-tip" size={20} tint={color.accent} />
              <Text style={styles.accountLinkText}>Privacy policy</Text>
            </Pressable>
            <Pressable onPress={confirmSignOut} accessibilityRole="button" style={styles.signOut}>
              <Icon name="logout" size={20} tint={color.danger} />
              <Text style={styles.signOutText}>Sign out</Text>
            </Pressable>
          </View>
        </View>
      }
    />
  );
}

function CameraCard({
  camera,
  thumb,
  busy,
  onWatch,
  onSnapshot,
  onMotion,
}: {
  camera: Camera;
  thumb: string | undefined;
  busy: boolean;
  onWatch: () => void;
  onSnapshot: () => void;
  onMotion: (enabled: boolean) => void;
}) {
  return (
    <View style={styles.card}>
      <Pressable
        onPress={onWatch}
        accessibilityRole="button"
        accessibilityLabel={`Watch ${camera.name} live`}
        style={({ pressed }) => pressed && styles.pressed}
      >
        {thumb ? (
          <Image source={{ uri: thumb }} style={styles.thumb} resizeMode="cover" />
        ) : (
          <View style={[styles.thumb, styles.thumbEmpty]}>
            <Icon name="videocam-off" size={32} tint={color.muted} />
          </View>
        )}
        <View style={styles.watch}>
          <Icon name="play-arrow" size={20} />
          <Text style={styles.watchText}>Watch live</Text>
        </View>
      </Pressable>
      <View style={styles.cardRow}>
        <View style={styles.nameBlock}>
          <Text style={styles.cameraName} numberOfLines={1}>
            {camera.name}
          </Text>
          <Text style={[styles.photoTime, !camera.online && styles.offline]} numberOfLines={1}>
            {!camera.online ? 'Offline' : photoLabel(!!thumb, camera.thumbnailAt)}
          </Text>
        </View>
        <Pressable
          onPress={onSnapshot}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={`Take a new photo with ${camera.name}`}
          accessibilityState={{ busy }}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <View style={styles.actionTop}>
            {busy ? <ActivityIndicator color={color.text} /> : <Icon name="photo-camera" size={24} />}
          </View>
          <Text style={styles.actionLabel}>{busy ? 'Taking…' : 'New photo'}</Text>
        </Pressable>
        <View style={styles.action}>
          <View style={styles.actionTop}>
            <Switch
              value={camera.motionEnabled}
              onValueChange={onMotion}
              accessibilityLabel={`Motion detection for ${camera.name}`}
              trackColor={{ false: color.line, true: '#4a7dac' }}
              thumbColor={camera.motionEnabled ? color.accent : color.muted}
            />
          </View>
          <Text style={styles.actionLabel}>{camera.motionEnabled ? 'Motion on' : 'Motion off'}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: GUTTER, gap: 16 },
  header: { gap: 6 },
  title: { color: color.text, fontSize: 30, fontWeight: '700' },
  subtitle: { color: color.muted, fontSize: 14, lineHeight: 20 },
  watchAll: { marginTop: 12, marginBottom: 4 },
  skeleton: { aspectRatio: 1.36, borderRadius: 18, backgroundColor: color.surface, marginTop: 12 },
  card: { backgroundColor: color.surface, borderRadius: 18, overflow: 'hidden' },
  thumb: { width: '100%', aspectRatio: 16 / 9 },
  thumbEmpty: { backgroundColor: color.raised, alignItems: 'center', justifyContent: 'center' },
  watch: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 8,
    paddingRight: 14,
    height: 36,
    borderRadius: 18,
    backgroundColor: color.scrim,
  },
  watchText: { color: color.text, fontSize: 14, fontWeight: '700' },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 14, paddingRight: 8, paddingVertical: 8 },
  nameBlock: { flex: 1, gap: 2 },
  cameraName: { color: color.text, fontSize: 16, fontWeight: '700' },
  photoTime: { color: color.muted, fontSize: 13 },
  offline: { color: color.warn },
  action: { width: 68, minHeight: 48, alignItems: 'center' },
  actionTop: { height: 30, justifyContent: 'center' },
  actionLabel: { color: color.muted, fontSize: 12 },
  pressed: { opacity: 0.6 },
  footer: { gap: 6, marginTop: 8 },
  sectionTitle: { color: color.text, fontSize: 18, fontWeight: '700' },
  clip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  clipName: { flex: 1, color: color.text, fontSize: 15 },
  account: { marginTop: 20 },
  accountLink: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, alignSelf: 'flex-start' },
  accountLinkText: { color: color.accent, fontSize: 15, fontWeight: '700' },
  signOut: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, alignSelf: 'flex-start' },
  signOutText: { color: color.danger, fontSize: 15, fontWeight: '700' },
});
