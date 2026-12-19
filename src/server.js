import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createApp } from './app.js';
import { createDatabase } from './database.js';

const production = process.env.NODE_ENV === 'production';
function readSecret(name) {
  const file = process.env[`${name}_FILE`];
  if (file) {
    try {
      return readFileSync(resolve(file), 'utf8').trim();
    } catch {
      // Fall back to the plain environment variable when the secret file is absent.
    }
  }
  return (process.env[name] || '').trim();
}

const password = readSecret('APP_PASSWORD');
const sessionSecret = readSecret('SESSION_SECRET');
if (password.length < 16 || sessionSecret.length < 32) {
  throw new Error('Set APP_PASSWORD (at least 16 characters) and SESSION_SECRET (at least 32 characters) before starting.');
}

const databasePath = resolve(process.env.DB_PATH || './data/av-inventory.sqlite');
const uploadDirectory = resolve(process.env.UPLOAD_DIR || './data/uploads');
mkdirSync(dirname(databasePath), { recursive: true });
mkdirSync(uploadDirectory, { recursive: true });
const db = createDatabase(databasePath);
const app = createApp({ db, password, sessionSecret, uploadDirectory, production });
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1');
const server = app.listen(port, host, () => {
  console.log(`AV Event Inventory listening on port ${port}`);
});
server.headersTimeout = 15_000;
server.requestTimeout = 120_000;
server.keepAliveTimeout = 5_000;
server.maxHeadersCount = 100;

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
