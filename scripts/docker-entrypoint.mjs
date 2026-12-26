import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const secretsDir = process.env.TABSYNC_SECRETS_DIR || '/app/.tabsync';
const secretsFile = path.join(secretsDir, 'generated.env');

function loadEnvFileIntoProcess(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const loaded = {};
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    loaded[key] = val;
    if (!process.env[key] && val) {
      process.env[key] = val;
    }
  }
  return loaded;
}

loadEnvFileIntoProcess(path.join(process.cwd(), '.env.local'));
loadEnvFileIntoProcess(path.join(process.cwd(), '.env'));
const persisted = loadEnvFileIntoProcess(secretsFile);

let dirtySecrets = false;

if (!process.env.OWNER_SESSION_SECRET) {
  const val = randomBytes(32).toString('hex');
  process.env.OWNER_SESSION_SECRET = val;
  persisted.OWNER_SESSION_SECRET = val;
  dirtySecrets = true;
}

if (!process.env.MAGIC_LINK_ENCRYPTION_KEY) {
  const val = randomBytes(32).toString('hex');
  process.env.MAGIC_LINK_ENCRYPTION_KEY = val;
  persisted.MAGIC_LINK_ENCRYPTION_KEY = val;
  dirtySecrets = true;
}

if (dirtySecrets) {
  fs.mkdirSync(secretsDir, { recursive: true });
  const serialized = Object.entries(persisted)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  fs.writeFileSync(secretsFile, `${serialized}\n`, 'utf8');
  console.log(
    `[TabSync Docker] Auto-generated missing encryption/session secrets in ${secretsFile}.`,
  );
}

const defaults = {
  NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
  LLM_PROVIDER: 'gemini',
  DEMO_SHOP_NAME: 'Maa Tara Store',
  DEMO_OWNER_EMAIL: 'owner@tabsync.test',
  DEMO_OWNER_PASSWORD: 'demo-khata-password',
};

for (const [key, fallback] of Object.entries(defaults)) {
  if (!process.env[key]) {
    process.env[key] = fallback;
  }
}

if (!process.env.DATABASE_URL) {
  console.error(
    '[TabSync Docker] ERROR: DATABASE_URL is not set. Add your Neon PostgreSQL URL to .env.local or .env, or run with `--profile local-db`.',
  );
  process.exit(1);
}

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('[TabSync Docker] No command specified to run.');
  process.exit(1);
}

if (args[0] === 'npx' && args.slice(1).join(' ').startsWith('next ')) {
  console.log('[TabSync Docker] Applying database migrations...');
  const migrate = spawnSync('npx', ['drizzle-kit', 'migrate'], {
    stdio: 'inherit',
    env: process.env,
  });
  if (migrate.error) {
    console.error(
      `[TabSync Docker] Migration failed to start: ${migrate.error.message}`,
    );
    process.exit(1);
  }
  if (migrate.status !== 0) {
    console.error(
      `[TabSync Docker] Database migration failed with exit code ${migrate.status ?? 'unknown'}.`,
    );
    process.exit(migrate.status ?? 1);
  }
}

const child = spawn(args[0], args.slice(1), {
  stdio: 'inherit',
  env: process.env,
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  }
  process.exit(code ?? 0);
});
