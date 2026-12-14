/**
 * Zero-Knowledge Local Vault Encryption using standard Web Crypto API
 * (PBKDF2-SHA256 250,000 iterations + AES-256-GCM with random salt & IV).
 * Passphrases and derived keys never leave browser memory and are never stored in plaintext.
 */

export interface EncryptedVaultEnvelope {
  format: 'folio-encrypted-v1';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
  createdAt: number;
}

const DEFAULT_ITERATIONS = 250_000;
const MIN_PASSPHRASE_LENGTH = 6;

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getSubtleCrypto(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }
  return c.subtle;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function isEncryptedVaultEnvelope(val: unknown): val is EncryptedVaultEnvelope {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const rec = val as Record<string, unknown>;
  return (
    rec.format === 'folio-encrypted-v1' &&
    rec.kdf === 'PBKDF2-SHA256' &&
    typeof rec.iterations === 'number' &&
    rec.iterations >= 100_000 &&
    typeof rec.salt === 'string' &&
    typeof rec.iv === 'string' &&
    typeof rec.ciphertext === 'string'
  );
}

export async function encryptVaultPayload(
  plaintext: string,
  passphrase: string
): Promise<EncryptedVaultEnvelope> {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
  const subtle = getSubtleCrypto();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, DEFAULT_ITERATIONS);
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

  return {
    format: 'folio-encrypted-v1',
    kdf: 'PBKDF2-SHA256',
    iterations: DEFAULT_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    createdAt: Date.now(),
  };
}

export async function decryptVaultPayload(
  envelope: EncryptedVaultEnvelope,
  passphrase: string
): Promise<string> {
  if (!isEncryptedVaultEnvelope(envelope)) {
    throw new Error('Invalid encrypted vault envelope.');
  }
  if (!passphrase) {
    throw new Error('Enter your passphrase to unlock.');
  }
  const subtle = getSubtleCrypto();
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const key = await deriveAesKey(passphrase, salt, envelope.iterations);

  try {
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new Error('Incorrect passphrase or corrupted encrypted vault.');
  }
}
