import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from "viem";

export function explainError(error: unknown): string {
  const full = error instanceof Error ? `${error.message} | ${collectErrorText(error)}` : collectErrorText(error);
  if (!full) return "Operation failed. Inspect RPC response and retry.";

  const duplicateRpc = /same RPC endpoint as existing network for chain \w+ \('([^']*)'\)/.exec(full);
  if (duplicateRpc) {
    return `Wallet already stores network "${duplicateRpc[1]}" with the same RPC URL. Select or edit that network in your wallet.`;
  }
  if (/already pending|-32002/i.test(full)) {
    return "MetaMask already has a connection prompt open — open the MetaMask extension/sidepanel to approve or cancel it, then retry.";
  }
  if (/User rejected|4001|rejected the request/i.test(full)) {
    return "Request cancelled in wallet. No changes were made.";
  }

  if (/MissingMLDSA65QuantumSeal/i.test(full)) {
    return "Reverted with MissingMLDSA65QuantumSeal: root treasury mutation requires a valid FIPS 204 ML-DSA-65 signature matching pqcPublicKeyHash.";
  }
  if (/TreasuryFrozen|BrakeActive|Frozen/i.test(full)) {
    return "Treasury fast-freeze brake is active. Unfreezing requires an ML-DSA-65 quantum-sealed authorization.";
  }
  if (/AgentLockedOut/i.test(full)) {
    return "Agent session mandate is locked after reaching 3/3 policy strikes.";
  }
  if (/MandateExpired/i.test(full)) {
    return "Agent session mandate has passed validUntil.";
  }

  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) {
      return "Request cancelled in wallet. No transaction was broadcast.";
    }
    const revert = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const errName = revert.data?.errorName;
      if (errName) return `Contract reverted with ${errName}.`;
      if (revert.reason) return `Contract reverted: ${revert.reason}`;
    }
    if (/insufficient funds/i.test(error.message)) {
      return "Insufficient tQDAY for gas on this account. Switch to gasless EIP-3009 relay or Local Fork 440050.";
    }
    return error.shortMessage || error.message;
  }

  return error instanceof Error ? error.message : full;
}

function collectErrorText(err: unknown, depth = 0): string {
  if (!err || typeof err !== "object" || depth > 5) return "";
  const obj = err as {
    message?: unknown;
    details?: unknown;
    shortMessage?: unknown;
    cause?: unknown;
    data?: { message?: unknown; errorName?: unknown; cause?: unknown };
  };
  return [
    obj.message,
    obj.shortMessage,
    obj.details,
    obj.data?.errorName,
    obj.data?.message,
    collectErrorText(obj.cause, depth + 1),
    collectErrorText(obj.data?.cause, depth + 1),
  ]
    .filter((item): item is string => typeof item === "string" && item.length > 0)
    .join(" | ");
}
