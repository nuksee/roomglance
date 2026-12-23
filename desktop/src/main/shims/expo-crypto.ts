import { createHash, randomBytes, randomUUID as nodeUUID } from 'node:crypto';

/** The parts of expo-crypto that src/api/blink.ts uses, on Node. */
export const CryptoDigestAlgorithm = { SHA256: 'sha256' } as const;
export const CryptoEncoding = { BASE64: 'base64' } as const;

export async function getRandomBytesAsync(size: number): Promise<Uint8Array> {
  return new Uint8Array(randomBytes(size));
}

export async function digestStringAsync(
  algorithm: 'sha256',
  data: string,
  options: { encoding: 'base64' },
): Promise<string> {
  return createHash(algorithm).update(data).digest(options.encoding);
}

export function randomUUID(): string {
  return nodeUUID();
}
