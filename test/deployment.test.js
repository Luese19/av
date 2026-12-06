import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

test('secret rotation preserves public settings and never prints new credentials', () => {
  const directory = mkdtempSync(join(tmpdir(), 'av-secret-rotation-'));
  const environmentFile = join(directory, '.env');
  const oldAppPassword = 'old-test-password-not-real';
  const oldSessionSecret = 'old-test-session-secret-not-real';
  writeFileSync(environmentFile, [
    'DOMAIN=inventory.test',
    'ACME_EMAIL=ops@example.test',
    `APP_PASSWORD=${oldAppPassword}`,
    `SESSION_SECRET=${oldSessionSecret}`,
    ''
  ].join('\n'));

  try {
    const result = spawnSync(process.execPath, ['src/rotate-secrets.js', environmentFile], {
      cwd: process.cwd(),
      encoding: 'utf8'
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.includes(oldAppPassword), false);
    assert.equal(result.stdout.includes(oldSessionSecret), false);

    const updated = readFileSync(environmentFile, 'utf8');
    assert.match(updated, /DOMAIN=inventory\.test/);
    assert.match(updated, /ACME_EMAIL=ops@example\.test/);
    assert.match(updated, /APP_PASSWORD_FILE=secrets\/app_password/);
    assert.match(updated, /SESSION_SECRET_FILE=secrets\/session_secret/);
    assert.doesNotMatch(updated, /^APP_PASSWORD=/m);
    assert.doesNotMatch(updated, /^SESSION_SECRET=/m);

    const appPassword = readFileSync(join(directory, 'secrets', 'app_password'), 'utf8').trim();
    const sessionSecret = readFileSync(join(directory, 'secrets', 'session_secret'), 'utf8').trim();
    assert.ok(appPassword.length >= 16);
    assert.ok(sessionSecret.length >= 32);
    assert.notEqual(appPassword, oldAppPassword);
    assert.notEqual(sessionSecret, oldSessionSecret);
    assert.equal(result.stdout.includes(appPassword), false);
    assert.equal(result.stdout.includes(sessionSecret), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('server refuses to start without configured authentication secrets', () => {
  const env = { ...process.env };
  delete env.APP_PASSWORD;
  delete env.SESSION_SECRET;
  delete env.APP_PASSWORD_FILE;
  delete env.SESSION_SECRET_FILE;
  const result = spawnSync(process.execPath, ['src/server.js'], {
    cwd: process.cwd(),
    env,
    encoding: 'utf8'
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Set APP_PASSWORD .* SESSION_SECRET/);
  assert.doesNotMatch(result.stdout, /listening on port/);
});
