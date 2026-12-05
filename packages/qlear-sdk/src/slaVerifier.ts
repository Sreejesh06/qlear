import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, type Hex } from "viem";

export type SLABreachCode =
  | "NONE"
  | "HTTP_ERROR"
  | "EMPTY_PAYLOAD"
  | "MALFORMED_JSON"
  | "SCHEMA_MISMATCH"
  | "LATENCY_EXCEEDED";

export interface SLARequirements {
  /** Minimum ERC-8004 validation score (1..100) required to settle tUSD8 to the Note holder. */
  minValidationScore: number;
  /** Maximum end-to-end delivery latency in milliseconds. */
  maxLatencyMs: number;
  /** Optional expected SHA-256 fingerprint (0x-prefixed 32-byte hex) of sorted top-level JSON schema keys. */
  schemaHash?: Hex;
  /** Optional explicit list of top-level keys that must exist and hold non-null values. */
  requiredKeys?: readonly string[];
}

export interface SLADeliveryEvaluationInput {
  httpStatus: number;
  elapsedLatencyMs: number;
  rawBody: string | Uint8Array;
  sla: SLARequirements;
  tag?: string;
}

export interface SLADeliveryVerdict {
  /** Integer score 0..100 ready for ERC-8004 `validationResponse(requestHash, score, ...)`. */
  score: number;
  /** True when `score >= sla.minValidationScore`; false triggers automatic on-chain SLA chargeback. */
  passed: boolean;
  /** Concise deterministic diagnostic reason. */
  reason: string;
  /** Machine-readable failure classification. */
  breachCode: SLABreachCode;
  /** SHA-256 hash of the raw response payload (`bytes32` for ERC-8004 `responseHash`). */
  responseHash: Hex;
  /** Computed SHA-256 fingerprint of sorted top-level JSON keys when body is valid JSON. */
  computedSchemaHash: Hex | null;
  /** Measured delivery latency in milliseconds. */
  elapsedLatencyMs: number;
  /** ERC-8004 validation tag (defaults to `"sla-v1"`). */
  tag: string;
}

const ZERO_BYTES32: Hex = "0x0000000000000000000000000000000000000000000000000000000000000000";

/**
 * Computes the SHA-256 digest (`0x`-prefixed 32-byte hex) of arbitrary payload bytes or UTF-8 string.
 */
export function computePayloadSha256(payload: string | Uint8Array): Hex {
  const bytes = typeof payload === "string" ? new TextEncoder().encode(payload) : payload;
  return bytesToHex(sha256(bytes));
}

/**
 * Computes the canonical SHA-256 schema hash for a sorted set of required JSON object keys.
 */
export function computeSchemaHash(keys: readonly string[]): Hex {
  const canonical = JSON.stringify([...new Set(keys)].sort());
  return computePayloadSha256(canonical);
}

function isNonEmptyValue(val: unknown): boolean {
  if (val === null || val === undefined) return false;
  if (typeof val === "string" && val.trim().length === 0) return false;
  if (typeof val === "number" && !Number.isFinite(val)) return false;
  return true;
}

/**
 * Deterministically evaluates an HTTP `x402` or B2B delivery payload against SLA terms
 * and produces a 0..100 `ERC-8004` `ValidationRegistry` verdict.
 */
export function evaluateSLADelivery(input: SLADeliveryEvaluationInput): SLADeliveryVerdict {
  const tag = input.tag ?? "sla-v1";
  const elapsed = Math.max(0, Math.round(input.elapsedLatencyMs));
  const minScore = Math.min(100, Math.max(1, Math.round(input.sla.minValidationScore)));
  const maxLatencyMs = Math.max(1, Math.round(input.sla.maxLatencyMs));

  const bodyBytes =
    typeof input.rawBody === "string" ? new TextEncoder().encode(input.rawBody) : input.rawBody;
  const bodyText =
    typeof input.rawBody === "string" ? input.rawBody : new TextDecoder().decode(input.rawBody);
  const responseHash = bodyBytes.length > 0 ? computePayloadSha256(bodyBytes) : ZERO_BYTES32;

  if (input.httpStatus < 200 || input.httpStatus >= 300) {
    return {
      score: 0,
      passed: false,
      reason: `HttpStatusError: vendor returned HTTP ${input.httpStatus} (expected 2xx)`,
      breachCode: "HTTP_ERROR",
      responseHash,
      computedSchemaHash: null,
      elapsedLatencyMs: elapsed,
      tag,
    };
  }

  if (bodyText.trim().length === 0) {
    return {
      score: 0,
      passed: false,
      reason: "EmptyPayload: response body is empty",
      breachCode: "EMPTY_PAYLOAD",
      responseHash,
      computedSchemaHash: null,
      elapsedLatencyMs: elapsed,
      tag,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return {
      score: 10,
      passed: 10 >= minScore,
      reason: "MalformedJson: response body is truncated or invalid JSON",
      breachCode: "MALFORMED_JSON",
      responseHash,
      computedSchemaHash: null,
      elapsedLatencyMs: elapsed,
      tag,
    };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      score: 10,
      passed: 10 >= minScore,
      reason: "MalformedJson: expected top-level JSON object",
      breachCode: "MALFORMED_JSON",
      responseHash,
      computedSchemaHash: null,
      elapsedLatencyMs: elapsed,
      tag,
    };
  }

  const record = parsed as Record<string, unknown>;
  const presentKeys = Object.keys(record);
  const nonNullKeys = presentKeys.filter((k) => isNonEmptyValue(record[k]));
  const computedSchemaHash = computeSchemaHash(nonNullKeys);

  if (presentKeys.length === 0) {
    return {
      score: 12,
      passed: 12 >= minScore,
      reason: "SchemaMismatch: JSON object contains zero fields",
      breachCode: "SCHEMA_MISMATCH",
      responseHash,
      computedSchemaHash,
      elapsedLatencyMs: elapsed,
      tag,
    };
  }

  if (input.sla.requiredKeys && input.sla.requiredKeys.length > 0) {
    const missing = input.sla.requiredKeys.filter((key) => !isNonEmptyValue(record[key]));
    if (missing.length > 0) {
      return {
        score: 12,
        passed: 12 >= minScore,
        reason: `SchemaMismatch: missing or null required fields [${missing.join(", ")}]`,
        breachCode: "SCHEMA_MISMATCH",
        responseHash,
        computedSchemaHash,
        elapsedLatencyMs: elapsed,
        tag,
      };
    }
  }

  const expectedHash = input.sla.schemaHash?.toLowerCase();
  if (expectedHash && expectedHash !== ZERO_BYTES32) {
    const allKeysHash = computeSchemaHash(presentKeys).toLowerCase();
    const validKeysHash = computedSchemaHash.toLowerCase();
    const allFieldsNonEmpty = nonNullKeys.length === presentKeys.length;
    if (validKeysHash !== expectedHash && !(allFieldsNonEmpty && allKeysHash === expectedHash)) {
      return {
        score: 12,
        passed: 12 >= minScore,
        reason: `SchemaMismatch: computed schemaHash ${computedSchemaHash} != expected ${input.sla.schemaHash}`,
        breachCode: "SCHEMA_MISMATCH",
        responseHash,
        computedSchemaHash,
        elapsedLatencyMs: elapsed,
        tag,
      };
    }
  }

  if (elapsed > maxLatencyMs) {
    const overrunRatio = (elapsed - maxLatencyMs) / maxLatencyMs;
    const rawLatencyScore = Math.round(70 - overrunRatio * 50);
    const boundedScore = Math.max(20, Math.min(minScore - 1, rawLatencyScore));
    return {
      score: boundedScore,
      passed: boundedScore >= minScore,
      reason: `LatencyExceeded: delivery took ${elapsed}ms (SLA max ${maxLatencyMs}ms)`,
      breachCode: "LATENCY_EXCEEDED",
      responseHash,
      computedSchemaHash,
      elapsedLatencyMs: elapsed,
      tag,
    };
  }

  return {
    score: 100,
    passed: 100 >= minScore,
    reason: `SLAVerified: HTTP ${input.httpStatus}, schemaHash matched, latency ${elapsed}ms <= ${maxLatencyMs}ms`,
    breachCode: "NONE",
    responseHash,
    computedSchemaHash,
    elapsedLatencyMs: elapsed,
    tag,
  };
}
