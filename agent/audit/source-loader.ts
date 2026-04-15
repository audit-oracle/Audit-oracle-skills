/**
 * Fetch verified contract source for an address. Tries:
 *   1. OKX OKLink Explorer API (X Layer-native)
 *   2. Sourcify (multi-chain backup)
 *   3. Bytecode-only degraded mode (sourceMissing: true)
 *
 * Returns a single flattened "source" string when found, plus a per-file map
 * for line-level location tracking. The arbiter / LLM consumes the flattened
 * form; the per-file map is used to validate finding line numbers.
 */
import { getConfig } from "../config.js";
import { getPublicClient } from "../lib/viem-clients.js";
import { getLogger } from "../lib/logger.js";

const log = getLogger("source-loader");

export interface ContractSource {
  ok: true;
  contract: string;
  chainId: number;
  source: string;
  files: Record<string, string>;
  lineCount: number;
  language: "Solidity" | "Vyper" | "Unknown";
  compilerVersion?: string;
  contractName?: string;
  origin: "okx-explorer" | "sourcify" | "bytecode";
  sourceMissing: boolean;
  bytecodeLength?: number;
}

interface OkxContractDetailItem {
  contractName?: string;
  compilerVersion?: string;
  sourceCode?: string;
  abi?: string;
}

interface OkxContractDetailResponse {
  code?: string;
  msg?: string;
  data?: OkxContractDetailItem[];
}

interface SourcifyMetadata {
  files?: Record<string, string>;
  language?: string;
  compiler?: { version?: string };
  settings?: { compilationTarget?: Record<string, string> };
}

const TIMEOUT_MS = 10_000;

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function chainShortName(chainId: number): string {
  if (chainId === 196) return "xlayer";
  if (chainId === 1) return "eth";
  if (chainId === 56) return "bsc";
  if (chainId === 137) return "polygon";
  return chainId.toString();
}

async function tryOklink(
  chainId: number,
  address: string,
): Promise<ContractSource | null> {
  const cfg = getConfig();
  const url = new URL(`${cfg.OKX_EXPLORER_API_URL}/contract/contract-detail`);
  url.searchParams.set("chainShortName", chainShortName(chainId));
  url.searchParams.set("contractAddress", address);
  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (cfg.OKX_EXPLORER_API_KEY) headers["Ok-Access-Key"] = cfg.OKX_EXPLORER_API_KEY;
    const resp = await fetchWithTimeout(url.toString(), { headers });
    if (!resp.ok) return null;
    const json = (await resp.json()) as OkxContractDetailResponse;
    if (json.code && json.code !== "0") return null;
    const item = json.data?.[0];
    if (!item?.sourceCode) return null;

    const source = item.sourceCode;
    const files: Record<string, string> = { "Contract.sol": source };
    return {
      ok: true,
      contract: address,
      chainId,
      source,
      files,
      lineCount: source.split("\n").length,
      language: "Solidity",
      compilerVersion: item.compilerVersion,
      contractName: item.contractName,
      origin: "okx-explorer",
      sourceMissing: false,
    };
  } catch (e) {
    log.debug({ err: (e as Error).message }, "OKLink source fetch failed");
    return null;
  }
}

async function trySourcify(
  chainId: number,
  address: string,
): Promise<ContractSource | null> {
  const cfg = getConfig();
  const url = `${cfg.SOURCIFY_URL}/files/any/${chainId}/${address}`;
  try {
    const resp = await fetchWithTimeout(url);
    if (!resp.ok) return null;
    const data = (await resp.json()) as { files?: Array<{ name: string; content: string; path?: string }> };
    if (!data.files?.length) return null;

    const files: Record<string, string> = {};
    let metadata: SourcifyMetadata | null = null;
    for (const f of data.files) {
      if (f.name === "metadata.json") {
        try {
          metadata = JSON.parse(f.content) as SourcifyMetadata;
        } catch {
          /* skip */
        }
        continue;
      }
      const key = f.path ?? f.name;
      files[key] = f.content;
    }
    if (Object.keys(files).length === 0) return null;

    const flattened = Object.entries(files)
      .map(([name, content]) => `// ─── file: ${name} ───\n${content}`)
      .join("\n\n");

    const contractName =
      metadata?.settings?.compilationTarget
        ? Object.values(metadata.settings.compilationTarget)[0]
        : undefined;

    return {
      ok: true,
      contract: address,
      chainId,
      source: flattened,
      files,
      lineCount: flattened.split("\n").length,
      language: (metadata?.language as ContractSource["language"]) ?? "Solidity",
      compilerVersion: metadata?.compiler?.version,
      contractName,
      origin: "sourcify",
      sourceMissing: false,
    };
  } catch (e) {
    log.debug({ err: (e as Error).message }, "Sourcify source fetch failed");
    return null;
  }
}

async function bytecodeFallback(
  chainId: number,
  address: string,
): Promise<ContractSource> {
  const pub = getPublicClient();
  let bytecode = "0x";
  try {
    const code = await pub.getBytecode({ address: address as `0x${string}` });
    if (code) bytecode = code;
  } catch (e) {
    log.warn({ err: (e as Error).message }, "bytecode fetch failed");
  }
  const stub = `// ─── source not verified ───
// Contract: ${address}
// Chain:    ${chainId}
// Bytecode length: ${bytecode.length} chars
// Audit will operate in DEGRADED MODE — only okx-security risk signals are available.
// LLM-based source review is skipped.
`;
  return {
    ok: true,
    contract: address,
    chainId,
    source: stub,
    files: {},
    lineCount: stub.split("\n").length,
    language: "Unknown",
    origin: "bytecode",
    sourceMissing: true,
    bytecodeLength: bytecode.length,
  };
}

export async function loadContract(
  chainId: number,
  address: string,
): Promise<ContractSource> {
  const okx = await tryOklink(chainId, address);
  if (okx) {
    log.info({ contract: address, origin: okx.origin, lines: okx.lineCount }, "loaded source");
    return okx;
  }
  const sf = await trySourcify(chainId, address);
  if (sf) {
    log.info({ contract: address, origin: sf.origin, lines: sf.lineCount }, "loaded source");
    return sf;
  }
  const fallback = await bytecodeFallback(chainId, address);
  log.warn(
    { contract: address, bytecodeLength: fallback.bytecodeLength },
    "no verified source — degraded mode",
  );
  return fallback;
}
