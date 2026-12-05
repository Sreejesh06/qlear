// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IPQCVerifier} from "../interfaces/IPQCVerifier.sol";

/// @title EthActMLDSA65Adapter
/// @notice Adapter binding IPQCVerifier to the live eth-act/ml-dsa-fv v3 contract on QDay Aevum Chain 44005
///         (0x3066c6fff86d50FcEC743A6CD9f363e710919919).
/// @dev The upstream verifier contract takes selectorless raw calldata formatted as:
///      `abi.encodePacked(publicKey, signature, message)` where `publicKey` is 1,952 bytes
///      and `signature` is 3,309 bytes (5,261 minimum header bytes), returning a 32-byte word (`1` or `0`).
contract EthActMLDSA65Adapter is IPQCVerifier {
    uint256 public constant ML_DSA_65_PUBLIC_KEY_BYTES = 1952;
    uint256 public constant ML_DSA_65_SIGNATURE_BYTES = 3309;
    address public constant AEVUM_ETH_ACT_VERIFIER = 0x3066c6fff86d50FcEC743A6CD9f363e710919919;

    address public immutable rawVerifier;

    error InvalidVerifierAddress();

    constructor(address rawVerifier_) {
        address target = rawVerifier_ == address(0) ? AEVUM_ETH_ACT_VERIFIER : rawVerifier_;
        if (target == address(0)) revert InvalidVerifierAddress();
        rawVerifier = target;
    }

    /// @inheritdoc IPQCVerifier
    function verify(
        bytes calldata publicKey,
        bytes calldata message,
        bytes calldata signature
    ) external view override returns (bool valid) {
        if (
            publicKey.length != ML_DSA_65_PUBLIC_KEY_BYTES
                || signature.length != ML_DSA_65_SIGNATURE_BYTES
                || rawVerifier.code.length == 0
        ) {
            return false;
        }

        bytes memory payload = abi.encodePacked(publicKey, signature, message);
        (bool ok, bytes memory ret) = rawVerifier.staticcall(payload);
        if (!ok || ret.length != 32) {
            return false;
        }
        return abi.decode(ret, (uint256)) == 1;
    }
}
