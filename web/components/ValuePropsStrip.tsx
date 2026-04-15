const PROPS = [
  {
    k: "A",
    t: "Agent-to-agent",
    d: "The caller is another AI agent. No human clicks a button to pay — the x402 handshake is entirely machine-native.",
  },
  {
    k: "B",
    t: "Dual-engine",
    d: "Two independent LLMs review the source against a locked SWC rubric. Disagreements are preserved, never hidden.",
  },
  {
    k: "C",
    t: "TEE-signed",
    d: "Every signature is produced inside OKX Agentic Wallet's trusted execution environment. No key material on disk.",
  },
  {
    k: "D",
    t: "On-chain attested",
    d: "Verdicts are written to AuditLog.sol on X Layer. A sha256 report-id binds the on-chain record to the off-chain JSON.",
  },
];

export function ValuePropsStrip() {
  return (
    <section className="border-b border-[var(--color-ink)] bg-[var(--color-ink)] text-white">
      <div className="container-wide py-14">
        <div className="grid sm:grid-cols-4 gap-8">
          {PROPS.map((p) => (
            <div key={p.k}>
              <div className="font-mono text-[11px] tracking-[0.18em] uppercase opacity-60 mb-3">
                § {p.k}
              </div>
              <h3 className="text-[17px] font-semibold mb-2">{p.t}</h3>
              <p className="text-[13.5px] leading-[1.55] text-[#d1d5db]">
                {p.d}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
