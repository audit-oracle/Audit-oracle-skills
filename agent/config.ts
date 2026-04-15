import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  XLAYER_RPC_URL: z.string().url().default("https://rpc.xlayer.tech"),
  XLAYER_CHAIN_ID: z.coerce.number().int().default(196),
  XLAYER_EXPLORER_URL: z.string().url().default("https://www.oklink.com/xlayer"),

  USDC_XLAYER_ADDRESS: z
    .string()
    .default("0x74b7f16337b8972027f6196a17a631ac6de26d22"),
  AUDIT_LOG_ADDRESS: z.string().default(""),
  AUDIT_FEE_RECEIVER: z.string().default(""),
  AUDIT_FEE_QUICK: z.coerce.bigint().default(100_000n),
  AUDIT_FEE_DEEP: z.coerce.bigint().default(500_000n),

  AGENT_WALLET_EMAIL: z.string().default(""),

  ANTHROPIC_API_KEY: z.string().default(""),
  CLAUDE_MODEL: z.string().default("claude-sonnet-4-5"),
  CLAUDE_MAX_TOKENS: z.coerce.number().int().default(4096),
  OKX_LLM_ENDPOINT: z.string().default(""),
  OKX_LLM_API_KEY: z.string().default(""),
  OKX_LLM_MODEL: z.string().default("okx-onchain-os-llm-v1"),

  OKX_EXPLORER_API_KEY: z.string().default(""),
  OKX_EXPLORER_API_URL: z
    .string()
    .url()
    .default("https://www.oklink.com/api/v5/explorer"),
  SOURCIFY_URL: z.string().url().default("https://sourcify.dev/server"),

  X402_NONCE_TTL_SEC: z.coerce.number().int().default(600),

  AGENT_API_PORT: z.coerce.number().int().default(7878),
  MCP_ENABLED: z
    .string()
    .default("true")
    .transform((v) => v === "true"),
  DEMO_MODE: z
    .string()
    .default("true")
    .transform((v) => v === "true"),
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error"]).default("info"),
  LOG_PATH: z.string().default("./logs/agent.jsonl"),
  STATE_PATH: z.string().default("./.agent-state.json"),

  DEMO_EOA_PRIVATE_KEY: z.string().default(""),
  DEMO_EOA_ADDRESS: z.string().default(""),
  BATCH_CALL_DELEGATE_ADDRESS: z.string().default(""),
});

export type Config = z.infer<typeof schema>;

let cached: Config | null = null;

export function getConfig(): Config {
  if (!cached) {
    cached = schema.parse(process.env);
  }
  return cached;
}

export function resetConfig(): void {
  cached = null;
}
