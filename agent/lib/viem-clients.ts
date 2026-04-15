import { createPublicClient, defineChain, http, type PublicClient } from "viem";
import { getConfig } from "../config.js";

export const xLayer = defineChain({
  id: 196,
  name: "X Layer",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc.xlayer.tech"] },
    public: { http: ["https://rpc.xlayer.tech"] },
  },
  blockExplorers: {
    default: { name: "OKLink", url: "https://www.oklink.com/xlayer" },
  },
});

let cachedPublic: PublicClient | null = null;

export function getPublicClient(): PublicClient {
  if (!cachedPublic) {
    const cfg = getConfig();
    cachedPublic = createPublicClient({
      chain: xLayer,
      transport: http(cfg.XLAYER_RPC_URL),
    });
  }
  return cachedPublic;
}

export function explorerTxUrl(txHash: string): string {
  const cfg = getConfig();
  return `${cfg.XLAYER_EXPLORER_URL}/tx/${txHash}`;
}

export function explorerAddressUrl(addr: string): string {
  const cfg = getConfig();
  return `${cfg.XLAYER_EXPLORER_URL}/address/${addr}`;
}
