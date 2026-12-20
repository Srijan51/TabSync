<p align="center">
  <img src="https://www.buildathon.studio1hq.com/brand-kit/readme-banner.jpg" alt="Buildathon 2026 by Studio1" width="100%" />
</p>

<h1 align="center">TabSync — Digital Khata &amp; Hybrid Ordering for Neighbourhood Retail</h1>

<p align="center">Mobile-first digital <em>khata</em> and bilingual shorthand ordering built for neighbourhood kirana shops, powered by Geniffy per-customer memory and PostgreSQL.</p>

<p align="center">
  <img src="https://img.shields.io/badge/Buildathon-2026-2f8cff?style=flat-square" alt="Buildathon 2026" />
  <img src="https://img.shields.io/badge/Problem%20statement-PS--02-f26a1b?style=flat-square" alt="Problem statement PS-02" />
  <img src="https://img.shields.io/badge/Memory-Geniffy-17b26a?style=flat-square" alt="Built with Geniffy" />
</p>

<p align="center">
  <a href="#demo">Demo</a> ·
  <a href="#how-geniffy-is-used">Geniffy</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#quick-setup-across-devices-docker--neon-db">Setup</a> ·
  <a href="#demo-runbook-geniffy-on-vs-off">Runbook</a> ·
  <a href="#team">Team</a>
</p>

---

**Studio1 Buildathon 2026 · PS-02 Digital Khata for Neighbourhood Retail**

TabSync is a mobile-first digital *khata* (credit ledger) and hybrid ordering web app built for Kolkata's neighbourhood (*para*) kirana shops. Owners carry over paper diary balances in seconds and receive itemized order drafts from casual English, Bengali (`বাংলা`), or Banglish messages—while **Geniffy** supplies isolated per-customer long-term memory and **PostgreSQL** serves as the deterministic integer-paise financial source of truth.

> **Test Data Only:** TabSync is configured strictly for test/demo data (no real personal, password, or payment data).

---

## Demo

| | |
| --- | --- |
| Video (3 minutes) | `<link>` |
| Live app | [https://tabsync-ashen.vercel.app](https://tabsync-ashen.vercel.app) |
| Slides (PDF) | [docs/slides.pdf](docs/slides.pdf) |
| Problem statement | PS-02 · Digital Khata for Neighbourhood Retail ([all statements](https://www.buildathon.studio1hq.com/problem-statements)) |

---

## How Geniffy is used

| Step | What happens | Code |
| --- | --- | --- |
| **Save** | Stores onboarding notes, confirmed/delivered/edited/cancelled orders, payments &amp; undos, promises, and owner corrections in per-customer spaces via `memories.add()` / `memories.correct()` (with PostgreSQL outbox fallback). | [src/memory/operations.ts](src/memory/operations.ts), [src/memory/sync-queue.ts](src/memory/sync-queue.ts), [src/server/routes/owner-customers.ts](src/server/routes/owner-customers.ts), [src/server/routes/owner-orders.ts](src/server/routes/owner-orders.ts), [src/server/routes/owner-payments.ts](src/server/routes/owner-payments.ts) |
| **Return** | Customers return anytime via their zero-login private Magic Link, and shopkeepers manage accounts from the Owner Khata or Memory Inspector across sessions. | [src/app/c/[token]/page.tsx](src/app/c/%5Btoken%5D/page.tsx), [src/server/routes/customer-magic.ts](src/server/routes/customer-magic.ts), [src/app/(owner)/customers/[customerId]/page.tsx](src/app/%28owner%29/customers/%5BcustomerId%5D/page.tsx) |
| **Retrieve** | Before drafting any shorthand order, TabSync calls `briefing(cue)` on that customer's isolated space (`<= 3.5s` timeout); the Memory Inspector reads `contextFull()` + `sources.list()`. | [src/memory/operations.ts](src/memory/operations.ts), [src/server/routes/hybrid-orders.ts](src/server/routes/hybrid-orders.ts), [src/server/routes/owner-memory.ts](src/server/routes/owner-memory.ts) |
| **Continue** | Recalled notes are wrapped in `<memory>` tags so the bilingual parser resolves `"same as last time"` / `"আগের মতোই"` / `"ager moto"` into an itemized rupee receipt (`Drafted from memory`). | [src/server/llm/order-parser.ts](src/server/llm/order-parser.ts), [src/app/_components/orders/InlineDraftReceiptCard.tsx](src/app/_components/orders/InlineDraftReceiptCard.tsx) |

- **Spaces:** Strictly one isolated Geniffy space per customer (`shop_<shopId>__cust_<customerId>`), enforced before every read/write in [src/memory/spaces.ts](src/memory/spaces.ts). Never mixes customers in one space.
- **Data &amp; Privacy Controls:** Test/demo data only; supports customer-initiated **"Forget me"** (`forgetSpace()`) in [src/app/c/[token]/page.tsx](src/app/c/%5Btoken%5D/page.tsx) and [src/server/routes/customer-magic.ts](src/server/routes/customer-magic.ts), plus owner **Correct** and **Forget** actions in [src/app/(owner)/memory/page.tsx](src/app/%28owner%29/memory/page.tsx) and [src/app/_components/global/CorrectMemorySheet.tsx](src/app/_components/global/CorrectMemorySheet.tsx).

---

## Architecture

![TabSync + Geniffy Architecture](docs/architecture.png)

TabSync enforces strict module boundaries inside `src/`:
- **`src/memory/`** — the **only** directory allowed to import or call the `geniffy` SDK ([client.ts](src/memory/client.ts), [spaces.ts](src/memory/spaces.ts), [operations.ts](src/memory/operations.ts), [sync-queue.ts](src/memory/sync-queue.ts)). Each customer maps to an isolated Geniffy space `shop_<shopId>__cust_<customerId>`, bounded by strict timeouts (`briefing` ≤ 3.5s, mutations ≤ 5s), `<memory>` XML prompt isolation, and a PostgreSQL offline outbox (`memory_sync_queue`).
- **`src/server/`** — Zod-validated environment loader ([env.ts](src/server/env.ts) with `import 'server-only'`), shared DTO contracts ([contracts.ts](src/server/contracts.ts)), safe `X-Request-ID` error serialization ([errors.ts](src/server/errors.ts)), `scrypt` + stateless HS256 JWT `HttpOnly` cookie owner auth &amp; AES-256-GCM Magic Link crypto ([auth/](src/server/auth)), ACID integer-paise ledger engine with `FOR UPDATE` row locking ([db/ledger.ts](src/server/db/ledger.ts)), provider-agnostic `LLMProvider` ([llm/](src/server/llm)), and route handlers ([routes/](src/server/routes)).
- **`src/app/`** — Next.js App Router pages, progressive mobile-first UI components ([_components/](src/app/_components)), and thin 3-line API delegates ([api/](src/app/api)).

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

---

## Project structure

```
.
├── README.md            # this file
├── .env.example         # every key the app needs, no values
├── .gitignore           # includes .env and .env.local
├── docs/
│   ├── slides.pdf       # the Buildathon presentation slides
│   └── architecture.png # system architecture diagram
└── src/
    ├── memory/          # the only code that imports/calls Geniffy
    ├── app/             # Next.js App Router pages, UI components, API delegates
    └── server/          # auth, ACID ledger, LLM order parser/drafter, route handlers
```

## Team

| Name | Role | GitHub / Contact |
| --- | --- | --- |
| Srijan Das | Full-Stack &amp; Geniffy Architecture | [@Srijan51](https://github.com/Srijan51) · dsrijan72@gmail.com |
| Tuhin Routh | UI/UX, Ledger &amp; Order Flows | tuhinrouth2006@gmail.com |

## Submission checklist

- [x] Geniffy is used in the core flow (`save`, `return`, `retrieve`, `continue`), with file links above
- [x] Isolated per-customer spaces (`shop_<shopId>__cust_<customerId>`) plus **"Forget me"** and **Correct Memory**
- [x] `.env.example` is included and no API keys are committed
- [x] Slides (`docs/slides.pdf`) are generated and linked above
- [ ] The 3-minute video and live app links are added above
- [ ] The developer feedback form is submitted

---

<p align="center">Built at <a href="https://www.buildathon.studio1hq.com">Buildathon 2026</a> by Studio1 · Memory by <a href="https://geniffy.com">Geniffy</a></p>
