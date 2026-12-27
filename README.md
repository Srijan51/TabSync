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
> **Secrets:** Keep `.env` files and generated `.tabsync/` secrets out of source control. `.env.example` is the safe variable-name template; `.gitignore` and `.dockerignore` exclude local environment variants from Git and Docker build contexts.

---

## Demo

| | |
| --- | --- |
| Video  | [https://www.youtube.com/watch?v=FWO_znAVXy8](https://www.youtube.com/watch?v=FWO_znAVXy8) |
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
- **Data &amp; Privacy Controls:** Test/demo data only.

### Repeat-order recall

For requests such as “same as last week,” TabSync first includes that customer's Geniffy briefing. It also supplies the most recent confirmed order from the shop ledger as a fallback, so repeat-order drafting still has accurate item history when Geniffy is empty or temporarily offline. Prices continue to come from the active shop catalogue, not from memory or the language model.

### Khata Photo OCR import

Owners can open **Khata OCR** from the owner navigation at `/ocr` to import entries from photos of physical khata or diary pages. The tool accepts up to five photos per scan, supports common image formats, and can take a short page-context hint for local shorthand. Gemini Vision extracts customer names, phone numbers, language, entry type, amounts, dates/promises, item descriptions, and notes; TabSync then matches likely existing customers and resolves extracted items against the shop's active catalogue.

- Set the server-side `GEMINI_API_KEY` to enable OCR. This is separate from `LLM_API_KEY` and `LLM_PROVIDER`, which configure text-order parsing and drafting. `GEMINI_OCR_MODEL` is optional; the default is `gemini-3.5-flash-lite`.
- Review extracted confidence, customer matches, catalogue matches, and totals before saving. Owners can edit each row, choose whether to create a customer, update a matched customer, or skip it. The optional auto-save setting only commits when every extracted entry passes the app's auto-approval checks; uncertain entries open the confirmation flow instead.
- Confirmed imports can create/update customer records and ledger balances, record diary orders or payments, create payment promises when a repayment date is extracted, and add the diary information to that customer's Geniffy memory. New customers receive a private Magic Link.
- The OCR request sends the uploaded page images to Google's Gemini Vision API for processing. The prompt also includes the shop's active catalogue and existing-customer matching context; only upload pages when the shop is authorized to process that information with Gemini. Verify OCR output against the original diary before committing financial entries.

### Payment patterns, promises, and order clarification

- The Payment Pattern card and Today collections use a deterministic engine over PostgreSQL orders, payments, and promises; this is a rule-based summary, not an LLM-generated credit decision. Thresholds and the one-day promise grace period are centralized in [src/server/payment-pattern/config.ts](src/server/payment-pattern/config.ts).
- A customer Magic Link order is held for owner approval when the calculated pattern is Watch or High. The customer sees a neutral pending-confirmation message; risk details are shown only in the owner workflow. Owners can review and approve or decline pending orders from Today.
- Ambiguous repeat-order requests offer a small set of matching prior orders for the customer to choose from rather than silently guessing. Clarification records expire after 30 minutes, and repeated choices can establish a shortcut for later requests.
- `POST /api/jobs/evaluate-promises` evaluates open promises. To invoke it from an external scheduler, configure `CRON_SECRET` and send `Authorization: Bearer <CRON_SECRET>`. No schedule is declared in `vercel.json`; configure the scheduler in the hosting platform if automatic evaluation is needed. Without `CRON_SECRET`, the route requires an authenticated owner session.

### Forget Me &amp; Memory Controls 

TabSync implements both customer-initiated **"Forget me"** and shopkeeper **Correct / Forget** controls without ever breaking financial accounting:

- **Customer "Forget me" (`/c/[token]`):** On their Magic Link page ([src/app/c/[token]/page.tsx](src/app/c/%5Btoken%5D/page.tsx)), a customer can click **Forget me** and confirm in `DestructiveConfirmDialog` ([src/app/_components/global/DestructiveConfirmDialog.tsx](src/app/_components/global/DestructiveConfirmDialog.tsx)), calling `POST /api/c/[token]/forget` ([src/app/api/c/[token]/forget/route.ts](src/app/api/c/%5Btoken%5D/forget/route.ts) → `handleForgetMagicCustomer` in [src/server/routes/customer-magic.ts](src/server/routes/customer-magic.ts)).
- **Owner Forget &amp; Correct (`/memory`):** On the Memory Inspector ([src/app/(owner)/memory/page.tsx](src/app/%28owner%29/memory/page.tsx)), the shopkeeper can click **Forget** (`DELETE /api/owner/memory/[customerId]` → `handleForgetOwnerMemory` in [src/server/routes/owner-memory.ts](src/server/routes/owner-memory.ts)) or **Correct** via `CorrectMemorySheet` ([src/app/_components/global/CorrectMemorySheet.tsx](src/app/_components/global/CorrectMemorySheet.tsx) → `handleCorrectOwnerMemory` calling `memories.correct()`).
- **What gets erased vs. preserved:**
  1. Verifies space ownership via `assertSpaceBelongsToCustomer` ([src/memory/spaces.ts](src/memory/spaces.ts)) so only that customer's space (`shop_<shopId>__cust_<customerId>`) can be modified.
  2. Calls `forgetCustomerSpace()` → `client.forgetSpace(spaceId)` in [src/memory/operations.ts](src/memory/operations.ts) (if Geniffy is temporarily offline, `syncOrEnqueueForget` queues the erase in PostgreSQL `memory_sync_queue` via [src/memory/sync-queue.ts](src/memory/sync-queue.ts) to replay once back online).
  3. Clears `quickNote` and `memoryLearningUntil` in PostgreSQL so future `"same as last time"` drafts start fresh with zero recalled habits.
  4. **Preserves financial integrity:** The customer's deterministic *khata* balance, pending dues, past orders, and payment history in PostgreSQL remain completely intact.

### Customer My Data export

Customers can open **My data** from their private `/c/[token]` shop page to preview and download a JSON copy at `/c/[token]/my-data`. The export is built from that customer's PostgreSQL records and their isolated Geniffy space; the API resolves the customer from the Magic Link and does not accept a customer ID from the browser.

- The file includes the customer profile, balance recomputed from ledger entries, non-draft orders and item snapshots, order edit history, active and undone payments, promises, imported opening-balance entries, and available Geniffy notes with correction history, events, habits, and intentions.
- Risk levels, credit overrides, owner-only override notes, and internal database IDs are excluded. Amounts are provided in INR and integer paise.
- The preview shows record counts, recent orders/payments, and memory notes. If Geniffy is still learning or unavailable, the export is marked `partial` or `unavailable` and the database portion remains downloadable.
- Customers can select one of their notes and submit a correction. Corrections use Geniffy's correction API and enter the existing sync queue when memory is offline.
- Download requires a six-digit confirmation code. Local development uses the test code `246810` when `CUSTOMER_EXPORT_CONFIRMATION_CODE` is unset. Set a private six-digit `CUSTOMER_EXPORT_CONFIRMATION_CODE` in production; do not use the demo value. The server allows three failed codes per five-minute window and three export attempts per customer per hour. Audit records contain metadata only, never export contents.
- The Forget me confirmation offers a download-first link or an explicit “I don't need a copy” acknowledgement. **Forget me continues to erase memory/preferences only; the khata balance, orders, promises, and payment history stay intact and remain in future exports.**
- JSON and the on-screen preview are implemented. CSV and PDF downloads are not included.

Run `npm run db:migrate` to create the `customer_export_events` table used for export limits and metadata-only audit records, and `api_rate_limit_buckets` for shared API rate limits. API requests are limited per client IP across application instances; login, account registration, and AI/OCR operations have tighter limits. Rate-limit keys are HMAC-hashed and expired counters are periodically removed. Configure the trusted ingress to overwrite `x-real-ip` or append the real client address to `x-forwarded-for`. The health endpoint is excluded so it remains useful during database incidents.
For non-Docker deployments, apply pending migrations with `npm run db:migrate` before releasing code that depends on the new tables. Docker startup runs pending migrations automatically.

### Owner: Delete customer and all records

From a customer's Owner Khata page, **Delete Customer** permanently removes the customer profile and private Magic Link, saved Geniffy memory, orders and their items/revisions, payments, ledger entries, promises, credit overrides, memory-sync queue entries, and export audit/rate-limit records. The owner must type the customer's exact name to confirm. Geniffy memory is erased first; the PostgreSQL records are then deleted together in a transaction. If Geniffy is unavailable or refuses the erase, the request fails before deleting database records. If the database transaction fails after Geniffy has erased memory, the customer records can remain with memory removed; retrying the deletion is safe.

This is different from the customer's **Forget me** control, which erases memory/preferences but preserves khata history and balance. Customer deletion cannot be undone.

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
   - Either copy `.env.local` from your primary machine (recommended if sharing existing encrypted customer Magic Links in Neon), **or** create `.env.local` with your `DATABASE_URL` (and optional `GENIFFY_API_KEY`):
     ```env
     DATABASE_URL=postgresql://...neon.tech/neondb?sslmode=require
     GENIFFY_API_KEY=
     ```
   - Missing `OWNER_SESSION_SECRET`, `MAGIC_LINK_ENCRYPTION_KEY`, and demo defaults are automatically generated and persisted in the container volume on first boot (or locally via `npm run env:init`).
   - To use the optional local PostgreSQL service instead of Neon, set `DATABASE_URL=postgresql://tabsync:tabsync_dev_password@local-db:5432/tabsync` in `.env.local`, then start with `docker compose --profile local-db up --build`. This demo database uses the credentials in `docker-compose.yml`; do not expose it on an untrusted network.

2. **Start with Docker Compose:**
   ```bash
   docker compose up --build
   ```
   Open `http://localhost:3000` for the public product page, or `http://localhost:3000/login` for the owner sign-in/register modal. Authenticated owner sessions open the dashboard at `/today`. Copied Magic Links automatically adapt to whatever URL the browser requests from (`localhost:3000`, LAN IP, or the live judge URL).

   Docker development and production containers apply pending Drizzle migrations automatically before starting Next.js. The first local-database startup may need a retry if PostgreSQL has not completed initialization before migrations begin.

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
Key variables (see `.env.example` for the full template):
- `DATABASE_URL` — Pooled PostgreSQL URL (Neon or Supabase)
- `OWNER_SESSION_SECRET` — 32+ char random secret
- `MAGIC_LINK_ENCRYPTION_KEY` — 32-byte AES-256-GCM key (64 hex chars or 44-char base64)
- `CUSTOMER_EXPORT_CONFIRMATION_CODE` — optional six-digit customer export code; defaults to `246810` outside production, and must be set to a private value in production
- `CRON_SECRET` — optional secret for authenticating an external scheduler calling `POST /api/jobs/evaluate-promises`; configure a host scheduler separately if needed
- `GENIFFY_API_KEY` — Geniffy server API key (if omitted, app runs in offline-memory fallback mode)
- `LLM_PROVIDER` (`gemini` | `openai` | `anthropic` | `groq`), `LLM_API_KEY`, and optional `LLM_MODEL`
- `GEMINI_API_KEY` — required for Khata Photo OCR, independent of the text LLM provider
- `GEMINI_OCR_MODEL` — optional Gemini Vision OCR model override (defaults to `gemini-3.5-flash-lite`)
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
Open `http://localhost:3000` for the public product page. Use `/login` for owner sign-in/registration and visit `/today` after authentication. Visit any printed `/c/<token>` URL for the zero-login Customer ordering view.

---

## CLI Scripts & Verification

| Command | Purpose |
| :--- | :--- |
| `npm run db:generate` | Generate Drizzle SQL migrations into `drizzle/` |
| `npm run db:migrate` | Apply SQL migrations to PostgreSQL |
| `npm run db:push` | Push Drizzle schema directly |
| `npm run db:seed` | Seed demo shop, 12 kirana catalog items, 5 test regulars & Geniffy notes |
| `npm run db:reset` | Forget seeded Geniffy spaces and truncate all DB tables |
| `npm test` | Run Vitest unit and service tests (ledger math, auth isolation, parser, payment patterns, customer exports, memory resilience) |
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
3. **"Forget me" &amp; Correct Memory Verification:**
   - Open `/memory`, click **Correct** on a customer to update a habit (e.g., *"Switched to 2kg atta"*), and verify the updated summary in Geniffy.
   - Open that customer's Magic Link (`/c/<token>`), click **Forget me** in the footer, confirm, and then send `"same as last time"` — TabSync recalls zero prior preferences while their khata balance, recent orders, and payment history remain intact.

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
├── .gitignore           # excludes environment secrets and generated files
├── .dockerignore        # excludes environment secrets from Docker build context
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
| Tuhin Routh | Full-Stack, Memory &amp; Deployment | [@Tuhin0202](https://github.com/Tuhin0202) · tuhinrouth2006@gmail.com |
| Srijan Das | Full-Stack, UI/UX &amp; Ledger Flows | [@Srijan51](https://github.com/Srijan51) · dsrijan72@gmail.com |






<p align="center">Built at <a href="https://www.buildathon.studio1hq.com">Buildathon 2026</a> by Studio1 · Memory by <a href="https://geniffy.com">Geniffy</a></p>
