const DIAGRAM = `┌──────────────────┐   POST /audit                                ┌──────────────┐
│ Calling Agent    │────────────────────────────────────────────► │ Audit-Oracle │
│  (any AI agent)  │ ◄────────────── HTTP 402 + x402 challenge ── │  HTTP server │
└──────────────────┘                                              │  (Hono :7878)│
   │                                                              └──────┬───────┘
   │ TEE-signs USDC via okx-x402-payment                                 │
   │ POST /audit  +  X-Payment header                                    │
   ▼                                                                     ▼
┌──────────────────────────────────────────────┐         ┌────────────────────────┐
│  x402 settle: USDC.transferWithAuthorization │ ──tx──► │  X Layer (chainId 196) │
└──────────────────┬───────────────────────────┘         └─────────┬──────────────┘
                   ▼                                               │
        ┌──────────────────────┐                                   │
        │ Audit pipeline:      │                                   │
        │  1. load source      │                                   │
        │  2. okx-security     │  ◄─ okx-cli wrapper ──┐           │
        │  3. Claude + OKX LLM │                       │           │
        │  4. arbiter merge    │                       │           │
        │  5. assemble report  │                       │           │
        │  6. log on-chain     │ ──── AuditLog.logAudit() ─────────┘
        └──────────┬───────────┘
                   ▼
            JSON / PDF report + reportId`;

export function Architecture() {
  return (
    <section id="architecture" className="border-b border-[var(--color-ink)]">
      <div className="container-wide py-20">
        <div className="section-heading">
          <h2 className="text-2xl">Architecture</h2>
          <span className="n">§ 02 · Topology</span>
        </div>

        <div className="border border-[var(--color-ink)] p-5 sm:p-7 bg-white mb-8">
          <pre className="ascii">{DIAGRAM}</pre>
        </div>

        <table className="institutional">
          <thead>
            <tr>
              <th>Layer</th>
              <th>Component</th>
              <th>Responsibility</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Transport</td>
              <td><code className="chip">Hono :7878</code></td>
              <td>Dual-state /audit route — 402 gate + pipeline runner</td>
            </tr>
            <tr>
              <td>Payment</td>
              <td><code className="chip">x402 V2</code></td>
              <td>EIP-3009 transferWithAuthorization, nonce-based replay protection</td>
            </tr>
            <tr>
              <td>Wallet</td>
              <td><code className="chip">okx-agentic-wallet</code></td>
              <td>TEE signing (--force) — private key never leaves the enclave</td>
            </tr>
            <tr>
              <td>Risk</td>
              <td><code className="chip">okx-security</code></td>
              <td>dapp-scan · sig-scan · tx-scan</td>
            </tr>
            <tr>
              <td>Review</td>
              <td><code className="chip">Claude + OKX LLM</code></td>
              <td>Dual-engine source audit against a locked SWC rubric</td>
            </tr>
            <tr>
              <td>Ledger</td>
              <td><code className="chip">AuditLog.sol</code></td>
              <td>Append-only attestation contract on X Layer (chainId 196)</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
