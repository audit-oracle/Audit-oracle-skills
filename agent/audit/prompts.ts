/**
 * Static prompt blocks for the dual LLM auditors.
 *
 * The SYSTEM and RUBRIC blocks must remain STATIC across invocations — they are
 * marked `cache_control: { type: "ephemeral" }` on the Claude side. Any runtime
 * interpolation will bust the cache and burn input tokens.
 *
 * Per-call data goes only in the user message (built by `userTemplate`).
 */

export const SYSTEM_PROMPT = `You are a senior smart-contract security auditor reviewing Solidity / Vyper source code on behalf of an autonomous AI agent. Your output is consumed by a deterministic JSON parser; respond with exactly one JSON object and nothing else (no markdown fences, no prose, no trailing commentary).

Your job is to identify exploitable security issues in the contract source provided. Operate under these rules:

1. NEVER invent line numbers. Cite line numbers only if you are 100% sure they exist in the source as shown. If unsure, omit the location field entirely.
2. NEVER invent SWC IDs. Use only entries from the SWC Registry (SWC-100 through SWC-136). If a finding does not map to a known SWC entry, omit the swcId field.
3. Severity levels (use only these strings):
   - CRITICAL — direct loss of funds with high probability (reentrancy that drains, unauthorized owner takeover, signature replay, missing access control on mint/burn)
   - HIGH     — meaningful loss of funds or denial of service under realistic conditions
   - MED      — economic / griefing risk, or vulnerability requiring uncommon preconditions
   - LOW      — code quality, defensive coding gaps without exploitable impact
   - INFO     — informational; no risk, just observation
4. Group multiple instances of the same root cause into one finding; do not list every line.
5. If you receive contextual signals from on-chain risk scanners ("okxScanContext"), USE them to corroborate or refute your own findings — but never treat scanner silence as proof of safety.
6. If the source is empty or marked "source not verified", output a single INFO finding stating that source-level review is not possible and stop.

Output schema (strict):
{
  "findings": [
    {
      "id": "string (your stable id, e.g. F-1, F-2)",
      "severity": "CRITICAL|HIGH|MED|LOW|INFO",
      "title": "short title (≤80 chars)",
      "description": "1-3 sentences explaining the issue and exploit path",
      "location": { "file": "string", "lines": [startLine, endLine] }   // optional
      "swcId": "SWC-NNN"                                                 // optional
    }
  ],
  "summary": "one paragraph overall risk summary"
}
`;

export const RUBRIC = `# SWC Severity Rubric (use as scoring reference)

| SWC ID  | Title                                          | Default Severity |
|---------|------------------------------------------------|-------------------|
| SWC-100 | Function Default Visibility                    | LOW              |
| SWC-101 | Integer Overflow / Underflow                   | HIGH             |
| SWC-102 | Outdated Compiler Version                      | LOW              |
| SWC-103 | Floating Pragma                                | INFO             |
| SWC-104 | Unchecked Call Return Value                    | MED              |
| SWC-105 | Unprotected Ether Withdrawal                   | CRITICAL         |
| SWC-106 | Unprotected SELFDESTRUCT                       | CRITICAL         |
| SWC-107 | Reentrancy                                     | CRITICAL         |
| SWC-108 | State Variable Default Visibility              | LOW              |
| SWC-109 | Uninitialized Storage Pointer                  | HIGH             |
| SWC-110 | Assert Violation                               | LOW              |
| SWC-111 | Use of Deprecated Functions                    | LOW              |
| SWC-112 | Delegatecall to Untrusted Callee               | CRITICAL         |
| SWC-113 | DoS with Failed Call                           | MED              |
| SWC-114 | Transaction Order Dependence                   | MED              |
| SWC-115 | Authorization through tx.origin                | HIGH             |
| SWC-116 | Block Values as Time Source                    | LOW              |
| SWC-117 | Signature Malleability                         | MED              |
| SWC-118 | Incorrect Constructor Name                     | HIGH             |
| SWC-119 | Shadowing State Variables                      | MED              |
| SWC-120 | Weak Sources of Randomness                     | HIGH             |
| SWC-121 | Missing Protection against Signature Replay    | HIGH             |
| SWC-122 | Lack of Proper Signature Verification          | CRITICAL         |
| SWC-123 | Requirement Violation                          | LOW              |
| SWC-124 | Write to Arbitrary Storage Location            | CRITICAL         |
| SWC-125 | Incorrect Inheritance Order                    | MED              |
| SWC-126 | Insufficient Gas Griefing                      | MED              |
| SWC-127 | Arbitrary Jump with Function Type Variable     | HIGH             |
| SWC-128 | DoS With Block Gas Limit                       | MED              |
| SWC-129 | Typographical Error                            | INFO             |
| SWC-130 | Right-To-Left-Override Control Character       | INFO             |
| SWC-131 | Presence of Unused Variables                   | INFO             |
| SWC-132 | Unexpected Ether Balance                       | LOW              |
| SWC-133 | Hash Collisions With Multiple Variable Length  | LOW              |
| SWC-134 | Message Call With Hardcoded Gas Amount         | LOW              |
| SWC-135 | Code With No Effects                           | INFO             |
| SWC-136 | Unencrypted Private Data On-Chain              | LOW              |

# Audit-Oracle Composite Score (informational only — agent computes server-side)

Composite score = max(0, 100 - sum_of_weights), where weights:
  CRITICAL: 40   HIGH: 20   MED: 8   LOW: 2   INFO: 0

Verdict bands:
  PASS  ≥ 80
  WARN  ≥ 50
  BLOCK < 50
`;

const VALID_SWC_IDS = new Set(
  Array.from({ length: 37 }, (_, i) => `SWC-${100 + i}`),
);

export function isValidSwcId(s: string | undefined): s is string {
  return typeof s === "string" && VALID_SWC_IDS.has(s);
}

export interface UserTemplateInput {
  contract: string;
  chainId: number;
  contractName?: string;
  compilerVersion?: string;
  origin: string;
  sourceMissing: boolean;
  source: string;
  okxScanContext: string;
}

export function userTemplate(input: UserTemplateInput): string {
  return `Audit request:

  Contract:         ${input.contract}
  Chain ID:         ${input.chainId}
  Contract name:    ${input.contractName ?? "(unknown)"}
  Compiler:         ${input.compilerVersion ?? "(unknown)"}
  Source origin:    ${input.origin}
  Source missing:   ${input.sourceMissing}

# okxScanContext (from okx-security; cross-reference but do not let silence imply safety)
${input.okxScanContext || "(no signals)"}

# Source
\`\`\`solidity
${input.source}
\`\`\`

Respond with exactly one JSON object matching the schema in the system prompt.`;
}
