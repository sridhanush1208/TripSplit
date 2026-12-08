"use client";

import { CircleCheckBig, CircleX, FlaskConical, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { Badge, Button, Card, Skeleton } from "@/components/ui";
import { SCENARIOS, type ScenarioResult } from "@/domain/scenarios";

export default function LabPage() {
  const [results, setResults] = useState<Record<string, ScenarioResult & { ms: number }> | null>(null);
  const [runAt, setRunAt] = useState<string>("");

  const run = () => {
    const out: Record<string, ScenarioResult & { ms: number }> = {};
    for (const s of SCENARIOS) {
      const t = performance.now();
      try {
        out[s.id] = { ...s.run(), ms: performance.now() - t };
      } catch (e) {
        out[s.id] = { pass: false, lines: [String(e)], ms: performance.now() - t };
      }
    }
    setResults(out);
    setRunAt(new Date().toLocaleTimeString());
  };

  useEffect(() => {
    const t = setTimeout(run, 0);
    return () => clearTimeout(t);
  }, []);

  const passed = results ? Object.values(results).filter((r) => r.pass).length : 0;

  return (
    <>
      <AppHeader />
      <main id="main" tabIndex={-1} className="outline-none mx-auto w-full max-w-4xl flex-1 px-4 py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-sm font-bold text-accent-600">
              <FlaskConical className="h-4 w-4" /> Edge-Case Lab
            </p>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Every tricky case, proven live</h1>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              These checks run the exact same split, eligibility, balance, settlement and route code that the server uses, right here in your browser. The same suite runs as unit tests in the repository.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {results && (
              <Badge tone={passed === SCENARIOS.length ? "pos" : "neg"} className="text-sm">
                {passed}/{SCENARIOS.length} passing
              </Badge>
            )}
            <Button variant="outline" size="sm" onClick={run}>
              <RefreshCw className="h-4 w-4" /> Run again
            </Button>
          </div>
        </div>
        {runAt && <p className="mt-2 text-xs text-muted">Last run {runAt}</p>}

        <div className="mt-6 space-y-3">
          {!results
            ? SCENARIOS.map((s) => <Skeleton key={s.id} className="h-28" />)
            : SCENARIOS.map((s) => {
                const r = results[s.id];
                return (
                  <Card key={s.id} className="p-5">
                    <div className="flex items-start gap-3">
                      {r.pass ? <CircleCheckBig className="mt-0.5 h-6 w-6 shrink-0 text-pos" /> : <CircleX className="mt-0.5 h-6 w-6 shrink-0 text-red-600" />}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-extrabold">{s.title}</h2>
                          <span className="text-[11px] font-semibold text-muted">{r.ms.toFixed(1)} ms</span>
                        </div>
                        <p className="mt-0.5 text-sm text-muted">Expected: {s.expectation}</p>
                        <ul className="mt-2 space-y-0.5 rounded-xl bg-canvas px-3 py-2 font-mono text-[12.5px] text-ink">
                          {r.lines.map((l, i) => (
                            <li key={i}>{l}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </Card>
                );
              })}
        </div>
        <p className="mt-6 text-xs text-muted">
          Permissions, real-time sync and simultaneous-edit conflicts are enforced by the server and verified in the deployed app with two browser sessions; see the README for that test.
        </p>
      </main>
    </>
  );
}
