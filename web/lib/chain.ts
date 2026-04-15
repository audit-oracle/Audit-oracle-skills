import { createPublicClient, defineChain, http, parseAbi } from "viem";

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

export const publicClient = createPublicClient({
  chain: xLayer,
  transport: http(
    process.env.NEXT_PUBLIC_XLAYER_RPC_URL ?? "https://rpc.xlayer.tech",
  ),
});

export const AUDIT_LOG_ABI = parseAbi([
  "function count() view returns (uint256)",
  "function getRecent(uint256 n) view returns ((uint40 timestamp, bytes32 reportId, address contractAudited, uint8 verdict, uint8 score, address payer, string ipfsCid)[])",
]);

export function explorerTxUrl(h: string) {
  return `https://www.oklink.com/xlayer/tx/${h}`;
}
export function explorerAddressUrl(a: string) {
  return `https://www.oklink.com/xlayer/address/${a}`;
}
