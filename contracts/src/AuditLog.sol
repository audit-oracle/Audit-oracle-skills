// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title AuditLog — On-chain audit trail for Audit-Oracle
/// @notice Append-only ledger that records every smart-contract audit performed
///         by the Audit-Oracle agent. Deployed on X Layer (chainId 196 — zero gas).
/// @dev    Only the agent's TEE wallet (admin) may write. All reads are public.
contract AuditLog {
    enum Verdict {
        PASS,
        WARN,
        BLOCK
    }

    struct Record {
        uint40 timestamp;          // block.timestamp at insert
        bytes32 reportId;          // sha256 hash of off-chain JSON report
        address contractAudited;   // contract whose code was reviewed
        uint8 verdict;             // Verdict enum value
        uint8 score;               // composite security score 0-100
        address payer;             // x402 payer EOA (the calling agent)
        string ipfsCid;            // optional IPFS pin of full report
    }

    Record[] public records;
    address public immutable admin;
    /// @notice 1-based index so `0` reliably means "no record"
    mapping(bytes32 => uint256) public reportIndex;

    event AuditLogged(
        uint256 indexed id,
        bytes32 indexed reportId,
        address indexed contractAudited,
        uint8 verdict,
        uint8 score,
        address payer
    );

    error NotAdmin();
    error DuplicateReport();
    error BadVerdict();
    error BadScore();
    error NotFound();

    constructor(address _admin) {
        admin = _admin;
    }

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    function logAudit(
        bytes32 reportId,
        address contractAudited,
        uint8 verdict,
        uint8 score,
        address payer,
        string calldata ipfsCid
    ) external onlyAdmin returns (uint256 id) {
        if (reportIndex[reportId] != 0) revert DuplicateReport();
        if (verdict > uint8(Verdict.BLOCK)) revert BadVerdict();
        if (score > 100) revert BadScore();
        id = records.length;
        records.push(
            Record({
                timestamp: uint40(block.timestamp),
                reportId: reportId,
                contractAudited: contractAudited,
                verdict: verdict,
                score: score,
                payer: payer,
                ipfsCid: ipfsCid
            })
        );
        reportIndex[reportId] = id + 1;
        emit AuditLogged(id, reportId, contractAudited, verdict, score, payer);
    }

    function count() external view returns (uint256) {
        return records.length;
    }

    function getByReportId(bytes32 reportId) external view returns (Record memory) {
        uint256 oneBased = reportIndex[reportId];
        if (oneBased == 0) revert NotFound();
        return records[oneBased - 1];
    }

    function getRecent(uint256 n) external view returns (Record[] memory out) {
        uint256 total = records.length;
        uint256 take = n > total ? total : n;
        out = new Record[](take);
        for (uint256 i = 0; i < take; i++) {
            out[i] = records[total - take + i];
        }
    }
}
