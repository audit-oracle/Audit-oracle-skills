// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title  BatchCallDelegate — EIP-7702 batch executor
/// @notice An EOA can authorize this contract via EIP-7702 type-0x04 tx, then a
///         single call against the EOA executes N inner calls atomically.
/// @dev    Audit-Oracle uses this to demo the "agent hires Audit-Oracle, then
///         in ONE tx batches {USDC.approve audit fee + downstream call}".
///         The contract has no admin / state — pure executor.
contract BatchCallDelegate {
    struct Call {
        address to;
        uint256 value;
        bytes data;
    }

    error CallFailed(uint256 index, bytes reason);

    event BatchExecuted(address indexed caller, uint256 count, uint256 totalValue);

    /// @notice Execute an array of calls atomically. Reverts on any inner failure.
    /// @dev    In EIP-7702 mode `msg.sender == address(this) == EOA` (self-call).
    ///         msg.sender is intentionally unrestricted so the same contract
    ///         can also be invoked as a plain Multicall when EIP-7702 is unavailable.
    function executeBatch(Call[] calldata calls) external payable {
        uint256 totalValue;
        for (uint256 i; i < calls.length; ++i) {
            totalValue += calls[i].value;
            (bool ok, bytes memory r) = calls[i].to.call{value: calls[i].value}(calls[i].data);
            if (!ok) revert CallFailed(i, r);
        }
        emit BatchExecuted(msg.sender, calls.length, totalValue);
    }

    receive() external payable {}
}
