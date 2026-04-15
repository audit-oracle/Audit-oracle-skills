/**
 * OKX Onchain OS LLM auditor — second engine for cross-validation.
 *
 * Uses an OpenAI-compatible REST endpoint (the Onchain OS chat-completions
 * surface). Sends the same SYSTEM + RUBRIC + user template as the Claude side
 * so the two outputs are directly comparable.
 *
 * Mirrors llm-claude.ts on shape: returns `LlmOkxResult` with normalized
 * findings + a `parser_error` INFO finding instead of throwing.
 */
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

const log = getLogger("llm-okx");

export interface LlmOkxResult {
  findings: AuditFinding[];
  summary: string;
  stats: {
    model: string;
    inputTokens?: number;
    outputTokens?: number;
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

function normalize(raw: RawFinding[], files: Record<string, string>): AuditFinding[] {
  return raw.map((r, i) => {
    const swcId = r.swcId && isValidSwcId(r.swcId) ? r.swcId : undefined;
    return {
      id: typeof r.id === "string" && r.id ? `okx-${r.id}` : `okx-F-${i + 1}`,
      severity: clampSeverity(r.severity),
      source: "okx-llm" as const,
      title: (r.title ?? "Untitled finding").slice(0, 200),
      description: (r.description ?? "").slice(0, 4000),
      location: validateLocation(r.location, files),
      swcId,
    };
  });
}

function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "");
  return JSON.parse(trimmed);
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

export async function analyzeWithOkx(
  input: UserTemplateInput,
  files: Record<string, string>,
): Promise<LlmOkxResult> {
  const cfg = getConfig();
  if (!cfg.OKX_LLM_ENDPOINT || !cfg.OKX_LLM_API_KEY) {
    log.warn("OKX_LLM_ENDPOINT or OKX_LLM_API_KEY missing — returning empty OKX result");
    return {
      findings: [],
      summary: "(okx-llm disabled: endpoint or key not configured)",
      stats: { model: cfg.OKX_LLM_MODEL },
    };
  }

  const userMessage = userTemplate(input);
  const body = {
    model: cfg.OKX_LLM_MODEL,
    temperature: 0,
    response_format: { type: "json_object" as const },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "system", content: RUBRIC },
      { role: "user", content: userMessage },
    ],
  };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  let resp: Response;
  try {
    resp = await fetch(cfg.OKX_LLM_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.OKX_LLM_API_KEY}`,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    log.warn({ err: (e as Error).message }, "okx-llm fetch failed");
    return {
      findings: [
        {
          id: "okx-llm-network-error",
          severity: "INFO",
          source: "okx-llm",
          title: "OKX LLM unreachable",
          description: `Could not contact OKX LLM endpoint: ${(e as Error).message}`,
        },
      ],
      summary: "(okx-llm network error)",
      stats: { model: cfg.OKX_LLM_MODEL },
    };
  }
  clearTimeout(timer);

  if (!resp.ok) {
    const txt = await resp.text();
    log.warn({ status: resp.status, snippet: txt.slice(0, 200) }, "okx-llm http error");
    return {
      findings: [
        {
          id: "okx-llm-http-error",
          severity: "INFO",
          source: "okx-llm",
          title: `OKX LLM HTTP ${resp.status}`,
          description: txt.slice(0, 500),
        },
      ],
      summary: `(okx-llm http ${resp.status})`,
      stats: { model: cfg.OKX_LLM_MODEL },
    };
  }

  const data = (await resp.json()) as ChatCompletionResponse;
  const content = data.choices?.[0]?.message?.content ?? "";
  let findings: AuditFinding[] = [];
  let summary = "";
  try {
    const parsed = extractJson(content) as { findings?: RawFinding[]; summary?: string };
    findings = normalize(parsed.findings ?? [], files);
    summary = typeof parsed.summary === "string" ? parsed.summary : "";
  } catch (e) {
    log.warn({ err: (e as Error).message, snippet: content.slice(0, 300) }, "okx-llm non-JSON");
    findings = [
      {
        id: "okx-llm-parse-error",
        severity: "INFO",
        source: "okx-llm",
        title: "OKX LLM response did not parse as JSON",
        description: `Parser error: ${(e as Error).message}. Snippet: ${content.slice(0, 300)}`,
      },
    ];
    summary = "(parser failure)";
  }

  return {
    findings,
    summary,
    stats: {
      model: cfg.OKX_LLM_MODEL,
      inputTokens: data.usage?.prompt_tokens,
      outputTokens: data.usage?.completion_tokens,
    },
  };
}
