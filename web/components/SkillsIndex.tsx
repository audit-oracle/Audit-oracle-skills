const SKILLS = [
  {
    kicker: "Skill · 01",
    name: "audit-oracle-action",
    blurb:
      "The paid path. POST → HTTP 402 → TEE-sign USDC via okx-x402-payment → receive a structured AuditReport.",
    triggers: [
      "\"audit contract 0x…\"",
      "\"scan smart contract\"",
      "\"security audit on chain X\"",
    ],
  },
  {
    kicker: "Skill · 02",
    name: "audit-oracle-analyze",
    blurb:
      "Read-only explanation layer. Turns a reportId into plain-language findings, SWC links, minimal remediation diffs.",
    triggers: [
      "\"explain finding F-3\"",
      "\"interpret report 0x…\"",
      "\"compare two reports\"",
    ],
  },
  {
    kicker: "Skill · 03",
    name: "audit-oracle-fund",
    blurb:
      "Top up the TEE wallet with USDC on X Layer via OKX DEX Aggregator. Projects remaining audit capacity.",
    triggers: [
      "\"top up audit wallet\"",
      "\"bridge USDC to X Layer\"",
      "\"fund audit fees\"",
    ],
  },
  {
    kicker: "Skill · 04",
    name: "audit-oracle-monitor",
    blurb:
      "Watches EIP-1967 implementation + bytecode hash. Auto-fires a deep re-audit when a proxy rotates.",
    triggers: [
      "\"watch for upgrades\"",
      "\"re-audit on impl change\"",
      "\"alert on bytecode change\"",
    ],
  },
];

export function SkillsIndex() {
  return (
    <section id="skills" className="border-b border-[var(--color-ink)]">
      <div className="container-wide py-20">
        <div className="section-heading">
          <h2 className="text-2xl">Skills</h2>
          <span className="n">§ 03 · Natural-language surface</span>
        </div>

        <p className="prose-body mb-8 max-w-[640px] text-[var(--color-muted)]">
          Four <code className="chip">SKILL.md</code> bundles sit on top of the
          HTTP/MCP surface. Any AI client — Claude Desktop, Cursor, a custom
          agent — routes user intent to the right skill via its trigger
          phrases.
        </p>

        <div className="grid sm:grid-cols-2 gap-[1px] bg-[var(--color-ink)] border border-[var(--color-ink)]">
          {SKILLS.map((s) => (
            <article key={s.name} className="bg-white p-6">
              <span className="kicker">{s.kicker}</span>
              <h3 className="font-mono text-[15px] mb-2">{s.name}</h3>
              <p>{s.blurb}</p>
              <div className="mt-4 space-y-1">
                {s.triggers.map((t) => (
                  <div
                    key={t}
                    className="font-mono text-[12px] text-[var(--color-ink)]"
                  >
                    › {t}
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
