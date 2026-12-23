import { app, safeStorage } from 'electron';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * expo-secure-store on the desktop: each value is a file encrypted with the
 * Windows account's key (DPAPI, through Electron's safeStorage).
 */
const fileFor = (key: string) => join(app.getPath('userData'), `${key}.bin`);

export async function getItemAsync(key: string): Promise<string | null> {
  try {
    return safeStorage.decryptString(await readFile(fileFor(key)));
  } catch {
    // Missing, or written by another Windows account: sign in again.
    return null;
  }
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  if (!safeStorage.isEncryptionAvailable())
    throw new Error('Windows could not encrypt the sign-in, so it was not saved.');
  // Write then rename, so a crash can't leave a half-written token file.
  const file = fileFor(key);
  await writeFile(`${file}.tmp`, safeStorage.encryptString(value), { mode: 0o600 });
  await rename(`${file}.tmp`, file);
}

export async function deleteItemAsync(key: string): Promise<void> {
  await rm(fileFor(key), { force: true });
}
