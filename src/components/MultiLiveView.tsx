import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, PanResponder, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ScreenOrientation from 'expo-screen-orientation';
import type { Camera, Session } from '../api/blink';
import {
  loadGridLayout,
  packGrid,
  saveGridLayout,
  SIZE_LABEL,
  SIZES_SMALL_TO_LARGE,
  TILES_PER_ROW,
  type GridLayout,
  type TileSize,
} from '../live/gridLayout';
import { useImmersive } from '../live/useImmersive';
import { useLiveStream } from '../live/useLiveStream';
import { Button, IconButton, TopBar } from '../ui/controls';
import { color, GUTTER, TOUCH } from '../ui/theme';
import LiveStage, { LiveBadge } from './LiveStage';
import TalkButton from './TalkButton';

type Props = {
  cameras: Camera[];
  thumbs: Record<number, string>;
  getSession: () => Session;
  onSession: (s: Session) => void;
  onClose: () => void;
};

const PADDING = 12;
const GAP = 8;
/** Caption under each tile: name and controls, so nothing covers the picture. */
const CAPTION = 40;
/** Width of the Layout panel when it sits beside the grid (phone sideways). */
const SIDE_PANEL = 304;
/** Gap between starting each camera's liveview, to avoid a burst of requests. */
const STAGGER_MS = 600;
/** Finger-distance ratio that steps all tiles one size up or down. */
const PINCH_STEP = 1.3;

/**
 * All cameras live at once in a grid that follows the phone's rotation.
 * Each tile has a caption with its name, sound and talk; the picture stays
 * clear. The Layout button opens a panel to size all tiles (pinching the grid
 * does the same) and Auto-arrange them; while it is open, tapping a tile
 * selects it to size or move on its own. All of it is remembered.
 * The panel sits above the grid, or beside it when the phone is sideways,
 * where height is scarce.
 * Otherwise tapping a tile opens it fullscreen; other streams keep running.
 */
export default function MultiLiveView({ cameras, thumbs, getSession, onSession, onClose }: Props) {
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [arranging, setArranging] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const insets = useSafeAreaInsets();
  /** The one camera whose sound is on (one at a time, so audio isn't mixed). */
  const [audioId, setAudioId] = useState<number | null>(null);
  /** Latest talk message from any tile, shown under the grid (not on a picture). */
  const [talkNote, setTalkNote] = useState<{ id: number; text: string } | null>(null);
  const onTalkNote = useCallback((id: number, text: string | null) => {
    setTalkNote((n) => (text ? { id, text } : n?.id === id ? null : n));
  }, []);
  const [root, setRoot] = useState({ w: 0, h: 0 });
  const [topBarH, setTopBarH] = useState(0);
  const [panelH, setPanelH] = useState(0);
  const defaultSize: TileSize = cameras.length <= 1 ? 'l' : 'm';
  const [layout, setLayoutState] = useState<GridLayout>({
    all: defaultSize,
    overrides: {},
    order: [],
    auto: true,
  });
  const layoutRef = useRef(layout);
  const scrollRef = useRef<ScrollView>(null);
  const expanded = expandedId !== null;
  const landscape = root.w > root.h;
  const sidePanel = arranging && landscape;
  useImmersive(expanded, 'unlocked');

  // This screen follows the phone's rotation; the rest of the app is portrait.
  useEffect(() => {
    void ScreenOrientation.unlockAsync().catch(() => undefined);
    return () => {
      void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(
        () => undefined,
      );
    };
  }, []);

  useEffect(() => {
    void loadGridLayout(defaultSize).then((l) => {
      layoutRef.current = l;
      setLayoutState(l);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function setLayout(patch: Partial<GridLayout>) {
    const next = { ...layoutRef.current, ...patch };
    layoutRef.current = next;
    setLayoutState(next);
    saveGridLayout(next);
  }

  function stopArranging() {
    setArranging(false);
    setEditId(null);
  }

  /** "Size for all" applies to every tile and clears single-camera sizes. */
  function setAll(size: TileSize) {
    setLayout({ all: size, overrides: {} });
  }

  function setOne(cameraId: number, size: TileSize) {
    const overrides = { ...layoutRef.current.overrides };
    if (size === layoutRef.current.all) delete overrides[cameraId];
    else overrides[cameraId] = size;
    setLayout({ overrides });
  }

  // Two-finger pinch anywhere on the grid resizes all tiles, one step per
  // PINCH_STEP of finger spread. Only 2+ finger gestures are captured, so
  // taps and scrolling behave as before.
  const pinchBase = useRef(0);
  const pinchResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: (e) => e.nativeEvent.touches.length >= 2,
        onMoveShouldSetPanResponderCapture: (e) => e.nativeEvent.touches.length >= 2,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          pinchBase.current = 0;
        },
        onPanResponderMove: (e) => {
          const t = e.nativeEvent.touches;
          if (t.length < 2) return;
          const d = Math.hypot(t[0].pageX - t[1].pageX, t[0].pageY - t[1].pageY);
          if (!pinchBase.current) {
            pinchBase.current = d;
            return;
          }
          const ratio = d / pinchBase.current;
          if (ratio < PINCH_STEP && ratio > 1 / PINCH_STEP) return;
          const i = SIZES_SMALL_TO_LARGE.indexOf(layoutRef.current.all);
          const next = SIZES_SMALL_TO_LARGE[Math.min(Math.max(i + (ratio > 1 ? 1 : -1), 0), 2)];
          if (next !== layoutRef.current.all || Object.keys(layoutRef.current.overrides).length) {
            setAll(next);
          }
          pinchBase.current = d;
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (expandedId !== null) setExpandedId(null);
      else if (arranging) stopArranging();
      else onClose();
      return true;
    });
    return () => sub.remove();
  }, [expandedId, arranging, onClose]);

  useEffect(() => {
    if (expandedId !== null) scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [expandedId]);

  const ids = cameras.map((c) => c.id);
  const placed = packGrid(layout, ids, {
    landscape,
    width:
      root.w - insets.left - insets.right - PADDING * 2 - (sidePanel ? SIDE_PANEL + PADDING : 0),
    gap: GAP,
    maxHeight:
      root.h -
      topBarH -
      (arranging && !landscape ? panelH : 0) -
      insets.bottom -
      PADDING * 2 -
      CAPTION,
  });
  const byId = new Map(cameras.map((c) => [c.id, c]));
  const editing = editId !== null ? byId.get(editId) : undefined;
  const editSize = editing ? layout.overrides[editing.id] ?? layout.all : null;

  /** Swap the edited camera with its visual neighbour and keep that order. */
  function move(dir: -1 | 1) {
    if (editId === null) return;
    const visual = placed.map((p) => p.id);
    const i = visual.indexOf(editId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= visual.length) return;
    [visual[i], visual[j]] = [visual[j], visual[i]];
    setLayout({ order: visual });
  }

  const visual = placed.map((p) => p.id);
  const editIndex = editId !== null ? visual.indexOf(editId) : -1;

  return (
    <View
      style={[
        styles.container,
        expanded ? styles.containerFull : { paddingLeft: insets.left, paddingRight: insets.right },
      ]}
      onLayout={(e) => setRoot({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      <View
        style={[{ paddingTop: insets.top }, expanded && styles.hidden]}
        onLayout={(e) => setTopBarH(e.nativeEvent.layout.height)}
      >
        <TopBar title="All cameras" onBack={onClose}>
          {arranging ? (
            <Button title="Done" primary onPress={stopArranging} />
          ) : (
            <Button title="Layout" icon="dashboard-customize" onPress={() => setArranging(true)} />
          )}
        </TopBar>
      </View>

      <View style={[styles.flex, landscape && styles.bodyLandscape]}>
        {arranging ? (
          <View
            style={[styles.panel, landscape && styles.panelSide, expanded && styles.hidden]}
            onLayout={(e) => setPanelH(e.nativeEvent.layout.height)}
          >
            <SizePicker
              label={editing ? `Size of ${editing.name}` : 'Size of all cameras'}
              value={editSize ?? layout.all}
              onChange={(size) => (editing ? setOne(editing.id, size) : setAll(size))}
            />
            {editing ? (
              <View style={styles.panelRow}>
                <Text style={styles.panelText} numberOfLines={1}>
                  Move {editing.name}
                </Text>
                <IconButton
                  icon="chevron-left"
                  label={`Move ${editing.name} earlier`}
                  onPress={() => move(-1)}
                  iconSize={28}
                  filled
                  style={editIndex <= 0 && styles.dim}
                />
                <IconButton
                  icon="chevron-right"
                  label={`Move ${editing.name} later`}
                  onPress={() => move(1)}
                  iconSize={28}
                  filled
                  style={editIndex >= visual.length - 1 && styles.dim}
                />
              </View>
            ) : (
              <View style={styles.panelRow}>
                <Text style={styles.panelText}>Fill empty spaces</Text>
                <Switch
                  value={layout.auto}
                  onValueChange={(auto) => setLayout({ auto })}
                  accessibilityLabel="Fill empty spaces"
                  trackColor={{ false: color.line, true: '#4a7dac' }}
                  thumbColor={layout.auto ? color.accent : color.muted}
                />
              </View>
            )}
          </View>
        ) : null}

        <View style={styles.flex} {...(expanded ? {} : pinchResponder.panHandlers)}>
          <ScrollView
            ref={scrollRef}
            scrollEnabled={!expanded}
            contentContainerStyle={[
              styles.grid,
              { paddingBottom: PADDING + insets.bottom },
              expanded && styles.gridFull,
            ]}
          >
            {root.w > 0 &&
              placed.map((p) => {
                const camera = byId.get(p.id)!;
                const isExpanded = expandedId === camera.id;
                return (
                  <LiveTile
                    key={camera.id}
                    camera={camera}
                    thumbnailDataUri={thumbs[camera.id] ?? null}
                    getSession={getSession}
                    onSession={onSession}
                    startDelayMs={ids.indexOf(camera.id) * STAGGER_MS}
                    expanded={isExpanded}
                    hidden={expanded && !isExpanded}
                    width={isExpanded ? root.w : p.width}
                    height={isExpanded ? root.h : p.height + CAPTION}
                    arranging={arranging}
                    selected={arranging && editId === camera.id}
                    soundOn={audioId === camera.id}
                    onTalkNote={onTalkNote}
                    onToggleSound={() => setAudioId((id) => (id === camera.id ? null : camera.id))}
                    onPress={() =>
                      arranging
                        ? setEditId((id) => (id === camera.id ? null : camera.id))
                        : setExpandedId(camera.id)
                    }
                    onExit={() => setExpandedId(null)}
                  />
                );
              })}
            {!expanded ? (
              <View style={styles.footer}>
                <Text style={styles.hint}>
                  {!arranging
                    ? 'Tap a camera for fullscreen'
                    : editing
                      ? 'Tap it again to go back to all cameras'
                      : 'Tap a camera to size or move just that one'}
                </Text>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
      {talkNote && !expanded ? (
        <Text
          style={[styles.talkNote, { paddingBottom: 12 + insets.bottom }]}
          accessibilityLiveRegion="polite"
        >
          {byId.get(talkNote.id)?.name}: {talkNote.text}
        </Text>
      ) : null}
    </View>
  );
}

function LiveTile({
  camera,
  thumbnailDataUri,
  getSession,
  onSession,
  startDelayMs,
  expanded,
  hidden,
  width,
  height,
  arranging,
  selected,
  soundOn,
  onTalkNote,
  onToggleSound,
  onPress,
  onExit,
}: {
  camera: Camera;
  thumbnailDataUri: string | null;
  getSession: () => Session;
  onSession: (s: Session) => void;
  startDelayMs: number;
  expanded: boolean;
  hidden: boolean;
  width: number;
  height: number;
  /** The layout panel is open: tapping selects instead of opening. */
  arranging: boolean;
  selected: boolean;
  soundOn: boolean;
  onTalkNote: (id: number, text: string | null) => void;
  onToggleSound: () => void;
  onPress: () => void;
  onExit: () => void;
}) {
  const stream = useLiveStream({ camera, getSession, onSession, startDelayMs, muted: !soundOn });
  const { talkError } = stream;
  useEffect(() => onTalkNote(camera.id, talkError), [camera.id, talkError, onTalkNote]);
  // Narrow tiles keep their caption for the name; sound and talk are one tap
  // away in fullscreen. A sound that is on can always be turned off here.
  const roomy = width >= 150;
  const failed = stream.phase === 'error';

  // Hidden tiles stay mounted (display: none) so their streams keep running.
  return (
    <Pressable
      onPress={onPress}
      disabled={expanded}
      accessible={!expanded}
      accessibilityRole={expanded ? undefined : 'button'}
      accessibilityLabel={arranging ? `Select ${camera.name}` : `Open ${camera.name} fullscreen`}
      accessibilityState={{ selected }}
      style={[styles.tile, { width, height }, hidden && styles.hidden, expanded && styles.tileFull]}
    >
      <LiveStage
        stream={stream}
        camera={camera}
        thumbnailDataUri={thumbnailDataUri}
        zoomable={expanded}
        compact={!expanded}
        style={styles.flex}
        fullscreen={expanded ? { muted: !soundOn, onToggleSound, onExit } : null}
      />
      <View style={[styles.caption, !roomy && styles.captionNarrow, expanded && styles.hidden]}>
        <LiveBadge stream={stream} dotOnly={width < 240} />
        <Text style={[styles.name, !roomy && styles.nameNarrow]} numberOfLines={1}>
          {camera.name}
        </Text>
        {!arranging && failed ? (
          <IconButton
            icon="refresh"
            label={`Try ${camera.name} again`}
            onPress={stream.retry}
            size={32}
            iconSize={22}
            filled
          />
        ) : null}
        {!arranging && !failed && (roomy || soundOn) ? (
          <IconButton
            icon={soundOn ? 'volume-up' : 'volume-off'}
            label={soundOn ? `Turn sound off for ${camera.name}` : `Listen to ${camera.name}`}
            onPress={onToggleSound}
            size={32}
            iconSize={20}
            on={soundOn}
          />
        ) : null}
        {!arranging && !failed && roomy ? <TalkButton stream={stream} size={32} filled={false} /> : null}
      </View>
      {selected && !expanded ? <View style={styles.selected} pointerEvents="none" /> : null}
    </Pressable>
  );
}

function SizePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: TileSize;
  onChange: (size: TileSize) => void;
}) {
  return (
    <View style={styles.picker}>
      <Text style={styles.pickerLabel} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {SIZES_SMALL_TO_LARGE.map((size) => {
          const on = value === size;
          return (
            <Pressable
              key={size}
              onPress={() => onChange(size)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[styles.segmentItem, on && styles.segmentItemOn]}
            >
              <GridIcon size={size} tint={on ? color.onAccent : color.text} />
              <Text style={[styles.segmentText, on && styles.segmentTextOn]} numberOfLines={1}>
                {SIZE_LABEL[size]}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Tiny grid glyph: 3, 2 or 1 boxes per row. */
function GridIcon({ size, tint }: { size: TileSize; tint: string }) {
  const perRow = TILES_PER_ROW[size];
  return (
    <View style={styles.gridIcon}>
      {[0, 1].map((row) => (
        <View key={row} style={styles.gridIconRow}>
          {Array.from({ length: perRow }, (_, i) => (
            <View key={i} style={[styles.gridIconCell, { backgroundColor: tint }]} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: color.bg },
  containerFull: { backgroundColor: '#000' },
  flex: { flex: 1 },
  hidden: { display: 'none' },
  dim: { opacity: 0.35 },
  panel: {
    gap: 12,
    marginHorizontal: PADDING,
    marginTop: 4,
    padding: 12,
    borderRadius: 16,
    backgroundColor: color.surface,
  },
  /** Reversed, so the panel is on the right, under the button that opens it. */
  bodyLandscape: { flexDirection: 'row-reverse' },
  panelSide: { width: SIDE_PANEL, alignSelf: 'flex-start', marginLeft: 0 },
  panelRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: TOUCH },
  panelText: { flexShrink: 1, flexGrow: 1, color: color.text, fontSize: 14 },
  picker: { gap: 8 },
  pickerLabel: { color: color.text, fontSize: 14 },
  segment: { flexDirection: 'row', backgroundColor: color.raised, borderRadius: 24, padding: 4 },
  segmentItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 20,
    minHeight: 40,
  },
  segmentItemOn: { backgroundColor: color.accent },
  segmentText: { flexShrink: 1, color: color.text, fontSize: 14 },
  segmentTextOn: { color: color.onAccent, fontWeight: '700' },
  gridIcon: { width: 18, gap: 2 },
  gridIconRow: { flexDirection: 'row', gap: 1.5, height: 6 },
  gridIconCell: { flex: 1, borderRadius: 1 },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: GAP,
    padding: PADDING,
  },
  gridFull: { padding: 0, paddingBottom: 0, gap: 0 },
  tile: { borderRadius: 12, overflow: 'hidden', backgroundColor: color.surface },
  tileFull: { borderRadius: 0, backgroundColor: '#000' },
  caption: { height: CAPTION, flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 8, paddingRight: 2 },
  captionNarrow: { paddingLeft: 6 },
  name: { flex: 1, color: color.text, fontSize: 13, fontWeight: '700' },
  nameNarrow: { fontSize: 12 },
  selected: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 12,
    borderWidth: 3,
    borderColor: color.accent,
  },
  talkNote: {
    color: color.warn,
    backgroundColor: color.surface,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    paddingTop: 12,
    paddingHorizontal: GUTTER,
  },
  footer: { width: '100%', alignItems: 'center', marginTop: 6 },
  hint: { color: color.muted, textAlign: 'center', fontSize: 13, paddingHorizontal: GUTTER },
});
