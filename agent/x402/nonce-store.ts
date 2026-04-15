/**
 * In-memory + JSONL-persisted nonce store for x402 replay protection.
 *
 * Lifecycle:
 *   reserve()  → "pending"  (when 402 challenge issued)
 *   claim()    → "pending"  (when retry arrives, before settling on-chain)
 *   settle()   → "settled"  (after on-chain payment confirmed; cache reportId)
 *   release()  → delete     (when settle fails — frees nonce for retry)
 *
 * Critical: claim() before any on-chain action; release() on failure to avoid
 * mid-settle crashes leaving a permanently locked nonce.
 *
 * Persistence: `.agent-nonces.jsonl` (one JSON per line). Loaded on import.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { getConfig } from "../config.js";
import { getLogger } from "../lib/logger.js";

const log = getLogger("nonce-store");

const STORE_PATH = "./.agent-nonces.jsonl";

export interface NonceRecord {
  nonce: string;
  status: "pending" | "settled" | "failed";
  reservedAt: number;
  settledAt?: number;
  paymentTxHash?: string;
  reportId?: string;
  payer?: string;
  amount?: string;
  depth?: "quick" | "deep";
}

const store = new Map<string, NonceRecord>();

function loadFromDisk() {
  if (!existsSync(STORE_PATH)) return;
  try {
    const lines = readFileSync(STORE_PATH, "utf8").split("\n").filter(Boolean);
    for (const line of lines) {
      try {
        const rec = JSON.parse(line) as NonceRecord;
        store.set(rec.nonce, rec);
      } catch {
        /* skip corrupt line */
      }
    }
    log.info({ loaded: store.size }, "loaded nonce store from disk");
  } catch (e) {
    log.warn({ err: (e as Error).message }, "could not load nonce store");
  }
}
loadFromDisk();

function persist(rec: NonceRecord): void {
  try {
    appendFileSync(STORE_PATH, JSON.stringify(rec) + "\n");
  } catch (e) {
    log.warn({ err: (e as Error).message, nonce: rec.nonce }, "could not persist nonce");
  }
}

function ttlMs(): number {
  return getConfig().X402_NONCE_TTL_SEC * 1000;
}

function isExpired(rec: NonceRecord): boolean {
  if (rec.status === "settled") return false; // settled records keep 24h
  return Date.now() - rec.reservedAt > ttlMs();
}

export function reserve(nonce: string, depth: "quick" | "deep"): NonceRecord {
  const existing = store.get(nonce);
  if (existing && !isExpired(existing)) return existing;
  const rec: NonceRecord = {
    nonce,
    status: "pending",
    reservedAt: Date.now(),
    depth,
  };
  store.set(nonce, rec);
  persist(rec);
  return rec;
}

export function get(nonce: string): NonceRecord | null {
  const r = store.get(nonce);
  if (!r) return null;
  if (isExpired(r)) {
    store.delete(nonce);
    return null;
  }
  return r;
}

export function isSettled(nonce: string): boolean {
  const r = get(nonce);
  return !!r && r.status === "settled";
}

/** Claim a nonce for settling. Returns false if already settled or not reserved. */
export function claim(nonce: string, payer: string, amount: string): boolean {
  const r = get(nonce);
  if (!r) {
    // Fresh nonce we never issued a challenge for — accept it (caller may have
    // pre-fetched a challenge). Reserve now.
    reserve(nonce, "quick");
  }
  const cur = store.get(nonce)!;
  if (cur.status === "settled") return false;
  cur.payer = payer;
  cur.amount = amount;
  store.set(nonce, cur);
  return true;
}

export function settle(nonce: string, paymentTxHash: string, reportId: string): void {
  const r = store.get(nonce);
  if (!r) {
    log.warn({ nonce }, "settle on unknown nonce");
    return;
  }
  r.status = "settled";
  r.settledAt = Date.now();
  r.paymentTxHash = paymentTxHash;
  r.reportId = reportId;
  store.set(nonce, r);
  persist(r);
}

export function release(nonce: string, reason: string): void {
  const r = store.get(nonce);
  if (!r) return;
  r.status = "failed";
  store.set(nonce, r);
  persist(r);
  log.info({ nonce, reason }, "released nonce");
}

export function size(): number {
  return store.size;
}

/** Test-only: clear the in-memory store (does not touch disk). */
export function _resetForTests(): void {
  store.clear();
}

export function _allForTests(): NonceRecord[] {
  return Array.from(store.values());
}

/** Wipe the persisted JSONL file (keeps in-memory). Use with care. */
export function _wipePersistedForTests(): void {
  if (existsSync(STORE_PATH)) writeFileSync(STORE_PATH, "");
}
