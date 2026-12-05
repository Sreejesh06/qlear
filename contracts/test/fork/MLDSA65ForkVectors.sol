// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";

/// @notice Authentic NIST FIPS 204 ML-DSA-65 test vector generated with @noble/post-quantum (ml_dsa65)
///         for verifying QlearHybridTreasury.rotateOwnerWithQuantumSeal against the live eth-act/ml-dsa-fv
///         v3 contract (0x3066c6fff86d50FcEC743A6CD9f363e710919919) on QDay Aevum Chain 44005.
/// @dev Loaded from `test/fork/mldsa65_vectors.json` via `Vm.readFile` so 5,261 bytes of lattice material
///      do not create giant inline hex literals in Solc's `via_ir` Yul optimizer.
library MLDSA65ForkVectors {
    uint256 internal constant FORK_DEPLOYER_PK = 0xA44005;
    uint256 internal constant ROTATED_OWNER_PK = 0xB44005;
    uint256 internal constant ROTATED_BRAKE_PK = 0xC44005;
    uint256 internal constant ROTATE_DEADLINE = type(uint64).max;
    address internal constant EXPECTED_TREASURY = 0x1a1e31700C76422f389f655f74d798424c4101f0;
    bytes32 internal constant EXPECTED_ROTATE_DIGEST =
        0xf53868b3584fc6914ccefd7edd623122f01485adf77116e42c6309c160861ffd;

    string internal constant VECTOR_PATH = "test/fork/mldsa65_vectors.json";

    function publicKey(Vm vm) internal view returns (bytes memory) {
        return vm.parseJsonBytes(vm.readFile(VECTOR_PATH), ".publicKey");
    }

    function rotateSignature(Vm vm) internal view returns (bytes memory) {
        return vm.parseJsonBytes(vm.readFile(VECTOR_PATH), ".rotateSignature");
    }
}
