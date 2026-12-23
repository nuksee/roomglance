import * as SecureStore from 'expo-secure-store';

/**
 * Tile size in the all-cameras grid. Tiles per row: portrait 3 / 2 / 1,
 * landscape 4 / 3 / 2.
 */
export type TileSize = 's' | 'm' | 'l';

export const SIZE_LABEL: Record<TileSize, string> = { s: 'Small', m: 'Medium', l: 'Large' };
export const SIZES_SMALL_TO_LARGE: TileSize[] = ['s', 'm', 'l'];
/** Portrait tiles per row, for the size-button glyphs. */
export const TILES_PER_ROW: Record<TileSize, number> = { s: 3, m: 2, l: 1 };

/** Row width in units, and how many units each size takes. */
const UNITS = { portrait: 6, landscape: 12 };
const SPAN: Record<'portrait' | 'landscape', Record<TileSize, number>> = {
  portrait: { s: 2, m: 3, l: 6 },
  landscape: { s: 3, m: 4, l: 6 },
};

export type GridLayout = {
  /** Size for every tile without its own size. */
  all: TileSize;
  /** Per-camera sizes chosen in the edit bar, by camera id. */
  overrides: Record<string, TileSize>;
  /** Camera ids in the user's order (unknown cameras go last). */
  order: number[];
  /** Fill row gaps automatically (may move tiles); off keeps the exact order. */
  auto: boolean;
};

const KEY = 'grid-layout-v1';

function isSize(v: unknown): v is TileSize {
  return v === 's' || v === 'm' || v === 'l';
}

export async function loadGridLayout(fallback: TileSize): Promise<GridLayout> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GridLayout>;
      const overrides: Record<string, TileSize> = {};
      for (const [id, size] of Object.entries(parsed.overrides ?? {})) {
        if (isSize(size)) overrides[id] = size;
      }
      return {
        all: isSize(parsed.all) ? parsed.all : fallback,
        overrides,
        order: Array.isArray(parsed.order) ? parsed.order.filter((n) => typeof n === 'number') : [],
        auto: parsed.auto !== false,
      };
    }
  } catch {
    // Corrupt or unreadable: fall back to defaults.
  }
  return { all: fallback, overrides: {}, order: [], auto: true };
}

export function saveGridLayout(layout: GridLayout) {
  void SecureStore.setItemAsync(KEY, JSON.stringify(layout)).catch(() => undefined);
}

/** Camera ids in the user's order: saved order first, then any new cameras. */
export function orderedIds(layout: GridLayout, ids: number[]): number[] {
  const known = layout.order.filter((id) => ids.includes(id));
  return [...known, ...ids.filter((id) => !known.includes(id))];
}

export type PlacedTile = { id: number; size: TileSize; width: number; height: number };

/**
 * Lay tiles out in rows (rendered in the returned order with flex-wrap).
 *
 * Auto: each row takes the first tiles, in order, that still fit, so a later
 * tile can fill a hole; a row that can't be filled exactly is stretched to
 * the full width. Off: plain order, gaps stay. Either way no tile is taller
 * than `maxHeight` (such rows are narrower and centred).
 */
export function packGrid(
  layout: GridLayout,
  ids: number[],
  opts: { landscape: boolean; width: number; gap: number; maxHeight: number },
): PlacedTile[] {
  const mode = opts.landscape ? 'landscape' : 'portrait';
  const units = UNITS[mode];
  const span = SPAN[mode];
  const sizeOf = (id: number): TileSize => layout.overrides[id] ?? layout.all;

  const rows: { ids: number[]; used: number; stretch: boolean }[] = [];
  const left = orderedIds(layout, ids);
  if (layout.auto) {
    while (left.length) {
      const row: number[] = [];
      let used = 0;
      for (let i = 0; i < left.length; ) {
        const sp = span[sizeOf(left[i])];
        if (used + sp <= units) {
          row.push(left[i]);
          used += sp;
          left.splice(i, 1);
        } else i++;
      }
      rows.push({ ids: row, used, stretch: true });
    }
  } else {
    let row: number[] = [];
    let used = 0;
    for (const id of left) {
      const sp = span[sizeOf(id)];
      if (used + sp > units && row.length) {
        rows.push({ ids: row, used, stretch: false });
        row = [];
        used = 0;
      }
      row.push(id);
      used += sp;
    }
    if (row.length) rows.push({ ids: row, used, stretch: false });
  }

  const maxW = Math.max(Math.floor((opts.maxHeight * 16) / 9), 1);
  const placed: PlacedTile[] = [];
  for (const r of rows) {
    const scale = r.stretch ? units / r.used : 1;
    for (const id of r.ids) {
      const size = sizeOf(id);
      // -0.5 keeps rounding from pushing a full row onto two lines.
      const w = Math.min(((opts.width + opts.gap) * span[size] * scale) / units - opts.gap - 0.5, maxW);
      const width = Math.max(Math.floor(w), 0);
      placed.push({ id, size, width, height: Math.round((width * 9) / 16) });
    }
  }
  return placed;
}
