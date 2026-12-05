// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @notice Shared EIP-3009 and EIP-712 test signing helpers for Qlear Foundry tests.
library TestSigning {
    bytes32 internal constant RECEIVE_WITH_AUTHORIZATION_TYPEHASH = keccak256(
        "ReceiveWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    struct Auth3009 {
        address from;
        address to;
        uint256 value;
        uint256 validAfter;
        uint256 validBefore;
        bytes32 nonce;
    }

    function signReceive3009(
        Vm vm,
        uint256 privateKey,
        bytes32 domainSeparator,
        Auth3009 memory a
    ) internal pure returns (uint8 v, bytes32 r, bytes32 s, bytes memory packedSig) {
        bytes32 structHash = keccak256(
            abi.encode(
                RECEIVE_WITH_AUTHORIZATION_TYPEHASH,
                a.from,
                a.to,
                a.value,
                a.validAfter,
                a.validBefore,
                a.nonce
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", domainSeparator, structHash));
        (v, r, s) = vm.sign(privateKey, digest);
        packedSig = abi.encodePacked(r, s, v);
    }

    function signDigest(Vm vm, uint256 privateKey, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(privateKey, digest);
        return abi.encodePacked(r, s, v);
    }
}

/// @notice Minimal ERC-1271 Smart Account stand-in representing an ERC-4337 Kernel v3.1 account in unit tests.
contract MockKernelSmartAccount is IERC1271 {
    address public immutable sessionSigner;

    constructor(address sessionSigner_) {
        sessionSigner = sessionSigner_;
    }

    function execute(address target, uint256 value, bytes calldata data) external returns (bytes memory) {
        require(msg.sender == sessionSigner, "unauthorized kernel signer");
        (bool ok, bytes memory ret) = target.call{value: value}(data);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
        return ret;
    }

    function isValidSignature(bytes32 hash, bytes memory signature) external view override returns (bytes4) {
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(hash, signature);
        if (err == ECDSA.RecoverError.NoError && recovered == sessionSigner) {
            return IERC1271.isValidSignature.selector;
        }
        return bytes4(0);
    }
}

/// @notice Baseline negative-control contract ("Pay-and-Pray" + ECDSA-only vault without Qlear's guardrails).
/// @dev Proves that removing ERC-6551 SLA escrow, ERC-8004 CoP/validation, 3-strike mandates, and ML-DSA-65
///      quantum seals exposes buyers to all three failure modes Qlear prevents.
contract VulnerablePayAndPrayVault {
    using SafeERC20 for IERC20;

    IERC20 public immutable token;
    address public owner;
    address public agent;

    constructor(IERC20 token_, address owner_, address agent_) {
        token = token_;
        owner = owner_;
        agent = agent_;
    }

    function payVendorDirect(address vendor, uint256 amount) external {
        require(msg.sender == agent || msg.sender == owner, "not authorized");
        // No CoP check, no per-tx cap, no 3-strike lockout, no ERC-6551 SLA escrow or chargeback recourse.
        token.safeTransfer(vendor, amount);
    }

    function sweepAll(address to) external {
        // ECDSA owner key alone drains 100% of funds — zero ML-DSA-65 quantum seal.
        require(msg.sender == owner, "not owner");
        token.safeTransfer(to, token.balanceOf(address(this)));
    }
}
