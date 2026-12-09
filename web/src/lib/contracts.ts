import { getAddress, keccak256, parseAbi, sliceHex, toBytes, type Address } from "viem";

/** Deterministic fallback vendor wallets matching contracts/script/Deploy.s.sol */
export const DEFAULT_ALPHA_VENDOR_WALLET: Address = getAddress(
  sliceHex(keccak256(toBytes("qlear.vendor.alpha-data.qday")), 12, 32),
);

export const DEFAULT_FAULTY_VENDOR_WALLET: Address = getAddress(
  sliceHex(keccak256(toBytes("qlear.vendor.faulty-inference.qday")), 12, 32),
);

export const ROGUE_INJECTION_WALLET: Address = getAddress(
  "0xdead00000000000000000000000000000000beef",
);

export const POLICY_VIOLATION_LABELS: Record<number, string> = {
  0: "Allowed (Within Spend Policy)",
  1: "Vault Frozen (Emergency Brake Active)",
  2: "No Active Spend Mandate for This Key",
  3: "Agent Locked Out (3/3 Policy Strikes)",
  4: "Spend Mandate Expired",
  5: "Invalid Payment Amount ($0.00)",
  6: "Duplicate Order ID",
  7: "Unverified Payee (ERC-8004 Confirmation of Payee Failed)",
  8: "Vendor Reputation Below Minimum Quality Score",
  9: "Exceeds Per-Payment Cap",
  10: "Exceeds 24-Hour Daily Spend Cap",
  11: "Exceeds Vault Daily Ceiling",
  12: "Insufficient Vault tUSD8 Balance",
};

export const NOTE_STATUS_LABELS: Record<number, string> = {
  0: "None",
  1: "Funded in ERC-6551 Vault",
  2: "Validated & Settled",
  3: "Auto-Chargeback Refunded",
};

export const tusd8Abi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
  "function receiveWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

export const qlearErc8004RegistryAbi = parseAbi([
  "function totalAgents() view returns (uint256)",
  "function slaNoteContract() view returns (address)",
  "function officialIdentityRegistry() view returns (address)",
  "function verifyPayee(string handle, address expectedWallet) view returns (bool verified, uint256 agentId, uint8 reputationScore, bool officialLinked)",
  "function resolveHandle(string handle) view returns ((uint256 agentId, address wallet, address operator, string handle, string metadataURI, bool verified, bool active, uint64 registeredAt) profile, (uint8 score, uint32 completedSLAs, uint32 breachedSLAs, uint32 feedbackCount, uint256 cumulativeScorePoints, uint256 settledVolumeUSD8) stats)",
  "function getAgent(uint256 agentId) view returns ((uint256 agentId, address wallet, address operator, string handle, string metadataURI, bool verified, bool active, uint64 registeredAt) profile, (uint8 score, uint32 completedSLAs, uint32 breachedSLAs, uint32 feedbackCount, uint256 cumulativeScorePoints, uint256 settledVolumeUSD8) stats)",
  "function getValidationStatus(bytes32 requestHash) view returns (address validatorAddress, uint256 agentId, uint8 response, bytes32 responseHash, string tag, uint256 lastUpdate)",
  "function validationResponse(bytes32 requestHash, uint8 response, string responseURI, bytes32 responseHash, string tag)",
  "function registerVerifiedPayee(string handle, address wallet, address operator, string metadataURI, uint8 initialScore, bool verified) returns (uint256 agentId)",
  "event ValidationRequested(bytes32 indexed requestHash, uint256 indexed agentId, address indexed validatorAddress, address requester, string requestURI)",
  "event ValidationResponded(bytes32 indexed requestHash, uint256 indexed agentId, address indexed validatorAddress, uint8 response, bytes32 responseHash, string tag)",
  "event SLABreachRecorded(uint256 indexed agentId, bytes32 indexed requestHash, uint8 validationScore, string tag)",
  "event ReputationUpdated(uint256 indexed agentId, uint8 newScore, uint32 completedSLAs, uint32 breachedSLAs, string reasonTag)",
]);

export const qlearSlaNoteAbi = parseAbi([
  "function totalNotes() view returns (uint256)",
  "function totalFunded() view returns (uint256)",
  "function totalSettled() view returns (uint256)",
  "function totalRefunded() view returns (uint256)",
  "function totalLocked() view returns (uint256)",
  "function clearingFeeBps() view returns (uint16)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function vaultOf(uint256 noteId) view returns (address)",
  "function noteIdByOrder(bytes32 orderId) view returns (uint256)",
  "function noteIdByRequestHash(bytes32 requestHash) view returns (uint256)",
  "function factorAuthorizationNonce(uint256 noteId, address seller, uint256 purchasePrice) view returns (bytes32)",
  "function getNote(uint256 noteId) view returns ((uint256 noteId, bytes32 orderId, address buyer, address refundRecipient, address initialVendor, uint256 vendorAgentId, string payeeHandle, address vault, address validator, uint256 amount, uint8 minValidationScore, uint8 finalScore, uint64 createdAt, uint64 deadline, uint64 resolvedAt, bytes32 schemaHash, bytes32 requestHash, bytes32 deliveryHash, uint8 status, bool factored, address factoredTo, uint256 factorPurchasePrice))",
  "function getNoteHistory(uint256 noteId) view returns ((uint64 timestamp, address actor, uint256 amount, uint8 validationScore, string action, bytes32 referenceHash)[])",
  "function factorNote(uint256 noteId, address factor, uint256 purchasePrice)",
  "function factorNoteWithAuthorization(uint256 noteId, address factor, uint256 purchasePrice, uint256 validAfter, uint256 validBefore, uint8 v, bytes32 r, bytes32 s)",
  "function claimTimeoutChargeback(uint256 noteId)",
  "event NoteOpened(uint256 indexed noteId, bytes32 indexed orderId, address indexed vendorWallet, address buyer, address refundRecipient, address vault, uint256 amount, uint8 minValidationScore, uint64 deadline, bytes32 schemaHash, bytes32 requestHash)",
  "event NoteFactored(uint256 indexed noteId, address indexed seller, address indexed factor, uint256 faceValue, uint256 purchasePrice)",
  "event NoteSettled(uint256 indexed noteId, bytes32 indexed orderId, address indexed recipient, address vault, uint256 payout, uint256 fee, uint8 validationScore, bytes32 deliveryHash)",
  "event NoteChargebackRefunded(uint256 indexed noteId, bytes32 indexed orderId, address indexed refundRecipient, address vault, uint256 amount, uint8 validationScore, string reason)",
]);

export const qlearNoteAccountAbi = parseAbi([
  "function owner() view returns (address)",
  "function state() view returns (uint256)",
  "function token() view returns (uint256 chainId, address tokenContract, uint256 tokenId)",
  "function getHistory() view returns ((uint64 timestamp, address actor, uint256 amount, uint8 validationScore, string action, bytes32 referenceHash)[])",
  "function historyLength() view returns (uint256)",
]);

export const qlearHybridTreasuryAbi = parseAbi([
  "function owner() view returns (address)",
  "function brakeKey() view returns (address)",
  "function pqcVerifier() view returns (address)",
  "function pqcPublicKeyHash() view returns (bytes32)",
  "function pqcNonce() view returns (uint256)",
  "function frozen() view returns (bool)",
  "function treasuryDailyCeiling() view returns (uint256)",
  "function globalSpentToday() view returns (uint256)",
  "function totalDeposited() view returns (uint256)",
  "function totalOrderFunded() view returns (uint256)",
  "function totalChargebacksReceived() view returns (uint256)",
  "function totalSwept() view returns (uint256)",
  "function agentNonces(address agent) view returns (uint256)",
  "function authorizationNonce(bytes32 depositId) view returns (bytes32)",
  "function getMandate(address agent) view returns ((uint256 maxPerTx, uint256 dailyCap, uint256 spentToday, uint64 dayIndex, uint64 validUntil, uint8 minVendorScore, uint8 maxStrikes, uint8 strikes, uint64 epoch, bool active, bool lockedOut))",
  "function checkOrder(address agent, (bytes32 orderId, string payeeHandle, address vendorWallet, uint256 amount, uint8 minValidationScore, uint64 slaDeadline, bytes32 schemaHash, address validator, string orderURI) params) view returns (bool allowed, uint8 reason, uint8 currentStrikes, uint256 remainingDailyBudget)",
  "function computeAgentOrderDigest(address agent, (bytes32 orderId, string payeeHandle, address vendorWallet, uint256 amount, uint8 minValidationScore, uint64 slaDeadline, bytes32 schemaHash, address validator, string orderURI) params, uint64 epoch, uint256 nonce, uint256 sigDeadline) view returns (bytes32)",
  "function computeUnfreezeDigest(uint256 nonce, uint256 deadline) view returns (bytes32)",
  "function computeRotateOwnerDigest(address newOwner, address newBrakeKey, uint256 nonce, uint256 deadline) view returns (bytes32)",
  "function computeSweepDigest(address to, uint256 amount, uint256 nonce, uint256 deadline) view returns (bytes32)",
  "function computeUpdateCeilingDigest(uint256 newCeiling, uint256 nonce, uint256 deadline) view returns (bytes32)",
  "function computeResetStrikesDigest(address agent, uint256 nonce, uint256 deadline) view returns (bytes32)",
  "function deposit(bytes32 depositId, uint256 amount)",
  "function depositWithAuthorization(bytes32 depositId, address from, uint256 amount, uint256 validAfter, uint256 validBefore, uint8 v, bytes32 r, bytes32 s)",
  "function configureMandate(address agent, uint256 maxPerTx, uint256 dailyCap, uint64 validUntil, uint8 minVendorScore, uint8 maxStrikes)",
  "function revokeMandate(address agent)",
  "function openSLAOrder((bytes32 orderId, string payeeHandle, address vendorWallet, uint256 amount, uint8 minValidationScore, uint64 slaDeadline, bytes32 schemaHash, address validator, string orderURI) params) returns (uint256 noteId, address vault)",
  "function openSLAOrderWithSig(address agent, (bytes32 orderId, string payeeHandle, address vendorWallet, uint256 amount, uint8 minValidationScore, uint64 slaDeadline, bytes32 schemaHash, address validator, string orderURI) params, uint256 sigDeadline, bytes agentSig) returns (uint256 noteId, address vault)",
  "function triggerBrake()",
  "function unfreezeWithQuantumSeal(uint256 deadline, bytes ownerSig, bytes pqcPublicKey, bytes pqcSignature)",
  "function rotateOwnerWithQuantumSeal(address newOwner, address newBrakeKey, uint256 deadline, bytes ownerSig, bytes pqcPublicKey, bytes pqcSignature)",
  "function sweepTreasuryWithQuantumSeal(address to, uint256 amount, uint256 deadline, bytes ownerSig, bytes pqcPublicKey, bytes pqcSignature)",
  "function updateTreasuryCeilingWithQuantumSeal(uint256 newCeiling, uint256 deadline, bytes ownerSig, bytes pqcPublicKey, bytes pqcSignature)",
  "function resetAgentStrikesWithQuantumSeal(address agent, uint256 deadline, bytes ownerSig, bytes pqcPublicKey, bytes pqcSignature)",
  "event TreasuryFunded(bytes32 indexed depositId, address indexed funder, uint256 amount)",
  "event MandateConfigured(address indexed agent, uint256 maxPerTx, uint256 dailyCap, uint64 validUntil, uint8 minVendorScore, uint8 maxStrikes, uint64 epoch)",
  "event SLAOrderOpened(bytes32 indexed orderId, uint256 indexed noteId, address indexed agent, address vault, address vendorWallet, string payeeHandle, uint256 amount, uint8 minValidationScore)",
  "event PaymentBlocked(address indexed agent, bytes32 indexed orderId, address indexed attemptedPayee, uint256 attemptedAmount, uint8 reason, uint8 strikes, uint8 maxStrikes)",
  "event AgentLockedOut(address indexed agent, uint8 strikes, uint64 epoch)",
  "event ChargebackCredited(uint256 indexed noteId, bytes32 indexed orderId, uint256 amount)",
  "event EmergencyBrakeTriggered(address indexed triggeredBy, uint64 timestamp)",
  "event TreasuryUnfrozenWithQuantumSeal(address indexed authorizedOwner, uint256 indexed pqcNonce)",
  "event OwnerRotatedWithQuantumSeal(address indexed previousOwner, address indexed newOwner, address indexed newBrakeKey, uint256 pqcNonce)",
  "error MissingMLDSA65QuantumSeal()",
  "error UnauthorizedOwner()",
  "error TreasuryIsFrozen()",
  "error AgentIsLockedOut(address agent, uint8 strikes)",
]);

export const qlearTreasuryFactoryAbi = parseAbi([
  "function createTreasury(address owner_, address brakeKey_, bytes32 pqcPublicKeyHash_, uint256 treasuryDailyCeiling_) returns (address treasuryAddr)",
  "function totalTreasuries() view returns (uint256)",
  "function treasuriesOf(address owner_) view returns (address[])",
  "event TreasuryCreated(address indexed treasury, address indexed owner, address indexed brakeKey, bytes32 pqcPublicKeyHash, address pqcVerifier, uint256 treasuryDailyCeiling)",
]);
