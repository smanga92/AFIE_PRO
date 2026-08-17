/**
 * AFIE Batch 6 — Authentication Behavioral Tests
 *
 * Proves that protected endpoints reject unauthenticated requests with HTTP 401.
 * All prior auth tests in afie-corrective.test.js section 17 were SOURCE INSPECTION
 * (checking strings in source files). This suite provides REAL RUNTIME evidence:
 * the actual production server code runs, actual HTTP requests are made, and
 * actual HTTP responses are verified.
 *
 * Per Charter §22: "Authentication must be tested behaviorally where possible.
 * Source code saying adminAuth exists is not the same as proving:
 * unauthenticated request → 401"
 *
 * Setup:
 *   - Uses sha256 legacy hash format (scrypt N=32768 exceeds test env memory)
 *   - Server binds to OS-assigned ephemeral port (no hardcoded port)
 *   - Server is closed after every describe block
 *   - No live AI providers, no external network calls required
 */

import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer }   from 'http';
import { createHash, randomBytes } from 'crypto';
import { join, dirname }  from 'path';
import { fileURLToPath }  from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT      = join(__dirname, '..', '..');

// ─── Test credentials ─────────────────────────────────────────────────────────
// sha256 format: accepted by admin-api.js verifyPassword() legacy path.
// Not used in production (scrypt is required there) — only for this test suite.
const TEST_PASSWORD = 'afie-b6-behavioral-auth-test';
const TEST_SALT     = randomBytes(16).toString('hex');
const TEST_HASH_VAL = createHash('sha256').update(TEST_SALT + TEST_PASSWORD).digest('hex');
const TEST_HASH     = `sha256:${TEST_SALT}:${TEST_HASH_VAL}`;

// ─── Server lifecycle helpers ─────────────────────────────────────────────────

async function startServer() {
  // Set env before importing createApp — verifyPassword reads ADMIN_PASSWORD_HASH at call time
  process.env.ADMIN_PASSWORD_HASH = TEST_HASH;
  process.env.NODE_ENV = 'test';

  // Dynamic import so env is set first; also avoids module-level side effects
  const { createApp } = await import(`${ROOT}/server/api.js`);
  const app    = createApp();
  const server = createServer(app);

  await new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', resolve);
    server.once('error', reject);
  });

  const { port } = server.address();
  const base     = `http://127.0.0.1:${port}`;

  return { server, base };
}

async function stopServer(server) {
  await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
}

// ─── Cookie extraction helper ─────────────────────────────────────────────────

function extractSessionCookie(headers) {
  const setCookie = headers.get('set-cookie') || '';
  const match     = setCookie.match(/afie_admin_session=([^;]+)/);
  return match ? `afie_admin_session=${match[1]}` : null;
}

// ─── 1. Unauthenticated requests → 401 ───────────────────────────────────────

describe('Batch 6 — Auth: Unauthenticated requests rejected', () => {
  let server, base;

  before(async () => ({ server, base } = await startServer()));
  after(async ()  => stopServer(server));

  // ── POST /api/settings ─────────────────────────────────────────────────────

  test('AUTH-B1: POST /api/settings — no cookie → 401', async () => {
    const res = await fetch(`${base}/api/settings`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ watchlist: ['XAUUSD'] }),
    });
    assert.equal(res.status, 401,
      'POST /api/settings must reject unauthenticated request with 401');
    const body = await res.json();
    assert.ok(body.error, 'Response must include an error field');
  });

  test('AUTH-B2: POST /api/settings — wrong cookie value → 401', async () => {
    const res = await fetch(`${base}/api/settings`, {
      method:  'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie':        'afie_admin_session=invalid_token_value',
      },
      body: JSON.stringify({ watchlist: ['XAUUSD'] }),
    });
    assert.equal(res.status, 401,
      'POST /api/settings must reject invalid session token with 401');
  });

  // ── POST /api/pipeline/run ─────────────────────────────────────────────────

  test('AUTH-B3: POST /api/pipeline/run — no cookie → 401', async () => {
    const res = await fetch(`${base}/api/pipeline/run`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ dryRun: true }),
    });
    assert.equal(res.status, 401,
      'POST /api/pipeline/run must reject unauthenticated request with 401');
    const body = await res.json();
    assert.ok(body.error, 'Response must include an error field');
  });

  test('AUTH-B4: POST /api/pipeline/run — wrong cookie value → 401', async () => {
    const res = await fetch(`${base}/api/pipeline/run`, {
      method:  'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie':        'afie_admin_session=bad_session_value',
      },
      body: JSON.stringify({ dryRun: true }),
    });
    assert.equal(res.status, 401,
      'POST /api/pipeline/run must reject invalid session token with 401');
  });

  // ── GET /api/settings ──────────────────────────────────────────────────────

  test('AUTH-B5: GET /api/settings — no cookie → 401', async () => {
    const res = await fetch(`${base}/api/settings`);
    assert.equal(res.status, 401,
      'GET /api/settings must reject unauthenticated request with 401');
  });

  // ── GET /api/diagnostics/system ────────────────────────────────────────────

  test('AUTH-B6: GET /api/diagnostics/system — no cookie → 401', async () => {
    const res = await fetch(`${base}/api/diagnostics/system`);
    assert.equal(res.status, 401,
      'GET /api/diagnostics/system must reject unauthenticated request with 401');
  });

  // ── Admin routes ───────────────────────────────────────────────────────────

  test('AUTH-B7: GET /api/admin/config — no cookie → 401', async () => {
    const res = await fetch(`${base}/api/admin/config`);
    assert.equal(res.status, 401,
      'GET /api/admin/config must reject unauthenticated request with 401');
  });

  test('AUTH-B8: GET /api/admin/providers — no cookie → 401', async () => {
    const res = await fetch(`${base}/api/admin/providers`);
    assert.equal(res.status, 401,
      'GET /api/admin/providers must reject unauthenticated request with 401');
  });

  test('AUTH-B9: GET /api/admin/secrets/meta — no cookie → 401', async () => {
    const res = await fetch(`${base}/api/admin/secrets/meta`);
    assert.equal(res.status, 401,
      'GET /api/admin/secrets/meta must reject unauthenticated request with 401');
  });

  test('AUTH-B10: GET /api/admin/audit — no cookie → 401', async () => {
    const res = await fetch(`${base}/api/admin/audit`);
    assert.equal(res.status, 401,
      'GET /api/admin/audit must reject unauthenticated request with 401');
  });

  // ── Public endpoints remain accessible ────────────────────────────────────

  test('AUTH-B11: GET /api/intelligence — no auth required → not 401', async () => {
    const res = await fetch(`${base}/api/intelligence`);
    assert.notEqual(res.status, 401,
      'GET /api/intelligence must be publicly accessible (no auth required)');
  });

  test('AUTH-B12: GET /api/health — no auth required → not 401', async () => {
    const res = await fetch(`${base}/api/health`);
    assert.notEqual(res.status, 401,
      'GET /api/health must be publicly accessible (no auth required)');
  });

  test('AUTH-B13: GET /api/status — no auth required → not 401', async () => {
    const res = await fetch(`${base}/api/status`);
    assert.notEqual(res.status, 401,
      'GET /api/status must be publicly accessible (no auth required)');
  });

});

// ─── 2. Login flow and session cookie ────────────────────────────────────────

describe('Batch 6 — Auth: Login flow and authenticated access', () => {
  let server, base;

  before(async () => ({ server, base } = await startServer()));
  after(async ()  => stopServer(server));

  test('AUTH-B14: wrong password → 403', async () => {
    const res = await fetch(`${base}/api/admin/login`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ password: 'definitely-wrong-password' }),
    });
    assert.equal(res.status, 403,
      'Login with wrong password must return 403');
    const body = await res.json();
    assert.ok(body.error, 'Response must include error field');
  });

  test('AUTH-B15: missing password → 400', async () => {
    const res = await fetch(`${base}/api/admin/login`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({}),
    });
    assert.equal(res.status, 400,
      'Login with missing password must return 400');
  });

  test('AUTH-B16: correct password → 200 + session cookie set', async () => {
    const res = await fetch(`${base}/api/admin/login`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ password: TEST_PASSWORD }),
    });
    assert.equal(res.status, 200,
      'Login with correct password must return 200');
    const body = await res.json();
    assert.equal(body.ok, true, 'Login response must have ok: true');

    const cookie = extractSessionCookie(res.headers);
    assert.ok(cookie,
      'Login response must set afie_admin_session cookie');
  });

  test('AUTH-B17: valid session cookie → POST /api/settings accepted (not 401)', async () => {
    // Step 1: Login to get session cookie
    const loginRes = await fetch(`${base}/api/admin/login`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ password: TEST_PASSWORD }),
    });
    assert.equal(loginRes.status, 200, 'Login must succeed before testing authenticated access');
    const cookie = extractSessionCookie(loginRes.headers);
    assert.ok(cookie, 'Must receive session cookie from login');

    // Step 2: Use session cookie on protected endpoint
    const settingsRes = await fetch(`${base}/api/settings`, {
      method:  'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie':        cookie,
      },
      body: JSON.stringify({ watchlist: ['XAUUSD'], test: true }),
    });
    // Must not be 401 — any other status (200, 500) means auth passed
    assert.notEqual(settingsRes.status, 401,
      'Authenticated POST /api/settings must not return 401');
  });

  test('AUTH-B18: valid session → GET /api/admin/session → ok: true', async () => {
    const loginRes = await fetch(`${base}/api/admin/login`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ password: TEST_PASSWORD }),
    });
    const cookie = extractSessionCookie(loginRes.headers);
    assert.ok(cookie, 'Must have session cookie');

    const sessionRes = await fetch(`${base}/api/admin/session`, {
      headers: { 'Cookie': cookie },
    });
    assert.equal(sessionRes.status, 200, 'Session probe must return 200 for valid session');
    const body = await sessionRes.json();
    assert.equal(body.ok, true, 'Session probe must return ok: true');
    assert.ok(body.expiresAt, 'Session probe must return expiresAt');
  });

});

// ─── 3. Rate limiting ─────────────────────────────────────────────────────────

describe('Batch 6 — Auth: Login rate limiting', () => {
  let server, base;

  before(async () => ({ server, base } = await startServer()));
  after(async ()  => stopServer(server));

  test('AUTH-B19: repeated wrong passwords → eventual 429 lockout', async () => {
    // admin-api.js locks out after MAX_FAILED_ATTEMPTS (5) failures
    // We make 6 attempts and verify the 6th is 429
    const attempts = [];
    for (let i = 0; i < 6; i++) {
      const res = await fetch(`${base}/api/admin/login`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ password: `wrong-attempt-${i}` }),
      });
      attempts.push(res.status);
    }

    // First 5 should be 403, 6th should be 429
    const last = attempts[attempts.length - 1];
    assert.equal(last, 429,
      `After ${attempts.length - 1} failed attempts the next must be 429 (got ${last})`);
  });

});
