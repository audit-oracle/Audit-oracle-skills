/**
 * Contract upgrade watcher.
 *
 * Tracks registered contracts; polls every POLL_INTERVAL_SEC for changes in:
 *   - the EIP-1967 implementation storage slot (proxies)
 *   - the raw runtime bytecode hash (non-proxy contracts)
 *
 * On change, fires a fresh `runAudit({ depth: "deep" })` and records the new
 * report against the watcher. Emits SSE `monitor` events at each phase.
 *
 * Watcher state persists across restart in the agent state file.
 */
import { randomUUID } from "node:crypto";
import { keccak256, toHex, type Address } from "viem";
import { getConfig } from "../config.js";
import { getPublicClient } from "../lib/viem-clients.js";
import { getLogger } from "../lib/logger.js";
import { emitEvent } from "../api/events.js";
import { runAudit } from "../audit/pipeline.js";
import { loadState, updateState } from "../state.js";

const log = getLogger("watcher");

// EIP-1967 implementation slot: bytes32(uint256(keccak256("eip1967.proxy.implementation")) - 1)
const EIP1967_IMPL_SLOT =
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc" as const;

const POLL_INTERVAL_SEC = Number(process.env.MONITOR_POLL_INTERVAL_SEC ?? "60");
const MAX_BACKOFF_SEC = 3600;

interface WatcherInternal {
  id: string;
  chainId: number;
  contractAddress: string;
  lastImplementation: string;
  lastBytecodeHash: string;
  lastChecked: number;
  consecutiveErrors: number;
  history: Array<{ at: number; reportId: string; verdict: string }>;
  createdBy: string;
}

const watchers = new Map<string, WatcherInternal>();
let pollTimer: NodeJS.Timeout | null = null;
let started = false;

async function readSlot(address: Address, slot: `0x${string}`): Promise<string> {
  const pub = getPublicClient();
  try {
    const v = await pub.getStorageAt({ address, slot });
    return v ?? "0x";
  } catch {
    return "0x";
  }
}

async function readBytecodeHash(address: Address): Promise<string> {
  const pub = getPublicClient();
  try {
    const code = await pub.getBytecode({ address });
    return keccak256(code ?? "0x");
  } catch {
    return "0x";
  }
}

export async function registerWatcher(input: {
  chainId: number;
  contractAddress: string;
  createdBy?: string;
}): Promise<{ id: string; baseline: { implementation: string; bytecodeHash: string } }> {
  const cfg = getConfig();
  if (input.chainId !== cfg.XLAYER_CHAIN_ID) {
    throw new Error(`only chain ${cfg.XLAYER_CHAIN_ID} supported (got ${input.chainId})`);
  }
  const addr = input.contractAddress as Address;
  const impl = await readSlot(addr, EIP1967_IMPL_SLOT);
  const bytecodeHash = await readBytecodeHash(addr);
  const w: WatcherInternal = {
    id: `w_${randomUUID().replace(/-/g, "").slice(0, 12)}`,
    chainId: input.chainId,
    contractAddress: addr,
    lastImplementation: impl,
    lastBytecodeHash: bytecodeHash,
    lastChecked: Date.now(),
    consecutiveErrors: 0,
    history: [],
    createdBy: input.createdBy ?? "anon",
  };
  watchers.set(w.id, w);
  persist();
  log.info({ id: w.id, contract: addr, baseline: { impl, bytecodeHash } }, "watcher registered");
  emitEvent({ type: "monitor", watcherId: w.id, contractAddress: addr, event: "registered", t: Date.now() });
  ensureLoop();
  return { id: w.id, baseline: { implementation: impl, bytecodeHash } };
}

export function cancelWatcher(id: string): boolean {
  const ok = watchers.delete(id);
  if (ok) {
    persist();
    log.info({ id }, "watcher cancelled");
  }
  return ok;
}

export function listWatchers() {
  return Array.from(watchers.values()).map((w) => ({
    id: w.id,
    chainId: w.chainId,
    contractAddress: w.contractAddress,
    lastImplementation: w.lastImplementation,
    lastBytecodeHash: w.lastBytecodeHash,
    lastChecked: w.lastChecked,
    history: w.history,
    createdBy: w.createdBy,
  }));
}

export function getWatcher(id: string) {
  const w = watchers.get(id);
  if (!w) return null;
  return {
    id: w.id,
    chainId: w.chainId,
    contractAddress: w.contractAddress,
    lastImplementation: w.lastImplementation,
    lastBytecodeHash: w.lastBytecodeHash,
    lastChecked: w.lastChecked,
    history: w.history,
    createdBy: w.createdBy,
  };
}

function persist() {
  updateState({
    watchers: Array.from(watchers.values()).map((w) => ({
      id: w.id,
      chainId: w.chainId,
      contractAddress: w.contractAddress,
      lastImplementation: w.lastImplementation,
      lastChecked: w.lastChecked,
      createdBy: w.createdBy,
    })),
  });
}

function ensureLoop() {
  if (pollTimer) return;
  const tick = async () => {
    await pollAll();
    pollTimer = setTimeout(tick, POLL_INTERVAL_SEC * 1000);
  };
  pollTimer = setTimeout(tick, POLL_INTERVAL_SEC * 1000);
}

async function pollAll(): Promise<void> {
  for (const w of watchers.values()) {
    try {
      await pollOne(w);
      w.consecutiveErrors = 0;
    } catch (e) {
      w.consecutiveErrors++;
      const backoff = Math.min(MAX_BACKOFF_SEC, POLL_INTERVAL_SEC * 2 ** w.consecutiveErrors);
      log.warn(
        { id: w.id, err: (e as Error).message, consecutive: w.consecutiveErrors, backoffSec: backoff },
        "watcher poll failed",
      );
    }
  }
}

async function pollOne(w: WatcherInternal): Promise<void> {
  const addr = w.contractAddress as Address;
  const [impl, bytecodeHash] = await Promise.all([readSlot(addr, EIP1967_IMPL_SLOT), readBytecodeHash(addr)]);
  w.lastChecked = Date.now();
  const implChanged = impl !== w.lastImplementation;
  const bytecodeChanged = bytecodeHash !== w.lastBytecodeHash;
  if (!implChanged && !bytecodeChanged) return;

  const eventLabel = implChanged ? "impl-rotation" : "bytecode-change";
  log.info(
    { id: w.id, contract: addr, eventLabel, prev: { impl: w.lastImplementation, bc: w.lastBytecodeHash }, next: { impl, bc: bytecodeHash } },
    "upgrade detected",
  );
  emitEvent({ type: "monitor", watcherId: w.id, contractAddress: addr, event: eventLabel, t: Date.now() });

  // Fire a fresh deep audit (server-funded; no payment object → on-chain log skipped)
  try {
    const report = await runAudit({
      chainId: w.chainId,
      contractAddress: addr,
      depth: "deep",
    });
    w.history.unshift({ at: Date.now(), reportId: report.reportId, verdict: report.verdict });
    if (w.history.length > 20) w.history.length = 20;
    emitEvent({
      type: "monitor",
      watcherId: w.id,
      contractAddress: addr,
      event: `re-audit-${report.verdict}`,
      t: Date.now(),
    });
  } catch (e) {
    log.warn({ err: (e as Error).message, id: w.id }, "watcher re-audit failed");
  }

  w.lastImplementation = impl;
  w.lastBytecodeHash = bytecodeHash;
  persist();
}

/** Initialize from persisted state (call once at startup). Idempotent. */
export async function initWatchers(): Promise<void> {
  if (started) return;
  started = true;
  const persisted = loadState().watchers ?? [];
  for (const p of persisted) {
    const addr = p.contractAddress as Address;
    const impl = await readSlot(addr, EIP1967_IMPL_SLOT);
    const bytecodeHash = await readBytecodeHash(addr);
    watchers.set(p.id, {
      id: p.id,
      chainId: p.chainId,
      contractAddress: p.contractAddress,
      lastImplementation: p.lastImplementation ?? impl,
      lastBytecodeHash: bytecodeHash,
      lastChecked: Date.now(),
      consecutiveErrors: 0,
      history: [],
      createdBy: p.createdBy ?? "restored",
    });
  }
  if (watchers.size > 0) {
    log.info({ restored: watchers.size }, "watchers restored from state");
    ensureLoop();
  }
}

// Helper for tests
export function _resetForTests() {
  watchers.clear();
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
  started = false;
}

// Re-suppress unused import warning by reading toHex inline to avoid TS6133
void toHex;
