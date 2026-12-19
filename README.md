# TabSync — Digital Khata & Hybrid Ordering for Neighbourhood Retail

**Studio1 Buildathon 2026 · PS-02 Digital Khata for Neighbourhood Retail**

TabSync is a mobile-first digital *khata* (credit ledger) and hybrid ordering web app built for Kolkata's neighbourhood (*para*) kirana shops. Owners carry over paper diary balances in seconds and receive itemized order drafts from casual English, Bengali (`বাংলা`), or Banglish messages—while **Geniffy** supplies isolated per-customer long-term memory and **PostgreSQL** serves as the deterministic integer-paise financial source of truth.

> **Test Data Only:** TabSync is configured strictly for test/demo data (no real personal, password, or payment data).

---

## Architecture

![TabSync + Geniffy Architecture](docs/architecture.png)

TabSync enforces strict module boundaries inside `src/`:
- **`src/memory/`** — the **only** directory allowed to import or call the `geniffy` SDK (`client.ts`, `spaces.ts`, `operations.ts`, `sync-queue.ts`). Each customer maps to an isolated Geniffy space `shop_<shopId>__cust_<customerId>`, bounded by strict timeouts (`briefing` ≤ 3.5s, mutations ≤ 5s), `<memory>` XML prompt isolation, and a PostgreSQL offline outbox (`memory_sync_queue`).
- **`src/server/`** — Zod-validated environment loader (`env.ts` with `import 'server-only'`), shared DTO contracts (`contracts.ts`), safe `X-Request-ID` error serialization (`errors.ts`), `scrypt` + stateless HS256 JWT `HttpOnly` cookie owner auth & AES-256-GCM Magic Link crypto (`auth/`), ACID integer-paise ledger engine with `FOR UPDATE` row locking (`db/ledger.ts`), provider-agnostic `LLMProvider` (`llm/`), and route handlers (`routes/`).
- **`src/app/`** — Next.js App Router pages, progressive mobile-first UI components (`_components/`), and thin 3-line API delegates (`api/**/route.ts`).

### Tech Stack
- **Framework:** Next.js 16 (App Router, TypeScript strict mode)
- **UI:** Tailwind CSS v4, Radix UI primitives (`Dialog`, `AlertDialog`, `Tabs`), `lucide-react`, `Inter` + `Noto Sans Bengali`
- **Database & ORM:** PostgreSQL (Neon/Supabase pooled), Drizzle ORM, `postgres`
- **Memory Layer:** Geniffy (`geniffy` TypeScript SDK)
- **LLM Adapter:** Provider-agnostic `LLMProvider` (Gemini / OpenAI / Anthropic / Groq)
- **Testing & CLI:** Vitest, `tsx`

---

## Quick Setup Across Devices (Docker + Neon DB)

To run TabSync on any laptop/device without installing Node toolchains or generating secrets manually, while still pointing at the shared **Neon PostgreSQL** database:

1. **Copy or bootstrap environment variables:**
   - Either copy `.env.local` from your primary machine (recommended if sharing existing encrypted customer Magic Links in Neon), **or** create `.env.local` with just your `DATABASE_URL` (and optional `GENIFFY_API_KEY`):
     ```env
     DATABASE_URL=postgresql://...neon.tech/neondb?sslmode=require
     GENIFFY_API_KEY=
     ```
   - Missing `OWNER_SESSION_SECRET`, `MAGIC_LINK_ENCRYPTION_KEY`, and demo defaults are automatically generated and persisted in the container volume on first boot (or locally via `npm run env:init`).

2. **Start with Docker Compose:**
   ```bash
   docker compose up --build
   ```
   Open `http://localhost:3000/login`. Copied Magic Links automatically adapt to whatever URL the browser requests from (`localhost:3000`, LAN IP, or the live judge URL).

   > For production/self-hosted container builds against Neon DB, use `Dockerfile`:
   > ```bash
   > docker build -t tabsync-prod .
   > docker run -p 3000:3000 --env-file .env.local tabsync-prod
   > ```

---

## Local Setup (Without Docker)

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Run the bootstrap script to generate `.env.local` with `OWNER_SESSION_SECRET`, `MAGIC_LINK_ENCRYPTION_KEY`, and demo defaults, then paste your Neon `DATABASE_URL`:
```bash
npm run env:init
```
Required keys:
- `DATABASE_URL` — Pooled PostgreSQL URL (Neon or Supabase)
- `OWNER_SESSION_SECRET` — 32+ char random secret
- `MAGIC_LINK_ENCRYPTION_KEY` — 32-byte AES-256-GCM key (64 hex chars or 44-char base64)
- `GENIFFY_API_KEY` — Geniffy server API key (if omitted, app runs in offline-memory fallback mode)
- `LLM_PROVIDER` (`gemini` | `openai` | `anthropic` | `groq`), `LLM_API_KEY`, and optional `LLM_MODEL`
- `DEMO_SHOP_NAME`, `DEMO_OWNER_EMAIL`, `DEMO_OWNER_PASSWORD` (test-only credentials for seeding)
- `NEXT_PUBLIC_APP_URL` (`http://localhost:3000` locally)

### 3. Push schema & seed demo data
```bash
npm run db:migrate
npm run db:seed
```
`db:seed` prints the demo Owner login credentials and copyable `/c/<token>` Customer Magic Links in the terminal.

### 4. Start the app
```bash
npm run dev
```
Open `http://localhost:3000/login` for the Owner Dashboard, or visit any printed `/c/<token>` URL for the zero-login Customer ordering view.

---

## CLI Scripts & Verification

| Command | Purpose |
| :--- | :--- |
| `npm run db:generate` | Generate Drizzle SQL migrations into `drizzle/` |
| `npm run db:migrate` | Apply SQL migrations to PostgreSQL |
| `npm run db:push` | Push Drizzle schema directly |
| `npm run db:seed` | Seed demo shop, 12 kirana catalog items, 5 test regulars & Geniffy notes |
| `npm run db:reset` | Forget seeded Geniffy spaces and truncate all DB tables |
| `npm test` | Run defensive Vitest suite (ledger math, auth isolation, parser, memory resilience) |
| `npm run test:memory` | Automated end-to-end Geniffy lifecycle test (`write -> learn -> briefing -> erase`) |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run lint` | Run ESLint (`eslint-config-next`) |
| `npm run build` | Production Next.js build |

---

## Demo Runbook (Geniffy On vs. Off)

1. **Geniffy On (Personalized Recall):**
   - Open a seeded customer's Magic Link (e.g., Subhashis Sen or Ananya Chatterjee) or their Owner Khata page (`/customers/[customerId]`).
   - Send `"same as last time, plus 2 kg atta"` or `"আগের মতোই, আর ২ কেজি আটা"`.
   - TabSync calls `briefing(cue)` on `shop_<id>__cust_<id>`, drafts the itemized order labeled *"Drafted from memory, please check"*, computes exact `₹` totals from PostgreSQL, and displays the customer's current due.
   - Confirm the order -> record a partial payment or edit the order -> inspect `/memory` to see the updated Geniffy context and **Still learning** indicator.
2. **Geniffy Off (Graceful Degradation & First-Time Comparison):**
   - Remove/clear `GENIFFY_API_KEY` (or test the zero-history customer **Bikramjit Roy**):
   - `"same as last time"` no longer populates prior items (or prompts `"No past order history yet"`).
   - The **Memory Offline** banner informs the user without blocking orders or payments; queued updates wait in `memory_sync_queue` and replay via **Retry Sync** once Geniffy is back online.

---

## Known MVP Tradeoffs
- **Magic Link secrecy:** Customer self-ordering (`/c/<token>`) uses high-entropy 256-bit unguessable tokens stored as SHA-256 hashes (no OTP/passwords) to keep ordering frictionless for low-tech users. Anyone holding the private link can place orders or view that customer's balance.
- **Single-shop MVP & manual payments:** Designed for one shop demo; cash and UPI collections are logged manually (no payment gateway webhooks).
