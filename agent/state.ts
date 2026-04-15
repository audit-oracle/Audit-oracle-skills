import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { getConfig } from "./config.js";

export interface NonceEntry {
  nonce: string;
  status: "pending" | "settled" | "failed";
  reservedAt: number;
  settledAt?: number;
  paymentTxHash?: string;
  reportId?: string;
}

export interface MonitorWatcher {
  id: string;
  chainId: number;
  contractAddress: string;
  lastImplementation?: string;
  lastChecked: number;
  createdBy: string;
}

export interface CachedReport {
  reportId: string;
  contract: string;
  chainId: number;
  verdict: string;
  score: number;
  cachedAt: number;
}

export interface AgentState {
  nonces: Record<string, NonceEntry>;
  watchers: MonitorWatcher[];
  reports: Record<string, CachedReport>;
}

const EMPTY: AgentState = { nonces: {}, watchers: [], reports: {} };

export function loadState(): AgentState {
  const path = getConfig().STATE_PATH;
  if (!existsSync(path)) return { ...EMPTY };
  try {
    const raw = readFileSync(path, "utf8");
    return { ...EMPTY, ...(JSON.parse(raw) as Partial<AgentState>) };
  } catch {
    return { ...EMPTY };
  }
}

export function saveState(s: AgentState): void {
  writeFileSync(getConfig().STATE_PATH, JSON.stringify(s, null, 2));
}

export function updateState(patch: Partial<AgentState>): AgentState {
  const next = { ...loadState(), ...patch };
  saveState(next);
  return next;
}
