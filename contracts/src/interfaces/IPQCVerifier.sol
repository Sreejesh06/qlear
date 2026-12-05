// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IPQCVerifier
/// @notice Crypto-agile post-quantum signature verifier interface targeting NIST FIPS 204 ML-DSA-65.
/// @dev Allows QlearHybridTreasury to call an EVM verifier contract today (eth-act/ml-dsa-fv on Chain 44005)
///      and transition to a native QDay Phase 2 PQC precompile without migrating treasury balances.
interface IPQCVerifier {
    /// @notice Verify a detached post-quantum signature over `message` against `publicKey`.
    /// @param publicKey Raw public key bytes (1,952 bytes for FIPS 204 ML-DSA-65).
    /// @param message Raw message or canonical 32-byte governance digest bytes.
    /// @param signature Raw detached signature bytes (3,309 bytes for FIPS 204 ML-DSA-65).
    /// @return valid True if and only if the signature verifies under the active PQC scheme.
    function verify(
        bytes calldata publicKey,
        bytes calldata message,
        bytes calldata signature
    ) external view returns (bool valid);
}
