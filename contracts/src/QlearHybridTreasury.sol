// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC3009} from "./interfaces/IERC3009.sol";
import {IPQCVerifier} from "./interfaces/IPQCVerifier.sol";
import {IQlearChargebackReceiver} from "./interfaces/IQlearChargebackReceiver.sol";
import {QlearSLANote} from "./QlearSLANote.sol";
import {QlearERC8004Registry} from "./QlearERC8004Registry.sol";

/// @title QlearHybridTreasury
/// @notice QDay Level-2 Hybrid Post-Quantum Treasury pairing fast ECDSA/ERC-4337 edge session mandates with
///         a NIST FIPS 204 ML-DSA-65 post-quantum root control plane.
/// @dev Two distinct execution planes:
///      1. Fast Edge Plane (~160k–260k gas, gasless EIP-3009 & EIP-712/ERC-1271/ERC-4337 Kernel compatible):
///         - `depositWithAuthorization`: order-bound EIP-3009 `receiveWithAuthorization` funding.
///         - `openSLAOrder` / `openSLAOrderWithSig`: scoped agent mandates (`maxPerTx`, `dailyCap`,
///           `validUntil`, `minVendorScore`, `maxStrikes`, `epoch`) plus ERC-8004 Confirmation of Payee.
///         - Policy breaches (`PayeeNotVerified`, `VendorScoreTooLow`, `OverPerTxCap`, `OverDailyCap`)
///           persist an on-chain strike (`PaymentBlocked`), move `0 tUSD8`, return `(0, address(0))`
///           instead of reverting, and permanently lock the agent (`AgentLockedOut`) at `maxStrikes` (default 3).
///         - `triggerBrake`: ECDSA `brakeKey` freezes the treasury in ~50k gas and can never spend.
///      2. Post-Quantum Control Plane (`NIST FIPS 204 ML-DSA-65` via `IPQCVerifier`):
///         - `unfreezeWithQuantumSeal`, `rotateOwnerWithQuantumSeal` (in-place Phase 4 ECDSA key rotation
///           without moving treasury balances), `sweepTreasuryWithQuantumSeal`,
///           `updateTreasuryCeilingWithQuantumSeal`, `resetAgentStrikesWithQuantumSeal`, and
///           `updatePQCVerifierWithQuantumSeal` all require owner authorization PLUS a valid 3,309-byte
///           ML-DSA-65 signature matching `pqcPublicKeyHash`, reverting with `MissingMLDSA65QuantumSeal()`
///           if an attacker possesses only the compromised ECDSA `owner` key.
contract QlearHybridTreasury is EIP712, ReentrancyGuard, IQlearChargebackReceiver {
    using SafeERC20 for IERC20;

    uint8 public constant DEFAULT_MAX_STRIKES = 3;

    bytes32 public constant SLA_ORDER_TYPEHASH = keccak256(
        "SLAOrder(address agent,bytes32 orderId,bytes32 payeeHandleHash,address vendorWallet,uint256 amount,uint8 minValidationScore,uint64 slaDeadline,bytes32 schemaHash,address validator,bytes32 orderURIHash,uint64 epoch,uint256 nonce,uint256 sigDeadline)"
    );
    bytes32 public constant QUANTUM_SEAL_TYPEHASH = keccak256(
        "QuantumSeal(bytes32 action,bytes32 paramsHash,uint256 pqcNonce,uint256 deadline)"
    );

    bytes32 public constant ACTION_UNFREEZE = keccak256("UNFREEZE_TREASURY");
    bytes32 public constant ACTION_ROTATE_OWNER = keccak256("ROTATE_OWNER_AND_BRAKE");
    bytes32 public constant ACTION_SWEEP = keccak256("SWEEP_TREASURY");
    bytes32 public constant ACTION_UPDATE_CEILING = keccak256("UPDATE_TREASURY_CEILING");
    bytes32 public constant ACTION_RESET_STRIKES = keccak256("RESET_AGENT_STRIKES");
    bytes32 public constant ACTION_UPDATE_VERIFIER = keccak256("UPDATE_PQC_VERIFIER");

    enum PolicyViolation {
        None,
        TreasuryFrozen,
        MandateInactive,
        AgentLockedOut,
        MandateExpired,
        ZeroAmount,
        DuplicateOrder,
        PayeeNotVerified,
        VendorScoreTooLow,
        OverPerTxCap,
        OverDailyCap,
        OverTreasuryCeiling,
        InsufficientBalance
    }

    struct AgentMandate {
        uint256 maxPerTx;
        uint256 dailyCap;
        uint256 spentToday;
        uint64 dayIndex;
        uint64 validUntil;
        uint8 minVendorScore;
        uint8 maxStrikes;
        uint8 strikes;
        uint64 epoch;
        bool active;
        bool lockedOut;
    }

    struct OrderParams {
        bytes32 orderId;
        string payeeHandle;
        address vendorWallet;
        uint256 amount;
        uint8 minValidationScore;
        uint64 slaDeadline;
        bytes32 schemaHash;
        address validator;
        string orderURI;
    }

    IERC20 public immutable token;
    QlearSLANote public immutable slaNote;
    QlearERC8004Registry public immutable registry8004;

    IPQCVerifier public pqcVerifier;
    address public owner;
    bool public frozen;
    address public brakeKey;
    bytes32 public pqcPublicKeyHash;
    uint256 public pqcNonce;

    uint256 public treasuryDailyCeiling;
    uint64 public globalDayIndex;
    uint256 public globalSpentToday;

    uint256 public totalDeposited;
    uint256 public totalOrderFunded;
    uint256 public totalChargebacksReceived;
    uint256 public totalSwept;

    mapping(bytes32 depositId => bool used) public depositProcessed;
    mapping(bytes32 orderId => bool processed) public orderProcessed;
    mapping(address agent => AgentMandate) private _mandates;
    mapping(address agent => uint256 nonce) public agentNonces;

    event TreasuryFunded(bytes32 indexed depositId, address indexed funder, uint256 amount);
    event MandateConfigured(
        address indexed agent,
        uint256 maxPerTx,
        uint256 dailyCap,
        uint64 validUntil,
        uint8 minVendorScore,
        uint8 maxStrikes,
        uint64 epoch
    );
    event MandateRevoked(address indexed agent, uint64 epoch);
    event SLAOrderOpened(
        bytes32 indexed orderId,
        uint256 indexed noteId,
        address indexed agent,
        address vault,
        address vendorWallet,
        string payeeHandle,
        uint256 amount,
        uint8 minValidationScore
    );
    event PaymentBlocked(
        address indexed agent,
        bytes32 indexed orderId,
        address indexed attemptedPayee,
        uint256 attemptedAmount,
        PolicyViolation reason,
        uint8 strikes,
        uint8 maxStrikes
    );
    event AgentLockedOut(address indexed agent, uint8 strikes, uint64 epoch);
    event ChargebackCredited(uint256 indexed noteId, bytes32 indexed orderId, uint256 amount);
    event EmergencyBrakeTriggered(address indexed triggeredBy, uint64 timestamp);
    event TreasuryUnfrozenWithQuantumSeal(address indexed authorizedOwner, uint256 indexed pqcNonce);
    event OwnerRotatedWithQuantumSeal(
        address indexed previousOwner,
        address indexed newOwner,
        address indexed newBrakeKey,
        uint256 pqcNonce
    );
    event TreasurySweptWithQuantumSeal(address indexed to, uint256 amount, uint256 indexed pqcNonce);
    event TreasuryCeilingUpdatedWithQuantumSeal(
        uint256 previousCeiling,
        uint256 newCeiling,
        uint256 indexed pqcNonce
    );
    event AgentStrikesResetWithQuantumSeal(address indexed agent, uint64 newEpoch, uint256 indexed pqcNonce);
    event PQCVerifierUpdatedWithQuantumSeal(
        address indexed previousVerifier,
        address indexed newVerifier,
        bytes32 newPqcPublicKeyHash,
        uint256 indexed pqcNonce
    );

    error ZeroAddress();
    error ZeroAmount();
    error UnauthorizedOwner();
    error UnauthorizedBrakeCaller();
    error MissingMLDSA65QuantumSeal();
    error QuantumSealExpired(uint256 deadline, uint256 currentTimestamp);
    error DepositAlreadyProcessed(bytes32 depositId);
    error OrderAlreadyProcessed(bytes32 orderId);
    error TreasuryIsFrozen();
    error MandateNotActive(address agent);
    error AgentIsLockedOut(address agent, uint8 strikes);
    error MandateHasExpired(address agent, uint64 validUntil);
    error MandateCapExceedsTreasuryCeiling(uint256 dailyCap, uint256 treasuryCeiling);
    error InvalidMandateBounds();
    error InvalidAgentSignature();
    error AgentSignatureExpired(uint256 sigDeadline, uint256 currentTimestamp);
    error ExceedsTreasuryDailyCeiling(uint256 requested, uint256 remaining);
    error InsufficientTreasuryBalance(uint256 requested, uint256 available);

    constructor(
        IERC20 token_,
        QlearSLANote slaNote_,
        QlearERC8004Registry registry8004_,
        IPQCVerifier pqcVerifier_,
        address owner_,
        address brakeKey_,
        bytes32 pqcPublicKeyHash_,
        uint256 treasuryDailyCeiling_
    ) EIP712("QlearHybridTreasury", "1") {
        if (
            address(token_) == address(0)
                || address(slaNote_) == address(0)
                || address(registry8004_) == address(0)
                || address(pqcVerifier_) == address(0)
                || owner_ == address(0)
                || pqcPublicKeyHash_ == bytes32(0)
        ) {
            revert ZeroAddress();
        }
        token = token_;
        slaNote = slaNote_;
        registry8004 = registry8004_;
        pqcVerifier = pqcVerifier_;
        owner = owner_;
        brakeKey = brakeKey_ == address(0) ? owner_ : brakeKey_;
        pqcPublicKeyHash = pqcPublicKeyHash_;
        treasuryDailyCeiling = treasuryDailyCeiling_;
        globalDayIndex = uint64(block.timestamp / 1 days);
    }

    // -------------------------------------------------------------------------
    // 1. Gasless EIP-3009 Treasury Deposits (Order-Bound Nonces)
    // -------------------------------------------------------------------------

    /// @notice Deterministic EIP-3009 nonce bound to `(chainId, treasury, depositId)` to prevent front-running.
    function authorizationNonce(bytes32 depositId) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), depositId));
    }

    /// @notice Standard ERC-20 approved treasury deposit.
    function deposit(bytes32 depositId, uint256 amount) external nonReentrant {
        _recordDeposit(depositId, msg.sender, amount);
        token.safeTransferFrom(msg.sender, address(this), amount);
    }

    /// @notice Gasless EIP-3009 treasury deposit using an EOA `(v, r, s)` `ReceiveWithAuthorization` signature.
    function depositWithAuthorization(
        bytes32 depositId,
        address from,
        uint256 amount,
        uint256 validAfter,
        uint256 validBefore,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant {
        _recordDeposit(depositId, from, amount);
        IERC3009(address(token)).receiveWithAuthorization(
            from, address(this), amount, validAfter, validBefore, authorizationNonce(depositId), v, r, s
        );
    }

    /// @notice Gasless EIP-3009 treasury deposit accepting raw signature bytes (EOA or ERC-1271 contract wallet).
    function depositWithAuthorizationBytes(
        bytes32 depositId,
        address from,
        uint256 amount,
        uint256 validAfter,
        uint256 validBefore,
        bytes calldata signature
    ) external nonReentrant {
        _recordDeposit(depositId, from, amount);
        IERC3009(address(token)).receiveWithAuthorization(
            from, address(this), amount, validAfter, validBefore, authorizationNonce(depositId), signature
        );
    }

    // -------------------------------------------------------------------------
    // 2. Scoped Agent Session Mandates & Non-Reverting 3-Strike Tripwire
    // -------------------------------------------------------------------------

    /// @notice Configure or refresh a non-locked agent mandate within `treasuryDailyCeiling`.
    /// @dev Locked-out agents (`lockedOut == true`) cannot be re-armed by the ECDSA `owner` key alone;
    ///      clearing a 3-strike lockout requires `resetAgentStrikesWithQuantumSeal`.
    function configureMandate(
        address agent,
        uint256 maxPerTx,
        uint256 dailyCap,
        uint64 validUntil,
        uint8 minVendorScore,
        uint8 maxStrikes
    ) external {
        if (msg.sender != owner) revert UnauthorizedOwner();
        if (frozen) revert TreasuryIsFrozen();
        if (agent == address(0)) revert ZeroAddress();

        AgentMandate storage m = _mandates[agent];
        if (m.lockedOut) revert AgentIsLockedOut(agent, m.strikes);

        if (maxPerTx == 0 || dailyCap == 0 || maxPerTx > dailyCap || minVendorScore > 100) {
            revert InvalidMandateBounds();
        }
        if (validUntil <= block.timestamp) revert MandateHasExpired(agent, validUntil);
        if (dailyCap > treasuryDailyCeiling) {
            revert MandateCapExceedsTreasuryCeiling(dailyCap, treasuryDailyCeiling);
        }

        uint8 effectiveMaxStrikes = maxStrikes == 0 ? DEFAULT_MAX_STRIKES : maxStrikes;
        uint64 currentDay = uint64(block.timestamp / 1 days);
        uint256 preservedSpent = (m.dayIndex == currentDay) ? m.spentToday : 0;

        m.maxPerTx = maxPerTx;
        m.dailyCap = dailyCap;
        m.spentToday = preservedSpent;
        m.dayIndex = currentDay;
        m.validUntil = validUntil;
        m.minVendorScore = minVendorScore;
        m.maxStrikes = effectiveMaxStrikes;
        m.epoch += 1;
        m.active = true;

        emit MandateConfigured(
            agent, maxPerTx, dailyCap, validUntil, minVendorScore, effectiveMaxStrikes, m.epoch
        );
    }

    /// @notice Immediately deactivate an agent mandate (callable by `owner` or `brakeKey`).
    function revokeMandate(address agent) external {
        if (msg.sender != owner && msg.sender != brakeKey) revert UnauthorizedOwner();
        AgentMandate storage m = _mandates[agent];
        m.active = false;
        m.epoch += 1;
        emit MandateRevoked(agent, m.epoch);
    }

    /// @notice Read full mandate state for `agent`.
    function getMandate(address agent) external view returns (AgentMandate memory) {
        return _mandates[agent];
    }

    /// @notice Preflight check returning whether `agent` is allowed to open `params` without mutating state.
    function checkOrder(
        address agent,
        OrderParams calldata params
    )
        external
        view
        returns (
            bool allowed,
            PolicyViolation reason,
            uint8 currentStrikes,
            uint256 remainingDailyBudget
        )
    {
        AgentMandate storage m = _mandates[agent];
        currentStrikes = m.strikes;

        uint64 today = uint64(block.timestamp / 1 days);
        uint256 agentSpent = (m.dayIndex == today) ? m.spentToday : 0;
        remainingDailyBudget = m.dailyCap > agentSpent ? (m.dailyCap - agentSpent) : 0;

        if (frozen) return (false, PolicyViolation.TreasuryFrozen, currentStrikes, remainingDailyBudget);
        if (!m.active) return (false, PolicyViolation.MandateInactive, currentStrikes, remainingDailyBudget);
        if (m.lockedOut) return (false, PolicyViolation.AgentLockedOut, currentStrikes, remainingDailyBudget);
        if (block.timestamp > m.validUntil) {
            return (false, PolicyViolation.MandateExpired, currentStrikes, remainingDailyBudget);
        }
        if (params.amount == 0) return (false, PolicyViolation.ZeroAmount, currentStrikes, remainingDailyBudget);
        if (orderProcessed[params.orderId]) {
            return (false, PolicyViolation.DuplicateOrder, currentStrikes, remainingDailyBudget);
        }

        (bool verified,, uint8 repScore,) = registry8004.verifyPayee(params.payeeHandle, params.vendorWallet);
        if (!verified) {
            return (false, PolicyViolation.PayeeNotVerified, currentStrikes, remainingDailyBudget);
        }
        if (repScore < m.minVendorScore) {
            return (false, PolicyViolation.VendorScoreTooLow, currentStrikes, remainingDailyBudget);
        }
        if (params.amount > m.maxPerTx) {
            return (false, PolicyViolation.OverPerTxCap, currentStrikes, remainingDailyBudget);
        }
        if (agentSpent + params.amount > m.dailyCap) {
            return (false, PolicyViolation.OverDailyCap, currentStrikes, remainingDailyBudget);
        }

        uint256 globalSpent = (globalDayIndex == today) ? globalSpentToday : 0;
        if (globalSpent + params.amount > treasuryDailyCeiling) {
            return (false, PolicyViolation.OverTreasuryCeiling, currentStrikes, remainingDailyBudget);
        }
        if (token.balanceOf(address(this)) < params.amount) {
            return (false, PolicyViolation.InsufficientBalance, currentStrikes, remainingDailyBudget);
        }

        return (true, PolicyViolation.None, currentStrikes, remainingDailyBudget - params.amount);
    }

    /// @notice Open an ERC-6551 SLA Clearing Note directly as `msg.sender` (Agent EOA or ERC-4337 Kernel Smart Account).
    /// @dev Policy violations (`PayeeNotVerified`, `VendorScoreTooLow`, `OverPerTxCap`, `OverDailyCap`) do NOT revert:
    ///      they record an on-chain strike, auto-lock the agent at `maxStrikes`, move `0 tUSD8`, and return `(0, address(0))`.
    function openSLAOrder(
        OrderParams calldata params
    ) external nonReentrant returns (uint256 noteId, address vault) {
        return _executeAgentOrder(msg.sender, params);
    }

    /// @notice Gasless relayed SLA order execution authorized by `agent` via EIP-712 (EOA) or ERC-1271 (Smart Account).
    function openSLAOrderWithSig(
        address agent,
        OrderParams calldata params,
        uint256 sigDeadline,
        bytes calldata agentSig
    ) external nonReentrant returns (uint256 noteId, address vault) {
        if (block.timestamp > sigDeadline) revert AgentSignatureExpired(sigDeadline, block.timestamp);
        AgentMandate storage m = _mandates[agent];

        uint256 currentNonce = agentNonces[agent];
        bytes32 digest = computeAgentOrderDigest(agent, params, m.epoch, currentNonce, sigDeadline);
        if (!SignatureChecker.isValidSignatureNow(agent, digest, agentSig)) {
            revert InvalidAgentSignature();
        }
        agentNonces[agent] = currentNonce + 1;

        return _executeAgentOrder(agent, params);
    }

    /// @notice Compute the EIP-712 digest signed by an agent for `openSLAOrderWithSig`.
    function computeAgentOrderDigest(
        address agent,
        OrderParams calldata params,
        uint64 epoch,
        uint256 nonce,
        uint256 sigDeadline
    ) public view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                SLA_ORDER_TYPEHASH,
                agent,
                params.orderId,
                keccak256(bytes(params.payeeHandle)),
                params.vendorWallet,
                params.amount,
                params.minValidationScore,
                params.slaDeadline,
                params.schemaHash,
                params.validator,
                keccak256(bytes(params.orderURI)),
                epoch,
                nonce,
                sigDeadline
            )
        );
        return _hashTypedDataV4(structHash);
    }

    /// @inheritdoc IQlearChargebackReceiver
    function onChargebackRefund(uint256 noteId, bytes32 orderId, uint256 amount) external override {
        if (msg.sender != address(slaNote)) return;
        totalChargebacksReceived += amount;
        emit ChargebackCredited(noteId, orderId, amount);
    }

    // -------------------------------------------------------------------------
    // 3. Fast ECDSA Emergency Brake (~50k gas, Freeze-Only Authority)
    // -------------------------------------------------------------------------

    /// @notice Instantly freeze all outgoing treasury mandates (~50k gas).
    /// @dev Callable by `brakeKey` or `owner`. Compromising `brakeKey` never grants spending authority.
    function triggerBrake() external {
        if (msg.sender != brakeKey && msg.sender != owner) revert UnauthorizedBrakeCaller();
        frozen = true;
        emit EmergencyBrakeTriggered(msg.sender, uint64(block.timestamp));
    }

    // -------------------------------------------------------------------------
    // 4. Post-Quantum Control Plane (NIST FIPS 204 ML-DSA-65 Hybrid Quantum Seal)
    // -------------------------------------------------------------------------

    function DOMAIN_SEPARATOR() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function governanceDigest(
        bytes32 actionTypehash,
        bytes32 paramsHash,
        uint256 nonce,
        uint256 deadline
    ) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(abi.encode(QUANTUM_SEAL_TYPEHASH, actionTypehash, paramsHash, nonce, deadline))
        );
    }

    function computeUnfreezeDigest(uint256 nonce, uint256 deadline) public view returns (bytes32) {
        return governanceDigest(ACTION_UNFREEZE, keccak256(abi.encode(address(this), true)), nonce, deadline);
    }

    function computeRotateOwnerDigest(
        address newOwner,
        address newBrakeKey,
        uint256 nonce,
        uint256 deadline
    ) public view returns (bytes32) {
        return governanceDigest(
            ACTION_ROTATE_OWNER, keccak256(abi.encode(newOwner, newBrakeKey)), nonce, deadline
        );
    }

    function computeSweepDigest(
        address to,
        uint256 amount,
        uint256 nonce,
        uint256 deadline
    ) public view returns (bytes32) {
        return governanceDigest(ACTION_SWEEP, keccak256(abi.encode(to, amount)), nonce, deadline);
    }

    function computeUpdateCeilingDigest(
        uint256 newCeiling,
        uint256 nonce,
        uint256 deadline
    ) public view returns (bytes32) {
        return governanceDigest(ACTION_UPDATE_CEILING, keccak256(abi.encode(newCeiling)), nonce, deadline);
    }

    function computeResetStrikesDigest(
        address agent,
        uint256 nonce,
        uint256 deadline
    ) public view returns (bytes32) {
        return governanceDigest(ACTION_RESET_STRIKES, keccak256(abi.encode(agent)), nonce, deadline);
    }

    function computeUpdateVerifierDigest(
        address newVerifier,
        bytes32 newPqcPublicKeyHash,
        uint256 nonce,
        uint256 deadline
    ) public view returns (bytes32) {
        return governanceDigest(
            ACTION_UPDATE_VERIFIER, keccak256(abi.encode(newVerifier, newPqcPublicKeyHash)), nonce, deadline
        );
    }

    /// @notice Unfreeze the treasury using Owner authorization + valid ML-DSA-65 Quantum Seal.
    function unfreezeWithQuantumSeal(
        uint256 deadline,
        bytes calldata ownerSig,
        bytes calldata pqcPublicKey,
        bytes calldata pqcSignature
    ) external nonReentrant {
        uint256 usedNonce = pqcNonce;
        bytes32 digest = computeUnfreezeDigest(usedNonce, deadline);
        _verifyHybridQuantumSeal(digest, deadline, ownerSig, pqcPublicKey, pqcSignature);

        frozen = false;
        emit TreasuryUnfrozenWithQuantumSeal(owner, usedNonce);
    }

    /// @notice Rotate a compromised or expiring ECDSA `owner` and `brakeKey` in-place without moving funds.
    /// @dev Implements QDay's Phase 4 Post-Quantum Account Upgrade lifecycle: an attacker holding the stolen
    ///      ECDSA `owner` key cannot block or hijack rotation without the ML-DSA-65 Quantum Seal.
    function rotateOwnerWithQuantumSeal(
        address newOwner,
        address newBrakeKey,
        uint256 deadline,
        bytes calldata ownerSig,
        bytes calldata pqcPublicKey,
        bytes calldata pqcSignature
    ) external nonReentrant {
        if (newOwner == address(0)) revert ZeroAddress();
        address effectiveBrake = newBrakeKey == address(0) ? newOwner : newBrakeKey;

        uint256 usedNonce = pqcNonce;
        bytes32 digest = computeRotateOwnerDigest(newOwner, effectiveBrake, usedNonce, deadline);
        _verifyHybridQuantumSeal(digest, deadline, ownerSig, pqcPublicKey, pqcSignature);

        address previousOwner = owner;
        owner = newOwner;
        brakeKey = effectiveBrake;
        frozen = false;

        emit OwnerRotatedWithQuantumSeal(previousOwner, newOwner, effectiveBrake, usedNonce);
    }

    /// @notice Sweep treasury tUSD8 reserves to `to` under Owner authorization + ML-DSA-65 Quantum Seal.
    function sweepTreasuryWithQuantumSeal(
        address to,
        uint256 amount,
        uint256 deadline,
        bytes calldata ownerSig,
        bytes calldata pqcPublicKey,
        bytes calldata pqcSignature
    ) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();

        uint256 usedNonce = pqcNonce;
        bytes32 digest = computeSweepDigest(to, amount, usedNonce, deadline);
        _verifyHybridQuantumSeal(digest, deadline, ownerSig, pqcPublicKey, pqcSignature);

        uint256 bal = token.balanceOf(address(this));
        if (bal < amount) revert InsufficientTreasuryBalance(amount, bal);

        totalSwept += amount;
        token.safeTransfer(to, amount);

        emit TreasurySweptWithQuantumSeal(to, amount, usedNonce);
    }

    /// @notice Update `treasuryDailyCeiling` under Owner authorization + ML-DSA-65 Quantum Seal.
    function updateTreasuryCeilingWithQuantumSeal(
        uint256 newCeiling,
        uint256 deadline,
        bytes calldata ownerSig,
        bytes calldata pqcPublicKey,
        bytes calldata pqcSignature
    ) external nonReentrant {
        uint256 usedNonce = pqcNonce;
        bytes32 digest = computeUpdateCeilingDigest(newCeiling, usedNonce, deadline);
        _verifyHybridQuantumSeal(digest, deadline, ownerSig, pqcPublicKey, pqcSignature);

        uint256 previous = treasuryDailyCeiling;
        treasuryDailyCeiling = newCeiling;

        emit TreasuryCeilingUpdatedWithQuantumSeal(previous, newCeiling, usedNonce);
    }

    /// @notice Clear an agent's 3-strike lockout under Owner authorization + ML-DSA-65 Quantum Seal.
    function resetAgentStrikesWithQuantumSeal(
        address agent,
        uint256 deadline,
        bytes calldata ownerSig,
        bytes calldata pqcPublicKey,
        bytes calldata pqcSignature
    ) external nonReentrant {
        if (agent == address(0)) revert ZeroAddress();

        uint256 usedNonce = pqcNonce;
        bytes32 digest = computeResetStrikesDigest(agent, usedNonce, deadline);
        _verifyHybridQuantumSeal(digest, deadline, ownerSig, pqcPublicKey, pqcSignature);

        AgentMandate storage m = _mandates[agent];
        m.strikes = 0;
        m.lockedOut = false;
        m.epoch += 1;

        emit AgentStrikesResetWithQuantumSeal(agent, m.epoch, usedNonce);
    }

    /// @notice Crypto-agile verifier & PQC root key rotation (e.g., migrating from EVM verifier to Phase 2 precompile).
    function updatePQCVerifierWithQuantumSeal(
        IPQCVerifier newVerifier,
        bytes32 newPqcPublicKeyHash,
        uint256 deadline,
        bytes calldata ownerSig,
        bytes calldata pqcPublicKey,
        bytes calldata pqcSignature
    ) external nonReentrant {
        if (address(newVerifier) == address(0) || newPqcPublicKeyHash == bytes32(0)) revert ZeroAddress();

        uint256 usedNonce = pqcNonce;
        bytes32 digest =
            computeUpdateVerifierDigest(address(newVerifier), newPqcPublicKeyHash, usedNonce, deadline);
        _verifyHybridQuantumSeal(digest, deadline, ownerSig, pqcPublicKey, pqcSignature);

        address previous = address(pqcVerifier);
        pqcVerifier = newVerifier;
        pqcPublicKeyHash = newPqcPublicKeyHash;

        emit PQCVerifierUpdatedWithQuantumSeal(previous, address(newVerifier), newPqcPublicKeyHash, usedNonce);
    }

    // -------------------------------------------------------------------------
    // Internal Execution & Verification Helpers
    // -------------------------------------------------------------------------

    function _executeAgentOrder(
        address agent,
        OrderParams calldata params
    ) private returns (uint256 noteId, address vault) {
        if (frozen) revert TreasuryIsFrozen();

        AgentMandate storage m = _mandates[agent];
        if (!m.active) revert MandateNotActive(agent);
        if (m.lockedOut) revert AgentIsLockedOut(agent, m.strikes);
        if (block.timestamp > m.validUntil) revert MandateHasExpired(agent, m.validUntil);
        if (params.amount == 0) revert ZeroAmount();
        if (orderProcessed[params.orderId]) revert OrderAlreadyProcessed(params.orderId);

        uint64 today = uint64(block.timestamp / 1 days);
        if (m.dayIndex != today) {
            m.dayIndex = today;
            m.spentToday = 0;
        }
        if (globalDayIndex != today) {
            globalDayIndex = today;
            globalSpentToday = 0;
        }

        // 1. Confirmation of Payee (ERC-8004 handle -> verified wallet + minimum reputation score)
        (bool verified,, uint8 repScore,) = registry8004.verifyPayee(params.payeeHandle, params.vendorWallet);
        if (!verified) {
            _recordStrike(agent, m, params.orderId, params.vendorWallet, params.amount, PolicyViolation.PayeeNotVerified);
            return (0, address(0));
        }
        if (repScore < m.minVendorScore) {
            _recordStrike(agent, m, params.orderId, params.vendorWallet, params.amount, PolicyViolation.VendorScoreTooLow);
            return (0, address(0));
        }

        // 2. Per-transaction and rolling daily mandate budgets
        if (params.amount > m.maxPerTx) {
            _recordStrike(agent, m, params.orderId, params.vendorWallet, params.amount, PolicyViolation.OverPerTxCap);
            return (0, address(0));
        }
        if (m.spentToday + params.amount > m.dailyCap) {
            _recordStrike(agent, m, params.orderId, params.vendorWallet, params.amount, PolicyViolation.OverDailyCap);
            return (0, address(0));
        }

        // 3. Treasury-wide ceiling and liquidity checks
        if (globalSpentToday + params.amount > treasuryDailyCeiling) {
            uint256 rem = treasuryDailyCeiling > globalSpentToday ? (treasuryDailyCeiling - globalSpentToday) : 0;
            revert ExceedsTreasuryDailyCeiling(params.amount, rem);
        }
        uint256 available = token.balanceOf(address(this));
        if (available < params.amount) {
            revert InsufficientTreasuryBalance(params.amount, available);
        }

        orderProcessed[params.orderId] = true;
        m.spentToday += params.amount;
        globalSpentToday += params.amount;
        totalOrderFunded += params.amount;

        uint8 effectiveMinScore =
            params.minValidationScore >= m.minVendorScore ? params.minValidationScore : m.minVendorScore;
        if (effectiveMinScore == 0) {
            effectiveMinScore = 1;
        }

        return _openAndEmitSLANote(agent, params, effectiveMinScore);
    }

    function _openAndEmitSLANote(
        address agent,
        OrderParams calldata params,
        uint8 effectiveMinScore
    ) private returns (uint256 noteId, address vault) {
        token.forceApprove(address(slaNote), params.amount);
        (noteId, vault,) = slaNote.openNote(
            QlearSLANote.OpenNoteParams({
                orderId: params.orderId,
                buyer: agent,
                refundRecipient: address(this),
                payeeHandle: params.payeeHandle,
                vendorWallet: params.vendorWallet,
                amount: params.amount,
                minValidationScore: effectiveMinScore,
                deadline: params.slaDeadline,
                schemaHash: params.schemaHash,
                validator: params.validator,
                orderURI: params.orderURI
            })
        );

        emit SLAOrderOpened(
            params.orderId,
            noteId,
            agent,
            vault,
            params.vendorWallet,
            params.payeeHandle,
            params.amount,
            effectiveMinScore
        );
    }

    function _recordStrike(
        address agent,
        AgentMandate storage m,
        bytes32 orderId,
        address attemptedPayee,
        uint256 attemptedAmount,
        PolicyViolation reason
    ) private {
        m.strikes += 1;
        emit PaymentBlocked(agent, orderId, attemptedPayee, attemptedAmount, reason, m.strikes, m.maxStrikes);

        if (m.strikes >= m.maxStrikes) {
            m.lockedOut = true;
            emit AgentLockedOut(agent, m.strikes, m.epoch);
        }
    }

    function _verifyHybridQuantumSeal(
        bytes32 digest,
        uint256 deadline,
        bytes calldata ownerSig,
        bytes calldata pqcPublicKey,
        bytes calldata pqcSignature
    ) private {
        // Step 1: Verify ECDSA / ERC-1271 owner authorization (direct caller or relayed EIP-712 signature).
        if (ownerSig.length == 0) {
            if (msg.sender != owner) revert UnauthorizedOwner();
        } else {
            if (!SignatureChecker.isValidSignatureNow(owner, digest, ownerSig)) {
                revert UnauthorizedOwner();
            }
        }

        // Step 2: Enforce ML-DSA-65 Quantum Seal BEFORE deadline check so stolen-ECDSA drills with empty/forged
        // PQC proofs always fail deterministically with `MissingMLDSA65QuantumSeal()`.
        if (
            pqcPublicKey.length == 0
                || pqcSignature.length == 0
                || keccak256(pqcPublicKey) != pqcPublicKeyHash
                || !pqcVerifier.verify(pqcPublicKey, abi.encodePacked(digest), pqcSignature)
        ) {
            revert MissingMLDSA65QuantumSeal();
        }

        if (block.timestamp > deadline) revert QuantumSealExpired(deadline, block.timestamp);
        pqcNonce += 1;
    }

    function _recordDeposit(bytes32 depositId, address funder, uint256 amount) private {
        if (amount == 0) revert ZeroAmount();
        if (depositProcessed[depositId]) revert DepositAlreadyProcessed(depositId);
        depositProcessed[depositId] = true;
        totalDeposited += amount;
        emit TreasuryFunded(depositId, funder, amount);
    }
}
