/**
 * End-to-end API test: the Rajasthan release scenario plus Section 5 permission / conflict cases,
 * run against the real Next.js API and Firebase emulators with four separate signed-in users.
 *
 *   npm run emulators          (terminal 1)
 *   npm run dev                (terminal 2, with NEXT_PUBLIC_USE_EMULATORS=true)
 *   npm run test:e2e           (terminal 3)
 *
 * Against the live deployment (real Firebase; reads use the local, git-ignored service-account.json):
 *   E2E_LIVE=1 E2E_BASE_URL=https://gotripsplit.vercel.app npm run test:e2e
 */
import { beforeAll, describe, expect, it } from "vitest";
import { computeBalances, netMap } from "../src/domain/balances";
import { settle, settlementKey } from "../src/domain/settle";
import { fromLocalInput } from "../src/domain/time";
import type { Expense } from "../src/domain/types";

const LIVE = !!process.env.E2E_LIVE;
if (LIVE) process.loadEnvFile(".env.local");
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const AUTH = LIVE
  ? `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY}`
  : "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key";
const FS = LIVE
  ? `https://firestore.googleapis.com/v1/projects/${process.env.FIREBASE_PROJECT_ID}/databases/(default)/documents`
  : "http://127.0.0.1:8080/v1/projects/demo-tripsplit/databases/(default)/documents";
let readToken = "owner";
async function liveReadToken() {
  const { GoogleAuth } = await import("google-auth-library");
  const client = await new GoogleAuth({ keyFile: "service-account.json", scopes: ["https://www.googleapis.com/auth/datastore"] }).getClient();
  return (await client.getAccessToken()).token!;
}
const TZ = "Asia/Kolkata";
const at = (s: string) => fromLocalInput(s, TZ);

type User = { name: string; token: string; uid: string };

async function signUp(name: string): Promise<User> {
  const r = await fetch(AUTH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ returnSecureToken: true, displayName: name }) });
  const j = await r.json();
  return { name, token: j.idToken, uid: j.localId };
}

async function call(u: User | null, method: string, path: string, body?: unknown) {
  // New expenses carry a per-draft request id, like the app's form. Tests that need a specific one pass it.
  if (method === "POST" && /\/expenses$/.test(path) && body && typeof body === "object" && !("requestId" in body)) body = { ...body, requestId: crypto.randomUUID() };
  const r = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(u ? { authorization: `Bearer ${u.token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}

type FsValue = { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean; nullValue?: null; arrayValue?: { values?: FsValue[] }; mapValue?: { fields?: Record<string, FsValue> } };
function decode(v: FsValue): unknown {
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  if (v.arrayValue) return (v.arrayValue.values ?? []).map(decode);
  if (v.mapValue) return Object.fromEntries(Object.entries(v.mapValue.fields ?? {}).map(([k, x]) => [k, decode(x)]));
  return undefined;
}
async function list<T>(path: string): Promise<T[]> {
  const r = await fetch(`${FS}/${path}?pageSize=300`, { headers: { authorization: `Bearer ${readToken}` } });
  const j = await r.json();
  return (j.documents ?? []).map((d: { name: string; fields: Record<string, FsValue> }) => ({
    id: d.name.split("/").pop(),
    ...Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, decode(v)])),
  })) as T[];
}

type Stop = { id: string; name: string; order: string };
type Leg = { id: string; fromId: string; toId: string; mode: string };
const orderedStops = async (tripId: string) => (await list<Stop>(`trips/${tripId}/stops`)).sort((a, b) => (a.order < b.order ? -1 : 1));

let aman: User, riya: User, karan: User, neha: User, stranger: User;
let tripId = "";
let code = "";
const ids: Record<string, string> = {};

beforeAll(async () => {
  if (LIVE) readToken = await liveReadToken();
  [aman, riya, karan, neha, stranger] = await Promise.all(["Aman", "Riya", "Karan", "Neha", "Stranger"].map(signUp));
});

describe(`Rajasthan release test (${LIVE ? "live deployment" : "live API + emulators"})`, () => {
  it("Aman creates the trip and is Admin", async () => {
    const r = await call(aman, "POST", "/api/trips", {
      name: "Rajasthan Trip",
      origin: { name: "Delhi", lat: 28.61, lng: 77.2 },
      destination: { name: "Udaipur", lat: 24.58, lng: 73.71 },
      startDate: "2026-12-01",
      endDate: "2026-12-06",
      baseCurrency: "INR",
      timezone: TZ,
      displayName: "Aman",
    });
    expect(r.status).toBe(200);
    tripId = r.json.tripId;
    code = r.json.joinCode;
    expect(code).toMatch(/^[A-Z0-9]{6}$/);
  });

  it("rejects unauthenticated and non-member access", async () => {
    expect((await call(null, "POST", `/api/trips/${tripId}/expenses`, {})).status).toBe(401);
    expect((await call(stranger, "POST", `/api/trips/${tripId}/stops`, { name: "X", afterStopId: null })).status).toBe(403);
  });

  it("Riya, Karan and Neha join via the code; join time is recorded", async () => {
    for (const u of [riya, karan, neha]) {
      const r = await call(u, "POST", `/api/join/${code}`, { displayName: u.name });
      expect(r.status).toBe(200);
    }
    const members = await list<{ id: string; joinedAt: number; role: string }>(`trips/${tripId}/members`);
    expect(members).toHaveLength(4);
    expect(members.every((m) => m.joinedAt > 0)).toBe(true);
  });

  it("only the Admin can change join times (scenario: Neha joined Day 4 at 14:00)", async () => {
    expect((await call(riya, "PATCH", `/api/trips/${tripId}/members/${neha.uid}`, { joinedAt: at("2026-12-04T14:00") })).status).toBe(403);
    for (const u of [aman, riya, karan]) expect((await call(aman, "PATCH", `/api/trips/${tripId}/members/${u.uid}`, { joinedAt: at("2026-11-30T10:00") })).status).toBe(200);
    expect((await call(aman, "PATCH", `/api/trips/${tripId}/members/${neha.uid}`, { joinedAt: at("2026-12-04T14:00") })).status).toBe(200);
  });

  it("builds the route Delhi → Jaipur → Pushkar → Udaipur with modes train / cab / bus", async () => {
    let s = await orderedStops(tripId);
    const r1 = await call(aman, "POST", `/api/trips/${tripId}/stops`, { name: "Jaipur", lat: 26.91, lng: 75.78, afterStopId: s[0].id });
    ids.jaipur = r1.json.stopId;
    const r2 = await call(riya, "POST", `/api/trips/${tripId}/stops`, { name: "Pushkar", lat: 26.49, lng: 74.55, afterStopId: ids.jaipur });
    ids.pushkar = r2.json.stopId;
    s = await orderedStops(tripId);
    expect(s.map((x) => x.name)).toEqual(["Delhi", "Jaipur", "Pushkar", "Udaipur"]);
    const legs = await list<Leg & { version: number }>(`trips/${tripId}/legs`);
    expect(legs).toHaveLength(3);
    const modes: Record<string, string> = { Delhi: "train", Jaipur: "car", Pushkar: "bus" };
    for (const l of legs) {
      const from = s.find((x) => x.id === l.fromId)!.name;
      expect((await call(karan, "PATCH", `/api/trips/${tripId}/legs/${l.id}`, { mode: modes[from], baseVersion: l.version })).status).toBe(200);
    }
  });

  it("membership times are validated on their final values, whichever field changes", async () => {
    const r = await call(aman, "POST", `/api/trips/${tripId}/members`, { displayName: "Placeholder", joinedAt: at("2026-12-02T10:00") });
    expect(r.status).toBe(200);
    const m = r.json.memberId;
    expect((await call(aman, "PATCH", `/api/trips/${tripId}/members/${m}`, { leftAt: at("2026-12-03T10:00") })).status).toBe(200);
    // Only joinedAt changes, but it would land after the existing leave time.
    const bad = await call(aman, "PATCH", `/api/trips/${tripId}/members/${m}`, { joinedAt: at("2026-12-04T10:00") });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toMatch(/after the join time/);
  });

  it("records the hotel (fixed cost) and Day 2 dinner; Neha is not charged", async () => {
    const hotel = await call(aman, "POST", `/api/trips/${tripId}/expenses`, {
      title: "Jaipur hotel",
      amountMinor: 900000,
      category: "stay",
      occurredAt: at("2026-12-01T15:00"),
      paidBy: aman.uid,
      splitType: "equal",
      participants: [aman.uid, riya.uid, karan.uid],
      isFixedCost: true,
      stopId: ids.jaipur,
    });
    expect(hotel.status).toBe(200);
    ids.hotel = hotel.json.expenseId;
    const dinner = await call(riya, "POST", `/api/trips/${tripId}/expenses`, {
      title: "Dinner in Jaipur",
      amountMinor: 240000,
      category: "food",
      occurredAt: at("2026-12-02T20:00"),
      paidBy: riya.uid,
      splitType: "equal",
      participants: [aman.uid, riya.uid, karan.uid],
    });
    expect(dinner.status).toBe(200);
    ids.dinner = dinner.json.expenseId;
  });

  it("a Member cannot include the late joiner in an earlier expense, the Admin can", async () => {
    const body = { title: "Day 2 snacks", amountMinor: 40000, category: "food", occurredAt: at("2026-12-02T17:00"), paidBy: riya.uid, splitType: "equal", participants: [aman.uid, riya.uid, karan.uid, neha.uid] };
    const r = await call(riya, "POST", `/api/trips/${tripId}/expenses`, body);
    expect(r.status).toBe(403);
    const ok = await call(aman, "POST", `/api/trips/${tripId}/expenses`, body);
    expect(ok.status).toBe(200);
    expect((await call(aman, "DELETE", `/api/trips/${tripId}/expenses/${ok.json.expenseId}?baseVersion=1`)).status).toBe(200);
  });

  it("Day 3: Ajmer is inserted between Jaipur and Pushkar; legs update for everyone", async () => {
    const r = await call(karan, "POST", `/api/trips/${tripId}/stops`, { name: "Ajmer", lat: 26.45, lng: 74.64, afterStopId: ids.jaipur });
    expect(r.status).toBe(200);
    ids.ajmer = r.json.stopId;
    const s = await orderedStops(tripId);
    expect(s.map((x) => x.name)).toEqual(["Delhi", "Jaipur", "Ajmer", "Pushkar", "Udaipur"]);
    const legs = await list<Leg>(`trips/${tripId}/legs`);
    const byPair = Object.fromEntries(legs.map((l) => [`${s.find((x) => x.id === l.fromId)?.name}>${s.find((x) => x.id === l.toId)?.name}`, l.mode]));
    expect(byPair).toEqual({ "Delhi>Jaipur": "train", "Jaipur>Ajmer": "car", "Ajmer>Pushkar": "car", "Pushkar>Udaipur": "bus" });
  });

  it("reorders by neighbour (not index) and refuses deletes from a stale screen", async () => {
    let s = await orderedStops(tripId);
    const names = () => s.map((x) => x.name);
    // Move Ajmer after Pushkar, then back after Jaipur, by naming the neighbour.
    expect((await call(riya, "POST", `/api/trips/${tripId}/stops/${ids.ajmer}/move`, { afterStopId: ids.pushkar })).status).toBe(200);
    s = await orderedStops(tripId);
    expect(names()).toEqual(["Delhi", "Jaipur", "Pushkar", "Ajmer", "Udaipur"]);
    expect((await call(karan, "POST", `/api/trips/${tripId}/stops/${ids.ajmer}/move`, { afterStopId: ids.jaipur })).status).toBe(200);
    s = await orderedStops(tripId);
    expect(names()).toEqual(["Delhi", "Jaipur", "Ajmer", "Pushkar", "Udaipur"]);
    // A neighbour that no longer exists means the route changed under the drag: refused, nothing moves.
    expect((await call(riya, "POST", `/api/trips/${tripId}/stops/${ids.ajmer}/move`, { afterStopId: "gone-stop" })).status).toBe(409);
    // Stale stop delete: Karan's screen shows version 1, Riya has since edited the stop.
    const ajmer = s.find((x) => x.id === ids.ajmer) as Stop & { version: number };
    expect((await call(riya, "PATCH", `/api/trips/${tripId}/stops/${ids.ajmer}`, { notes: "Dargah at 7am", baseVersion: ajmer.version })).status).toBe(200);
    expect((await call(karan, "DELETE", `/api/trips/${tripId}/stops/${ids.ajmer}?baseVersion=${ajmer.version}`)).status).toBe(409);
    expect((await call(karan, "DELETE", `/api/trips/${tripId}/stops/${ids.ajmer}`)).status).toBe(400);
    expect(names()).toContain("Ajmer");
    expect((await orderedStops(tripId)).map((x) => x.name)).toEqual(["Delhi", "Jaipur", "Ajmer", "Pushkar", "Udaipur"]);
  });

  it("Day 4: Karan pays the scooter, split among all four", async () => {
    const r = await call(karan, "POST", `/api/trips/${tripId}/expenses`, {
      title: "Scooter rental",
      amountMinor: 120000,
      category: "transport",
      occurredAt: at("2026-12-04T16:00"),
      paidBy: karan.uid,
      splitType: "equal",
      participants: [aman.uid, riya.uid, karan.uid, neha.uid],
    });
    expect(r.status).toBe(200);
  });

  it("two people editing the same expense: the stale save is rejected with the latest version", async () => {
    const first = await call(riya, "PATCH", `/api/trips/${tripId}/expenses/${ids.dinner}`, {
      title: "Dinner at Chokhi Dhani",
      amountMinor: 240000,
      category: "food",
      occurredAt: at("2026-12-02T20:00"),
      paidBy: riya.uid,
      splitType: "equal",
      participants: [aman.uid, riya.uid, karan.uid],
      baseVersion: 1,
    });
    expect(first.status).toBe(200);
    const stale = await call(karan, "PATCH", `/api/trips/${tripId}/expenses/${ids.dinner}`, {
      title: "Dinner (Karan's edit)",
      amountMinor: 999900,
      category: "food",
      occurredAt: at("2026-12-02T20:00"),
      paidBy: riya.uid,
      splitType: "equal",
      participants: [aman.uid, riya.uid, karan.uid],
      baseVersion: 1,
    });
    expect(stale.status).toBe(409);
    expect(stale.json.data.latest.title).toBe("Dinner at Chokhi Dhani");
    expect(stale.json.data.latest.amountMinor).toBe(240000);
  });

  it("rounding: ₹100 among 3 is saved as shares that add up exactly", async () => {
    const r = await call(aman, "POST", `/api/trips/${tripId}/expenses`, { title: "Chai", amountMinor: 10000, category: "food", occurredAt: at("2026-12-05T09:00"), paidBy: aman.uid, splitType: "equal", participants: [riya.uid, karan.uid, neha.uid] });
    const all = await list<Expense>(`trips/${tripId}/expenses`);
    const chai = all.find((e) => e.id === r.json.expenseId)!;
    expect(Object.values(chai.sharesMinor).reduce((s, v) => s + v, 0)).toBe(10000);
    expect(Object.values(chai.sharesMinor).sort()).toEqual([3333, 3333, 3334]);
    await call(aman, "DELETE", `/api/trips/${tripId}/expenses/${r.json.expenseId}?baseVersion=1`);
  });

  it("exact split that doesn't add up is rejected", async () => {
    const r = await call(aman, "POST", `/api/trips/${tripId}/expenses`, { title: "Bad", amountMinor: 100000, category: "other", occurredAt: at("2026-12-05T09:00"), paidBy: aman.uid, splitType: "exact", participants: [aman.uid, riya.uid], exactMinor: { [aman.uid]: 40000, [riya.uid]: 55000 } });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/short/);
  });

  it("only the Admin can close the trip; closing locks expenses", async () => {
    expect((await call(riya, "PATCH", `/api/trips/${tripId}`, { status: "closed" })).status).toBe(403);
    expect((await call(aman, "PATCH", `/api/trips/${tripId}`, { status: "closed" })).status).toBe(200);
    const late = await call(karan, "POST", `/api/trips/${tripId}/expenses`, { title: "x", amountMinor: 100, category: "other", occurredAt: at("2026-12-06T09:00"), paidBy: karan.uid, splitType: "equal", participants: [karan.uid] });
    expect(late.status).toBe(409);
  });

  it("final numbers: ₹12,600 total and three payments to Aman", async () => {
    const all = await list<Expense>(`trips/${tripId}/expenses`);
    const members = [aman, riya, karan, neha].map((u) => ({ id: u.uid }));
    const total = all.filter((e) => e.kind === "expense").reduce((s, e) => s + e.amountMinor, 0);
    expect(total).toBe(1260000);
    const net = netMap(computeBalances(members, all));
    expect(net).toEqual({ [aman.uid]: 490000, [riya.uid]: -170000, [karan.uid]: -290000, [neha.uid]: -30000 });
    const plan = settle(net);
    expect(plan.label).toBe("Minimum payments");
    expect(plan.transfers).toEqual([
      { from: karan.uid, to: aman.uid, amountMinor: 290000 },
      { from: riya.uid, to: aman.uid, amountMinor: 170000 },
      { from: neha.uid, to: aman.uid, amountMinor: 30000 },
    ]);
  });

  // Settle-up keys are built exactly as the app builds them: ledger revision + the balances on screen.
  const people = () => [aman, riya, karan, neha].map((u) => ({ id: u.uid }));
  const netNow = async () => netMap(computeBalances(people(), await list<Expense>(`trips/${tripId}/expenses`)));
  const ledgerRev = async () => {
    const r = await fetch(`${FS}/trips/${tripId}`, { headers: { authorization: `Bearer ${readToken}` } });
    const j = (await r.json()) as { fields: Record<string, FsValue> };
    return j.fields.ledgerRev ? (decode(j.fields.ledgerRev) as number) : 0;
  };
  const keyFor = async (from: User, to: User, amountMinor: number) => settlementKey(from.uid, to.uid, amountMinor, await ledgerRev(), await netNow());
  const pay = (as: User, from: User, to: User, amountMinor: number, idempotencyKey: string) =>
    call(as, "POST", `/api/trips/${tripId}/settlements`, { from: from.uid, to: to.uid, amountMinor, idempotencyKey });
  const settlementsBy = async (u: User) => (await list<Expense>(`trips/${tripId}/expenses`)).filter((e) => e.kind === "settlement" && e.paidBy === u.uid);

  it("settle-up payments can still be recorded after closing", async () => {
    const r = await pay(neha, neha, aman, 30000, await keyFor(neha, aman, 30000));
    expect(r.status).toBe(200);
    expect((await netNow())[neha.uid] ?? 0).toBe(0);
  });

  it("the same suggested payment saved twice at once is recorded only once", async () => {
    const key = await keyFor(riya, aman, 170000);
    const both = await Promise.all([pay(riya, riya, aman, 170000, key), pay(aman, riya, aman, 170000, key)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(both[0].json.id).toBe(both[1].json.id);
    const retry = await pay(riya, riya, aman, 170000, key);
    expect(retry.status).toBe(200);
    expect(retry.json.duplicate).toBe(true);
    // A fresh view can't record it again either: Riya no longer owes Aman anything.
    const again = await pay(riya, riya, aman, 170000, await keyFor(riya, aman, 170000));
    expect(again.status).toBe(409);
    expect(again.json.error).toMatch(/already/);
    expect(await settlementsBy(riya)).toHaveLength(1);
    const net = await netNow();
    expect(net[riya.uid] ?? 0).toBe(0);
    expect(net[aman.uid]).toBe(290000);
  });

  it("a small payment retried with the same key is recorded once; a fresh view can record a genuine second one", async () => {
    // Karan owes Aman ₹2,900, so a ₹2 payment fits the balance check twice: only the key can catch the retry.
    const key = await keyFor(karan, aman, 200);
    const first = await pay(karan, karan, aman, 200, key);
    const retry = await pay(karan, karan, aman, 200, key);
    const [c1, c2] = await Promise.all([pay(aman, karan, aman, 200, key), pay(karan, karan, aman, 200, key)]);
    for (const r of [first, retry, c1, c2]) expect(r.status).toBe(200);
    expect(new Set([first, retry, c1, c2].map((r) => r.json.id)).size).toBe(1);
    expect(await settlementsBy(karan)).toHaveLength(1);
    const second = await pay(karan, karan, aman, 200, await keyFor(karan, aman, 200));
    expect(second.status).toBe(200);
    expect(second.json.id).not.toBe(first.json.id);
    expect(await settlementsBy(karan)).toHaveLength(2);
    expect((await netNow())[karan.uid]).toBe(-290000 + 400);
  });

  it("a first-time save from a stale view is refused after balances change; its retry still returns the original", async () => {
    // Two people see the same ₹2 suggestion. An unrelated payment then changes the balances.
    const staleKey = await keyFor(karan, aman, 200);
    const unrelated = await pay(karan, karan, aman, 500, await keyFor(karan, aman, 500));
    expect(unrelated.status).toBe(200);
    const stale = await pay(aman, karan, aman, 200, staleKey);
    expect(stale.status).toBe(409);
    expect(stale.json.error).toMatch(/changed/);
    // Out of order: the browser already has the new revision but still shows the old balances.
    const oldBalances = netMap(computeBalances(people(), (await list<Expense>(`trips/${tripId}/expenses`)).filter((e) => e.id !== unrelated.json.id)));
    const mixed = await pay(aman, karan, aman, 200, await settlementKey(karan.uid, aman.uid, 200, await ledgerRev(), oldBalances));
    expect(mixed.status).toBe(409);
    expect(mixed.json.error).toMatch(/changed/);
    const fresh = await pay(karan, karan, aman, 200, await keyFor(karan, aman, 200));
    expect(fresh.status).toBe(200);
    expect(await settlementsBy(karan)).toHaveLength(4);
    expect((await netNow())[karan.uid]).toBe(-290000 + 400 + 500 + 200);
  });

  it("a retry of an already-recorded payment still succeeds after balances have moved on", async () => {
    const key = await keyFor(karan, aman, 300);
    const first = await pay(karan, karan, aman, 300, key);
    expect(first.status).toBe(200);
    // Balances changed (by this very payment), but a retry with the original key returns the original record.
    const retry = await pay(karan, karan, aman, 300, key);
    expect(retry.status).toBe(200);
    expect(retry.json.duplicate).toBe(true);
    expect(retry.json.id).toBe(first.json.id);
    expect(await settlementsBy(karan)).toHaveLength(5);
  });

  it("a second identical payment after balances return to an earlier state is recorded (not mistaken for a retry)", async () => {
    expect((await call(aman, "PATCH", `/api/trips/${tripId}`, { status: "active" })).status).toBe(200);
    const before = (await netNow())[karan.uid];
    const firstPay = await pay(karan, karan, aman, 200, await keyFor(karan, aman, 200));
    expect(firstPay.status).toBe(200);
    // A new ₹2 expense (Aman pays, Karan's share) puts Karan and Aman back exactly where they were.
    const exp = await call(aman, "POST", `/api/trips/${tripId}/expenses`, { title: "Chai", amountMinor: 200, category: "food", occurredAt: at("2026-12-06T09:00"), paidBy: aman.uid, splitType: "equal", participants: [karan.uid] });
    expect(exp.status).toBe(200);
    expect((await netNow())[karan.uid]).toBe(before);
    const secondPay = await pay(karan, karan, aman, 200, await keyFor(karan, aman, 200));
    expect(secondPay.status).toBe(200);
    expect(secondPay.json.duplicate).toBeFalsy();
    expect(secondPay.json.id).not.toBe(firstPay.json.id);
    expect((await netNow())[karan.uid]).toBe(before + 200);
  });

  it("retrying the same new-expense draft adds it once", async () => {
    const draft = { title: "Water bottles", amountMinor: 300, category: "food", occurredAt: at("2026-12-06T11:00"), paidBy: aman.uid, splitType: "equal", participants: [aman.uid, karan.uid], requestId: crypto.randomUUID() };
    const first = await call(aman, "POST", `/api/trips/${tripId}/expenses`, draft);
    expect(first.status).toBe(200);
    expect(first.json.duplicate).toBe(false);
    // The response was "lost" and the form retries the same draft (twice, at once).
    const [r1, r2] = await Promise.all([call(aman, "POST", `/api/trips/${tripId}/expenses`, draft), call(aman, "POST", `/api/trips/${tripId}/expenses`, draft)]);
    for (const r of [r1, r2]) {
      expect(r.status).toBe(200);
      expect(r.json.expenseId).toBe(first.json.expenseId);
      expect(r.json.duplicate).toBe(true);
    }
    expect((await list<Expense>(`trips/${tripId}/expenses`)).filter((e) => e.title === "Water bottles")).toHaveLength(1);
    // Same draft id but different contents: refused, nothing changes.
    const changed = await call(aman, "POST", `/api/trips/${tripId}/expenses`, { ...draft, amountMinor: 900 });
    expect(changed.status).toBe(409);
    // No draft id at all: refused.
    expect((await call(aman, "POST", `/api/trips/${tripId}/expenses`, { ...draft, requestId: undefined })).status).toBe(400);
    // Deleted later, then a delayed retry of the same draft arrives: reported, not re-added.
    expect((await call(aman, "DELETE", `/api/trips/${tripId}/expenses/${first.json.expenseId}?baseVersion=1`)).status).toBe(200);
    const late = await call(aman, "POST", `/api/trips/${tripId}/expenses`, draft);
    expect(late.status).toBe(200);
    expect(late.json).toMatchObject({ expenseId: first.json.expenseId, duplicate: true, deleted: true });
    expect((await list<Expense>(`trips/${tripId}/expenses`)).some((e) => e.title === "Water bottles")).toBe(false);
  });

  it("a retried draft whose split changed is refused, not reported as saved", async () => {
    const draft = { title: "Museum tickets", amountMinor: 10000, category: "activities", occurredAt: at("2026-12-06T12:00"), paidBy: aman.uid, splitType: "exact", participants: [aman.uid, karan.uid], exactMinor: { [aman.uid]: 6000, [karan.uid]: 4000 }, requestId: crypto.randomUUID() };
    const first = await call(aman, "POST", `/api/trips/${tripId}/expenses`, draft);
    expect(first.status).toBe(200);
    // Same request id, same total and people, but ₹40 / ₹60 instead of ₹60 / ₹40.
    const swapped = await call(aman, "POST", `/api/trips/${tripId}/expenses`, { ...draft, exactMinor: { [aman.uid]: 4000, [karan.uid]: 6000 } });
    expect(swapped.status).toBe(409);
    const saved = (await list<Expense>(`trips/${tripId}/expenses`)).find((e) => e.id === first.json.expenseId);
    expect(saved?.sharesMinor).toEqual({ [aman.uid]: 6000, [karan.uid]: 4000 });
    // The identical draft still returns the original record.
    const again = await call(aman, "POST", `/api/trips/${tripId}/expenses`, draft);
    expect(again.json).toMatchObject({ expenseId: first.json.expenseId, duplicate: true, deleted: false });
    expect((await call(aman, "DELETE", `/api/trips/${tripId}/expenses/${first.json.expenseId}?baseVersion=1`)).status).toBe(200);
  });

  it("a delete from a stale screen can't wipe out a newer edit", async () => {
    const created = await call(aman, "POST", `/api/trips/${tripId}/expenses`, { title: "Snacks", amountMinor: 600, category: "food", occurredAt: at("2026-12-06T10:00"), paidBy: aman.uid, splitType: "equal", participants: [aman.uid, karan.uid] });
    expect(created.status).toBe(200);
    const id = created.json.expenseId;
    const edit = await call(aman, "PATCH", `/api/trips/${tripId}/expenses/${id}`, { title: "Snacks and water", amountMinor: 800, category: "food", occurredAt: at("2026-12-06T10:00"), paidBy: aman.uid, splitType: "equal", participants: [aman.uid, karan.uid], baseVersion: 1 });
    expect(edit.status).toBe(200);
    const stale = await call(aman, "DELETE", `/api/trips/${tripId}/expenses/${id}?baseVersion=1`);
    expect(stale.status).toBe(409);
    expect(stale.json.data.latest.title).toBe("Snacks and water");
    expect((await call(aman, "DELETE", `/api/trips/${tripId}/expenses/${id}`)).status).toBe(400);
    expect((await list<Expense>(`trips/${tripId}/expenses`)).some((e) => e.id === id)).toBe(true);
    expect((await call(aman, "DELETE", `/api/trips/${tripId}/expenses/${id}?baseVersion=2`)).status).toBe(200);
    expect((await list<Expense>(`trips/${tripId}/expenses`)).some((e) => e.id === id)).toBe(false);
  });

  it("a settle-up payment without an idempotency key is refused", async () => {
    const r = await call(karan, "POST", `/api/trips/${tripId}/settlements`, { from: karan.uid, to: aman.uid, amountMinor: 100 });
    expect(r.status).toBe(400);
  });

  it("the one-click demo creates a private Rajasthan trip", async () => {
    const r = await call(stranger, "POST", "/api/demo", {});
    expect(r.status).toBe(200);
    const exp = await list<Expense>(`trips/${r.json.tripId}/expenses`);
    expect(exp.reduce((s, e) => s + e.amountMinor, 0)).toBe(1260000);
    const stops = await orderedStops(r.json.tripId);
    expect(stops.map((s) => s.name)).toEqual(["Delhi", "Jaipur", "Ajmer", "Pushkar", "Udaipur"]);
  });
});
