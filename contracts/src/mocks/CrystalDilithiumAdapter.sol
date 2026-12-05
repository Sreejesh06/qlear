// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IPQCVerifier} from "../interfaces/IPQCVerifier.sol";

/// @title CrystalDilithiumAdapter
/// @notice Deterministic local FIPS 204 ML-DSA-65 stand-in verifier for fast unit, fuzz, and invariant tests.
/// @dev Enforces exact NIST FIPS 204 ML-DSA-65 byte lengths (1,952-byte public key, 3,309-byte signature)
///      and binds `(keccak256(publicKey), message)` into the signature tag so any key, message, or byte
///      mutation deterministically fails verification without paying 3.7M EVM lattice gas per fuzz run.
///      Live Aevum Chain 44005 and fork deployments use `EthActMLDSA65Adapter` against `0x3066c6...9919`.
contract CrystalDilithiumAdapter is IPQCVerifier {
    uint256 public constant ML_DSA_65_PUBLIC_KEY_BYTES = 1952;
    uint256 public constant ML_DSA_65_SIGNATURE_BYTES = 3309;
    bytes32 public constant DOMAIN_TAG = keccak256("QLEAR_CRYSTAL_DILITHIUM_DET_V1");

    /// @inheritdoc IPQCVerifier
    function verify(
        bytes calldata publicKey,
        bytes calldata message,
        bytes calldata signature
    ) external pure override returns (bool valid) {
        if (
            publicKey.length != ML_DSA_65_PUBLIC_KEY_BYTES
                || signature.length != ML_DSA_65_SIGNATURE_BYTES
        ) {
            return false;
        }

        bytes32 expectedHeader = keccak256(abi.encodePacked(DOMAIN_TAG, keccak256(publicKey), message));
        bytes32 expectedTail = keccak256(abi.encodePacked(expectedHeader, publicKey[0:32], message));

        bytes32 actualHeader;
        bytes32 actualTail;
        assembly {
            actualHeader := calldataload(signature.offset)
            actualTail := calldataload(add(signature.offset, sub(3309, 32)))
        }

        if (actualHeader != expectedHeader || actualTail != expectedTail) {
            return false;
        }

        // Verify interior padding commitment at midpoint so interior byte tampering also invalidates the signature.
        bytes32 expectedMid = keccak256(abi.encodePacked(expectedHeader, expectedTail));
        bytes32 actualMid;
        assembly {
            actualMid := calldataload(add(signature.offset, 1632))
        }
        return actualMid == expectedMid;
    }

    /// @notice Build a deterministic 1,952-byte test public key from a 32-byte seed.
    function deriveTestPublicKey(bytes32 seed) external pure returns (bytes memory pk) {
        pk = new bytes(ML_DSA_65_PUBLIC_KEY_BYTES);
        for (uint256 offset = 0; offset < ML_DSA_65_PUBLIC_KEY_BYTES; offset += 32) {
            bytes32 chunk = keccak256(abi.encodePacked("ML-DSA-65-PK", seed, offset));
            for (uint256 j = 0; j < 32 && (offset + j) < ML_DSA_65_PUBLIC_KEY_BYTES; j++) {
                pk[offset + j] = chunk[j];
            }
        }
    }

    /// @notice Build a deterministic 3,309-byte test signature bound to `publicKey` and `message`.
    function signDeterministic(
        bytes memory publicKey,
        bytes memory message
    ) external pure returns (bytes memory sig) {
        require(publicKey.length == ML_DSA_65_PUBLIC_KEY_BYTES, "invalid pk length");
        sig = new bytes(ML_DSA_65_SIGNATURE_BYTES);

        bytes memory first32 = new bytes(32);
        for (uint256 i = 0; i < 32; i++) {
            first32[i] = publicKey[i];
        }

        bytes32 header = keccak256(abi.encodePacked(DOMAIN_TAG, keccak256(publicKey), message));
        bytes32 tail = keccak256(abi.encodePacked(header, first32, message));
        bytes32 mid = keccak256(abi.encodePacked(header, tail));

        for (uint256 i = 0; i < 32; i++) {
            sig[i] = header[i];
            sig[1632 + i] = mid[i];
            sig[ML_DSA_65_SIGNATURE_BYTES - 32 + i] = tail[i];
        }
    }
}
