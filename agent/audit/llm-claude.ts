/**
 * Claude-based source code auditor.
 *
 * Uses @anthropic-ai/sdk with prompt caching: SYSTEM and RUBRIC are sent as
 * separate system blocks marked `cache_control: { type: "ephemeral" }`. Every
 * call after the first should report `cacheRead > 0`.
 *
 * Returns a normalized array of AuditFindings + cache stats. Bad LLM output
 * (non-JSON, schema mismatch) yields a single INFO finding describing the
 * parser failure, not a thrown error — the arbiter can still combine with
 * the OKX engine.
 */
import Anthropic from "@anthropic-ai/sdk";
import { getConfig } from "../config.js";
import { getLogger } from "../lib/logger.js";
import {
  SYSTEM_PROMPT,
  RUBRIC,
  userTemplate,
  isValidSwcId,
  type UserTemplateInput,
} from "./prompts.js";
import type { AuditFinding } from "./pipeline.js";

const log = getLogger("llm-claude");

export interface LlmClaudeResult {
  findings: AuditFinding[];
  summary: string;
  stats: {
    model: string;
    inputTokens: number;
    outputTokens: number;
    cacheRead: number;
    cacheCreate: number;
  };
}

interface RawFinding {
  id?: string;
  severity?: string;
  title?: string;
  description?: string;
  location?: { file?: string; lines?: [number, number] };
  swcId?: string;
}

function clampSeverity(s: string | undefined): AuditFinding["severity"] {
  const up = (s ?? "").toUpperCase();
  if (up === "CRITICAL" || up === "HIGH" || up === "MED" || up === "LOW" || up === "INFO") return up;
  return "INFO";
}

function validateLocation(
  loc: { file?: string; lines?: [number, number] } | undefined,
  files: Record<string, string>,
): AuditFinding["location"] | undefined {
  if (!loc?.file || !Array.isArray(loc.lines) || loc.lines.length !== 2) return undefined;
  const fileText = files[loc.file];
  if (!fileText) return undefined;
  const totalLines = fileText.split("\n").length;
  const [a, b] = loc.lines;
  if (typeof a !== "number" || typeof b !== "number") return undefined;
  if (a < 1 || b < a || b > totalLines) return undefined;
  return { file: loc.file, lines: [a, b] };
}

function normalize(
  raw: RawFinding[],
  files: Record<string, string>,
): AuditFinding[] {
  return raw.map((r, i) => {
    const swcId = r.swcId && isValidSwcId(r.swcId) ? r.swcId : undefined;
    return {
      id: typeof r.id === "string" && r.id ? `claude-${r.id}` : `claude-F-${i + 1}`,
      severity: clampSeverity(r.severity),
      source: "claude-llm" as const,
      title: (r.title ?? "Untitled finding").slice(0, 200),
      description: (r.description ?? "").slice(0, 4000),
      location: validateLocation(r.location, files),
      swcId,
    };
  });
}

function extractJson(text: string): unknown {
  // Find first '{' and matching last '}'; tolerate accidental code fences
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "");
  return JSON.parse(trimmed);
}

export async function analyzeWithClaude(
  input: UserTemplateInput,
  files: Record<string, string>,
): Promise<LlmClaudeResult> {
  const cfg = getConfig();
  if (!cfg.ANTHROPIC_API_KEY) {
    log.warn("ANTHROPIC_API_KEY missing — returning empty Claude result");
    return {
      findings: [],
      summary: "(claude disabled: no API key)",
      stats: { model: cfg.CLAUDE_MODEL, inputTokens: 0, outputTokens: 0, cacheRead: 0, cacheCreate: 0 },
    };
  }

  const client = new Anthropic({ apiKey: cfg.ANTHROPIC_API_KEY });
  const userMessage = userTemplate(input);

  // SDK type for `system` blocks doesn't yet include cache_control in 0.32.x;
  // we pass through as-is (the wire schema accepts it). Same for the cache
  // hit/miss usage fields below.
  const resp = await client.messages.create({
    model: cfg.CLAUDE_MODEL,
    max_tokens: cfg.CLAUDE_MAX_TOKENS,
    system: [
      { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
      { type: "text", text: RUBRIC, cache_control: { type: "ephemeral" } },
    ] as unknown as Anthropic.TextBlockParam[],
    messages: [{ role: "user", content: userMessage }],
  });

  const usage = resp.usage as unknown as {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
  const stats = {
    model: cfg.CLAUDE_MODEL,
    inputTokens: usage?.input_tokens ?? 0,
    outputTokens: usage?.output_tokens ?? 0,
    cacheRead: usage?.cache_read_input_tokens ?? 0,
    cacheCreate: usage?.cache_creation_input_tokens ?? 0,
  };

  const textBlock = resp.content.find((b) => b.type === "text");
  const rawText = textBlock && "text" in textBlock ? textBlock.text : "";

  let findings: AuditFinding[] = [];
  let summary = "";
  try {
    const parsed = extractJson(rawText) as { findings?: RawFinding[]; summary?: string };
    findings = normalize(parsed.findings ?? [], files);
    summary = typeof parsed.summary === "string" ? parsed.summary : "";
  } catch (e) {
    log.warn({ err: (e as Error).message, rawSnippet: rawText.slice(0, 300) }, "claude returned non-JSON");
    findings = [
      {
        id: "claude-parse-error",
        severity: "INFO",
        source: "claude-llm",
        title: "Claude response did not parse as JSON",
        description: `Parser error: ${(e as Error).message}. Raw snippet: ${rawText.slice(0, 300)}`,
      },
    ];
    summary = "(parser failure)";
  }

  log.info({ findings: findings.length, ...stats }, "claude audit complete");
  return { findings, summary, stats };
}
