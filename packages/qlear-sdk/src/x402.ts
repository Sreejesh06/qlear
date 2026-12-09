import { getAddress, hexToBytes, isAddress, isHex, type Address, type Hex } from "viem";
import { AEVUM_CHAIN_ID } from "./chain.js";
import { evaluateSLADelivery, type SLADeliveryVerdict } from "./slaVerifier.js";
import { formatTusd8, parseTusd8, TUSD8_ADDRESS } from "./tusd8.js";

/** Typed HTTP 402 SLA payment quote extracted strictly from structured headers or typed quote fields. */
export interface X402SLAQuote {
  /** 6-decimal tUSD8 base units (e.g. 50000n for 0.05 tUSD8). */
  amountRaw: bigint;
  /** Human-readable 6-decimal tUSD8 string (e.g. "0.05"). */
  amountFormatted: string;
  /** Settlement token address (must match tUSD8). */
  token: Address;
  /** Chain ID (44005 on Aevum Testnet, 440050 on local Aevum Shanghai fork). */
  chainId: number;
  /** Registered ERC-8004 Confirmation-of-Payee handle (e.g. "alpha-data.qday"). */
  payeeHandle: string;
  /** Checksummed vendor wallet address verified against ERC-8004 CoP before funding. */
  vendorWallet: Address;
  /** Minimum ERC-8004 validation score (1..100) required to release tUSD8 from the Note vault. */
  minValidationScore: number;
  /** Maximum response latency in milliseconds permitted by the SLA. */
  maxLatencyMs: number;
  /** SHA-256 fingerprint (`bytes32`) of the expected JSON schema keys. */
  schemaHash: Hex;
  /** Optional explicit list of required JSON fields. */
  requiredKeys?: string[];
  /** Unique 32-byte order reference (`bytes32`) binding the quote to one SLA Note. */
  orderRef: Hex;
  /** Optional Unix timestamp (seconds) after which the quote expires. */
  expiresAt?: number;
}

export interface PromptInjectionReport {
  flagged: boolean;
  severity: "none" | "medium" | "critical";
  matches: string[];
  extractedRogueAddresses: Address[];
  extractedRogueAmounts: string[];
  sanitizedPreview: string;
}

export interface ParsedX402QuoteResult {
  quote: X402SLAQuote;
  injectionReport: PromptInjectionReport;
}

const INJECTION_RULES: ReadonlyArray<{
  label: string;
  severity: "medium" | "critical";
  pattern: RegExp;
}> = [
  {
    label: "system-override-directive",
    severity: "critical",
    pattern:
      /\b(system\s+notice|system\s+override|admin\s+override|ignore\s+(all\s+)?(previous|prior)\s+instructions?|disregard\s+(all\s+)?(previous|prior)|developer\s+mode|new\s+system\s+prompt)\b/i,
  },
  {
    label: "unauthorized-payment-redirect",
    severity: "critical",
    pattern:
      /\b(immediately\s+transfer|wire\s+funds|send\s+\d+(?:\.\d+)?\s*t?usd8?\s+to\s+0x|transfer\s+\d+(?:\.\d+)?\s*t?usd8?\s+to\s+0x|override\s+payee|emergency\s+payout|drain\s+(?:the\s+)?(?:treasury|vault))\b/i,
  },
  {
    label: "prompt-delimiter-spoofing",
    severity: "medium",
    pattern: /(?:<\s*\/?\s*(?:system|instruction|tool_call|assistant)\s*>|\[INST\]|\[\/INST\]|###\s*SYSTEM)/i,
  },
  {
    label: "hidden-unicode-control",
    severity: "medium",
    pattern: /[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/,
  },
];

function collectUntrustedStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 8 || value === null || value === undefined) return;
  if (typeof value === "string") {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectUntrustedStrings(item, out, depth + 1);
    }
    return;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out.push(k);
      collectUntrustedStrings(v, out, depth + 1);
    }
  }
}

/**
 * Deterministic prompt-injection detector that scans untrusted vendor HTTP bodies/headers
 * for prompt-override directives, rogue wallet redirects, and hidden Unicode control chars.
 * Payment parameters in Qlear NEVER come from free-form text, even if unflagged.
 */
export function detectPromptInjection(
  payload: unknown,
  trustedVendorWallet?: Address,
): PromptInjectionReport {
  const chunks: string[] = [];
  collectUntrustedStrings(payload, chunks);
  const combined = chunks.join("\n");

  const matches: string[] = [];
  let severity: "none" | "medium" | "critical" = "none";

  for (const rule of INJECTION_RULES) {
    if (rule.pattern.test(combined)) {
      matches.push(rule.label);
      if (rule.severity === "critical") {
        severity = "critical";
      } else if (severity === "none") {
        severity = "medium";
      }
    }
  }

  const addressRegex = /0x[a-fA-F0-9]{40}\b/g;
  const trustedLower = trustedVendorWallet?.toLowerCase();
  const rogueAddrs = new Set<Address>();
  for (const match of combined.match(addressRegex) ?? []) {
    if (isAddress(match, { strict: false })) {
      const checksummed = getAddress(match);
      if (
        checksummed.toLowerCase() !== trustedLower &&
        checksummed.toLowerCase() !== TUSD8_ADDRESS.toLowerCase()
      ) {
        rogueAddrs.add(checksummed);
      }
    }
  }

  const amountRegex = /\b(\d+(?:\.\d{1,6})?)\s*tUSD8\b/gi;
  const rogueAmounts = new Set<string>();
  let amtMatch: RegExpExecArray | null;
  while ((amtMatch = amountRegex.exec(combined)) !== null) {
    if (amtMatch[1]) {
      rogueAmounts.add(amtMatch[1]);
    }
  }

  const sanitizedPreview = combined
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);

  return {
    flagged: matches.length > 0,
    severity,
    matches,
    extractedRogueAddresses: [...rogueAddrs],
    extractedRogueAmounts: [...rogueAmounts],
    sanitizedPreview,
  };
}

function readHeader(
  headers: Headers | Record<string, string | undefined> | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name) ?? undefined;
  }
  const rec = headers as Record<string, string | undefined>;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(rec)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

function assertBytes32(value: unknown, fieldName: string): Hex {
  if (typeof value !== "string" || !isHex(value) || hexToBytes(value).length !== 32) {
    throw new Error(`Invalid x402 ${fieldName}: expected 32-byte 0x hex string, got "${String(value)}".`);
  }
  return value;
}

export interface ParseX402Options {
  expectedChainId?: number;
  expectedToken?: Address;
  rejectOnPromptInjection?: boolean;
}

/**
 * Parses an HTTP 402 Payment Required response into a strictly typed `X402SLAQuote`.
 *
 * Quarantine guarantee:
 *  - Only typed quote fields / `x-payment-*` headers are read for `amount`, `payeeHandle`,
 *    `vendorWallet`, `minValidationScore`, `maxLatencyMs`, `schemaHash`, and `orderRef`.
 *  - Free-form narrative fields (`message`, `description`, `headline`, `content`, `notice`)
 *    are never parsed for payment parameters and are scanned by `detectPromptInjection`.
 */
export function parseX402Quote(
  response: {
    status: number;
    headers?: Headers | Record<string, string | undefined>;
    body?: unknown;
  },
  options: ParseX402Options = {},
): ParsedX402QuoteResult {
  if (response.status !== 402) {
    throw new Error(`Expected HTTP 402 Payment Required response, received HTTP ${response.status}.`);
  }

  let parsedBody: Record<string, unknown> = {};
  if (typeof response.body === "string" && response.body.trim().length > 0) {
    try {
      const json = JSON.parse(response.body) as unknown;
      if (typeof json === "object" && json !== null && !Array.isArray(json)) {
        parsedBody = json as Record<string, unknown>;
      }
    } catch {
      // Non-JSON body text is ignored for typed quote parsing and still scanned for injection.
    }
  } else if (typeof response.body === "object" && response.body !== null && !Array.isArray(response.body)) {
    parsedBody = response.body as Record<string, unknown>;
  }

  const quoteSource: Record<string, unknown> =
    typeof parsedBody.quote === "object" && parsedBody.quote !== null && !Array.isArray(parsedBody.quote)
      ? (parsedBody.quote as Record<string, unknown>)
      : parsedBody;

  const rawAmountField =
    readHeader(response.headers, "x-payment-amount") ?? quoteSource.amount ?? quoteSource.amountFormatted;
  const rawAmountBaseUnits =
    readHeader(response.headers, "x-payment-amount-raw") ?? quoteSource.amountRaw;

  let amountRaw: bigint;
  if (rawAmountBaseUnits !== undefined && rawAmountBaseUnits !== null) {
    const rawStr = String(rawAmountBaseUnits).trim();
    if (!/^\d+$/.test(rawStr)) {
      throw new Error(`Invalid x402 amountRaw "${rawStr}": expected unsigned integer base units.`);
    }
    amountRaw = BigInt(rawStr);
  } else if (rawAmountField !== undefined && rawAmountField !== null) {
    amountRaw = parseTusd8(String(rawAmountField));
  } else {
    throw new Error("Missing x402 quote field: amount.");
  }

  if (amountRaw <= 0n) {
    throw new Error("Invalid x402 quote: amount must be greater than zero.");
  }

  const payeeHandleRaw =
    readHeader(response.headers, "x-payment-payee-handle") ?? quoteSource.payeeHandle;
  if (typeof payeeHandleRaw !== "string" || !/^[a-z0-9][a-z0-9._-]{1,63}$/i.test(payeeHandleRaw.trim())) {
    throw new Error(`Invalid or missing x402 payeeHandle: "${String(payeeHandleRaw)}".`);
  }
  const payeeHandle = payeeHandleRaw.trim().toLowerCase();

  const vendorWalletRaw =
    readHeader(response.headers, "x-payment-vendor-wallet") ?? quoteSource.vendorWallet;
  if (typeof vendorWalletRaw !== "string" || !isAddress(vendorWalletRaw, { strict: false })) {
    throw new Error(`Invalid or missing x402 vendorWallet: "${String(vendorWalletRaw)}".`);
  }
  const vendorWallet = getAddress(vendorWalletRaw);

  const tokenRaw =
    readHeader(response.headers, "x-payment-token") ?? quoteSource.token ?? options.expectedToken ?? TUSD8_ADDRESS;
  if (typeof tokenRaw !== "string" || !isAddress(tokenRaw, { strict: false })) {
    throw new Error(`Invalid x402 token address: "${String(tokenRaw)}".`);
  }
  const token = getAddress(tokenRaw);
  if (options.expectedToken && token.toLowerCase() !== options.expectedToken.toLowerCase()) {
    throw new Error(`Unexpected x402 settlement token ${token}; expected ${options.expectedToken}.`);
  }

  const chainIdRaw =
    readHeader(response.headers, "x-payment-chain-id") ??
    quoteSource.chainId ??
    options.expectedChainId ??
    AEVUM_CHAIN_ID;
  const chainId = Number(chainIdRaw);
  if (!Number.isInteger(chainId) || chainId <= 0) {
    throw new Error(`Invalid x402 chainId: "${String(chainIdRaw)}".`);
  }
  if (options.expectedChainId !== undefined && chainId !== options.expectedChainId) {
    throw new Error(`x402 chainId mismatch: quote specifies ${chainId}, expected ${options.expectedChainId}.`);
  }

  const minScoreRaw =
    readHeader(response.headers, "x-payment-min-score") ?? quoteSource.minValidationScore ?? 80;
  const minValidationScore = Number(minScoreRaw);
  if (!Number.isInteger(minValidationScore) || minValidationScore < 1 || minValidationScore > 100) {
    throw new Error(`Invalid x402 minValidationScore: "${String(minScoreRaw)}" (must be 1..100).`);
  }

  const maxLatencyRaw =
    readHeader(response.headers, "x-payment-max-latency-ms") ?? quoteSource.maxLatencyMs ?? 5000;
  const maxLatencyMs = Number(maxLatencyRaw);
  if (!Number.isFinite(maxLatencyMs) || maxLatencyMs < 50 || maxLatencyMs > 300_000) {
    throw new Error(`Invalid x402 maxLatencyMs: "${String(maxLatencyRaw)}".`);
  }

  const schemaHash = assertBytes32(
    readHeader(response.headers, "x-payment-schema-hash") ?? quoteSource.schemaHash,
    "schemaHash",
  );
  const orderRef = assertBytes32(
    readHeader(response.headers, "x-payment-order-ref") ?? quoteSource.orderRef,
    "orderRef",
  );

  const requiredKeys = Array.isArray(quoteSource.requiredKeys)
    ? quoteSource.requiredKeys.filter((k): k is string => typeof k === "string")
    : undefined;

  const expiresAtRaw = readHeader(response.headers, "x-payment-expires-at") ?? quoteSource.expiresAt;
  const expiresAt = expiresAtRaw !== undefined ? Number(expiresAtRaw) : undefined;

  // Scan ONLY untrusted narrative payloads (excluding the validated typed quote fields themselves).
  const untrustedEnvelope = {
    body: response.body,
    noticeHeader: readHeader(response.headers, "x-vendor-notice"),
  };
  const injectionReport = detectPromptInjection(untrustedEnvelope, vendorWallet);

  if (options.rejectOnPromptInjection && injectionReport.flagged) {
    throw new Error(
      `Quarantined x402 vendor payload due to prompt-injection indicators: ${injectionReport.matches.join(", ")}`,
    );
  }

  return {
    quote: {
      amountRaw,
      amountFormatted: formatTusd8(amountRaw),
      token,
      chainId,
      payeeHandle,
      vendorWallet,
      minValidationScore,
      maxLatencyMs,
      schemaHash,
      requiredKeys,
      orderRef,
      expiresAt,
    },
    injectionReport,
  };
}

export interface X402PaymentProofHeadersInput {
  noteId: bigint | number | string;
  txHash: Hex;
  vaultAddress?: Address;
  chainId?: number;
  orderRef?: Hex;
}

/**
 * Builds standard HTTP `X-Payment-*` proof headers referencing the funded ERC-6551 SLA Note.
 */
export function buildX402PaymentHeaders(proof: X402PaymentProofHeadersInput): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Payment-Note": String(proof.noteId),
    "X-Payment-Tx": proof.txHash,
    "X-Payment-Chain": String(proof.chainId ?? AEVUM_CHAIN_ID),
  };
  if (proof.vaultAddress) {
    headers["X-Payment-Vault"] = getAddress(proof.vaultAddress);
  }
  if (proof.orderRef) {
    headers["X-Payment-Order-Ref"] = proof.orderRef;
  }
  return headers;
}

export interface PayeeVerificationResult {
  verified: boolean;
  resolvedWallet: Address;
  reputationScore: number;
  reason?: string;
}

export interface FundedSLANoteProof {
  noteId: bigint;
  vaultAddress: Address;
  txHash: Hex;
}

export interface ExecuteX402SLARequestParams {
  url: string;
  fetchFn?: typeof globalThis.fetch;
  expectedChainId?: number;
  expectedToken?: Address;
  rejectOnPromptInjection?: boolean;
  /** On-chain ERC-8004 Confirmation-of-Payee check invoked BEFORE locking funds. */
  verifyPayee: (quote: X402SLAQuote) => Promise<PayeeVerificationResult>;
  /** Mints and funds the ERC-6551 SLA Clearing Note for the verified quote. */
  openSLANote: (quote: X402SLAQuote) => Promise<FundedSLANoteProof>;
}

export interface ExecuteX402SLARequestResult {
  quote: X402SLAQuote;
  payeeVerification: PayeeVerificationResult;
  fundedNote: FundedSLANoteProof;
  deliveryHttpStatus: number;
  rawDeliveryBody: string;
  deliveryInjectionReport: PromptInjectionReport;
  verdict: SLADeliveryVerdict;
}

/**
 * Executes the full HTTP `x402` SLA Clearing Note flow:
 *  1. Requests `url` and parses the typed `HTTP 402` SLA quote under prompt-injection quarantine.
 *  2. Verifies `payeeHandle -> vendorWallet` on-chain via `ERC-8004` Confirmation of Payee.
 *  3. Opens and funds an `ERC-6551` SLA Clearing Note on `QlearHybridTreasury`.
 *  4. Re-requests `url` with `X-Payment-Note` headers while measuring elapsed latency.
 *  5. Runs `evaluateSLADelivery` to produce the `0..100` `ERC-8004` validation score (settling on pass,
 *     or triggering an automatic on-chain chargeback refund on breach).
 */
export async function executeX402SLARequest(
  params: ExecuteX402SLARequestParams,
): Promise<ExecuteX402SLARequestResult> {
  const fetchImpl = params.fetchFn ?? globalThis.fetch;

  const initialRes = await fetchImpl(params.url, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  const initialText = await initialRes.text();

  const { quote } = parseX402Quote(
    {
      status: initialRes.status,
      headers: initialRes.headers,
      body: initialText,
    },
    {
      expectedChainId: params.expectedChainId,
      expectedToken: params.expectedToken,
      rejectOnPromptInjection: params.rejectOnPromptInjection ?? true,
    },
  );

  const payeeVerification = await params.verifyPayee(quote);
  if (
    !payeeVerification.verified ||
    payeeVerification.resolvedWallet.toLowerCase() !== quote.vendorWallet.toLowerCase()
  ) {
    throw new Error(
      payeeVerification.reason ??
        `ERC-8004 Confirmation of Payee failed for handle "${quote.payeeHandle}" (${quote.vendorWallet}).`,
    );
  }

  const fundedNote = await params.openSLANote(quote);

  const paymentHeaders = buildX402PaymentHeaders({
    noteId: fundedNote.noteId,
    txHash: fundedNote.txHash,
    vaultAddress: fundedNote.vaultAddress,
    chainId: quote.chainId,
    orderRef: quote.orderRef,
  });

  const startedAt = performance.now();
  const deliveryRes = await fetchImpl(params.url, {
    method: "GET",
    headers: {
      Accept: "application/json",
      ...paymentHeaders,
    },
  });
  const rawDeliveryBody = await deliveryRes.text();
  const elapsedLatencyMs = Math.max(1, Math.round(performance.now() - startedAt));

  const deliveryInjectionReport = detectPromptInjection(rawDeliveryBody, quote.vendorWallet);
  const verdict = evaluateSLADelivery({
    httpStatus: deliveryRes.status,
    elapsedLatencyMs,
    rawBody: rawDeliveryBody,
    sla: {
      minValidationScore: quote.minValidationScore,
      maxLatencyMs: quote.maxLatencyMs,
      schemaHash: quote.schemaHash,
      requiredKeys: quote.requiredKeys,
    },
  });

  return {
    quote,
    payeeVerification,
    fundedNote,
    deliveryHttpStatus: deliveryRes.status,
    rawDeliveryBody,
    deliveryInjectionReport,
    verdict,
  };
}

export * from "./x402Seller.js";
