/**
 * Audit-Oracle agent API (Hono on port 7878).
 *
 *   GET    /health              → liveness + skill counts + AuditLog address
 *   POST   /audit               → x402-gated audit (HTTP 402 if no payment header)
 *   POST   /verify              → debug-only: run x402 settlement standalone
 *   GET    /report/:id          → cached AuditReport JSON
 *   GET    /report/:id/pdf      → PDF rendering (Phase 2)
 *   GET    /sse                 → server-sent events
 *   POST   /monitor/watch       → register a contract for upgrade monitoring
 *
 * The /audit route is dual-state:
 *   - no `X-PAYMENT` header  → return HTTP 402 + base64(challenge)
 *   - with `X-PAYMENT`       → verifyAndSettle → runAudit → JSON report
 */
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import { getConfig } from "../config.js";
import { getLogger } from "../lib/logger.js";
import { getSkillCounts } from "../lib/okx-cli.js";
import { runAudit, type AuditReport } from "../audit/pipeline.js";
import {
  buildChallenge,
  parsePaymentHeader,
  feeForDepth,
  type AuditDepth,
} from "../x402/server-challenge.js";
import { verifyAndSettle } from "../x402/verify-payment.js";
import * as nonceStore from "../x402/nonce-store.js";
import { emitEvent, recentEvents, subscribe } from "./events.js";
import { renderReportPdf } from "../lib/pdf.js";
import {
  registerWatcher,
  cancelWatcher,
  listWatchers,
  getWatcher,
  initWatchers,
} from "../monitor/watcher.js";

const log = getLogger("api");

const auditRequestSchema = z.object({
  chainId: z.number().int().positive(),
  contractAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/, "must be a 0x address"),
  options: z
    .object({
      depth: z.enum(["quick", "deep"]).optional(),
      includePdf: z.boolean().optional(),
    })
    .optional(),
});

const reportCache = new Map<string, AuditReport>();

function depthFrom(input: z.infer<typeof auditRequestSchema>): AuditDepth {
  return input.options?.depth ?? "quick";
}

export function buildApp() {
  const app = new Hono();
  const cfg = getConfig();

  app.get("/health", (c) =>
    c.json({
      ok: true,
      uptime: process.uptime(),
      skillCounts: getSkillCounts(),
      contract: cfg.AUDIT_LOG_ADDRESS || null,
      receiver: cfg.AUDIT_FEE_RECEIVER || null,
      noncesTracked: nonceStore.size(),
      version: "0.1.0",
    }),
  );

  app.post("/audit", async (c) => {
    let parsed: z.infer<typeof auditRequestSchema>;
    try {
      const body = await c.req.json();
      parsed = auditRequestSchema.parse(body);
    } catch (e) {
      return c.json({ ok: false, error: `invalid request: ${(e as Error).message}` }, 400);
    }
    const depth = depthFrom(parsed);

    const paymentHeader = c.req.header("X-Payment") ?? c.req.header("x-payment");

    // ----- 402 case -----
    if (!paymentHeader) {
      const { body, nonce } = buildChallenge(depth);
      nonceStore.reserve(nonce, depth);
      c.status(402);
      c.header("Content-Type", "application/json");
      c.header("X-Payment-Nonce", nonce);
      return c.body(body);
    }

    // ----- Settlement + audit case -----
    const pay = parsePaymentHeader(paymentHeader);
    if (!pay) return c.json({ ok: false, error: "bad X-Payment header" }, 400);

    const expectedAmount = feeForDepth(depth);
    const expectedReceiver = (cfg.AUDIT_FEE_RECEIVER ||
      "0x0000000000000000000000000000000000000000") as `0x${string}`;

    // Idempotency: if this nonce already settled, return cached report
    if (nonceStore.isSettled(pay.authorization.nonce)) {
      const rec = nonceStore.get(pay.authorization.nonce);
      if (rec?.reportId && reportCache.has(rec.reportId)) {
        log.info({ nonce: rec.nonce }, "returning cached report for settled nonce");
        return c.json(reportCache.get(rec.reportId)!);
      }
    }

    // Claim nonce BEFORE settling on-chain (prevents mid-settle double-spend)
    const claimed = nonceStore.claim(
      pay.authorization.nonce,
      pay.authorization.from,
      pay.authorization.value,
    );
    if (!claimed) {
      return c.json({ ok: false, error: "nonce already used" }, 409);
    }

    let payment: Awaited<ReturnType<typeof verifyAndSettle>>;
    try {
      payment = await verifyAndSettle(pay, expectedAmount, expectedReceiver);
    } catch (e) {
      nonceStore.release(pay.authorization.nonce, `verifyAndSettle threw: ${(e as Error).message}`);
      return c.json({ ok: false, error: `payment verification threw: ${(e as Error).message}` }, 500);
    }
    if (!payment.ok) {
      nonceStore.release(pay.authorization.nonce, payment.error);
      return c.json({ ok: false, error: payment.error, detail: payment.detail }, 402);
    }

    emitEvent({
      type: "payment",
      nonce: pay.authorization.nonce,
      payer: payment.payer,
      txHash: payment.txHash,
      amount: payment.amount,
      t: Date.now(),
    });

    let report: AuditReport;
    try {
      report = await runAudit({
        chainId: parsed.chainId,
        contractAddress: parsed.contractAddress,
        depth,
        payment: { txHash: payment.txHash, payer: payment.payer, amount: payment.amount },
      });
    } catch (e) {
      log.error({ err: (e as Error).message }, "runAudit threw");
      return c.json({ ok: false, error: `audit pipeline threw: ${(e as Error).message}` }, 500);
    }

    nonceStore.settle(pay.authorization.nonce, payment.txHash, report.reportId);
    reportCache.set(report.reportId, report);

    c.header("X-Audit-Report-Id", report.reportId);
    return c.json(report);
  });

  app.post("/verify", async (c) => {
    const cfgLocal = getConfig();
    const paymentHeader = c.req.header("X-Payment") ?? c.req.header("x-payment");
    const pay = parsePaymentHeader(paymentHeader);
    if (!pay) return c.json({ ok: false, error: "bad X-Payment header" }, 400);
    const depth = (c.req.query("depth") as AuditDepth | undefined) ?? "quick";
    const result = await verifyAndSettle(
      pay,
      feeForDepth(depth),
      cfgLocal.AUDIT_FEE_RECEIVER as `0x${string}`,
    );
    return c.json(result);
  });

  app.get("/report/:id", (c) => {
    const r = reportCache.get(c.req.param("id"));
    if (!r) return c.json({ ok: false, error: "report not found" }, 404);
    return c.json(r);
  });

  app.get("/report/:id/pdf", async (c) => {
    const r = reportCache.get(c.req.param("id"));
    if (!r) return c.json({ ok: false, error: "report not found" }, 404);
    const buf = await renderReportPdf(r);
    c.header("Content-Type", "application/pdf");
    c.header("Content-Disposition", `inline; filename="audit-${r.reportId.slice(0, 12)}.pdf"`);
    return c.body(new Uint8Array(buf));
  });

  app.post("/monitor/watch", async (c) => {
    let body: { chainId?: number; contractAddress?: string; createdBy?: string };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ ok: false, error: "invalid json" }, 400);
    }
    if (!body.chainId || !body.contractAddress) {
      return c.json({ ok: false, error: "chainId + contractAddress required" }, 400);
    }
    try {
      const w = await registerWatcher({
        chainId: body.chainId,
        contractAddress: body.contractAddress,
        createdBy: body.createdBy,
      });
      return c.json({ ok: true, ...w });
    } catch (e) {
      return c.json({ ok: false, error: (e as Error).message }, 400);
    }
  });

  app.get("/monitor/watch", (c) => c.json({ ok: true, watchers: listWatchers() }));

  app.get("/monitor/watch/:id", (c) => {
    const w = getWatcher(c.req.param("id"));
    if (!w) return c.json({ ok: false, error: "watcher not found" }, 404);
    return c.json({ ok: true, watcher: w });
  });

  app.delete("/monitor/watch/:id", (c) => {
    const ok = cancelWatcher(c.req.param("id"));
    return c.json({ ok });
  });

  app.get("/sse", (c) =>
    streamSSE(c, async (stream) => {
      for (const ev of recentEvents(20)) {
        await stream.writeSSE({ event: ev.type, data: JSON.stringify(ev) });
      }
      const unsub = subscribe((ev) => {
        stream.writeSSE({ event: ev.type, data: JSON.stringify(ev) }).catch(() => {});
      });
      const heartbeat = setInterval(() => {
        stream
          .writeSSE({
            event: "heartbeat",
            data: JSON.stringify({ type: "heartbeat", t: Date.now() }),
          })
          .catch(() => {});
      }, 15_000);
      await new Promise<void>((resolve) => {
        stream.onAbort(() => {
          clearInterval(heartbeat);
          unsub();
          resolve();
        });
      });
    }),
  );

  return app;
}

export function start() {
  const cfg = getConfig();
  const app = buildApp();
  serve({ fetch: app.fetch, port: cfg.AGENT_API_PORT }, (info) => {
    log.info({ port: info.port }, "Audit-Oracle API listening");
  });
  // Restore any persisted watchers and start the poll loop.
  initWatchers().catch((e) => log.warn({ err: (e as Error).message }, "initWatchers failed"));
}
