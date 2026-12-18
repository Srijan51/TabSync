import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const envLocalPath = path.join(rootDir, '.env.local');
const envExamplePath = path.join(rootDir, '.env.example');

function parseEnvLines(content) {
  const map = new Map();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    const val = line.slice(eqIndex + 1).trim();
    map.set(key, val);
  }
  return map;
}

const sourceContent = fs.existsSync(envLocalPath)
  ? fs.readFileSync(envLocalPath, 'utf8')
  : fs.existsSync(envExamplePath)
    ? fs.readFileSync(envExamplePath, 'utf8')
    : '';

const existing = parseEnvLines(sourceContent);
const generatedKeys = [];

const defaults = {
  OWNER_SESSION_SECRET: () => randomBytes(32).toString('hex'),
  MAGIC_LINK_ENCRYPTION_KEY: () => randomBytes(32).toString('hex'),
  LLM_PROVIDER: () => 'gemini',
  DEMO_SHOP_NAME: () => 'Maa Tara Store',
  DEMO_OWNER_EMAIL: () => 'owner@tabsync.test',
  DEMO_OWNER_PASSWORD: () => 'demo-khata-password',
  NEXT_PUBLIC_APP_URL: () => 'http://localhost:3000',
};

const lines = sourceContent ? sourceContent.split(/\r?\n/) : [];
const seenKeys = new Set();

const updatedLines = lines.map((rawLine) => {
  const trimmed = rawLine.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return rawLine;
  }
  const eqIndex = trimmed.indexOf('=');
  if (eqIndex <= 0) {
    return rawLine;
  }
  const key = trimmed.slice(0, eqIndex).trim();
  seenKeys.add(key);
  const currentVal = trimmed.slice(eqIndex + 1).trim();
  if (!currentVal && defaults[key]) {
    const nextVal = defaults[key]();
    generatedKeys.push(key);
    return `${key}=${nextVal}`;
  }
  return rawLine;
});

for (const [key, makeDefault] of Object.entries(defaults)) {
  if (!seenKeys.has(key) && !existing.get(key)) {
    updatedLines.push(`${key}=${makeDefault()}`);
    generatedKeys.push(key);
  }
}

fs.writeFileSync(envLocalPath, `${updatedLines.join('\n').replace(/\n+$/, '')}\n`, 'utf8');

console.log(`Updated ${path.relative(rootDir, envLocalPath)}.`);
if (generatedKeys.length > 0) {
  console.log(`Auto-populated keys: ${generatedKeys.join(', ')}`);
} else {
  console.log('All default keys and secrets were already configured.');
}

const finalParsed = parseEnvLines(fs.readFileSync(envLocalPath, 'utf8'));
if (!finalParsed.get('DATABASE_URL')) {
  console.log(
    '\nNext step: paste your Neon PostgreSQL connection string into DATABASE_URL in .env.local',
  );
}
