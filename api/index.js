import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/database.js';

function readSecret(name) {
  const file = process.env[`${name}_FILE`];
  const value = file ? readFileSync(resolve(file), 'utf8') : process.env[name] || '';
  return value.trim();
}

const password = readSecret('APP_PASSWORD');
const sessionSecret = readSecret('SESSION_SECRET');

if (!password || !sessionSecret) {
  throw new Error('APP_PASSWORD and SESSION_SECRET must be set in Vercel environment variables');
}

// For Vercel: use in-memory database or a compatible DB
// NOTE: SQLite doesn't persist on Vercel's ephemeral filesystem
// For testing, this uses a temporary file that resets on each cold start
const databasePath = '/tmp/av-inventory.sqlite';
const uploadDirectory = '/tmp/uploads';

const db = createDatabase(databasePath);
const app = createApp({ 
  db, 
  password, 
  sessionSecret, 
  uploadDirectory, 
  production: true 
});

export default app;