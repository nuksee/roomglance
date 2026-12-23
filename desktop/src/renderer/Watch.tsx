import { useCallback, useEffect, useRef, useState } from 'react';
import {
  packGrid,
  parseGridLayout,
  SIZE_LABEL,
  SIZES_SMALL_TO_LARGE,
  type GridLayout,
  type TileSize,
} from '../../../src/live/packGrid';
import type { CameraInfo } from '../ipc';
import CameraView from './CameraView';
import { IconButton } from './icons';
import { useFullscreen } from './useFullscreen';
import type { Phase } from './useLive';

const GAP = 10;
const PADDING = 14;
/** Under each tile: its name and controls, so nothing covers the picture. */
const CAPTION = 40;
/** Between starting each camera's live view, to avoid a burst of requests. */
const STAGGER_MS = 600;
/** Narrower than this, tiles per row are 3/2/1 instead of 4/3/2. */
const WIDE = 700;

const LAYOUT_KEY = 'grid-layout-v1';
export const forgetLayout = () => localStorage.removeItem(LAYOUT_KEY);

/**
 * Live view of one camera, or of all of them in a grid. In the grid, one can
 * be enlarged (`enlarged`) while the others keep playing behind it.
 */
export default function Watch({
  cameras,
  grid,
  enlarged,
  photos,
  demo,
  onEnlarge,
  onClose,
}: {
  cameras: CameraInfo[];
  grid: boolean;
  enlarged: number | null;
  photos: Record<number, string>;
  demo: boolean;
  /** null: back to the grid. */
  onEnlarge: (id: number | null) => void;
  onClose: () => void;
}) {
  const fullscreen = useFullscreen<HTMLElement>();
  /** One camera's sound at a time, so they don't mix. */
  const [soundId, setSoundId] = useState<number | null>(null);
  const [arranging, setArranging] = useState(false);
  const [phases, setPhases] = useState<Record<number, Phase>>({});
  const [retryKey, setRetryKey] = useState(0);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const areaRef = useRef<HTMLDivElement>(null);
  // The largest tiles that still show every camera without scrolling.
  const fit: TileSize = cameras.length <= 4 ? 'l' : cameras.length <= 9 ? 'm' : 's';
  const [layout, setLayoutState] = useState<GridLayout>(() =>
    parseGridLayout(demo ? null : localStorage.getItem(LAYOUT_KEY), fit),
  );

  const onPhase = useCallback((id: number, phase: Phase) => setPhases((all) => ({ ...all, [id]: phase })), []);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setArea({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!grid || enlarged === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open], [role=menu]')) onEnlarge(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [grid, enlarged, onEnlarge]);

  function setLayout(patch: Partial<GridLayout>) {
    const next = { ...layout, ...patch };
    setLayoutState(next);
    if (!demo) localStorage.setItem(LAYOUT_KEY, JSON.stringify(next));
  }

  function setOne(id: number, size: TileSize) {
    const { [id]: _old, ...overrides } = layout.overrides;
    if (size !== layout.all) overrides[id] = size;
    setLayout({ overrides });
  }

  const ids = cameras.map((c) => c.id);
  const placed = packGrid(layout, ids, {
    landscape: area.w >= WIDE,
    width: area.w - PADDING * 2,
    gap: GAP,
    maxHeight: area.h - PADDING * 2 - CAPTION,
  });
  const order = placed.map((t) => t.id);

  /** Swap a camera with its neighbour on screen, and keep that order. */
  function move(id: number, step: -1 | 1) {
    const next = [...order];
    const i = next.indexOf(id);
    [next[i], next[i + step]] = [next[i + step], next[i]];
    setLayout({ order: next });
  }

  const ended = ids.filter((id) => phases[id] === 'ended').length;

  return (
    <main
      ref={fullscreen.ref}
      className={`watch${fullscreen.on ? ' fullscreen' : ''}${fullscreen.idle ? ' idle' : ''}`}
    >
      {grid ? (
        <header className={enlarged === null ? '' : 'behind'}>
          <h1>All cameras</h1>
          {arranging ? (
            <div className="tools">
              <div className="sizes" role="group" aria-label="Size of all cameras">
                {SIZES_SMALL_TO_LARGE.map((size) => (
                  <button
                    key={size}
                    aria-pressed={layout.all === size && !Object.keys(layout.overrides).length}
                    onClick={() => setLayout({ all: size, overrides: {} })}
                  >
                    {SIZE_LABEL[size]}
                  </button>
                ))}
              </div>
              <label className="check">
                <input type="checkbox" checked={layout.auto} onChange={(e) => setLayout({ auto: e.target.checked })} />
                Fill empty spaces
              </label>
              <button className="primary" onClick={() => setArranging(false)}>
                Done
              </button>
            </div>
          ) : (
            <div className="tools">
              {ended > 1 ? (
                <button className="primary" onClick={() => setRetryKey((k) => k + 1)}>
                  Watch all again
                </button>
              ) : null}
              <button onClick={() => setArranging(true)}>Layout</button>
              <button onClick={fullscreen.toggle}>{fullscreen.on ? 'Exit fullscreen' : 'Fullscreen'}</button>
              <button onClick={onClose}>Stop watching</button>
            </div>
          )}
        </header>
      ) : null}

      <div className="grid" ref={areaRef} style={{ padding: PADDING, gap: GAP }}>
        {area.w > 0
          ? // In a fixed order, placed with CSS `order`: moving a <video> in the
            // page would pause it.
            cameras.map((camera) => {
              const i = order.indexOf(camera.id);
              const tile = placed[i];
              const big = !grid || enlarged === camera.id;
              return (
                <CameraView
                  key={camera.id}
                  camera={camera}
                  photo={photos[camera.id]}
                  demo={demo}
                  big={big}
                  behind={!big && enlarged !== null}
                  size={{ order: i, width: tile.width, height: tile.height + CAPTION }}
                  startDelayMs={ids.indexOf(camera.id) * STAGGER_MS}
                  soundOn={soundId === camera.id}
                  onSound={() => setSoundId((id) => (id === camera.id ? null : camera.id))}
                  onEnlarge={() => onEnlarge(camera.id)}
                  onBack={() => (grid ? onEnlarge(null) : onClose())}
                  backLabel={grid ? 'All cameras' : 'Stop watching'}
                  fullscreen={fullscreen.on}
                  onFullscreen={fullscreen.toggle}
                  onPhase={onPhase}
                  retryKey={retryKey}
                  arrange={
                    arranging ? (
                      <>
                        <select
                          aria-label={`Size of ${camera.name}`}
                          value={tile.size}
                          onChange={(e) => setOne(camera.id, e.target.value as TileSize)}
                        >
                          {SIZES_SMALL_TO_LARGE.map((size) => (
                            <option key={size} value={size}>
                              {SIZE_LABEL[size]}
                            </option>
                          ))}
                        </select>
                        <IconButton
                          icon="earlier"
                          label={`Move ${camera.name} earlier`}
                          disabled={i === 0}
                          onClick={() => move(camera.id, -1)}
                        />
                        <IconButton
                          icon="later"
                          label={`Move ${camera.name} later`}
                          disabled={i === placed.length - 1}
                          onClick={() => move(camera.id, 1)}
                        />
                      </>
                    ) : null
                  }
                />
              );
            })
          : null}
      </div>
    </main>
  );
}
