"use client";

import { useEffect, useState } from "react";
import {
  publicClient,
  AUDIT_LOG_ABI,
  explorerAddressUrl,
} from "@/lib/chain";

type AuditLogRecord = {
  timestamp: number;
  reportId: `0x${string}`;
  contractAudited: `0x${string}`;
  verdict: number;
  score: number;
  payer: `0x${string}`;
  ipfsCid: string;
};

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; msg: string }
  | { kind: "ok"; count: bigint; recent: AuditLogRecord[] };

const VERDICT_LABEL = ["PASS", "WARN", "BLOCK"] as const;

export function LiveCounter() {
  const addr = (process.env.NEXT_PUBLIC_AUDIT_LOG_ADDRESS ??
    "") as `0x${string}` | "";
  const [state, setState] = useState<State>({ kind: "idle" });

  useEffect(() => {
    if (!addr || !addr.startsWith("0x") || addr.length !== 42) {
      setState({
        kind: "error",
        msg: "AUDIT_LOG_ADDRESS not set — on-chain counter will appear here after deployment.",
      });
      return;
    }
    let cancelled = false;
    const tick = async () => {
      if (cancelled) return;
      setState((s) => (s.kind === "idle" ? { kind: "loading" } : s));
      try {
        const count = (await publicClient.readContract({
          address: addr,
          abi: AUDIT_LOG_ABI,
          functionName: "count",
        })) as bigint;
        const recent = (count > 0n
          ? ((await publicClient.readContract({
              address: addr,
              abi: AUDIT_LOG_ABI,
              functionName: "getRecent",
              args: [count > 5n ? 5n : count],
            })) as readonly AuditLogRecord[])
          : []) as AuditLogRecord[];
        if (!cancelled) setState({ kind: "ok", count, recent: [...recent].reverse() });
      } catch (e) {
        if (!cancelled)
          setState({ kind: "error", msg: (e as Error).message.slice(0, 160) });
      }
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [addr]);

  return (
    <section id="numbers" className="border-b border-[var(--color-ink)]">
      <div className="container-wide py-20">
        <div className="section-heading">
          <h2 className="text-2xl">Numbers</h2>
          <span className="n">§ 04 · On-chain truth</span>
        </div>

        <div className="grid sm:grid-cols-3 gap-[1px] bg-[var(--color-ink)] border border-[var(--color-ink)] mb-10">
          <Metric
            label="AuditLog · count()"
            value={
              state.kind === "ok"
                ? state.count.toString()
                : state.kind === "loading"
                  ? "…"
                  : "—"
            }
          />
          <Metric
            label="Chain"
            value="X Layer · 196"
            hint={
              addr ? (
                <a
                  href={explorerAddressUrl(addr)}
                  target="_blank"
                  rel="noreferrer"
                  className="doc-link"
                >
                  {addr.slice(0, 6)}…{addr.slice(-4)} ↗
                </a>
              ) : (
                "contract unset"
              )
            }
          />
          <Metric label="Fee · quick / deep" value="0.1 / 0.5 USDC" />
        </div>

        <div className="mb-3 flex items-baseline justify-between">
          <h3 className="text-base font-semibold">Recent attestations</h3>
          <span className="label">last 5 · auto-refresh 30s</span>
        </div>

        {state.kind === "error" && (
          <p className="font-mono text-[12px] text-[var(--color-muted)] border border-dashed border-[var(--color-faint)] p-4">
            {state.msg}
          </p>
        )}

        {state.kind === "ok" && state.recent.length === 0 && (
          <p className="font-mono text-[12px] text-[var(--color-muted)] border border-dashed border-[var(--color-faint)] p-4">
            No audits yet. Run <code className="chip">pnpm demo:audit</code> to
            populate.
          </p>
        )}

        {state.kind === "ok" && state.recent.length > 0 && (
          <table className="institutional">
            <thead>
              <tr>
                <th>Time</th>
                <th>Contract</th>
                <th>Verdict</th>
                <th>Score</th>
                <th>Payer</th>
                <th>Report ID</th>
              </tr>
            </thead>
            <tbody>
              {state.recent.map((r) => (
                <tr key={r.reportId}>
                  <td>
                    {new Date(Number(r.timestamp) * 1000)
                      .toISOString()
                      .slice(0, 19)
                      .replace("T", " ")}
                  </td>
                  <td>
                    <a
                      href={explorerAddressUrl(r.contractAudited)}
                      target="_blank"
                      rel="noreferrer"
                      className="doc-link"
                    >
                      {r.contractAudited.slice(0, 6)}…
                      {r.contractAudited.slice(-4)}
                    </a>
                  </td>
                  <td>
                    <strong>{VERDICT_LABEL[r.verdict] ?? r.verdict}</strong>
                  </td>
                  <td>{r.score}/100</td>
                  <td>
                    <a
                      href={explorerAddressUrl(r.payer)}
                      target="_blank"
                      rel="noreferrer"
                      className="doc-link"
                    >
                      {r.payer.slice(0, 6)}…{r.payer.slice(-4)}
                    </a>
                  </td>
                  <td
                    title={r.reportId}
                    className="font-mono text-[12px] text-[var(--color-muted)]"
                  >
                    {r.reportId.slice(0, 10)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: React.ReactNode;
}) {
  return (
    <div className="bg-white p-6">
      <div className="label mb-2">{label}</div>
      <div className="font-mono text-[28px] tracking-tight">{value}</div>
      {hint && (
        <div className="font-mono text-[11px] text-[var(--color-muted)] mt-1">
          {hint}
        </div>
      )}
    </div>
  );
}
