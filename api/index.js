import { createApp } from '../src/app.js';
import { createMockDatabase } from './mock-database.js';

function readSecret(name) {
  const value = process.env[name] || '';
  return value.trim();
}

const password = readSecret('APP_PASSWORD');
const sessionSecret = readSecret('SESSION_SECRET');

if (!password || !sessionSecret) {
  throw new Error('APP_PASSWORD and SESSION_SECRET must be set in Vercel environment variables');
}

// Use mock database for Vercel (in-memory, no persistence)
const db = createMockDatabase();
const app = createApp({ 
  db, 
  password, 
  sessionSecret, 
  uploadDirectory: '/tmp/uploads', 
  production: true 
});

export default app;