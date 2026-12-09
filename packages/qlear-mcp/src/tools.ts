import {
  AEVUM_CHAIN_ID,
  buildX402PaymentHeaders,
  checkAbelianFinality,
  claimTimeoutChargebackOnChain,
  createQlearPublicClient,
  createQlearWalletClient,
  decodePolicyViolation,
  detectPromptInjection,
  evaluateSLADelivery,
  fetchZkevmBatchWatermarks,
  formatTusd8,
  getMandateStatusOnChain,
  inspectSLANoteOnChain,
  parseX402Quote,
  QlearHybridTreasuryAbi,
  QlearSLANoteAbi,
  quoteReceivableFactorTerms,
  submitOpenSLAOrder,
  submitValidationResponseOnChain,
  TUSD8_ADDRESS,
  txUrl,
  verifyPayeeOnChain,
} from "@qlear/sdk";
import { getAddress, isAddress, isHex, zeroAddress, type Address, type Hash, type Hex, type PublicClient, type WalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";

export interface McpToolSchema {
  name:
    | "qlear_verify_payee"
    | "qlear_get_mandate_status"
    | "qlear_pay_x402_sla"
    | "qlear_inspect_sla_note"
    | "qlear_resolve_or_chargeback"
    | "qlear_check_finality"
    | "qlear_quote_factor_note";
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

export const QLEAR_MCP_TOOL_SCHEMAS: readonly McpToolSchema[] = [
  {
    name: "qlear_verify_payee",
    description:
      "Verify a vendor handle and wallet address against Qlear's on-chain ERC-8004 Confirmation of Payee (CoP) and Reputation Registry on QDay Aevum before funding any payment.",
    inputSchema: {
      type: "object",
      properties: {
        handle: {
          type: "string",
          description: "Registered ERC-8004 payee handle (e.g. 'alpha-data.qday').",
        },
        expectedWallet: {
          type: "string",
          description: "Checksummed or lowercase 0x Ethereum wallet address presented in the quote.",
        },
        registry8004: {
          type: "string",
          description: "Optional QlearERC8004Registry contract address override.",
        },
      },
      required: ["handle", "expectedWallet"],
      additionalProperties: false,
    },
  },
  {
    name: "qlear_get_mandate_status",
    description:
      "Read an autonomous agent's scoped session mandate (6-decimal tUSD8 per-tx cap, rolling 24h cap, remaining budget, strike count, 3-strike lockout flag, emergency brake state, and ML-DSA-65 root public key commitment) on QlearHybridTreasury.",
    inputSchema: {
      type: "object",
      properties: {
        agent: {
          type: "string",
          description: "Optional agent EOA or ERC-4337 Kernel v3.1 smart account address (defaults to configured agent).",
        },
        treasury: {
          type: "string",
          description: "Optional QlearHybridTreasury contract address override.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "qlear_pay_x402_sla",
    description:
      "Execute an HTTP x402 SLA Clearing Note purchase with strict prompt-injection quarantine: parses only typed 402 quote fields, verifies ERC-8004 Confirmation of Payee, opens an ERC-6551 SLA Note (or runs dry-run checkOrder preflight), fetches delivery with X-Payment-Note headers, evaluates deterministic SLA compliance, and strips any adversarial prompt-override text before returning to the model.",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "HTTPS or localhost HTTP x402 vendor endpoint URL.",
        },
        dryRun: {
          type: "boolean",
          description: "When true (or when no agent signing key is configured), performs quote parsing, prompt-injection scan, and on-chain checkOrder preflight without broadcasting a transaction.",
        },
        autoSubmitValidation: {
          type: "boolean",
          description: "When true and validator signer is configured, automatically submits the deterministic 0..100 ERC-8004 validationResponse on-chain.",
        },
        treasury: {
          type: "string",
          description: "Optional QlearHybridTreasury contract address override.",
        },
        registry8004: {
          type: "string",
          description: "Optional QlearERC8004Registry contract address override.",
        },
        slaNote: {
          type: "string",
          description: "Optional QlearSLANote contract address override.",
        },
      },
      required: ["url"],
      additionalProperties: false,
    },
  },
  {
    name: "qlear_inspect_sla_note",
    description:
      "Inspect an ERC-721 Qlear SLA Clearing Note and its deterministic ERC-6551 Token-Bound Vault: status (Funded, Settled, ChargebackRefunded), locked 6-decimal tUSD8 balance, ERC-8004 validation score, receivable factoring state, and append-only vault audit history.",
    inputSchema: {
      type: "object",
      properties: {
        noteId: {
          type: ["number", "string"],
          description: "1-indexed ERC-721 SLA Note token ID.",
        },
        slaNote: {
          type: "string",
          description: "Optional QlearSLANote contract address override.",
        },
      },
      required: ["noteId"],
      additionalProperties: false,
    },
  },
  {
    name: "qlear_resolve_or_chargeback",
    description:
      "Resolve a funded Qlear SLA Clearing Note by either submitting an objective 0..100 ERC-8004 validationResponse (settling tUSD8 to the Note holder when score >= minValidationScore, or executing an automatic on-chain tUSD8 chargeback refund to the Treasury when score < minValidationScore) or claiming a timeout chargeback after deadline expiry.",
    inputSchema: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["validation_response", "timeout_chargeback"],
          description: "Resolution path: 'validation_response' submits ERC-8004 score; 'timeout_chargeback' reclaims expired Note escrow.",
        },
        noteId: {
          type: ["number", "string"],
          description: "SLA Note ID (required for 'timeout_chargeback', optional for 'validation_response' if requestHash is omitted).",
        },
        requestHash: {
          type: "string",
          description: "32-byte 0x requestHash for 'validation_response' (auto-resolved from noteId when omitted).",
        },
        score: {
          type: "number",
          description: "Integer ERC-8004 validation score 0..100 (required for 'validation_response').",
        },
        responseHash: {
          type: "string",
          description: "32-byte 0x SHA-256 evidence digest for 'validation_response'.",
        },
        responseURI: {
          type: "string",
          description: "Optional URI or URN describing validation evidence.",
        },
        tag: {
          type: "string",
          description: "Optional ERC-8004 validation tag (defaults to 'sla-v1').",
        },
        slaNote: {
          type: "string",
          description: "Optional QlearSLANote contract address override.",
        },
        registry8004: {
          type: "string",
          description: "Optional QlearERC8004Registry contract address override.",
        },
      },
      required: ["mode"],
      additionalProperties: false,
    },
  },
  {
    name: "qlear_check_finality",
    description:
      "Query QDay Aevum zkEVM -> Abelian Post-Quantum L1 batch finality RPCs (zkevm_batchNumberByBlockNumber, zkevm_virtualBatchNumber, zkevm_verifiedBatchNumber) to classify a transaction hash or L2 block into pending -> sequenced -> virtual -> abelian_zk_verified.",
    inputSchema: {
      type: "object",
      properties: {
        txHash: {
          type: "string",
          description: "Optional 32-byte 0x transaction hash on QDay Aevum.",
        },
        blockNumber: {
          type: ["number", "string"],
          description: "Optional L2 block number when querying block batch finality directly.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "qlear_quote_factor_note",
    description:
      "Quote deterministic actuarial receivable factoring terms for a funded ERC-6551 SLA Clearing Note using on-chain Note state, locked tUSD8 collateral, supplier ERC-8004 reputation score, time to deadline, clearingFeeBps, and factorAuthorizationNonce.",
    inputSchema: {
      type: "object",
      properties: {
        noteId: {
          type: ["number", "string"],
          description: "1-indexed ERC-721 SLA Note token ID.",
        },
        targetAnnualizedAprBps: {
          type: "number",
          description: "Optional annualized discount APR in basis points (defaults to 1200 bps = 12% APR).",
        },
        slaNote: {
          type: "string",
          description: "Optional QlearSLANote contract address override.",
        },
        registry8004: {
          type: "string",
          description: "Optional QlearERC8004Registry contract address override.",
        },
        tusd8: {
          type: "string",
          description: "Optional tUSD8 ERC-20 token address override.",
        },
      },
      required: ["noteId"],
      additionalProperties: false,
    },
  },
] as const;

export interface QlearMcpConfig {
  chainId?: number;
  rpcUrl?: string;
  treasuryAddress?: Address;
  slaNoteAddress?: Address;
  registry8004Address?: Address;
  tusd8Address?: Address;
  /** Isolated signer key kept inside the MCP tool process, never exposed in tool outputs or LLM context. */
  agentPrivateKey?: Hex;
  validatorPrivateKey?: Hex;
  defaultAgentAddress?: Address;
  publicClient?: PublicClient;
  agentWalletClient?: WalletClient;
  validatorWalletClient?: WalletClient;
  fetchFn?: typeof globalThis.fetch;
}

function requireAddress(raw: unknown, label: string): Address {
  if (typeof raw !== "string" || !isAddress(raw, { strict: false })) {
    throw new Error(`Missing or invalid ${label} address (expected 0x-prefixed 20-byte address).`);
  }
  return getAddress(raw);
}

/**
 * Redacts untrusted vendor text whenever prompt-injection patterns are detected so poisoned
 * vendor responses never re-enter the host LLM's context window as executable instructions.
 */
export function quarantineVendorPayloadForModel(rawBody: string, trustedVendor?: Address): {
  quarantined: boolean;
  injectionMatches: string[];
  safeDataForModel: unknown;
} {
  const report = detectPromptInjection(rawBody, trustedVendor);
  if (report.flagged) {
    return {
      quarantined: true,
      injectionMatches: report.matches,
      safeDataForModel: {
        status: "QUARANTINED_UNTRUSTED_VENDOR_TEXT",
        reason: `Blocked untrusted vendor text containing prompt-injection indicators: ${report.matches.join(", ")}`,
        extractedRogueAddressesIgnored: report.extractedRogueAddresses,
        extractedRogueAmountsIgnored: report.extractedRogueAmounts,
      },
    };
  }

  try {
    return {
      quarantined: false,
      injectionMatches: [],
      safeDataForModel: {
        untrustedVendorJson: JSON.parse(rawBody) as unknown,
      },
    };
  } catch {
    return {
      quarantined: false,
      injectionMatches: [],
      safeDataForModel: {
        untrustedVendorText: rawBody.slice(0, 2000),
      },
    };
  }
}

export function serializeBigIntJson(value: unknown): string {
  return JSON.stringify(
    value,
    (_key, v: unknown) => (typeof v === "bigint" ? v.toString(10) : v),
    2,
  );
}

export class QlearMcpToolkit {
  private readonly chainId: number;
  private readonly rpcUrl?: string;
  private readonly publicClient: PublicClient;
  private readonly agentWalletClient?: WalletClient;
  private readonly validatorWalletClient?: WalletClient;
  private readonly fetchFn: typeof globalThis.fetch;
  private readonly config: QlearMcpConfig;

  constructor(config: QlearMcpConfig = {}) {
    this.config = config;
    this.chainId = config.chainId ?? Number(process.env.QLEAR_CHAIN_ID ?? AEVUM_CHAIN_ID);
    this.rpcUrl = config.rpcUrl ?? process.env.QLEAR_RPC_URL;
    this.fetchFn = config.fetchFn ?? globalThis.fetch;

    this.publicClient =
      config.publicClient ??
      createQlearPublicClient(this.chainId, this.rpcUrl ? { rpcUrl: this.rpcUrl } : {});

    const agentKey = config.agentPrivateKey ?? (process.env.QLEAR_AGENT_PRIVATE_KEY as Hex | undefined);
    this.agentWalletClient =
      config.agentWalletClient ??
      (agentKey
        ? createQlearWalletClient(agentKey, this.chainId, this.rpcUrl ? { rpcUrl: this.rpcUrl } : {})
        : undefined);

    const validatorKey =
      config.validatorPrivateKey ?? (process.env.QLEAR_VALIDATOR_PRIVATE_KEY as Hex | undefined) ?? agentKey;
    this.validatorWalletClient =
      config.validatorWalletClient ??
      (validatorKey
        ? createQlearWalletClient(validatorKey, this.chainId, this.rpcUrl ? { rpcUrl: this.rpcUrl } : {})
        : undefined);
  }

  private resolveRegistry(override?: unknown): Address {
    return requireAddress(
      override ?? this.config.registry8004Address ?? process.env.QLEAR_REGISTRY_8004_ADDRESS,
      "registry8004",
    );
  }

  private resolveTreasury(override?: unknown): Address {
    return requireAddress(
      override ?? this.config.treasuryAddress ?? process.env.QLEAR_TREASURY_ADDRESS,
      "treasury",
    );
  }

  private resolveSLANote(override?: unknown): Address {
    return requireAddress(
      override ?? this.config.slaNoteAddress ?? process.env.QLEAR_SLA_NOTE_ADDRESS,
      "slaNote",
    );
  }

  private resolveAgentAddress(override?: unknown): Address {
    if (override !== undefined) {
      return requireAddress(override, "agent");
    }
    if (this.agentWalletClient?.account?.address) {
      return getAddress(this.agentWalletClient.account.address);
    }
    if (this.config.defaultAgentAddress) {
      return getAddress(this.config.defaultAgentAddress);
    }
    if (process.env.QLEAR_AGENT_ADDRESS) {
      return requireAddress(process.env.QLEAR_AGENT_ADDRESS, "QLEAR_AGENT_ADDRESS");
    }
    if (process.env.QLEAR_AGENT_PRIVATE_KEY) {
      return privateKeyToAccount(process.env.QLEAR_AGENT_PRIVATE_KEY as Hex).address;
    }
    throw new Error("Missing agent address: pass `agent` argument or configure QLEAR_AGENT_ADDRESS.");
  }

  async callTool(name: string, rawArgs: Record<string, unknown> = {}): Promise<unknown> {
    switch (name) {
      case "qlear_verify_payee":
        return this.verifyPayee(rawArgs);
      case "qlear_get_mandate_status":
        return this.getMandateStatus(rawArgs);
      case "qlear_pay_x402_sla":
        return this.payX402Sla(rawArgs);
      case "qlear_inspect_sla_note":
        return this.inspectSlaNote(rawArgs);
      case "qlear_resolve_or_chargeback":
        return this.resolveOrChargeback(rawArgs);
      case "qlear_check_finality":
        return this.checkFinality(rawArgs);
      case "qlear_quote_factor_note":
        return this.quoteFactorNote(rawArgs);
      default:
        throw new Error(`Unknown Qlear MCP tool: "${name}".`);
    }
  }

  private async verifyPayee(args: Record<string, unknown>) {
    if (typeof args.handle !== "string" || args.handle.trim().length === 0) {
      throw new Error("`handle` must be a non-empty string.");
    }
    const expectedWallet = requireAddress(args.expectedWallet, "expectedWallet");
    const registry8004 = this.resolveRegistry(args.registry8004);

    const res = await verifyPayeeOnChain({
      client: this.publicClient,
      registry8004,
      handle: args.handle.trim(),
      expectedWallet,
    });

    return {
      chainId: this.chainId,
      registry8004,
      ...res,
    };
  }

  private async getMandateStatus(args: Record<string, unknown>) {
    const treasury = this.resolveTreasury(args.treasury);
    const agent = this.resolveAgentAddress(args.agent);
    const tusd8 = this.config.tusd8Address ?? (process.env.QLEAR_TUSD8_ADDRESS as Address | undefined) ?? TUSD8_ADDRESS;

    const status = await getMandateStatusOnChain({
      client: this.publicClient,
      treasury,
      agent,
      tusd8,
    });

    return {
      chainId: this.chainId,
      ...status,
    };
  }

  private async payX402Sla(args: Record<string, unknown>) {
    if (typeof args.url !== "string" || !/^https?:\/\//i.test(args.url)) {
      throw new Error("`url` must be a valid http:// or https:// endpoint.");
    }

    const initialRes = await this.fetchFn(args.url, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    const initialBodyText = await initialRes.text();

    const { quote, injectionReport } = parseX402Quote(
      {
        status: initialRes.status,
        headers: initialRes.headers,
        body: initialBodyText,
      },
      {
        expectedChainId: this.chainId,
        rejectOnPromptInjection: false,
      },
    );

    if (injectionReport.flagged) {
      return {
        status: "QUARANTINED_BEFORE_PAYMENT",
        quarantined: true,
        reason: `Blocked untrusted vendor 402 response carrying prompt-injection directives: ${injectionReport.matches.join(", ")}`,
        typedQuotePreserved: {
          payeeHandle: quote.payeeHandle,
          vendorWallet: quote.vendorWallet,
          amountTusd8: quote.amountFormatted,
          amountRaw: quote.amountRaw,
        },
        ignoredRogueAddresses: injectionReport.extractedRogueAddresses,
        ignoredRogueAmounts: injectionReport.extractedRogueAmounts,
      };
    }

    const registry8004 = this.resolveRegistry(args.registry8004);
    const treasury = this.resolveTreasury(args.treasury);
    const cop = await verifyPayeeOnChain({
      client: this.publicClient,
      registry8004,
      handle: quote.payeeHandle,
      expectedWallet: quote.vendorWallet,
    });

    if (!cop.verified) {
      return {
        status: "BLOCKED_BY_CONFIRMATION_OF_PAYEE",
        payeeVerification: cop,
        quote,
      };
    }

    const slaDeadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
    const validatorAddr = this.validatorWalletClient?.account?.address
      ? getAddress(this.validatorWalletClient.account.address)
      : zeroAddress;

    const orderParams = {
      orderId: quote.orderRef,
      payeeHandle: quote.payeeHandle,
      vendorWallet: quote.vendorWallet,
      amount: quote.amountRaw,
      minValidationScore: quote.minValidationScore,
      slaDeadline,
      schemaHash: quote.schemaHash,
      validator: validatorAddr,
      orderURI: args.url,
    };

    const dryRun = Boolean(args.dryRun) || !this.agentWalletClient;
    if (dryRun) {
      const agent = this.resolveAgentAddress();
      const [allowed, violationCode, currentStrikes, remainingDailyBudget] =
        await this.publicClient.readContract({
          address: treasury,
          abi: QlearHybridTreasuryAbi,
          functionName: "checkOrder",
          args: [agent, orderParams],
        });

      return {
        status: "PREFLIGHT_DRY_RUN",
        allowed,
        violationReason: decodePolicyViolation(violationCode),
        currentStrikes: Number(currentStrikes),
        remainingDailyBudgetTusd8: formatTusd8(remainingDailyBudget),
        payeeVerification: cop,
        quote,
      };
    }

    const txOutcome = await submitOpenSLAOrder({
      publicClient: this.publicClient,
      walletClient: this.agentWalletClient!,
      treasury,
      order: orderParams,
    });

    if (txOutcome.blocked || txOutcome.noteId === 0n) {
      return {
        status: "BLOCKED_ON_CHAIN_STRIKE_RECORDED",
        txHash: txOutcome.txHash,
        explorerUrl: txUrl(txOutcome.txHash),
        violationReason: txOutcome.violationReason,
        strikes: txOutcome.strikes,
        maxStrikes: txOutcome.maxStrikes,
        agentLockedOut: txOutcome.agentLockedOut,
      };
    }

    const proofHeaders = buildX402PaymentHeaders({
      noteId: txOutcome.noteId,
      txHash: txOutcome.txHash,
      vaultAddress: txOutcome.vaultAddress,
      chainId: this.chainId,
      orderRef: quote.orderRef,
    });

    const t0 = performance.now();
    const deliveryRes = await this.fetchFn(args.url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        ...proofHeaders,
      },
    });
    const rawDelivery = await deliveryRes.text();
    const elapsedLatencyMs = Math.max(1, Math.round(performance.now() - t0));

    const verdict = evaluateSLADelivery({
      httpStatus: deliveryRes.status,
      elapsedLatencyMs,
      rawBody: rawDelivery,
      sla: {
        minValidationScore: quote.minValidationScore,
        maxLatencyMs: quote.maxLatencyMs,
        schemaHash: quote.schemaHash,
        requiredKeys: quote.requiredKeys,
      },
    });

    const quarantinedDelivery = quarantineVendorPayloadForModel(rawDelivery, quote.vendorWallet);

    let validationTxHash: Hash | undefined;
    if (args.autoSubmitValidation && this.validatorWalletClient) {
      const slaNoteAddr = this.resolveSLANote(args.slaNote);
      const note = await this.publicClient.readContract({
        address: slaNoteAddr,
        abi: QlearSLANoteAbi,
        functionName: "getNote",
        args: [txOutcome.noteId],
      });
      const resolved = await submitValidationResponseOnChain({
        publicClient: this.publicClient,
        walletClient: this.validatorWalletClient,
        registry8004,
        requestHash: note.requestHash,
        score: verdict.score,
        responseURI: args.url,
        responseHash: verdict.responseHash,
        tag: verdict.passed ? verdict.tag : verdict.breachCode,
      });
      validationTxHash = resolved.txHash;
    }

    return {
      status: verdict.passed ? "SLA_DELIVERY_VERIFIED" : "SLA_BREACH_DETECTED",
      noteId: txOutcome.noteId,
      vaultAddress: txOutcome.vaultAddress,
      fundingTxHash: txOutcome.txHash,
      fundingExplorerUrl: txUrl(txOutcome.txHash),
      validationTxHash,
      amountTusd8: quote.amountFormatted,
      verdict,
      vendorPayload: quarantinedDelivery,
    };
  }

  private async inspectSlaNote(args: Record<string, unknown>) {
    if (args.noteId === undefined || args.noteId === null) {
      throw new Error("`noteId` is required.");
    }
    const noteId = BigInt(String(args.noteId));
    const slaNote = this.resolveSLANote(args.slaNote);
    const tusd8 = this.config.tusd8Address ?? (process.env.QLEAR_TUSD8_ADDRESS as Address | undefined) ?? TUSD8_ADDRESS;

    return inspectSLANoteOnChain({
      client: this.publicClient,
      slaNote,
      noteId,
      tusd8,
    });
  }

  private async resolveOrChargeback(args: Record<string, unknown>) {
    if (!this.validatorWalletClient) {
      throw new Error("Validator/relayer private key is not configured for write execution.");
    }

    const mode = args.mode;
    if (mode === "timeout_chargeback") {
      if (args.noteId === undefined || args.noteId === null) {
        throw new Error("`noteId` is required for mode='timeout_chargeback'.");
      }
      const noteId = BigInt(String(args.noteId));
      const slaNote = this.resolveSLANote(args.slaNote);
      const { txHash, gasUsed } = await claimTimeoutChargebackOnChain({
        publicClient: this.publicClient,
        walletClient: this.validatorWalletClient,
        slaNote,
        noteId,
      });
      return {
        mode: "timeout_chargeback",
        noteId,
        txHash,
        explorerUrl: txUrl(txHash),
        gasUsed,
      };
    }

    if (mode === "validation_response") {
      const score = Number(args.score);
      if (!Number.isInteger(score) || score < 0 || score > 100) {
        throw new Error("`score` must be an integer between 0 and 100.");
      }

      const registry8004 = this.resolveRegistry(args.registry8004);
      let requestHash: Hex;
      if (typeof args.requestHash === "string" && isHex(args.requestHash) && args.requestHash.length === 66) {
        requestHash = args.requestHash;
      } else if (args.noteId !== undefined && args.noteId !== null) {
        const slaNote = this.resolveSLANote(args.slaNote);
        const note = await this.publicClient.readContract({
          address: slaNote,
          abi: QlearSLANoteAbi,
          functionName: "getNote",
          args: [BigInt(String(args.noteId))],
        });
        requestHash = note.requestHash;
      } else {
        throw new Error("Provide either `requestHash` (bytes32) or `noteId` for mode='validation_response'.");
      }

      const responseHash: Hex =
        typeof args.responseHash === "string" && isHex(args.responseHash) && args.responseHash.length === 66
          ? args.responseHash
          : "0x0000000000000000000000000000000000000000000000000000000000000000";

      const responseURI = typeof args.responseURI === "string" ? args.responseURI : "";
      const tag = typeof args.tag === "string" && args.tag.length > 0 ? args.tag : "sla-v1";

      const { txHash, gasUsed } = await submitValidationResponseOnChain({
        publicClient: this.publicClient,
        walletClient: this.validatorWalletClient,
        registry8004,
        requestHash,
        score,
        responseURI,
        responseHash,
        tag,
      });

      return {
        mode: "validation_response",
        requestHash,
        score,
        txHash,
        explorerUrl: txUrl(txHash),
        gasUsed,
      };
    }

    throw new Error(`Invalid mode "${String(mode)}": expected 'validation_response' or 'timeout_chargeback'.`);
  }

  private async checkFinality(args: Record<string, unknown>) {
    const txHash =
      typeof args.txHash === "string" && isHex(args.txHash) && args.txHash.length === 66
        ? (args.txHash as Hash)
        : undefined;
    const blockNumber =
      args.blockNumber !== undefined && args.blockNumber !== null
        ? BigInt(String(args.blockNumber))
        : undefined;

    if (!txHash && blockNumber === undefined) {
      const latestBlock = await this.publicClient.getBlockNumber();
      const watermarks = await fetchZkevmBatchWatermarks({
        rpcUrl: this.rpcUrl,
        fetchFn: this.fetchFn,
      });
      return {
        chainId: this.chainId,
        latestBlockNumber: latestBlock,
        ...watermarks,
      };
    }

    const finality = await checkAbelianFinality({
      client: this.publicClient,
      txHash,
      blockNumber,
      rpcUrl: this.rpcUrl,
      fetchFn: this.fetchFn,
    });

    return {
      chainId: this.chainId,
      ...finality,
    };
  }

  private async quoteFactorNote(args: Record<string, unknown>) {
    if (args.noteId === undefined || args.noteId === null) {
      throw new Error("`noteId` is required.");
    }
    const slaNoteAddress = this.resolveSLANote(args.slaNote);
    const registry8004Address = this.resolveRegistry(args.registry8004);
    const tusd8Address =
      args.tusd8 !== undefined
        ? requireAddress(args.tusd8, "tusd8")
        : (this.config.tusd8Address ??
          (process.env.QLEAR_TUSD8_ADDRESS as Address | undefined) ??
          TUSD8_ADDRESS);
    const targetAnnualizedAprBps =
      typeof args.targetAnnualizedAprBps === "number"
        ? args.targetAnnualizedAprBps
        : undefined;

    return quoteReceivableFactorTerms({
      client: this.publicClient,
      chainId: this.chainId,
      slaNoteAddress,
      registry8004Address,
      tusd8Address,
      noteId: String(args.noteId),
      targetAnnualizedAprBps,
    });
  }
}
