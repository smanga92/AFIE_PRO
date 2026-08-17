/**
 * AFIE Crypto
 *
 * AES-256-GCM authenticated encryption for API keys and credentials.
 *
 * Only secrets (API keys) are encrypted — not operational config.
 * Operational config (URLs, models, timeouts) lives in plain JSON
 * for maintainability, debugging, and recovery.
 *
 * Key derivation: scrypt(ADMIN_SECRET_KEY, FIXED_SALT, 32)
 * The fixed salt provides domain separation — it is not a secret.
 *
 * Per-encryption: random 12-byte IV prevents ciphertext pattern analysis.
 * GCM auth tag: 16 bytes, detects tampering before decryption.
 *
 * The decryption key is derived from ADMIN_SECRET_KEY at module load.
 * If the key changes, all existing secrets become unreadable (by design).
 */

import { createCipheriv, createDecipheriv, scryptSync, randomBytes } from 'crypto';
import { Logger } from './Logger.js';

const logger = new Logger('Crypto');

const ALGORITHM  = 'aes-256-gcm';
const IV_LENGTH  = 12;   // bytes — GCM standard
const TAG_LENGTH = 16;   // bytes — GCM auth tag
const KEY_LENGTH = 32;   // bytes — AES-256
// Fixed domain-separation salt — not a secret, not stored per-secret
const FIXED_SALT = Buffer.from('afie-admin-secret-store-v1', 'utf-8');

let _derivedKey = null;

/**
 * Returns the derived encryption key.
 * Derived once and cached for the process lifetime.
 * Throws if ADMIN_SECRET_KEY is not set.
 */
function getKey() {
  if (_derivedKey) return _derivedKey;

  const keyMaterial = process.env.ADMIN_SECRET_KEY;
  if (!keyMaterial || keyMaterial.length < 16) {
    throw new Error(
      'ADMIN_SECRET_KEY environment variable must be set to a string of at least 16 characters. ' +
      'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
    );
  }

  _derivedKey = scryptSync(keyMaterial, FIXED_SALT, KEY_LENGTH);
  return _derivedKey;
}

/**
 * Encrypts a plaintext string.
 *
 * @param {string} plaintext
 * @returns {{ iv: string, tag: string, ciphertext: string }} Hex-encoded fields
 */
export function encrypt(plaintext) {
  const key    = getKey();
  const iv     = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH });

  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf-8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return {
    iv:         iv.toString('hex'),
    tag:        tag.toString('hex'),
    ciphertext: encrypted.toString('hex'),
  };
}

/**
 * Decrypts an encrypted secret.
 *
 * @param {{ iv: string, tag: string, ciphertext: string }} encryptedEntry
 * @returns {string} Plaintext
 * @throws If decryption fails (wrong key, tampered data)
 */
export function decrypt({ iv, tag, ciphertext }) {
  const key      = getKey();
  const decipher = createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(iv, 'hex'),
    { authTagLength: TAG_LENGTH }
  );
  decipher.setAuthTag(Buffer.from(tag, 'hex'));

  try {
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf-8');
  } catch {
    throw new Error('Decryption failed — key may have changed or data may be corrupted');
  }
}

/**
 * Tests that encryption/decryption round-trips correctly.
 * Used by the system diagnostics endpoint.
 * @returns {{ ok: boolean, error?: string }}
 */
export function testEncryption() {
  try {
    const plaintext = 'afie-crypto-test-' + Date.now();
    const encrypted = encrypt(plaintext);
    const decrypted = decrypt(encrypted);
    return { ok: decrypted === plaintext };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
