/**
 * In-memory event bus for the SSE stream. Pipeline emits step / finding /
 * verdict / payment / onchain-logged events; `/sse` subscribes.
 */

export type SseEvent =
  | { type: "step"; reportId?: string; step: string; status: "start" | "ok" | "error"; t: number; meta?: Record<string, unknown> }
  | { type: "finding"; reportId: string; severity: string; title: string; source: string; t: number }
  | { type: "verdict"; reportId: string; verdict: string; score: number; t: number }
  | { type: "payment"; nonce: string; payer: string; txHash: string; amount: string; t: number }
  | { type: "onchain-logged"; reportId: string; auditLogTxHash: string; t: number }
  | { type: "monitor"; watcherId: string; contractAddress: string; event: string; t: number }
  | { type: "heartbeat"; t: number };

type Subscriber = (event: SseEvent) => void;

const subs = new Set<Subscriber>();
const RING_SIZE = 200;
const ring: SseEvent[] = [];

export function emitEvent(ev: SseEvent): void {
  ring.push(ev);
  if (ring.length > RING_SIZE) ring.shift();
  for (const s of subs) {
    try {
      s(ev);
    } catch {
      /* drop */
    }
  }
}

export function subscribe(fn: Subscriber): () => void {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}

export function recentEvents(n = 50): SseEvent[] {
  return ring.slice(-n);
}
