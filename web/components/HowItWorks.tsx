const STEPS = [
  {
    n: "01",
    t: "Request",
    d: "A calling AI agent POSTs /audit with a contract address. No credentials. No registration.",
  },
  {
    n: "02",
    t: "HTTP 402",
    d: "The service returns HTTP 402 Payment Required with a base64 x402 challenge (quick = 0.1 USDC, deep = 0.5 USDC).",
  },
  {
    n: "03",
    t: "TEE-signed settle",
    d: "The caller's TEE wallet signs a USDC EIP-3009 transferWithAuthorization via okx-x402-payment and replays the request.",
  },
  {
    n: "04",
    t: "Dual-engine review",
    d: "OKX Security runs dapp-scan + sig-scan. Claude and the OKX Onchain OS LLM each produce structured findings against a locked SWC rubric.",
  },
  {
    n: "05",
    t: "Arbiter consensus",
    d: "Findings are deduplicated by SWC ID and location. Severity is reconciled; disagreements are recorded — never hidden.",
  },
  {
    n: "06",
    t: "On-chain attestation",
    d: "Verdict + composite score are written to AuditLog.sol on X Layer. The report ID is a sha256 anchored to the payment tx.",
  },
];

export function HowItWorks() {
  return (
    <section id="how" className="border-b border-[var(--color-ink)]">
      <div className="container-wide py-20">
        <div className="section-heading">
          <h2 className="text-2xl">How it works</h2>
          <span className="n">§ 01 · Pipeline</span>
        </div>

        <ol className="grid sm:grid-cols-2 gap-[1px] bg-[var(--color-ink)] border border-[var(--color-ink)]">
          {STEPS.map((s) => (
            <li
              key={s.n}
              className="bg-white p-6 flex flex-col gap-2"
            >
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-[12px] tracking-[0.1em] text-[var(--color-muted)]">
                  {s.n}
                </span>
                <h3 className="text-base font-semibold">{s.t}</h3>
              </div>
              <p className="text-[14px] text-[var(--color-muted)] leading-[1.55]">
                {s.d}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
