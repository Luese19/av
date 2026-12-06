import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';

const environmentFile = resolve(process.argv[2] || '.env');
if (!existsSync(environmentFile)) {
  throw new Error(`Environment file not found: ${environmentFile}`);
}

const root = dirname(environmentFile);
const secretsDirectory = resolve(root, 'secrets');
const appPasswordFile = resolve(secretsDirectory, 'app_password');
const sessionSecretFile = resolve(secretsDirectory, 'session_secret');
mkdirSync(secretsDirectory, { recursive: true, mode: 0o700 });
chmodSync(secretsDirectory, 0o700);

writeFileSync(appPasswordFile, `${randomBytes(32).toString('base64url')}\n`, { mode: 0o600 });
writeFileSync(sessionSecretFile, `${randomBytes(32).toString('hex')}\n`, { mode: 0o600 });
chmodSync(appPasswordFile, 0o600);
chmodSync(sessionSecretFile, 0o600);

const existingLines = readFileSync(environmentFile, 'utf8').split(/\r?\n/);
const secretKeys = new Set(['APP_PASSWORD', 'SESSION_SECRET', 'APP_PASSWORD_FILE', 'SESSION_SECRET_FILE']);
const publicLines = existingLines.filter((line) => {
  const key = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/)?.[1];
  return !key || !secretKeys.has(key);
});
const appPasswordPath = relative(root, appPasswordFile).replaceAll('\\', '/');
const sessionSecretPath = relative(root, sessionSecretFile).replaceAll('\\', '/');
const updatedEnvironment = [
  ...publicLines.filter((line, index) => line || index < publicLines.length - 1),
  `APP_PASSWORD_FILE=${appPasswordPath}`,
  `SESSION_SECRET_FILE=${sessionSecretPath}`
].join('\n').replace(/\n+$/, '\n');
const temporaryFile = `${environmentFile}.tmp`;
writeFileSync(temporaryFile, updatedEnvironment, { mode: 0o600 });
chmodSync(temporaryFile, 0o600);
renameSync(temporaryFile, environmentFile);
chmodSync(environmentFile, 0o600);

console.log('Credentials rotated. Secret values were not printed.');
console.log(`App password file: ${appPasswordPath}`);
console.log(`Session secret file: ${sessionSecretPath}`);