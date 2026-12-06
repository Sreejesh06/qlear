"use client";

import {
  encodeEthActMLDSA65Calldata,
  generateMLDSA65FromSeed,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  signMLDSA65Hex,
  verifyMLDSA65,
  type ByteInput,
  type MLDSA65Keypair,
} from "@qlear/sdk/pqc";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { bytesToHex, hexToBytes, isHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { OFFICIAL_MLDSA65_VERIFIER } from "./chains";

const SESSION_STORAGE_KEY = "qlear:ephemeral-session-v1";

export interface EphemeralEcdsaIdentity {
  address: Address;
  privateKey: Hex;
}

export interface BrowserSessionBundle {
  cfoOwner: EphemeralEcdsaIdentity;
  agentSession: EphemeralEcdsaIdentity;
  rotatedOwner: EphemeralEcdsaIdentity;
  pqc: MLDSA65Keypair;
  sessionTreasuryByChain: Record<string, Address>;
}

export interface OnChainPqcCheck {
  valid: boolean;
  rawWord: Hex | null;
  verifierAddress: Address;
  elapsedMs: number;
  error?: string;
}

interface SessionKeysContextValue {
  ready: boolean;
  bundle: BrowserSessionBundle | null;
  regenerateKeys: () => void;
  recordSessionTreasury: (chainId: number, treasury: Address) => void;
  signDigestWithQuantumSeal: (digestHex: Hex) => Hex;
  verifyLocalMldsa65: (pubHex: Hex, msgBytes: ByteInput, sigHex: Hex) => boolean;
  verifyLiveEvmMldsa65: (
    rpcUrl: string,
    pubHex: Hex,
    msgBytes: ByteInput,
    sigHex: Hex,
  ) => Promise<OnChainPqcCheck>;
}

const SessionKeysContext = createContext<SessionKeysContextValue | null>(null);

interface StoredSessionState {
  cfoKey: Hex;
  agentKey: Hex;
  rotatedKey: Hex;
  pqcSeed: Hex;
  sessionTreasuryByChain?: Record<string, Address>;
}

function buildBundleFromState(stored: StoredSessionState): BrowserSessionBundle {
  const cfoAcct = privateKeyToAccount(stored.cfoKey);
  const agentAcct = privateKeyToAccount(stored.agentKey);
  const rotatedAcct = privateKeyToAccount(stored.rotatedKey);
  const pqc = generateMLDSA65FromSeed(stored.pqcSeed);

  return {
    cfoOwner: { address: cfoAcct.address, privateKey: stored.cfoKey },
    agentSession: { address: agentAcct.address, privateKey: stored.agentKey },
    rotatedOwner: { address: rotatedAcct.address, privateKey: stored.rotatedKey },
    pqc,
    sessionTreasuryByChain: stored.sessionTreasuryByChain ?? {},
  };
}

function freshStoredState(): StoredSessionState {
  const seed = new Uint8Array(32);
  globalThis.crypto.getRandomValues(seed);
  return {
    cfoKey: generatePrivateKey(),
    agentKey: generatePrivateKey(),
    rotatedKey: generatePrivateKey(),
    pqcSeed: bytesToHex(seed),
    sessionTreasuryByChain: {},
  };
}

export function SessionKeysProvider({ children }: { children: ReactNode }) {
  const [bundle, setBundle] = useState<BrowserSessionBundle | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let loaded: StoredSessionState | null = null;
    try {
      const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredSessionState>;
        if (
          parsed.cfoKey &&
          isHex(parsed.cfoKey) &&
          parsed.agentKey &&
          isHex(parsed.agentKey) &&
          parsed.rotatedKey &&
          isHex(parsed.rotatedKey) &&
          parsed.pqcSeed &&
          isHex(parsed.pqcSeed) &&
          hexToBytes(parsed.pqcSeed).length === 32
        ) {
          loaded = {
            cfoKey: parsed.cfoKey,
            agentKey: parsed.agentKey,
            rotatedKey: parsed.rotatedKey,
            pqcSeed: parsed.pqcSeed,
            sessionTreasuryByChain: parsed.sessionTreasuryByChain ?? {},
          };
        }
      }
    } catch {
      loaded = null;
    }

    const active = loaded ?? freshStoredState();
    try {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(active));
    } catch {
      // Ignore storage limits
    }
    setBundle(buildBundleFromState(active));
    setReady(true);
  }, []);

  const regenerateKeys = useCallback(() => {
    const fresh = freshStoredState();
    try {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(fresh));
    } catch {
      // Ignore storage limits
    }
    setBundle(buildBundleFromState(fresh));
  }, []);

  const recordSessionTreasury = useCallback((chainId: number, treasury: Address) => {
    setBundle((prev) => {
      if (!prev) return prev;
      const updatedMap = {
        ...prev.sessionTreasuryByChain,
        [String(chainId)]: treasury,
      };
      try {
        const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as StoredSessionState;
          parsed.sessionTreasuryByChain = updatedMap;
          sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(parsed));
        }
      } catch {
        // Ignore storage errors
      }
      return {
        ...prev,
        sessionTreasuryByChain: updatedMap,
      };
    });
  }, []);

  const signDigestWithQuantumSeal = useCallback(
    (digestHex: Hex): Hex => {
      if (!bundle) throw new Error("Session ML-DSA-65 keypair is still initializing.");
      return signMLDSA65Hex(digestHex, bundle.pqc.secretKey, { deterministic: true });
    },
    [bundle],
  );

  const verifyLocalMldsa65 = useCallback(
    (pubHex: Hex, msgBytes: ByteInput, sigHex: Hex): boolean => {
      return verifyMLDSA65(pubHex, msgBytes, sigHex);
    },
    [],
  );

  const verifyLiveEvmMldsa65 = useCallback(
    async (
      rpcUrl: string,
      pubHex: Hex,
      msgBytes: ByteInput,
      sigHex: Hex,
    ): Promise<OnChainPqcCheck> => {
      const started = performance.now();
      try {
        const pk = hexToBytes(pubHex);
        const sig = hexToBytes(sigHex);
        if (
          pk.length !== ML_DSA_65_PUBLIC_KEY_BYTES ||
          sig.length !== ML_DSA_65_SIGNATURE_BYTES
        ) {
          return {
            valid: false,
            rawWord: null,
            verifierAddress: OFFICIAL_MLDSA65_VERIFIER,
            elapsedMs: Math.round(performance.now() - started),
            error: `Length mismatch (pk=${pk.length}B, sig=${sig.length}B; expected 1952B & 3309B)`,
          };
        }

        const calldata = encodeEthActMLDSA65Calldata(pk, sig, msgBytes);
        const res = await fetch(rpcUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "eth_call",
            params: [{ to: OFFICIAL_MLDSA65_VERIFIER, data: calldata }, "latest"],
          }),
        });
        const json = (await res.json()) as {
          result?: Hex;
          error?: { message?: string };
        };
        const elapsedMs = Math.round(performance.now() - started);
        if (json.error || !json.result) {
          return {
            valid: false,
            rawWord: null,
            verifierAddress: OFFICIAL_MLDSA65_VERIFIER,
            elapsedMs,
            error: json.error?.message ?? "Empty eth_call response",
          };
        }
        const valid = json.result.length === 66 && BigInt(json.result) === 1n;
        return {
          valid,
          rawWord: json.result,
          verifierAddress: OFFICIAL_MLDSA65_VERIFIER,
          elapsedMs,
        };
      } catch (err) {
        return {
          valid: false,
          rawWord: null,
          verifierAddress: OFFICIAL_MLDSA65_VERIFIER,
          elapsedMs: Math.round(performance.now() - started),
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    [],
  );

  return (
    <SessionKeysContext.Provider
      value={{
        ready,
        bundle,
        regenerateKeys,
        recordSessionTreasury,
        signDigestWithQuantumSeal,
        verifyLocalMldsa65,
        verifyLiveEvmMldsa65,
      }}
    >
      {children}
    </SessionKeysContext.Provider>
  );
}

export function useSessionKeys(): SessionKeysContextValue {
  const ctx = useContext(SessionKeysContext);
  if (!ctx) throw new Error("useSessionKeys must be used inside <SessionKeysProvider>");
  return ctx;
}
