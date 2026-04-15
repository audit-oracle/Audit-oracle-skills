import { describe, it, expect } from "vitest";
import { extractSelectors } from "./risk-scan.js";

describe("extractSelectors", () => {
  it("returns empty for empty source", () => {
    expect(extractSelectors("")).toEqual([]);
  });

  it("extracts a basic external function signature", () => {
    const src = `
      contract C {
        function foo(uint256 a, address b) external returns (bool) {}
      }
    `;
    expect(extractSelectors(src)).toContain("foo(uint256,address)");
  });

  it("excludes constructor / fallback / receive", () => {
    const src = `
      contract C {
        constructor(address a) public {}
        function fallback() external {}
        function receive() external payable {}
        function realFn() external {}
      }
    `;
    const sigs = extractSelectors(src);
    expect(sigs).not.toContain("constructor()");
    expect(sigs).not.toContain("fallback()");
    expect(sigs).toContain("realFn()");
  });

  it("ignores comments", () => {
    const src = `
      contract C {
        // function fakeOne() external {}
        /* function fakeTwo() public {} */
        function realThree() external {}
      }
    `;
    const sigs = extractSelectors(src);
    expect(sigs).toEqual(["realThree()"]);
  });

  it("dedupes overloaded duplicates with identical signatures", () => {
    const src = `
      function transfer(address to, uint256 amount) external {}
      function transfer(address to, uint256 amount) external {}
    `;
    expect(extractSelectors(src)).toEqual(["transfer(address,uint256)"]);
  });
});
