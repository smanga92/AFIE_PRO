#!/usr/bin/env node
/**
 * AFIE Admin Password Hash Generator
 *
 * Usage:
 *   node scripts/hash-password.js your-admin-password
 *
 * Copy the output into your .env / Render dashboard as ADMIN_PASSWORD_HASH.
 * The plaintext password is never stored.
 *
 * Format: scrypt:<hex-salt>:<hex-hash>
 * KDF: scrypt (N=32768, r=8, p=1, keylen=64) — Node.js built-in, no extra deps.
 *
 * Migration from sha256: format
 *   If ADMIN_PASSWORD_HASH currently starts with sha256:, it still works (legacy
 *   fallback) but will log a warning on each login. Re-run this script and update
 *   the env var to silence the warning and use the stronger KDF.
 */
import { scryptSync, randomBytes } from 'crypto';

const password = process.argv[2];
if (!password) {
  console.error('Usage: node scripts/hash-password.js <your-admin-password>');
  process.exit(1);
}

const salt   = randomBytes(16);
const hash   = scryptSync(password, salt, 64, { N: 32768, r: 8, p: 1 });
const result = `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;

console.log('\nADMIN_PASSWORD_HASH value (copy this into your .env or Render dashboard):');
console.log('');
console.log(result);
console.log('');
console.log('Do not store the plaintext password anywhere.');
console.log('This hash uses scrypt (N=32768, r=8, p=1) — safe against brute-force.');
