# TripSplit — Master Plan
**Event:** GDG IIT Patna × Hack2Skill, solo 1-day hackathon
**Window:** kick-off 7 Dec 09:00 IST → **submission deadline 8 Dec 18:00 IST**
**Status:** v2, revised after peer review. Changes from v1 are listed in Section 14.

> **Outcome (8 Dec):** everything in this plan is built and live at https://gotripsplit.vercel.app. The Rajasthan release test passes as a unit test, against the live deployment (19 end-to-end checks with five separate users) and on `/lab`. Of the deferred extras, the Gemini per-stop suggestions were built (README extra #18). Presence avatars, UPI, receipt scan and natural-language entry were left out. The [README](README.md) is the up-to-date reference.

---

## 1. The problem in one paragraph
Build and deploy, solo, a collaborative web app where a group can (1) **plan** a trip route with multiple stops and a travel mode for every leg, (2) **collaborate**, including people who join late or leave early, (3) **track** shared expenses during the trip, and (4) **settle** at the end with a fair, automatic analysis and the fewest possible payments. Section 4 of the brief earns the base score. Extra features earn more, but **only if they work on the live site and are listed in the README**. Evaluators may run the **Section 5 edge cases** on the live site.

## 2. How we win (scoring strategy)
| Priority | What | Why it matters |
|---|---|---|
| 1 | Every Section 4 requirement and every Section 5 edge case works | Base score, and judges will test hidden scenarios |
| 2 | Money logic is deterministic, integer-based, unit-tested and provable in the app | Brief forbids LLM math; correctness is the easiest place to lose points |
| 3 | Polished mobile-first UI with loading, empty and error states | Explicit requirement (4.6) and first impression |
| 4 | Pre-filled demo that is the brief's own Rajasthan scenario, and the same scenario as the **release test** | Judges recognise it instantly and see the late-joiner rule work |
| 5 | Few, finished extras: real-time sync, then a route map; more only after the release test passes | "Quality and usefulness matter more than quantity" |
| 6 | Excellent README with logic explanation, screenshots and extras list | Required deliverable; extras not in README score zero |

**Signature differentiators**
- **Rajasthan release test**: the brief's own sample, with known expected numbers (Section 13), passes on a phone and in two browser sessions before any extra is started.
- **Edge-Case Lab** page (`/lab`): runs the Section 5 money scenarios on production and shows the numbers with a green tick. (It proves calculations; permissions, sync and conflicts are proven by the two-session test.)
- **One-click demo clone**: "Try the Rajasthan demo" makes a private copy for each visitor, so judges never overwrite each other's data.
- **Honest settlement**: an exact algorithm labelled **"Minimum payments"** when it is provably minimal, and **"Simplified settlement"** when the greedy fallback is used.
- **Real-time collaboration**: Firestore listeners, so a stop inserted by one person appears on everyone's screen.

## 3. Tech stack
| Layer | Choice | Reason |
|---|---|---|
| Framework | Next.js 15 (App Router) + TypeScript strict | UI and API routes in one Vercel deploy |
| UI | Tailwind CSS v4 + shadcn/ui + lucide icons + Framer Motion (light) | Consistent design system, fast to build |
| Database | Cloud Firestore, free Spark plan, region `asia-south1` (Mumbai) | Real-time `onSnapshot` sync, transactions |
| Auth | Firebase Auth: Google sign-in + Anonymous "guest" with display name | Zero friction for judges |
| Server writes | Next.js Route Handlers + `firebase-admin` (verifies ID token) | Server-side validation; Cloud Functions need the paid Blaze plan |
| Validation | Zod schemas shared by client and server | One source of truth |
| Charts | Recharts | Category, day-wise, paid-vs-consumed charts |
| Map | Leaflet + OpenStreetMap tiles; Photon/Nominatim geocoding; OSRM for road distances | Free, no API key |
| Drag and drop | @dnd-kit | Touch-friendly stop reordering |
| Ordering | `fractional-indexing` | Insert a stop between two others without renumbering |
| AI (stretch) | Gemini API, free Flash model (model name in env var), server-side only | Suggestions only, deferred until the release test passes |
| Other free APIs (stretch) | Open-Meteo (weather), Frankfurter (currency rates), `qrcode` | No keys needed |
| Tests | Vitest (domain logic), Playwright (sample-scenario end-to-end) | |
| Hosting | Vercel Hobby (free), functions region `bom1` | Public URL, GitHub auto-deploys |

All of it runs on free tiers with no card. Gemini: one key as primary, results cached in Firestore, static fallbacks when the API fails. Spare keys are kept only as replacements if a key breaks, not rotated to dodge quotas (that can breach Gemini's terms).

## 4. Architecture
```
 Browser (Next.js client)                      Vercel (Next.js API routes)            Firestore
 ┌──────────────────────────┐   ID token     ┌──────────────────────────────┐      ┌───────────┐
 │ UI + domain preview      │ ─────────────▶ │ verify token → check role →  │ ───▶ │ trips/... │
 │ onSnapshot listeners  ◀──┼────────────────┼── Zod validate → domain     │      │           │
 └──────────────────────────┘  realtime reads│   logic → transaction+version│      └───────────┘
                                             │ Gemini proxy (+cache)        │
                                             └──────────────────────────────┘
```
- **Reads**: clients subscribe to Firestore in real time, so every member sees changes instantly (real-time sync is a bonus in the brief; refresh is the minimum).
- **Writes**: every change goes through an API route that checks the user is a member (or Admin where needed), validates with Zod, runs the domain logic and commits in a **Firestore transaction** with a version check.
- **Security rules**: members can read their trips; clients cannot write directly (except their own presence heartbeat).
- **Domain engine** (`src/domain/`): pure TypeScript, no Firebase imports. The same code runs in the API (authoritative), in the UI (instant preview), in the Edge-Case Lab, and in tests.

### 4.1 Data model (Firestore)
```
users/{uid}                     displayName, photoURL, upiId?
joinCodes/{code}                tripId
trips/{tripId}                  name, origin, destination, startDate, endDate, baseCurrency,
                                timezone, status: planning|active|closed, joinCode, createdBy,
                                memberUids[], adminUids[], budget?, closedAt?, version
  /members/{memberId}           uid|null (placeholder for friends without the app),
                                displayName, role: admin|member, joinedAt, leftAt|null, color, upiId?
  /stops/{stopId}               name, lat, lng, order (fractional key), arrivalAt, departureAt,
                                notes, version          (stay duration = departure − arrival)
  /legs/{fromStopId__toStopId}  mode: car|bus|train|flight|bike|walk|ferry|other,
                                departAt?, durationMin?, distanceKm?, notes, version
  /expenses/{expenseId}         title, amountMinor (integer paise), currency, fxRate,
                                baseAmountMinor, category: stay|food|transport|activities|shopping|other,
                                occurredAt, paidBy, splitType: equal|exact|shares|percent,
                                participants[], exactMinor{}, shares{}, overrideIds[],
                                sharesMinor{} (the saved, final share per person),
                                isFixedCost, stopId?, legId?, kind: expense|settlement,
                                createdBy, updatedAt, version
  /activity/{id}                actor, action, summary, at
  /presence/{uid}               screen, editingId?, lastSeen
aiCache/{hash}                  cached Gemini responses
```
**Why legs are separate documents keyed by stop pair:** inserting Ajmer between Jaipur and Pushkar is one transaction: create the Ajmer stop with an order key between its neighbours, create legs Jaipur→Ajmer and Ajmer→Pushkar (both copy the old Jaipur→Pushkar mode as a starting point), delete the old leg. Everyone's listener re-renders the new order. Changing one leg's mode only touches that leg document.

## 5. Core logic (deterministic, never LLM)
### 5.1 Money and rounding
- All amounts are **integer minor units** (paise). No floating-point money anywhere.
- Split types: **equal**, **exact amounts** (both required), plus shares and percent (extras).
- Rounding uses the **largest-remainder method**: everyone gets the floor of their share, and the leftover paise go one by one in a fixed order (member join order, then id). Shares always add up exactly to the total. Example: ₹100 ÷ 3 → ₹33.34 + ₹33.33 + ₹33.33.
- Exact split must add up to the total, otherwise the form shows "₹50 left to assign" and won't save.

### 5.2 Late joiner / early leaver rule
- Eligibility uses **timestamps**, not calendar days. Every expense has a date **and time** (`occurredAt`, defaulting to now). A member is eligible when `joinedAt ≤ occurredAt` and (`leftAt` is empty or `occurredAt < leftAt`). Example: Neha joins at 14:00 on Day 4, so a 10:00 Day 4 breakfast excludes her by default and a 19:00 dinner includes her.
- All times are stored in UTC and displayed in the trip's timezone.
- The Quick Add form pre-selects only eligible members. Ineligible members appear greyed with a badge ("joined Day 4, 14:00", "left Day 3, 09:00").
- **Only an Admin** can tick an ineligible member (stored in `overrideIds`, enforced on the server).
- **Fixed costs** known in advance (hotel, cab, rental, tickets) are entered up front with an explicit list of who must pay.
- **Saved shares are history.** When an expense is saved, the server stores each person's final share (`sharesMinor`). Later membership changes (someone marked as left, a role change) never recompute old expenses. Shares change only when someone edits that expense; if an Admin marks a person as left from a past time, the app lists the affected expenses so the Admin can choose to edit them.

### 5.3 Balances
- For each member: `net = total paid − total consumed (sum of their saved shares)`. Positive = is owed, negative = owes.
- The payer's own share cancels out automatically, so it is never "owed to themselves".
- `balancesAt(date)` lets a slider show balances at any point in the trip.
- (Deferred extra) "Explain my balance" lists every expense that contributed to a person's number.

### 5.4 Settlement (debt simplification)
1. Compute net balances (this already collapses circular debts like A→B→C→A to zero).
2. **Exact minimum**: the fewest payments equals (people with non-zero balance) − (maximum number of disjoint groups whose balances sum to zero). A bitmask dynamic program finds those groups exactly for up to 16 people with non-zero balances (milliseconds in the browser).
3. Inside each zero-sum group, the largest debtor pays the largest creditor, repeatedly.
4. For bigger groups, fall back to the greedy method (at most n − 1 payments).
5. **Labels match the method**: the UI says **"Minimum payments"** only when the exact algorithm ran, and **"Simplified settlement"** when the greedy fallback was used. The README states the same.
6. Payments marked as paid are stored as `settlement` entries and feed back into balances.
7. **Known-answer test**: debtors owe ₹8, ₹7 and ₹3; creditors are owed ₹10 and ₹8. Exact = **3 payments** (₹7 + ₹3 → the ₹10 creditor, ₹8 → the ₹8 creditor). Largest-first greedy = 4. The test asserts exact returns 3 and that it is never worse than greedy on random cases.

### 5.5 End-of-trip analysis (shown when the Admin closes the trip)
Total trip cost and per-person spend · category breakdown (donut chart) · day-wise trend (area/bar chart) · paid vs consumed per person (grouped bars) · minimised settlement plan (who pays whom, how much) · plus per-stop spend, per-leg transport cost, budget vs actual.

### 5.6 Concurrency ("two people editing at the same time")
- One document per stop, leg and expense, so edits to different items never collide.
- **Expenses**: each edit carries the version it started from. If someone else saved in between, the server rejects the write (409). The form then shows the **latest saved version** next to the user's **preserved draft**; the user can re-apply their changes and save again. Nothing is silently lost or overwritten.
- **Route**: a reorder, insert or delete commits the new stop order **and every affected leg in one transaction**, so the route can never be half-updated.
- Both behaviours are tested against the deployed app in two browser sessions (Section 13).

## 6. Requirement traceability
| Brief item | How it is met |
|---|---|
| 4.1.1 Create trip (name, origin, destination, dates, currency) | Create-trip form; origin/destination become the first and last stops |
| 4.1.2 Invite via link or code | `/join/[code]` link, 6-char code, QR code, native share sheet |
| 4.1.3 Join anytime, join time recorded | `members.joinedAt` set by the server on join |
| 4.1.4 Mark left/inactive from a point | Admin sets `leftAt`; eligibility rule excludes later expenses |
| 4.1.5 Admin and Member roles | `role` field + server checks; Admin can promote, remove, mark left, close trip |
| 4.1.6 Shared data, changes visible | Firestore real-time listeners (exceeds the refresh minimum) |
| 4.2.1 Origin, destination, any number of stops | Ordered stops collection |
| 4.2.2 Add/remove/edit/reorder, insert mid-route | "+" between any two stops, drag to reorder, fractional order keys |
| 4.2.3 Mode per leg (car, bus, train, flight, bike, walk) | Leg documents with mode chips (+ ferry, other) |
| 4.2.4 Arrival/departure, stay duration, notes | Stop editor fields; stay duration derived |
| 4.2.5 Route shared, changes visible | Same real-time listeners |
| 4.3.1 Expense fields | Quick Add sheet: amount, title, category, date, payer, split |
| 4.3.2 Equal + exact split | Both, plus shares and percent |
| 4.3.3 Late joiner rule + Admin override | Section 5.2 |
| 4.3.4 Fixed costs up front | "Fixed cost" toggle with explicit payer list, own section |
| 4.3.5 Rounding sums exactly | Largest-remainder method on integer paise |
| 4.4 Live balances | Balances tab + slider over time |
| 4.5.1–5 Analysis + settlement | Summary page, Section 5.5 |
| 4.6 UI, responsive, states, quick entry | Mobile-first design system, skeletons, empty states, toasts, 3–4 tap entry |
| 4.7 Live URL + GitHub | Vercel + public repo |
| 7 Keys not committed | `.env.local` git-ignored, `.env.example` provided |
| 7 External API failures handled | Timeouts, cache, static fallbacks; core app never depends on AI/maps |

**Section 5 edge cases:** joins mid-trip ✔ 5.2 · leaves early ✔ 5.2 · partial split ✔ only participants get shares · payer in split ✔ 5.3 · uneven division ✔ 5.1 · circular debts ✔ 5.4 · simultaneous edits ✔ 5.6 · stop inserted mid-route ✔ 4.1 · leg mode changed ✔ 4.1. Each one is a unit test **and** a live check on `/lab`.

## 7. Screens (mobile-first: bottom tabs on phones, sidebar on desktop)
1. **Landing**: hero, "Try the Rajasthan demo" (one click, guest), Sign in with Google, Continue as guest.
2. **My trips**: trip cards (status, dates, members, my balance), Create trip.
3. **Join** `/join/[code]`: trip preview → Join.
4. **Route**: vertical stop timeline with drag handles, "+" between stops, tappable leg mode chips, stop editor; map beside it if time allows (bonus 1).
5. **Expenses**: grouped by day, filters by category/person; floating **Quick Add** with date and time (remembers last payer and category); Fixed costs section.
6. **Balances**: who owes / who is owed, time slider (balance at any point in the trip, requirement 4.4), suggested payments with Mark as paid.
7. **People**: members with joined/left times and roles; Admin actions; invite sheet.
8. **Summary**: everything in 5.5 with the settlement label from 5.4; Admin can close and reopen.
9. **Edge-Case Lab** `/lab`.
Every screen has skeleton loaders, friendly empty states and error toasts with retry. Light and dark mode.

## 8. Extra features
**Gate:** no extra is started until the Rajasthan release test (Section 13) passes on a phone and in two browser sessions against the live URL.

**Committed**
| # | Feature | Value |
|---|---|---|
| 0 | Real-time sync via Firestore listeners (built into the core; kept because it comes almost free) | True collaboration |
| 1 | Simple route map: stops as markers, legs as lines coloured by travel mode | Sample scenario item 8 ("shows the route on a map") |

**Deferred (only if the gate passes early and time remains; each must be finished, deployed and in the README, or left out)**
Presence avatars and activity feed · UPI pay link + QR · Gemini per-stop suggestions · natural-language entry · receipt scan · budgets · multi-currency · weather · export CSV/PDF · PWA.

## 9. Repository layout
```
src/app/page.tsx                      landing
src/app/trips/                        my trips, create
src/app/trips/[id]/{route,expenses,balances,people,summary}/
src/app/join/[code]/   src/app/lab/
src/app/api/{trips,members,stops,legs,expenses,settlements,ai,demo}/...
src/domain/{money,split,eligibility,balances,settle,analytics,route}.ts  + __tests__/
src/lib/firebase/{client,admin}.ts    src/lib/api.ts   src/lib/schemas.ts
src/hooks/useTrip*.ts                 (real-time listeners)
src/components/ui/ (shadcn)  components/{route,expenses,balances,summary,map}/
firestore.rules  firestore.indexes.json  scripts/seed-demo.ts
.env.example  README.md  docs/screenshots/
```

## 10. Timeline (~26 working hours available)
| Phase | Hours | Done when |
|---|---|---|
| P0 Setup | 1 | Repo, Next.js + Tailwind + shadcn scaffold, design tokens, Firebase connected, **hello-world live on Vercel** |
| P1 Domain engine | 2 | Split, eligibility, balances, settlement, analytics with tests for every Section 5 case |
| P2 Auth, trips, members, join | 2.5 | Create trip, Google/guest login, join by link/code/QR, roles, mark left, security rules deployed |
| P3 Route planner | 3 | Add/insert/edit/delete/reorder stops, leg modes, map, live across two browsers |
| P4 Expenses | 3 | Quick Add, all split types, fixed costs, eligibility + Admin override, conflict handling |
| P5 Balances, close, summary | 3 | Live balances, minimal settlement, close trip, all five required analyses |
| **Release gate** | 1 | Rajasthan release test passes on a phone and in two browser sessions on the live URL — **by 8 Dec ~10:00** |
| P6 Route map (bonus 1) | 2 | Map live on production |
| P7 Polish | 4 | States, mobile QA, dark mode, accessibility, Lighthouse ≥ 90; deferred extras only if this is done early |
| P8 Demo and docs | 2 | Demo clone, README with screenshots and logic, `.env.example`, optional 2-min video |
| **Feature freeze 8 Dec 14:00 · final deploy 16:00 · submit by 17:00** | | 1 hour buffer before 18:00 |

## 11. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Running out of time | Core first, release gate before any extra, one committed bonus; deploy from hour 1 so the live link always works |
| Money bugs found by hidden tests | Pure domain engine, integer paise, unit tests, `/lab` self-check |
| Firestore free quota (50k reads / 20k writes per day) | Scoped listeners, no polling, AI cache |
| Gemini rate limits or outage | Cache, 8-second timeout, static fallback text; AI never blocks core flows |
| OSM/OSRM/geocoder limits | Debounced search, haversine estimate fallback |
| Judges overwriting each other's demo | Per-visitor demo clone |
| Secrets leaking | Git-ignored `.env.local`, server-only keys, `.env.example`, check before every push |
| Plagiarism / "declare boilerplate" rule | All code written during the event; README lists every open-source library used |

## 12. Setup tasks for the owner (all free, no card)
1. **Firebase**: console.firebase.google.com → Add project (Analytics off) → Build › Firestore Database → Create (location `asia-south1`, production mode) → Build › Authentication → enable **Google** and **Anonymous** → Project settings › Your apps › add Web app → copy the config into `.env.local` → Project settings › Service accounts → Generate new private key (stays private: `.env.local` and Vercel env only).
2. **Vercel**: sign up with GitHub, import the repo, paste the environment variables.
3. **GitHub**: run `gh auth login` once so the repo `sridhanush1208/TripSplit` can be created and pushed.
4. **Gemini** (only needed if a deferred AI extra is built): create a key at aistudio.google.com and put it in `.env.local` as `GEMINI_API_KEY`.
5. Run the release test on a phone; record the 2-minute demo video at the end.

## 13. Verification
### 13.1 Release test: the Rajasthan scenario (must pass before any extra)
Setup: Aman creates "Rajasthan Trip" (Day 1–6), route Delhi → Jaipur → Pushkar → Udaipur, modes train / cab / bus; Riya and Karan join by link. Aman pays the Jaipur hotel ₹9,000 (fixed cost, Aman + Riya + Karan). Riya pays dinner ₹2,400 on Day 2 (equal, three people). On Day 3 Ajmer is inserted between Jaipur and Pushkar. Neha joins on Day 4. Karan pays a scooter ₹1,200 on Day 4 after Neha joined (equal, four people). Admin closes the trip.

| Check | Expected |
|---|---|
| Total trip cost | **₹12,600** |
| Net balances | Aman **+₹4,900**, Riya **−₹1,700**, Karan **−₹2,900**, Neha **−₹300** |
| Settlement ("Minimum payments", 3 payments) | Riya → Aman **₹1,700**; Karan → Aman **₹2,900**; Neha → Aman **₹300** |
| Neha's charges | Only ₹300 for the scooter; nothing for the hotel or the Day 2 dinner |
| Route | Delhi → Jaipur → Ajmer → Pushkar → Udaipur for every member; Jaipur→Ajmer and Ajmer→Pushkar legs exist, the old Jaipur→Pushkar leg is gone |

Run it three ways: as a Vitest unit test, as a Playwright test, and **manually on a phone plus two browser sessions against the live URL**.

### 13.2 Two-session test (live URL)
- Both sessions edit the same expense; the second save shows the latest version with the draft preserved.
- One session inserts a stop mid-route and changes a leg mode; the other sees the new order and mode without refreshing.
- A plain Member tries an Admin action (include a late joiner, mark someone left, close trip) and is refused by the server.

### 13.3 Unit tests (`npm run test`)
₹100 ÷ 3 sums exactly · exact split validation · timestamp eligibility (Neha joins Day 4 14:00: 10:00 expense excludes her, 19:00 includes her) · early leaver excluded after `leftAt` · Admin override · payer inside split · partial split · saved shares unchanged after a member is marked as left · circular A→B→C→A gives zero payments · known-answer settlement (₹8/₹7/₹3 vs ₹10/₹8 → exact 3, greedy 4) · exact never worse than greedy on random cases · settlement label switches to "Simplified settlement" above 16 non-zero balances.

### 13.4 Final checks
`/lab` shows the money cases green on production; README extras list matches exactly what is deployed.

## 14. Review decisions (v1 → v2)
| Reviewer point | Decision |
|---|---|
| Use timestamps for eligibility and keep saved shares as history | **Adopted** (Section 5.2): `occurredAt` vs `joinedAt`/`leftAt`, stored in UTC, shown in trip timezone; `sharesMinor` saved per expense |
| Keep server-validated writes, simplify conflicts | **Adopted** (Section 5.6): show latest version + preserve draft; route order and legs in one transaction; two-session test |
| Match settlement claim to algorithm | **Adopted** (Section 5.4): "Minimum payments" vs "Simplified settlement"; ₹8/₹7/₹3 vs ₹10/₹8 known-answer test |
| Rajasthan as release test, one bonus | **Adopted** (Sections 8, 10, 13.1): expected ₹12,600 and three payments to Aman; real-time sync kept, route map as the one bonus; presence, UPI, receipt scan and AI deferred |
