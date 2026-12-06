import { createApp } from '../src/app.js';
import { createMockDatabase } from './mock-database.js';

function readSecret(name) {
  const value = process.env[name] || '';
  return value.trim();
}

const password = readSecret('APP_PASSWORD');
const sessionSecret = readSecret('SESSION_SECRET');

// For testing: allow default credentials if not set
const isTestEnv = process.env.VERCEL_ENV === 'preview' || process.env.NODE_ENV === 'test';
const effectivePassword = password || (isTestEnv ? 'testpassword123456' : null);
const effectiveSessionSecret = sessionSecret || (isTestEnv ? 'testsessionsecret123456789012345678901234' : null);

if (!effectivePassword || !effectiveSessionSecret) {
  throw new Error('APP_PASSWORD and SESSION_SECRET must be set in Vercel environment variables');
}

// Use mock database for Vercel (in-memory, no persistence)
const db = createMockDatabase();
const app = createApp({ 
  db, 
  password: effectivePassword, 
  sessionSecret: effectiveSessionSecret, 
  uploadDirectory: '/tmp/uploads', 
  production: true 
});

export default app;