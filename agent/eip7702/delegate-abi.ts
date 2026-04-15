/**
 * BatchCallDelegate ABI — used by the EIP-7702 demo path.
 */
export const batchCallDelegateAbi = [
  {
    type: "function",
    name: "executeBatch",
    stateMutability: "payable",
    inputs: [
      {
        name: "calls",
        type: "tuple[]",
        components: [
          { name: "to", type: "address" },
          { name: "value", type: "uint256" },
          { name: "data", type: "bytes" },
        ],
      },
    ],
    outputs: [],
  },
  {
    type: "event",
    name: "BatchExecuted",
    inputs: [
      { name: "caller", type: "address", indexed: true },
      { name: "count", type: "uint256", indexed: false },
      { name: "totalValue", type: "uint256", indexed: false },
    ],
  },
  {
    type: "error",
    name: "CallFailed",
    inputs: [
      { name: "index", type: "uint256" },
      { name: "reason", type: "bytes" },
    ],
  },
] as const;

export interface BatchCall {
  to: `0x${string}`;
  value: bigint;
  data: `0x${string}`;
}
