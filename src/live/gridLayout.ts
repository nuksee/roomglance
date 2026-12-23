import * as SecureStore from 'expo-secure-store';
import { parseGridLayout, type GridLayout, type TileSize } from './packGrid';

export * from './packGrid';

const KEY = 'grid-layout-v1';

export async function loadGridLayout(fallback: TileSize): Promise<GridLayout> {
  const raw = await SecureStore.getItemAsync(KEY).catch(() => null);
  return parseGridLayout(raw, fallback);
}

export function saveGridLayout(layout: GridLayout) {
  void SecureStore.setItemAsync(KEY, JSON.stringify(layout)).catch(() => undefined);
}
