// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Create2} from "@openzeppelin/contracts/utils/Create2.sol";
import {IERC6551Registry} from "./interfaces/IERC6551.sol";

/// @title QlearERC6551Registry
/// @notice Canonical ERC-6551 Token-Bound Account registry compiled for the QDay Aevum Shanghai EVM.
/// @dev Deploys deterministic 173-byte ERC-1167 minimal proxies with appended `(salt, chainId, tokenContract, tokenId)`
///      immutable context footers so every Qlear SLA Clearing Note owns an isolated, address-predictable vault.
contract QlearERC6551Registry is IERC6551Registry {
    /// @inheritdoc IERC6551Registry
    function createAccount(
        address implementation,
        bytes32 salt,
        uint256 chainId,
        address tokenContract,
        uint256 tokenId
    ) external override returns (address deployedAccount) {
        bytes memory code = _creationCode(implementation, salt, chainId, tokenContract, tokenId);
        deployedAccount = Create2.computeAddress(salt, keccak256(code));

        if (deployedAccount.code.length != 0) {
            return deployedAccount;
        }

        assembly {
            deployedAccount := create2(0, add(code, 0x20), mload(code), salt)
        }

        if (deployedAccount == address(0)) {
            revert AccountCreationFailed();
        }

        emit ERC6551AccountCreated(deployedAccount, implementation, salt, chainId, tokenContract, tokenId);
    }

    /// @inheritdoc IERC6551Registry
    function account(
        address implementation,
        bytes32 salt,
        uint256 chainId,
        address tokenContract,
        uint256 tokenId
    ) external view override returns (address) {
        bytes32 bytecodeHash = keccak256(_creationCode(implementation, salt, chainId, tokenContract, tokenId));
        return Create2.computeAddress(salt, bytecodeHash);
    }

    function _creationCode(
        address implementation,
        bytes32 salt,
        uint256 chainId,
        address tokenContract,
        uint256 tokenId
    ) internal pure returns (bytes memory) {
        return abi.encodePacked(
            hex"3d60ad80600a3d3981f3363d3d373d3d3d363d73",
            implementation,
            hex"5af43d82803e903d91602b57fd5bf3",
            abi.encode(salt, chainId, tokenContract, tokenId)
        );
    }
}
