"use client";

import { useState } from "react";

type Phase =
  | { kind: "idle" }
  | { kind: "requesting" }
  | {
      kind: "challenged";
      status: number;
      nonce?: string;
      decoded: {
        amount: string;
        asset: string;
        payTo: string;
        depth: string;
        network: string;
        description: string;
      };
    }
  | { kind: "error"; msg: string };

const STEPS = [
  "POST /audit  (no X-Payment header)",
  "← HTTP 402 Payment Required",
  "Decode base64 challenge",
  "okx-x402-payment → TEE-sign EIP-3009",
  "POST /audit  + X-Payment header",
  "← 200 OK  +  AuditReport JSON",
];

export function TryItLive() {
  const [addr, setAddr] = useState("0x0000000000000000000000000000000000000000");
  const [depth, setDepth] = useState<"quick" | "deep">("quick");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [raw, setRaw] = useState<string>("");

  async function run() {
    setPhase({ kind: "requesting" });
    setRaw("");
    try {
      const resp = await fetch("/agent-api/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chainId: 196,
          contractAddress: addr,
          options: { depth },
        }),
      });
      const text = await resp.text();
      setRaw(text);
      if (resp.status === 402) {
        try {
          const decoded = JSON.parse(
            typeof window !== "undefined"
              ? atob(text)
              : Buffer.from(text, "base64").toString("utf8"),
          );
          const a = decoded.accepts?.[0] ?? {};
          setPhase({
            kind: "challenged",
            status: 402,
            nonce: a.extra?.nonce,
            decoded: {
              amount: a.amount,
              asset: a.asset,
              payTo: a.payTo,
              depth: a.extra?.depth ?? depth,
              network: a.network,
              description: a.description,
            },
          });
        } catch (e) {
          setPhase({
            kind: "error",
            msg: `Could not decode 402 body: ${(e as Error).message}`,
          });
        }
      } else {
        setPhase({
          kind: "error",
          msg: `Unexpected status ${resp.status} — expected 402 on first POST`,
        });
      }
    } catch (e) {
      setPhase({
        kind: "error",
        msg:
          (e as Error).message +
          " · is the agent running? pnpm agent from the repo root.",
      });
    }
  }

  return (
    <section id="demo" className="border-b border-[var(--color-ink)]">
      <div className="container-wide py-20">
        <div className="section-heading">
          <h2 className="text-2xl">Try the 402 gate live</h2>
          <span className="n">§ 05 · In-browser demo</span>
        </div>

        <p className="prose-body text-[var(--color-muted)] mb-8 max-w-[640px]">
          This form hits your locally-running Audit-Oracle agent at
          <code className="chip ml-1">http://localhost:7878</code> (proxied
          via <code className="chip">/agent-api</code>). It triggers the first
          leg of the x402 handshake — the full retry with a real USDC signature
          is performed by <code className="chip">pnpm demo:audit</code> on the
          command line, because the browser has no TEE wallet.
        </p>

        <div className="grid lg:grid-cols-[1fr_1fr] gap-6">
          {/* Left: form + step log */}
          <div className="card">
            <span className="kicker">Request</span>
            <label className="block mb-3">
              <span className="label block mb-2">Contract address</span>
              <input
                value={addr}
                onChange={(e) => setAddr(e.target.value)}
                spellCheck={false}
                className="w-full font-mono text-[13px] border border-[var(--color-ink)] px-3 py-2 bg-white focus:outline-none focus:bg-[#fafafa]"
              />
            </label>

            <label className="block mb-5">
              <span className="label block mb-2">Depth</span>
              <div className="flex gap-2 font-mono text-[12px]">
                {(["quick", "deep"] as const).map((d) => (
                  <button
                    key={d}
                    onClick={() => setDepth(d)}
                    className={`px-3 py-1.5 border border-[var(--color-ink)] ${
                      depth === d
                        ? "bg-[var(--color-ink)] text-white"
                        : "bg-white"
                    }`}
                  >
                    {d} · {d === "quick" ? "0.1" : "0.5"} USDC
                  </button>
                ))}
              </div>
            </label>

            <button onClick={run} className="btn btn-primary">
              {phase.kind === "requesting" ? "…" : "Trigger 402 →"}
            </button>

            <hr className="faint mt-6 mb-4" />

            <span className="kicker">Protocol steps</span>
            <ol className="zebra list-none border border-[var(--color-faint)]">
              {STEPS.map((s, i) => {
                const reached =
                  (phase.kind === "requesting" && i <= 0) ||
                  (phase.kind === "challenged" && i <= 2) ||
                  phase.kind === "error";
                return (
                  <li
                    key={s}
                    style={{
                      color: reached
                        ? "var(--color-ink)"
                        : "var(--color-muted)",
                    }}
                  >
                    <span className="mr-2">{String(i + 1).padStart(2, "0")}.</span>
                    {s}
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Right: response */}
          <div className="card">
            <span className="kicker">Response</span>
            {phase.kind === "idle" && (
              <p className="text-[var(--color-muted)] text-[14px]">
                Click <em>Trigger 402</em> to fire a request. You should see an
                HTTP 402 with the decoded x402 challenge payload below.
              </p>
            )}
            {phase.kind === "requesting" && (
              <p className="font-mono text-[12px]">waiting for response…</p>
            )}
            {phase.kind === "error" && (
              <p className="font-mono text-[12px] text-[var(--color-ink)] border border-dashed border-[var(--color-ink)] p-3">
                {phase.msg}
              </p>
            )}
            {phase.kind === "challenged" && (
              <>
                <div className="flex items-baseline gap-3 mb-3">
                  <span className="font-mono text-[28px] font-semibold">
                    HTTP {phase.status}
                  </span>
                  <span className="label">Payment Required</span>
                </div>
                <table className="institutional mb-4">
                  <tbody>
                    <tr>
                      <td>amount</td>
                      <td>
                        {phase.decoded.amount} ={" "}
                        {(Number(phase.decoded.amount) / 1e6).toFixed(2)} USDC
                      </td>
                    </tr>
                    <tr>
                      <td>depth</td>
                      <td>{phase.decoded.depth}</td>
                    </tr>
                    <tr>
                      <td>asset</td>
                      <td>
                        {phase.decoded.asset.slice(0, 10)}…
                        {phase.decoded.asset.slice(-4)}
                      </td>
                    </tr>
                    <tr>
                      <td>payTo</td>
                      <td>
                        {phase.decoded.payTo.slice(0, 10)}…
                        {phase.decoded.payTo.slice(-4)}
                      </td>
                    </tr>
                    <tr>
                      <td>network</td>
                      <td>{phase.decoded.network}</td>
                    </tr>
                    <tr>
                      <td>nonce</td>
                      <td className="break-all">{phase.nonce ?? "—"}</td>
                    </tr>
                  </tbody>
                </table>
                <details>
                  <summary className="label cursor-pointer">
                    raw base64 body
                  </summary>
                  <pre className="ascii mt-2 break-all whitespace-pre-wrap">
                    {raw}
                  </pre>
                </details>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
