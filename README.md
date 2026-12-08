# TripSplit

[![CI](https://github.com/sridhanush1208/TripSplit/actions/workflows/ci.yml/badge.svg)](https://github.com/sridhanush1208/TripSplit/actions/workflows/ci.yml)

**Plan the route. Split the bill. Settle in seconds.**

TripSplit is a collaborative group-trip planner. A group plans a multi-stop route with a travel mode for every leg, invites friends who may join late or leave early, tracks shared expenses as the trip happens, and ends with a fair, automatic analysis and the **fewest payments** to settle up (provably minimal for up to 16 people with a non-zero balance; a clearly labelled simplified plan beyond that).

Built solo for the **GDG IIT Patna × Hack2Skill** hackathon (7–8 Dec 2026).

- **Live app:** https://gotripsplit.vercel.app (one click: **Try the Rajasthan demo**)
- **One-click demo:** open the live app and press **Try the Rajasthan demo**. It creates your own private copy of the brief's sample trip (Aman, Riya, Karan; Neha joins on Day 4), so evaluators never overwrite each other.
- **Proof page:** `/lab` (Edge-Case Lab) runs every Section 5 scenario live in the browser.
- **Evidence:** 60 unit tests · 27 end-to-end API checks passing against the live deployment · 12/12 public checks on [`/lab`](https://gotripsplit.vercel.app/lab) · CI runs lint, type check, tests and build on every push.

![Route planner](docs/screenshots/route.jpg)

---

## Chosen vertical
**TripSplit**: a collaborative group-trip planner with multi-stop routes and smart expense settlement.

**Persona.** The group-trip organiser: one person coordinating friends who join late, leave early or skip parts of a multi-stop trip, who today plans in a chat group, tracks costs in a notes app and spends hours after the trip working out who owes whom.

## Approach and how it works
The app makes its decisions from the trip's own context, with deterministic, tested code (no AI in any money path):

1. **Who shares a cost** is decided per expense from *when* it happened and *who was on the trip then*: a member is included by default when `joinedAt ≤ occurredAt < leftAt` (join inclusive, leave exclusive). People outside that window are greyed out; only a Trip Admin can include them, and the server enforces it.
2. **How it is split**: equal, exact, shares or percent, in integer paise with largest-remainder rounding, so shares always add up to the total exactly.
3. **Balances** are paid minus consumed per person, updated live for everyone.
4. **Settlement** turns balances into the fewest payments: an exact search finds the provable minimum for up to 16 people with a balance; beyond that a fast simplified plan is used and labelled as such.
5. **Collaboration is safe under concurrency**: every edit and delete carries the version it started from, route changes are single transactions, and saving an expense or a payment twice (retries, double taps, two people at once) records it once.
6. **Smart assistant (optional)**: Gemini suggests places and food for each stop from its location, the month and the planned stay. Suggestions only; it never touches money.

## Assumptions
- **One currency per trip** (chosen at creation). Amounts are stored as integer minor units (paise); no floating-point money.
- **One time zone per trip** (the trip's); all times are stored in UTC and shown in that zone. Join, leave and expense times are exact to the second.
- **Exact minimum settlement for up to 16 people with a non-zero balance**; larger groups get a simplified plan (at most n − 1 payments), clearly labelled.
- A person's share of a saved expense is **history**: later membership changes never silently rewrite it; the Admin is shown which expenses to review.
- **Trip Admins** (the creator, and anyone they promote) can include people outside their dates, change join/leave times, and close or reopen the trip. Settle-up payments are still accepted on a closed trip.
- Friends without the app can be added as **placeholders** and still share costs.
- Everything runs on **free tiers** (Firebase Spark, Vercel Hobby, Gemini free tier, OpenStreetMap services); the core app works if Gemini or map services are unavailable.

## Code map (for reviewers)
| Where | What |
|---|---|
| [`src/domain/`](src/domain) | Pure, deterministic money and route logic (split, eligibility, balances, settlement, analytics, time). No Firebase imports. |
| [`src/app/api/`](src/app/api) | Route handlers: every write is authenticated, membership/role-checked, Zod-validated ([`schemas.ts`](src/lib/schemas.ts)) and committed in a Firestore transaction ([`trips.ts`](src/lib/server/trips.ts), [`http.ts`](src/lib/server/http.ts), [`idempotency.ts`](src/lib/server/idempotency.ts)). |
| [`src/components/`](src/components), [`src/app/`](src/app) | UI: real-time listeners, forms, route planner, summary. |
| [`src/domain/__tests__/`](src/domain/__tests__), [`src/lib/server/__tests__/`](src/lib/server/__tests__) | Unit tests, including the Rajasthan release test and every Section 5 scenario. |
| [`e2e/`](e2e) | End-to-end API suite (five separate users) for the emulators or the live deployment. |

---

## Contents
1. [Features](#features)
2. [How the money logic works](#how-the-money-logic-works)
3. [Extra features](#extra-features-beyond-the-brief)
4. [Tech stack & architecture](#tech-stack--architecture)
5. [Run it locally](#run-it-locally)
6. [Environment variables](#environment-variables)
7. [Deploy](#deploy)
8. [Testing](#testing)
9. [Screenshots](#screenshots)
10. [Open-source libraries](#open-source-libraries-and-boilerplate)

---

## Features

### Trip & group management
- Create a trip with name, origin, destination, dates and base currency (₹ by default).
- Invite with a **shareable link, 6-character join code or QR code** (plus the phone's native share sheet).
- People can join an ongoing trip at any time; the **exact join time is recorded**.
- Admins can mark someone as **left from a given time** (or set a future leave time); they are not charged for later expenses.
- Two roles: **Trip Admin** (members, join/leave times, settings, close/reopen trip) and **Member**. A trip always keeps at least one Admin.
- Admins can add **people without the app** (placeholder members) so their costs are still tracked.
- **Real-time sync:** every screen listens to Firestore, so changes by one person appear on everyone's screen instantly, no refresh needed.

### Route planning with multiple stops
- Origin, destination and **any number of stops** in between.
- **Add a stop anywhere** ("Add stop here" between any two stops, or before the origin / after the destination), edit, remove, and **drag to reorder**.
- A **travel mode for every leg**: car/cab, bus, train, flight, bike/two-wheeler, walking (+ ferry, other). Each leg can use a different mode.
- Each stop has planned arrival/departure time, **computed stay duration**, and notes.
- When a stop is inserted between two others, the two new legs inherit the old leg's mode, and the old leg is removed: all in **one transaction**, so the route can never be half-updated.
- Route map (OpenStreetMap) with numbered stops and legs coloured by travel mode, plus distance/time estimates per leg.

### Expense tracking
- Add an expense in a few taps: amount → title → category → who paid → who shares it. Remembers your last payer and category.
- Categories: stay, food, transport, activities, shopping, other.
- Split types: **Equal** and **Exact amounts** (required), plus **Shares** (e.g. 2:1:1) and **Percent**.
- **Fixed / pre-booked costs** (hotel, cab, rental, tickets) can be entered up front with exactly who must pay.
- **Late-joiner / early-leaver rule** with an Admin-only override (details below).
- Live preview of each person's share while you type; exact splits show "₹50 left to assign" until they add up.
- Keyboard and screen-reader friendly forms: every dialog is named by its heading, keeps focus inside while open (Tab and Shift+Tab wrap around), closes on Escape and returns focus to the button that opened it.

### Live balances
- Each person's running net balance (is owed / owes), with paid vs consumed.
- **Time slider**: see everyone's balance at the end of any day of the trip.
- **"Why this balance"**: tap a person to see every expense that contributed to their number.

### End-of-trip analysis & settlement
When the Admin closes the trip (a live preview is available any time):
- Total trip cost, average per person, per-day spend, top payer.
- **Paid vs consumed** per person (chart + table).
- **Category breakdown** (donut chart).
- **Day-wise trend** (daily bars + running total line).
- Spending by stop.
- **Settlement plan**: exactly who pays whom and how much, using the minimum number of payments (exact for up to 16 people with a non-zero balance, labelled "Minimum payments"; above that a greedy plan labelled "Simplified settlement"), with a "N debts → M payments" summary. Payments can be marked as paid (and undone).
- Export to **CSV** (spreadsheet-safe: text starting with `=`, `+`, `-` or `@` is prefixed so it never runs as a formula) and **Print / PDF**.

---

## How the money logic works

All money logic lives in [`src/domain/`](src/domain) as pure, deterministic TypeScript. The **same code** runs on the server (authoritative), in the browser (instant previews), in the `/lab` page and in the unit tests. **No LLM is involved in any calculation.**

### Integer money and exact rounding
- Every amount is stored as **integer minor units** (paise). There are no floating-point amounts anywhere.
- Splits use the **largest-remainder method** ([`split.ts`](src/domain/split.ts)): everyone first gets `floor(total × weight / totalWeight)`, then the few leftover paise go one at a time to the largest remainders, ties broken by **join order**. Shares therefore always add up **exactly** to the total. Example: ₹100 ÷ 3 = ₹33.34 + ₹33.33 + ₹33.33.
- Exact splits must add up to the total or the server rejects them.

### Late joiners and early leavers ([`eligibility.ts`](src/domain/eligibility.ts))
- Every expense has a **date and time** (`occurredAt`). Each member has `joinedAt` and optionally `leftAt`.
- A member is included **by default** only when `joinedAt ≤ occurredAt < leftAt`. This uses **timestamps, not calendar days**: if Neha joins at 14:00 on Day 4, a 10:00 breakfast that day excludes her and a 19:00 dinner includes her.
- Join and leave times are checked as a pair: whichever one an Admin changes, the server refuses a leave time that isn't after the join time.
- Times keep their exact second: *Mark as left now* saves the instant it was pressed, and a saved time stays exact until someone edits that field by hand (the time picker only shows minutes).
- In the expense form, people outside their window are greyed out with "Joined 5 Dec, 2:00 pm" / "Left …". **Only a Trip Admin can tick them**; the server enforces this and records the inclusion as an override (shown with an "Override" badge).
- **Saved shares are history.** When an expense is saved, each person's final share is stored with it (`sharesMinor`). Later membership changes never silently rewrite old expenses. If an Admin marks someone as left from a past time, the app lists the saved expenses that still include them so the Admin can decide to edit them.
- Times are stored in UTC and shown in the trip's timezone.
- **Second-precise times.** The date-time field only shows minutes, so an untouched field keeps the exact original time (seconds included). Without this, someone who joined at 13:00:40 and was pre-selected for a 13:00:55 expense would have been rejected, because the time saved would have been 13:00:00. Regression tests cover it ([`time.ts`](src/domain/time.ts) `resolveInputTime`).

### Balances ([`balances.ts`](src/domain/balances.ts))
`net = total paid − total consumed (sum of the person's saved shares)`. Positive means the person is owed money. The payer's own share cancels out automatically, so nobody "owes themselves". Recorded settle-up payments are included.

### Settlement / debt simplification ([`settle.ts`](src/domain/settle.ts))
1. Compute everyone's net balance. Circular debts (A→B→C→A) already cancel out here.
2. **Exact minimum:** the fewest payments equals *(people with a non-zero balance) − (the maximum number of disjoint groups whose balances sum to zero)*. A bitmask dynamic program finds that maximum exactly.
3. Inside each zero-sum group, the largest debtor pays the largest creditor until the group is settled (exactly `size − 1` payments, which is optimal for such a group).
4. The exact search runs whenever **16 or fewer** people have a non-zero balance and the plan is labelled **"Minimum payments"**. For bigger groups the app uses the greedy method alone and labels the result **"Simplified settlement"**, so the claim always matches the algorithm.

Known-answer check: debtors owe ₹8, ₹7, ₹3 and creditors are owed ₹10, ₹8. The exact method finds **3** payments (₹7 + ₹3 → the ₹10 creditor; ₹8 → the ₹8 creditor); the usual largest-first greedy needs **4**.

### Concurrency (two people editing at once)
- Every stop, leg and expense is its own document, so edits to different items never collide.
- Every edit carries the version it started from. If someone else saved first, the server rejects the stale write (HTTP 409) and the form shows **the latest saved version next to your preserved draft**: *Use their version* or *Keep my draft*. Nothing is silently overwritten.
- **New expenses can't be added twice.** The form makes one request id when it opens; the server derives the expense id from it and checks it in the same transaction. If a save succeeds but the response is lost, retrying returns the saved expense instead of charging everyone again.
- **Settle-up payments can't be recorded twice.** Each *Mark as paid* sends an **idempotency key**: who pays whom, how much, the trip's **ledger revision** and a **SHA-256 digest of the balances the suggestion was computed from** ([`settle.ts`](src/domain/settle.ts) `settlementKey`; fixed size for any group). The server advances that revision in the same transaction as every expense or payment change, so it only ever increases: a genuinely new payment always gets a new key, even when balances return to an earlier state. The server turns the key into the payment's document id and checks it in the same Firestore transaction that writes the payment. Double taps, network retries and two people recording the same suggestion at once all return the one existing record, even for a small partial amount. A **first-time save must match the current ledger**: the server rebuilds the key from the live revision and live balances inside the transaction and refuses a mismatch as stale. Binding both matters because the browser receives the revision and the expenses through separate live listeners: a fresh revision shown next to old balances is refused too. So so two views of the same suggestion from different moments (before and after someone else's payment) can't both be recorded; the stale view is asked to check the updated plan. Retries of an already-recorded payment still return it. As a last guard, the server refuses any payment larger than the payer still owes or the receiver is still owed.
- **Deletes are versioned too.** Deleting an expense, payment or stop sends the version the screen showed (`?baseVersion=N`); if someone edited it meanwhile the server refuses with 409 and the latest version, so a stale screen can't wipe out a newer edit.
- **Reorder names the neighbour, not an index**: a drag says "place after stop X", which keeps its meaning even if someone inserted a stop meanwhile; if X was removed the move is refused and nothing changes.
- Route inserts, deletes and reorders update the stop order **and all affected legs in a single Firestore transaction**. Stop order uses fractional indexing, so inserting between two stops never renumbers the rest.

### Security
- The browser can **only read** trips it belongs to ([`firestore.rules`](firestore.rules)). **All writes go through the Next.js API**, which verifies the Firebase ID token, checks membership and role, validates input with Zod, runs the domain logic and commits in a transaction.
- Secrets stay on the server (Firebase Admin key, Gemini key); `.env.local` and the service account are git-ignored and `.env.example` lists the names only. The Gemini key is sent in a header, never in a URL.
- Security headers on every response ([`next.config.ts`](next.config.ts)): no framing (clickjacking), `nosniff`, a strict referrer policy so trip links don't leak, unused browser features disabled; HSTS from Vercel.
- CSV export is spreadsheet-safe (formula-like text is neutralised). AI usage is capped per user per day and cached.
- Writes are retry-safe: a new expense's request is fingerprinted and remembered separately from the expense, so a retry with the same draft returns the original, a changed draft under the same request is refused, and a late retry can't bring back an expense someone deleted.

### Efficiency
- Money logic is pure and runs in milliseconds; the exact settlement search is bounded (16 non-zero balances) with a linear-time fallback.
- Live Firestore listeners scoped to one trip instead of polling; one document per stop, leg and expense, so edits touch only what changed.
- The map loads only on the route page (lazy, client-only) and charts only on the summary page; map re-fits only when coordinates change.
- AI answers are cached in Firestore (repeat questions cost nothing) with a fast fallback model if the primary is slow.

### Accessibility
- Semantic landmarks with a **Skip to content** link; every dialog is named by its heading, traps focus, closes on Escape and returns focus to its opener.
- Icon buttons have labels (e.g. "Remove Jaipur", "Drag to reorder Jaipur"); route reordering also works with the keyboard (Space, arrow keys, Space).
- Respects the system **reduce motion** setting; mobile-first layout that also works on desktop.

---

## Extra features (beyond the brief)
All of these work on the deployed site:

1. **Real-time collaboration**: live Firestore listeners on every screen (the brief's bonus over refresh-based sync).
2. **Route map**: OpenStreetMap with numbered stops and legs coloured by travel mode (dashed for flights/walks), plus distance and travel-time estimates per leg and for the whole route.
3. **Place search with autocomplete** (Photon / OpenStreetMap, no API key). If the geocoder is unavailable, typed names still work.
4. **One-click private demo** of the brief's Rajasthan scenario for every visitor.
5. **Edge-Case Lab (`/lab`)**: runs the Section 5 scenarios and the Rajasthan release test live, showing the numbers.
6. **Provably minimal settlement** with honest labelling ("Minimum payments" vs "Simplified settlement") and a "debts → payments" summary.
7. **Settle-up tracking**: mark suggested payments as paid (and undo); balances update for everyone. Duplicate or concurrent records of the same payment are blocked on the server.
8. **Balance time slider** and **"Why this balance"** breakdown per person.
9. **Shares and percent splits** in addition to equal and exact.
10. **Conflict-safe editing**: latest version shown next to your preserved draft.
11. **Activity feed**: who added, edited, joined, moved a stop or changed a travel mode.
12. **QR-code invites** and native share sheet.
13. **People without the app** (placeholder members) managed by the Admin.
14. **Membership-change warning**: lists saved expenses affected when an Admin changes someone's join/leave time.
15. **Spending by stop** chart (expenses can be linked to a stop).
16. **CSV export** and **print-friendly PDF** summary.
17. Google sign-in **or** guest sign-in with just a name.
18. **AI places & food ideas per stop (Google Gemini)**: tap **Places & food ideas** on any stop for 3–5 places to visit (with time needed), local dishes to try and practical tips, tuned to the month of travel and the planned stay length. Covers step 8 of the brief's sample scenario together with the route map and per-leg travel-time estimates.
    - **Suggestions only:** the AI never calculates or touches money. Splits, balances and settlement are deterministic code.
    - **Server-side only:** the key never reaches the browser. Replies use Gemini structured output (JSON schema) and are validated with Zod before display.
    - **Limits and failures handled:** answers are cached in Firestore, so repeat views cost no quota. If the first model fails or is slow (6 s), a second model is asked in parallel and the first valid answer wins (15 s cap); there is also a per-user daily cap. If the AI is down, rate-limited or not configured, the panel says so, offers retry and a travel-guide link, and the rest of the app works normally.

---

## Tech stack & architecture

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router) + TypeScript (strict) |
| UI | Tailwind CSS v4, custom design system, lucide icons, Plus Jakarta Sans |
| Database | Cloud Firestore (real-time listeners, transactions) |
| Auth | Firebase Authentication: Google + Anonymous (guest with display name) |
| Server | Next.js Route Handlers + Firebase Admin SDK |
| Validation | Zod |
| Charts | Recharts |
| Map | Leaflet + react-leaflet + OpenStreetMap tiles; Photon geocoding |
| Drag & drop | @dnd-kit |
| Ordering | fractional-indexing |
| AI suggestions (optional) | Google Gemini API (`gemini-3.5-flash-lite` with automatic fallback, structured JSON output), server-side, cached in Firestore |
| Tests | Vitest (unit tests + an end-to-end API suite that runs against Firebase emulators or the live deployment) |
| Hosting | Vercel (functions in Mumbai, `bom1`) |

```
Browser (React client)                       Vercel (Next.js API routes)               Firestore
┌────────────────────────────┐  ID token   ┌───────────────────────────────────┐     ┌──────────────┐
│ UI + domain previews       │ ──────────▶ │ verify token → check member/admin │ ──▶ │ trips/{id}   │
│ onSnapshot listeners  ◀────┼─────────────┼── Zod → domain logic → transaction│     │  members/    │
└────────────────────────────┘ live reads  │   with version check              │     │  stops/      │
                                           └───────────────────────────────────┘     │  legs/       │
                                                                                     │  expenses/   │
                                                                                     │  activity/   │
                                                                                     └──────────────┘
```

Key folders:
```
src/domain/          pure money, eligibility, settlement, route and time logic (+ tests, scenarios)
src/app/api/         route handlers: trips, join, members, stops (+ AI ideas), legs, expenses, settlements, demo
src/lib/server/      auth wrapper, transactions, demo seeder, Gemini client
src/components/trip/ route planner, expense sheet, balances, settlement, map, invite
src/app/lab/         Edge-Case Lab page
e2e/                 end-to-end API test of the Rajasthan scenario
```

---

## Run it locally

Requirements: Node.js 22 (pinned in `package.json` `engines`), JDK 21+ (only for the Firebase emulators; the Firebase CLI refuses older Java).

```bash
npm install
cp .env.example .env.local
```

**Option A: no Firebase project needed (emulators).** Put this in `.env.local`:
```
NEXT_PUBLIC_FIREBASE_API_KEY=demo-key
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=demo-tripsplit.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-tripsplit
NEXT_PUBLIC_FIREBASE_APP_ID=demo-app
FIREBASE_PROJECT_ID=demo-tripsplit
NEXT_PUBLIC_USE_EMULATORS=true
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
```
then in two terminals:
```bash
npm run emulators
npm run dev
```

**Option B: a real Firebase project.** Fill `.env.local` from your Firebase project (see below) and run `npm run dev`.

Open http://localhost:3000.

## Environment variables

See [`.env.example`](.env.example). No secrets are committed.

| Variable | Where it comes from | Exposed to browser? |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase console → Project settings → Your apps → Web app | Yes (public by design) |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Firebase console → Project settings → Service accounts → Generate new private key | **No, server only** |
| `GEMINI_API_KEY` (optional), `GEMINI_MODEL` (optional, default `gemini-3.5-flash-lite`, falls back to `gemini-flash-lite-latest`) | https://aistudio.google.com/apikey (free) | **No, server only** |
| `NEXT_PUBLIC_USE_EMULATORS`, `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST` | Local development only | – |

## Deploy

1. **Firebase** (free Spark plan): create a project → Firestore (production mode, `asia-south1`) → Authentication: enable **Google** and **Anonymous** → add a Web app → generate a service-account key.
2. **Firestore rules:** paste [`firestore.rules`](firestore.rules) into Firestore → Rules and publish (or `npx firebase deploy --only firestore:rules --project <id>`).
3. **Vercel:** import the GitHub repo, add the environment variables above, deploy. Paste the **whole** `FIREBASE_PRIVATE_KEY`, from `-----BEGIN PRIVATE KEY-----` to `-----END PRIVATE KEY-----`, either with real line breaks or on one line with `\n`. If only the first line is pasted, every API call returns 401 ("Failed to parse private key" in the function logs).
4. **Firebase → Authentication → Settings → Authorized domains:** add your `*.vercel.app` domain so Google sign-in works.
5. **Optional, AI ideas:** add `GEMINI_API_KEY` in Vercel as a secret (server only) and redeploy. Without it the ideas panel explains that AI is not set up, and nothing else changes.

> **Deployment note:** `package.json` pins Node 22 and overrides `jose` to v5 for `jwks-rsa` (a `firebase-admin` dependency). jose v6 is ESM-only, and the Vercel function runtime refused to `require()` it, which made every API call fail with a 500. It also overrides `@grpc/grpc-js` to 1.14.7 under `@firebase/firestore` (the latest `firebase` still pins 1.9.x, flagged by GHSA-m9gg-hp2v-232j; that code path only runs in Node, never in TripSplit's browser use). `npm audit --omit=dev` reports 0 vulnerabilities.

---

## Testing

```bash
npm test            # 60 unit tests: every Section 5 scenario, the Rajasthan release test, join/leave boundaries to the millisecond, the retry contract, duplicate-payment regressions, the Gemini client
npm run test:e2e    # 27 end-to-end API checks against the running app + emulators
E2E_LIVE=1 E2E_BASE_URL=https://gotripsplit.vercel.app npm run test:e2e   # the same 27 checks against the live deployment
npm run lint
npm run typecheck
```

**Rajasthan release test** (unit, end-to-end API, and manual on a phone):

| Check | Expected |
|---|---|
| Total trip cost | ₹12,600 |
| Net balances | Aman +₹4,900 · Riya −₹1,700 · Karan −₹2,900 · Neha −₹300 |
| Settlement ("Minimum payments") | Karan → Aman ₹2,900 · Riya → Aman ₹1,700 · Neha → Aman ₹300 |
| Neha | Charged only ₹300 for the scooter, nothing for the hotel or Day 2 dinner |
| Route after Day 3 | Delhi → Jaipur → Ajmer → Pushkar → Udaipur, legs train / cab / cab / bus |

The end-to-end test also checks: unauthenticated and non-member requests are refused; a Member cannot include a late joiner in an earlier expense but an Admin can; only the Admin can change join times or close the trip; a stale edit of the same expense is rejected with the latest version; ₹100 ÷ 3 is saved as 33.34 + 33.33 + 33.33; exact splits that don't add up are rejected; a closed trip refuses new expenses but still accepts settle-up payments; the same payment saved twice at once, or retried, is recorded only once (a small partial payment included); a payment without an idempotency key is refused; a delete from a stale screen is refused with the latest version; a reorder by neighbour lands in the right place and a missing neighbour is refused; a join time moved past the existing leave time is refused; retrying the same new-expense draft (even twice at once) adds it once; the same request with different contents (a changed amount or a swapped ₹60/₹40 split) is refused and the saved shares stay unchanged; a late retry after the expense was deleted is reported, not re-added.

All 27 checks pass against the live deployment (real Firebase, five separate users), including two simultaneous *Mark as paid* saves of the same payment, a ₹2 partial payment sent four times with one key (recorded once), a save from a view made stale by another payment (refused), a fresh revision paired with old balances (refused), a retry after balances moved on (returns the original), and a second identical ₹2 payment after an expense put the balances back where they were (recorded as a new payment).

**Two-session manual test** (live URL): open the same trip in two browsers (e.g. one normal, one private window as a guest who joined by code). Insert a stop and change a travel mode in one: the other updates instantly. Edit the same expense in both and save both: the second shows the conflict panel with your draft preserved.

---

## Screenshots

| Landing | Route planner | Balances & settlement |
|---|---|---|
| ![](docs/screenshots/landing.jpg) | ![](docs/screenshots/route.jpg) | ![](docs/screenshots/balances.jpg) |

| Summary charts | Phone: expenses | Phone: split with late joiner | Phone: Edge-Case Lab |
|---|---|---|---|
| ![](docs/screenshots/summary.jpg) | ![](docs/screenshots/mobile-expenses.jpg) | ![](docs/screenshots/mobile-split.jpg) | ![](docs/screenshots/mobile-lab.jpg) |

| AI places & food ideas (Gemini) | Phone: local food to try |
|---|---|
| ![](docs/screenshots/ideas.jpg) | ![](docs/screenshots/mobile-ideas.jpg) |

---

## Open-source libraries and boilerplate

Project scaffolded with `create-next-app`. Libraries used (all open source): Next.js, React, Tailwind CSS, Firebase JS SDK, Firebase Admin SDK, firebase-tools (emulators), Zod, Recharts, Leaflet, react-leaflet, @dnd-kit, fractional-indexing, nanoid, qrcode, sonner, lucide-react, clsx, tailwind-merge, Vitest, cross-env. Map data © OpenStreetMap contributors; geocoding by Photon (komoot). External services: Google Gemini API (optional AI suggestions only), Wikivoyage (travel-guide links). This README, the plan and much of the code were written with help from Claude Code (Anthropic) during the event.
