// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC3009} from "./interfaces/IERC3009.sol";
import {IQlearChargebackReceiver} from "./interfaces/IQlearChargebackReceiver.sol";
import {QlearERC6551Registry} from "./QlearERC6551Registry.sol";
import {QlearNoteAccount} from "./QlearNoteAccount.sol";
import {QlearERC8004Registry} from "./QlearERC8004Registry.sol";

/// @title QlearSLANote
/// @notice ERC-721 Programmable SLA Clearing Note backed by a deterministic ERC-6551 Token-Bound Vault.
/// @dev Solves irreversible "Pay-and-Pray" stablecoin settlement on QDay Aevum:
///      1. Every order mints an ERC-721 SLA Note to the ERC-8004 verified vendor and locks tUSD8 inside the
///         Note's own ERC-6551 Token-Bound Vault (`QlearNoteAccount`) along with its validation request.
///      2. Vendors waiting on SLA validation can assign/factor the funded Note in 1 transaction (`factorNote`
///         or gasless `factorNoteWithAuthorization`) for immediate working-capital liquidity.
///      3. When `QlearERC8004Registry.validationResponse` submits a score >= `minValidationScore`, tUSD8 settles
///         from the ERC-6551 vault to the current `ownerOf(noteId)` (vendor or factor).
///      4. When `score < minValidationScore` (or `block.timestamp > deadline` via `claimTimeoutChargeback`),
///         the contract executes an automatic on-chain chargeback refund of tUSD8 back to `refundRecipient`.
///      Maintains the conservation invariant: `totalFunded == totalSettled + totalRefunded + totalLocked`.
contract QlearSLANote is ERC721, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum NoteStatus {
        None,
        Funded,
        Settled,
        ChargebackRefunded
    }

    struct OpenNoteParams {
        bytes32 orderId;
        address buyer;
        address refundRecipient;
        string payeeHandle;
        address vendorWallet;
        uint256 amount;
        uint8 minValidationScore;
        uint64 deadline;
        bytes32 schemaHash;
        address validator;
        string orderURI;
    }

    struct SLANote {
        uint256 noteId;
        bytes32 orderId;
        address buyer;
        address refundRecipient;
        address initialVendor;
        uint256 vendorAgentId;
        string payeeHandle;
        address vault;
        address validator;
        uint256 amount;
        uint8 minValidationScore;
        uint8 finalScore;
        uint64 createdAt;
        uint64 deadline;
        uint64 resolvedAt;
        bytes32 schemaHash;
        bytes32 requestHash;
        bytes32 deliveryHash;
        NoteStatus status;
        bool factored;
        address factoredTo;
        uint256 factorPurchasePrice;
    }

    uint16 public constant MAX_CLEARING_FEE_BPS = 50; // Capped at 0.50% (25 bps = 0.25% standard target)

    IERC20 public immutable token;
    QlearERC6551Registry public immutable tbaRegistry;
    address public immutable noteAccountImpl;
    QlearERC8004Registry public immutable registry8004;

    address public admin;
    address public feeRecipient;
    uint16 public clearingFeeBps; // Defaults to 0 on deployment; configurable up to 50 bps

    uint256 public totalNotes;
    uint256 public totalFunded;
    uint256 public totalSettled;
    uint256 public totalRefunded;
    uint256 public totalLocked;

    mapping(uint256 noteId => SLANote) private _notes;
    mapping(bytes32 orderId => uint256 noteId) public noteIdByOrder;
    mapping(bytes32 requestHash => uint256 noteId) public noteIdByRequestHash;

    event NoteOpened(
        uint256 indexed noteId,
        bytes32 indexed orderId,
        address indexed vendorWallet,
        address buyer,
        address refundRecipient,
        address vault,
        uint256 amount,
        uint8 minValidationScore,
        uint64 deadline,
        bytes32 schemaHash,
        bytes32 requestHash
    );
    event NoteFactored(
        uint256 indexed noteId,
        address indexed seller,
        address indexed factor,
        uint256 faceValue,
        uint256 purchasePrice
    );
    event NoteSettled(
        uint256 indexed noteId,
        bytes32 indexed orderId,
        address indexed recipient,
        address vault,
        uint256 payout,
        uint256 fee,
        uint8 validationScore,
        bytes32 deliveryHash
    );
    event NoteChargebackRefunded(
        uint256 indexed noteId,
        bytes32 indexed orderId,
        address indexed refundRecipient,
        address vault,
        uint256 amount,
        uint8 validationScore,
        string reason
    );
    event ClearingFeeUpdated(uint16 feeBps, address feeRecipient);

    error Unauthorized();
    error ZeroAddress();
    error ZeroAmount();
    error DuplicateOrder(bytes32 orderId);
    error UnverifiedPayee(string handle, address wallet);
    error InvalidValidationThreshold(uint8 threshold);
    error InvalidDeadline(uint64 deadline);
    error NoteNotFound(uint256 noteId);
    error NoteNotFunded(uint256 noteId, NoteStatus currentStatus);
    error DeadlineNotExpired(uint64 deadline, uint256 currentTimestamp);
    error InvalidFactorPrice(uint256 purchasePrice, uint256 faceValue);
    error InvalidFactorRecipient();
    error FeeTooHigh(uint16 feeBps);

    constructor(
        IERC20 token_,
        QlearERC6551Registry tbaRegistry_,
        address noteAccountImpl_,
        QlearERC8004Registry registry8004_,
        address admin_
    ) ERC721("Qlear SLA Clearing Note", "QNOTE") {
        if (
            address(token_) == address(0)
                || address(tbaRegistry_) == address(0)
                || noteAccountImpl_ == address(0)
                || address(registry8004_) == address(0)
                || admin_ == address(0)
        ) {
            revert ZeroAddress();
        }
        token = token_;
        tbaRegistry = tbaRegistry_;
        noteAccountImpl = noteAccountImpl_;
        registry8004 = registry8004_;
        admin = admin_;
    }

    /// @notice Configure optional SLA clearing fee (capped at 50 bps = 0.50%).
    function setClearingFee(uint16 feeBps_, address feeRecipient_) external {
        if (msg.sender != admin) revert Unauthorized();
        if (feeBps_ > MAX_CLEARING_FEE_BPS) revert FeeTooHigh(feeBps_);
        if (feeBps_ > 0 && feeRecipient_ == address(0)) revert ZeroAddress();
        clearingFeeBps = feeBps_;
        feeRecipient = feeRecipient_;
        emit ClearingFeeUpdated(feeBps_, feeRecipient_);
    }

    function transferAdmin(address newAdmin) external {
        if (msg.sender != admin) revert Unauthorized();
        if (newAdmin == address(0)) revert ZeroAddress();
        admin = newAdmin;
    }

    /// @notice Address of the underlying 6-decimal settlement token (tUSD8).
    function settlementAsset() external view returns (address) {
        return address(token);
    }

    /// @notice Predict the deterministic ERC-6551 Token-Bound Vault address for any `noteId`.
    function vaultOf(uint256 noteId) public view returns (address) {
        return tbaRegistry.account(noteAccountImpl, bytes32(0), block.chainid, address(this), noteId);
    }

    /// @notice Deterministic ERC-8004 validation request hash for an SLA Clearing Note.
    function computeRequestHash(
        uint256 noteId,
        bytes32 orderId,
        bytes32 schemaHash
    ) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), noteId, orderId, schemaHash));
    }

    /// @notice Deterministic EIP-3009 nonce for gasless receivable factoring (`factorNoteWithAuthorization`).
    function factorAuthorizationNonce(
        uint256 noteId,
        address seller,
        uint256 purchasePrice
    ) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), "FACTOR_NOTE", noteId, seller, purchasePrice));
    }

    /// @notice True while `noteId` holds unvalidated escrowed tUSD8 inside its ERC-6551 vault.
    function isEscrowLocked(uint256 noteId) public view returns (bool) {
        return _notes[noteId].status == NoteStatus.Funded;
    }

    /// @notice Hook query used by `QlearERC8004Registry` before invoking `onValidationResponse`.
    function hasPendingValidation(bytes32 requestHash) external view returns (bool) {
        uint256 noteId = noteIdByRequestHash[requestHash];
        return noteId != 0 && _notes[noteId].status == NoteStatus.Funded;
    }

    /// @notice Mint an ERC-721 SLA Clearing Note, deploy its ERC-6551 vault, lock tUSD8, and open an ERC-8004 validation request.
    function openNote(
        OpenNoteParams calldata p
    ) external nonReentrant returns (uint256 noteId, address vault, bytes32 requestHash) {
        if (p.amount == 0) revert ZeroAmount();
        if (p.buyer == address(0) || p.refundRecipient == address(0) || p.vendorWallet == address(0)) {
            revert ZeroAddress();
        }
        if (p.minValidationScore == 0 || p.minValidationScore > 100) {
            revert InvalidValidationThreshold(p.minValidationScore);
        }
        if (p.deadline <= block.timestamp) revert InvalidDeadline(p.deadline);
        if (noteIdByOrder[p.orderId] != 0) revert DuplicateOrder(p.orderId);

        (bool verified, uint256 vendorAgentId,,) = registry8004.verifyPayee(p.payeeHandle, p.vendorWallet);
        if (!verified || vendorAgentId == 0) revert UnverifiedPayee(p.payeeHandle, p.vendorWallet);

        totalNotes += 1;
        noteId = totalNotes;

        _mint(p.vendorWallet, noteId);
        vault = tbaRegistry.createAccount(noteAccountImpl, bytes32(0), block.chainid, address(this), noteId);
        requestHash = computeRequestHash(noteId, p.orderId, p.schemaHash);

        _notes[noteId] = SLANote({
            noteId: noteId,
            orderId: p.orderId,
            buyer: p.buyer,
            refundRecipient: p.refundRecipient,
            initialVendor: p.vendorWallet,
            vendorAgentId: vendorAgentId,
            payeeHandle: p.payeeHandle,
            vault: vault,
            validator: p.validator,
            amount: p.amount,
            minValidationScore: p.minValidationScore,
            finalScore: 0,
            createdAt: uint64(block.timestamp),
            deadline: p.deadline,
            resolvedAt: 0,
            schemaHash: p.schemaHash,
            requestHash: requestHash,
            deliveryHash: bytes32(0),
            status: NoteStatus.Funded,
            factored: false,
            factoredTo: address(0),
            factorPurchasePrice: 0
        });

        noteIdByOrder[p.orderId] = noteId;
        noteIdByRequestHash[requestHash] = noteId;

        totalFunded += p.amount;
        totalLocked += p.amount;

        token.safeTransferFrom(msg.sender, vault, p.amount);
        QlearNoteAccount(payable(vault)).recordHistory(p.buyer, p.amount, 0, "FUNDED", p.orderId);

        registry8004.validationRequest(p.validator, vendorAgentId, p.orderURI, requestHash);

        emit NoteOpened(
            noteId,
            p.orderId,
            p.vendorWallet,
            p.buyer,
            p.refundRecipient,
            vault,
            p.amount,
            p.minValidationScore,
            p.deadline,
            p.schemaHash,
            requestHash
        );
    }

    /// @notice 1-transaction vendor receivable factoring: sell a funded SLA Note to `factor` for `purchasePrice` tUSD8.
    /// @dev `factor` must have approved `purchasePrice` tUSD8 to this contract. Upon passing ERC-8004 validation,
    ///      the full locked face value (`note.amount`) settles directly to the current `ownerOf(noteId)` (`factor`).
    function factorNote(uint256 noteId, address factor, uint256 purchasePrice) external nonReentrant {
        SLANote storage n = _requireFundedNote(noteId);
        address seller = ownerOf(noteId);
        if (msg.sender != seller) revert Unauthorized();
        if (factor == address(0) || factor == seller) revert InvalidFactorRecipient();
        if (purchasePrice == 0 || purchasePrice > n.amount) revert InvalidFactorPrice(purchasePrice, n.amount);

        token.safeTransferFrom(factor, seller, purchasePrice);
        _completeFactoring(n, seller, factor, purchasePrice);
    }

    /// @notice Gasless EIP-3009 1-transaction receivable factoring using `factor`'s signed `receiveWithAuthorization`.
    function factorNoteWithAuthorization(
        uint256 noteId,
        address factor,
        uint256 purchasePrice,
        uint256 validAfter,
        uint256 validBefore,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant {
        SLANote storage n = _requireFundedNote(noteId);
        address seller = ownerOf(noteId);
        if (msg.sender != seller && msg.sender != factor) revert Unauthorized();
        if (factor == address(0) || factor == seller) revert InvalidFactorRecipient();
        if (purchasePrice == 0 || purchasePrice > n.amount) revert InvalidFactorPrice(purchasePrice, n.amount);

        bytes32 nonce = factorAuthorizationNonce(noteId, seller, purchasePrice);
        IERC3009(address(token)).receiveWithAuthorization(
            factor, address(this), purchasePrice, validAfter, validBefore, nonce, v, r, s
        );
        token.safeTransfer(seller, purchasePrice);
        _completeFactoring(n, seller, factor, purchasePrice);
    }

    /// @notice Callback invoked by `QlearERC8004Registry.validationResponse` to settle or auto-chargeback the Note.
    function onValidationResponse(
        bytes32 requestHash,
        uint8 score,
        string calldata,
        bytes32 responseHash,
        string calldata tag
    ) external nonReentrant {
        if (msg.sender != address(registry8004)) revert Unauthorized();

        uint256 noteId = noteIdByRequestHash[requestHash];
        SLANote storage n = _requireFundedNote(noteId);

        n.finalScore = score;
        n.deliveryHash = responseHash;
        n.resolvedAt = uint64(block.timestamp);
        totalLocked -= n.amount;

        if (score >= n.minValidationScore) {
            _settleFundedNote(n, score, responseHash, tag);
        } else {
            _executeChargeback(n, score, responseHash, bytes(tag).length > 0 ? tag : "SLABreach");
        }
    }

    /// @notice Permissionless timeout protection: reclaim locked tUSD8 to `refundRecipient` if vendor misses `deadline`.
    function claimTimeoutChargeback(uint256 noteId) external nonReentrant {
        SLANote storage n = _requireFundedNote(noteId);
        if (block.timestamp <= n.deadline) revert DeadlineNotExpired(n.deadline, block.timestamp);

        n.finalScore = 0;
        n.resolvedAt = uint64(block.timestamp);
        totalLocked -= n.amount;

        _executeChargeback(n, 0, bytes32(0), "DeadlineExceeded");
    }

    function getNote(uint256 noteId) external view returns (SLANote memory) {
        if (noteId == 0 || noteId > totalNotes) revert NoteNotFound(noteId);
        return _notes[noteId];
    }

    function getNoteHistory(uint256 noteId) external view returns (QlearNoteAccount.HistoryEntry[] memory) {
        if (noteId == 0 || noteId > totalNotes) revert NoteNotFound(noteId);
        return QlearNoteAccount(payable(_notes[noteId].vault)).getHistory();
    }

    function _completeFactoring(
        SLANote storage n,
        address seller,
        address factor,
        uint256 purchasePrice
    ) private {
        n.factored = true;
        n.factoredTo = factor;
        n.factorPurchasePrice = purchasePrice;
        _transfer(seller, factor, n.noteId);

        QlearNoteAccount(payable(n.vault)).recordHistory(
            factor, purchasePrice, 0, "FACTORED", keccak256(abi.encode(seller, factor, purchasePrice))
        );
        emit NoteFactored(n.noteId, seller, factor, n.amount, purchasePrice);
    }

    function _settleFundedNote(
        SLANote storage n,
        uint8 score,
        bytes32 responseHash,
        string calldata tag
    ) private {
        n.status = NoteStatus.Settled;
        uint256 noteAmount = n.amount;
        totalSettled += noteAmount;

        address holder = ownerOf(n.noteId);
        uint256 fee = (clearingFeeBps > 0 && feeRecipient != address(0))
            ? (noteAmount * clearingFeeBps) / 10_000
            : 0;
        uint256 payout = noteAmount - fee;
        address vaultAddr = n.vault;

        if (fee > 0) {
            QlearNoteAccount(payable(vaultAddr)).disburseEscrow(
                address(token), feeRecipient, fee, score, "CLEARING_FEE", responseHash
            );
        }
        QlearNoteAccount(payable(vaultAddr)).disburseEscrow(
            address(token), holder, payout, score, "SETTLED", responseHash
        );

        registry8004.recordSLAOutcome(n.vendorAgentId, n.requestHash, true, score, noteAmount, tag);
        emit NoteSettled(n.noteId, n.orderId, holder, vaultAddr, payout, fee, score, responseHash);
    }

    function _executeChargeback(
        SLANote storage n,
        uint8 score,
        bytes32 responseHash,
        string memory reason
    ) private {
        n.status = NoteStatus.ChargebackRefunded;
        totalRefunded += n.amount;

        QlearNoteAccount(payable(n.vault)).disburseEscrow(
            address(token), n.refundRecipient, n.amount, score, "CHARGEBACK_REFUNDED", responseHash
        );

        registry8004.recordSLAOutcome(n.vendorAgentId, n.requestHash, false, score, n.amount, reason);

        if (n.refundRecipient.code.length > 0) {
            try IQlearChargebackReceiver(n.refundRecipient).onChargebackRefund(n.noteId, n.orderId, n.amount) {}
                catch {}
        }

        emit NoteChargebackRefunded(n.noteId, n.orderId, n.refundRecipient, n.vault, n.amount, score, reason);
    }

    function _requireFundedNote(uint256 noteId) private view returns (SLANote storage n) {
        if (noteId == 0 || noteId > totalNotes) revert NoteNotFound(noteId);
        n = _notes[noteId];
        if (n.status != NoteStatus.Funded) revert NoteNotFunded(noteId, n.status);
    }
}
