// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {IERC6551Account, IERC6551Executable} from "./interfaces/IERC6551.sol";

interface ISLANoteController {
    function isEscrowLocked(uint256 noteId) external view returns (bool);
    function settlementAsset() external view returns (address);
}

/// @title QlearNoteAccount
/// @notice ERC-6551 Token-Bound Vault backing each Qlear SLA Clearing Note NFT.
/// @dev Holds the locked tUSD8 principal and an immutable-append audit log of funding, receivable factoring,
///      ERC-8004 validation, settlement, or automatic SLA chargeback refund events.
///      While the parent SLA Note is in `Funded` escrow state, locked tUSD8 can only be disbursed by the
///      parent `QlearSLANote` clearing contract upon ERC-8004 validation or deadline expiry—preventing
///      a vendor or factor from withdrawing unvalidated escrow funds directly.
contract QlearNoteAccount is IERC165, IERC1271, IERC6551Account, IERC6551Executable {
    using SafeERC20 for IERC20;

    struct HistoryEntry {
        uint64 timestamp;
        address actor;
        uint256 amount;
        uint8 validationScore;
        string action;
        bytes32 referenceHash;
    }

    uint256 private _state;
    HistoryEntry[] private _history;

    event VaultHistoryRecorded(
        uint256 indexed index,
        string action,
        address indexed actor,
        uint256 amount,
        uint8 validationScore,
        bytes32 referenceHash
    );
    event VaultDisbursed(address indexed asset, address indexed to, uint256 amount, string action);

    error NotNoteOwner();
    error OnlySLANoteController();
    error InvalidOperation();
    error EscrowLockedAssetProtected();

    receive() external payable override {}

    /// @inheritdoc IERC6551Account
    function token() public view override returns (uint256 chainId, address tokenContract, uint256 tokenId) {
        bytes memory footer = new bytes(0x60);
        assembly {
            extcodecopy(address(), add(footer, 0x20), 0x4d, 0x60)
        }
        return abi.decode(footer, (uint256, address, uint256));
    }

    /// @notice Current owner of the parent SLA Note ERC-721 token.
    function owner() public view returns (address) {
        (uint256 chainId, address tokenContract, uint256 tokenId) = token();
        if (chainId != block.chainid || tokenContract.code.length == 0) {
            return address(0);
        }
        return IERC721(tokenContract).ownerOf(tokenId);
    }

    /// @inheritdoc IERC6551Account
    function state() external view override returns (uint256) {
        return _state;
    }

    /// @notice Record an audit entry inside this Token-Bound Vault (callable only by the parent QlearSLANote).
    function recordHistory(
        address actor,
        uint256 amount,
        uint8 validationScore,
        string calldata action,
        bytes32 referenceHash
    ) external {
        (, address tokenContract,) = token();
        if (msg.sender != tokenContract) revert OnlySLANoteController();

        _state++;
        _history.push(
            HistoryEntry({
                timestamp: uint64(block.timestamp),
                actor: actor,
                amount: amount,
                validationScore: validationScore,
                action: action,
                referenceHash: referenceHash
            })
        );
        emit VaultHistoryRecorded(_history.length - 1, action, actor, amount, validationScore, referenceHash);
    }

    /// @notice Release locked settlement funds upon ERC-8004 settlement or SLA chargeback refund.
    /// @dev Restricted strictly to the parent `QlearSLANote` contract.
    function disburseEscrow(
        address asset,
        address to,
        uint256 amount,
        uint8 validationScore,
        string calldata action,
        bytes32 referenceHash
    ) external {
        (, address tokenContract,) = token();
        if (msg.sender != tokenContract) revert OnlySLANoteController();

        _state++;
        if (amount > 0) {
            IERC20(asset).safeTransfer(to, amount);
        }
        _history.push(
            HistoryEntry({
                timestamp: uint64(block.timestamp),
                actor: to,
                amount: amount,
                validationScore: validationScore,
                action: action,
                referenceHash: referenceHash
            })
        );
        emit VaultDisbursed(asset, to, amount, action);
        emit VaultHistoryRecorded(_history.length - 1, action, to, amount, validationScore, referenceHash);
    }

    /// @inheritdoc IERC6551Executable
    function execute(
        address to,
        uint256 value,
        bytes calldata data,
        uint8 operation
    ) external payable override returns (bytes memory result) {
        if (msg.sender != owner()) revert NotNoteOwner();
        if (operation != 0) revert InvalidOperation();

        (, address tokenContract, uint256 tokenId) = token();
        if (tokenContract.code.length > 0 && ISLANoteController(tokenContract).isEscrowLocked(tokenId)) {
            address lockedAsset = ISLANoteController(tokenContract).settlementAsset();
            if (to == lockedAsset || to == tokenContract) {
                revert EscrowLockedAssetProtected();
            }
        }

        _state++;
        bool success;
        (success, result) = to.call{value: value}(data);
        if (!success) {
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
    }

    /// @notice Return all payment, factoring, validation, and settlement entries recorded in this vault.
    function getHistory() external view returns (HistoryEntry[] memory) {
        return _history;
    }

    /// @notice Total number of audit entries recorded in this vault.
    function historyLength() external view returns (uint256) {
        return _history.length;
    }

    /// @inheritdoc IERC6551Account
    function isValidSigner(address signer, bytes calldata) external view override returns (bytes4) {
        if (signer == owner()) {
            return IERC6551Account.isValidSigner.selector;
        }
        return bytes4(0);
    }

    /// @inheritdoc IERC1271
    function isValidSignature(bytes32 hash, bytes memory signature) external view override returns (bytes4) {
        address noteOwner = owner();
        if (noteOwner != address(0) && SignatureChecker.isValidSignatureNow(noteOwner, hash, signature)) {
            return IERC1271.isValidSignature.selector;
        }
        return bytes4(0);
    }

    /// @inheritdoc IERC165
    function supportsInterface(bytes4 interfaceId) external pure override returns (bool) {
        return interfaceId == type(IERC165).interfaceId
            || interfaceId == type(IERC6551Account).interfaceId
            || interfaceId == type(IERC6551Executable).interfaceId
            || interfaceId == type(IERC1271).interfaceId;
    }
}
