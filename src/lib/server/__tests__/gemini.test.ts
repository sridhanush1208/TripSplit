import { afterEach, describe, expect, it, vi } from "vitest";
import { cacheKey, generateIdeas } from "../gemini";

const input = { place: "Jaipur", region: "Delhi to Udaipur", month: "December", stayHours: 30 };
const good = {
  overview: "The Pink City.",
  places: [{ name: "Amber Fort", why: "Hilltop fort.", time: "3 hours" }],
  food: [{ name: "Dal baati churma", why: "Rajasthani classic." }],
  tips: ["Start early."],
};
const reply = (body: unknown, status = 200) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
const candidate = (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Gemini ideas client", () => {
  it("returns validated ideas and never sends the key in the URL", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    const f = reply(candidate(JSON.stringify(good)));
    vi.stubGlobal("fetch", f);
    const ideas = await generateIdeas(input);
    expect(ideas.places[0].name).toBe("Amber Fort");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain("test-key");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
  });

  it("explains a missing key without calling the API", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const f = reply({});
    vi.stubGlobal("fetch", f);
    await expect(generateIdeas(input)).rejects.toMatchObject({ status: 503 });
    expect(f).not.toHaveBeenCalled();
  });

  it("maps rate limits to a friendly 429", async () => {
    vi.stubEnv("GEMINI_API_KEY", "k");
    vi.stubGlobal("fetch", reply({ error: "quota" }, 429));
    await expect(generateIdeas(input)).rejects.toMatchObject({ status: 429 });
  });

  it("rejects a reply that doesn't match the schema", async () => {
    vi.stubEnv("GEMINI_API_KEY", "k");
    vi.stubGlobal("fetch", reply(candidate(JSON.stringify({ overview: "x", places: [] }))));
    await expect(generateIdeas(input)).rejects.toMatchObject({ status: 502 });
  });

  it("turns a network failure or timeout into a 504", async () => {
    vi.stubEnv("GEMINI_API_KEY", "k");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("aborted", "AbortError"); }));
    await expect(generateIdeas(input)).rejects.toMatchObject({ status: 504 });
  });

  it("falls back to a second model when the first is unavailable", async () => {
    vi.stubEnv("GEMINI_API_KEY", "k");
    vi.stubEnv("GEMINI_MODEL", "retired-model");
    const f = vi.fn(async (url: string) =>
      url.includes("retired-model")
        ? new Response(JSON.stringify({ error: "gone" }), { status: 404 })
        : new Response(JSON.stringify(candidate(JSON.stringify(good))), { status: 200 }),
    );
    vi.stubGlobal("fetch", f);
    const ideas = await generateIdeas(input);
    expect(ideas.food[0].name).toBe("Dal baati churma");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("cache key is stable across spacing/case and changes with month", () => {
    const a = cacheKey("m", input, 26.91, 75.78);
    expect(cacheKey("m", { ...input, place: "  jaipur " }, 26.91, 75.78)).toBe(a);
    expect(cacheKey("m", { ...input, month: "July" }, 26.91, 75.78)).not.toBe(a);
  });
});
