"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useAccount } from "wagmi";
import {
  AEVUM_CHAIN_ID,
  AEVUM_FORK_CHAIN_ID,
  DEFAULT_AEVUM_DEPLOYMENTS,
  NETWORK_CONFIGS,
  OFFICIAL_MLDSA65_VERIFIER,
  TUSD8_ADDRESS,
  aevumRpcUrl,
  parseAddressOrUndefined,
  walletAddChainParams,
  type NetworkConfig,
  type NetworkKey,
  type QlearDeploymentAddresses,
} from "./chains";
import { explainError } from "./errors";

const STORAGE_KEY = "qlear:selected-network";

export type ExecutionMode = "live_44005" | "fork_440050" | "readonly_44005";

export interface TelemetrySnapshot {
  blockNumber: bigint | null;
  forkHeadBlock: bigint | null;
  forkReachable: boolean;
  virtualBatch: number | null;
  verifiedBatch: number | null;
  lastUpdatedIso: string | null;
}

export interface RelayCapabilities {
  enabled: boolean;
  mode: ExecutionMode;
  relayerAddress: string | null;
  reason?: string;
}

interface NetworkContextValue {
  net: NetworkConfig;
  availableNetworks: NetworkConfig[];
  deployments: QlearDeploymentAddresses;
  telemetry: TelemetrySnapshot;
  relayStatus: RelayCapabilities;
  switchingTo: NetworkConfig | null;
  switchError: string | null;
  selectNetwork: (key: NetworkKey) => Promise<void>;
  refreshDeployments: () => Promise<void>;
}

const NetworkContext = createContext<NetworkContextValue | null>(null);

function staticEnvDeployments(key: NetworkKey): QlearDeploymentAddresses {
  if (key === "fork") {
    return {
      chainId: AEVUM_FORK_CHAIN_ID,
      tusd8: TUSD8_ADDRESS,
      treasury: parseAddressOrUndefined(process.env.NEXT_PUBLIC_TREASURY_FORK),
      treasuryFactory: parseAddressOrUndefined(process.env.NEXT_PUBLIC_TREASURY_FACTORY_FORK),
      slaNote: parseAddressOrUndefined(process.env.NEXT_PUBLIC_SLA_NOTE_FORK),
      erc8004Registry: parseAddressOrUndefined(process.env.NEXT_PUBLIC_ERC8004_FORK),
      erc6551Registry: parseAddressOrUndefined(process.env.NEXT_PUBLIC_ERC6551_REGISTRY_FORK),
      noteAccountImpl: parseAddressOrUndefined(process.env.NEXT_PUBLIC_NOTE_ACCOUNT_IMPL_FORK),
      pqcVerifier:
        parseAddressOrUndefined(process.env.NEXT_PUBLIC_PQC_VERIFIER_FORK) ??
        OFFICIAL_MLDSA65_VERIFIER,
    };
  }
  return {
    chainId: AEVUM_CHAIN_ID,
    tusd8: TUSD8_ADDRESS,
    treasury:
      parseAddressOrUndefined(process.env.NEXT_PUBLIC_TREASURY_AEVUM) ??
      DEFAULT_AEVUM_DEPLOYMENTS.treasury,
    treasuryFactory:
      parseAddressOrUndefined(process.env.NEXT_PUBLIC_TREASURY_FACTORY_AEVUM) ??
      DEFAULT_AEVUM_DEPLOYMENTS.treasuryFactory,
    slaNote:
      parseAddressOrUndefined(process.env.NEXT_PUBLIC_SLA_NOTE_AEVUM) ??
      DEFAULT_AEVUM_DEPLOYMENTS.slaNote,
    erc8004Registry:
      parseAddressOrUndefined(process.env.NEXT_PUBLIC_ERC8004_AEVUM) ??
      DEFAULT_AEVUM_DEPLOYMENTS.erc8004Registry,
    erc6551Registry:
      parseAddressOrUndefined(process.env.NEXT_PUBLIC_ERC6551_REGISTRY_AEVUM) ??
      DEFAULT_AEVUM_DEPLOYMENTS.erc6551Registry,
    noteAccountImpl:
      parseAddressOrUndefined(process.env.NEXT_PUBLIC_NOTE_ACCOUNT_IMPL_AEVUM) ??
      DEFAULT_AEVUM_DEPLOYMENTS.noteAccountImpl,
    pqcVerifier:
      parseAddressOrUndefined(process.env.NEXT_PUBLIC_PQC_VERIFIER_AEVUM) ??
      DEFAULT_AEVUM_DEPLOYMENTS.pqcVerifier,
    deployBlock:
      process.env.NEXT_PUBLIC_DEPLOY_BLOCK_AEVUM?.trim() ||
      DEFAULT_AEVUM_DEPLOYMENTS.deployBlock,
  };
}

async function rpcCall<T>(url: string, method: string, params: unknown[] = []): Promise<T | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: T; error?: unknown };
    return json.result ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function NetworkProvider({ children }: { children: ReactNode }) {
  const { chainId, isConnected, connector } = useAccount();

  const availableNetworks = useMemo<NetworkConfig[]>(() => {
    const raw = (process.env.NEXT_PUBLIC_NETWORKS ?? "aevum,fork")
      .split(",")
      .map((s) => s.trim())
      .filter((k): k is NetworkKey => k === "aevum" || k === "fork");
    const unique = Array.from(new Set(raw));
    return (unique.length > 0 ? unique : (["aevum", "fork"] as NetworkKey[])).map(
      (k) => NETWORK_CONFIGS[k],
    );
  }, []);

  const [selectedKey, setSelectedKey] = useState<NetworkKey>(availableNetworks[0].key);
  const [serverDeployments, setServerDeployments] = useState<
    Partial<Record<NetworkKey, QlearDeploymentAddresses>>
  >({});
  const [relayStatus, setRelayStatus] = useState<RelayCapabilities>({
    enabled: false,
    mode: "readonly_44005",
    relayerAddress: null,
  });
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>({
    blockNumber: null,
    forkHeadBlock: null,
    forkReachable: false,
    virtualBatch: null,
    verifiedBatch: null,
    lastUpdatedIso: null,
  });
  const [switchingTo, setSwitchingTo] = useState<NetworkConfig | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [autoSelectedOnce, setAutoSelectedOnce] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "aevum" || saved === "fork") {
        setSelectedKey(saved);
        setAutoSelectedOnce(true);
      }
    } catch {
      // Ignore storage access errors in restricted frames
    }
  }, []);

  useEffect(() => {
    if (!isConnected) return;
    if (chainId === AEVUM_CHAIN_ID) {
      setSelectedKey("aevum");
    } else if (chainId === AEVUM_FORK_CHAIN_ID) {
      setSelectedKey("fork");
    }
  }, [chainId, isConnected]);

  const net = NETWORK_CONFIGS[selectedKey] ?? availableNetworks[0];

  const refreshDeployments = useCallback(async () => {
    try {
      const res = await fetch(`/api/relay?chainId=${net.chain.id}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        enabled: boolean;
        mode: ExecutionMode;
        relayer: string | null;
        reason?: string;
        deployments?: Record<string, QlearDeploymentAddresses>;
        forkReachable?: boolean;
      };
      setRelayStatus({
        enabled: data.enabled,
        mode: data.mode,
        relayerAddress: data.relayer,
        reason: data.reason,
      });
      if (data.deployments) {
        const nextMap: Partial<Record<NetworkKey, QlearDeploymentAddresses>> = {};
        if (data.deployments["44005"]) nextMap.aevum = data.deployments["44005"];
        if (data.deployments["440050"]) nextMap.fork = data.deployments["440050"];
        setServerDeployments(nextMap);

        if (typeof data.forkReachable === "boolean") {
          setTelemetry((prev) =>
            prev.forkReachable === data.forkReachable
              ? prev
              : { ...prev, forkReachable: Boolean(data.forkReachable) },
          );
        }

        // If user has no saved preference and a local fork is actively deployed & reachable, select fork automatically for zero-config E2E testing
        if (
          !autoSelectedOnce &&
          data.forkReachable &&
          data.deployments["440050"]?.treasury &&
          !data.deployments["44005"]?.treasury
        ) {
          setSelectedKey("fork");
          setAutoSelectedOnce(true);
        }
      }
    } catch {
      // Ignore transient fetch errors during startup
    }
  }, [net.chain.id, autoSelectedOnce]);

  useEffect(() => {
    void refreshDeployments();
    const timer = setInterval(() => void refreshDeployments(), 10_000);
    return () => clearInterval(timer);
  }, [refreshDeployments]);

  useEffect(() => {
    let active = true;
    async function pollTelemetry() {
      const checkForkInBrowser = net.key === "fork";
      const [headHex, forkHex, virtualHex, verifiedHex] = await Promise.all([
        rpcCall<string>(net.rpcUrl, "eth_blockNumber"),
        checkForkInBrowser
          ? rpcCall<string>(NETWORK_CONFIGS.fork.rpcUrl, "eth_blockNumber")
          : Promise.resolve(null),
        rpcCall<string>(aevumRpcUrl, "zkevm_virtualBatchNumber"),
        rpcCall<string>(aevumRpcUrl, "zkevm_verifiedBatchNumber"),
      ]);
      if (!active) return;
      setTelemetry((prev) => ({
        blockNumber: headHex ? BigInt(headHex) : null,
        forkHeadBlock: forkHex ? BigInt(forkHex) : null,
        forkReachable: checkForkInBrowser ? Boolean(forkHex) : prev.forkReachable,
        virtualBatch: virtualHex ? Number(BigInt(virtualHex)) : null,
        verifiedBatch: verifiedHex ? Number(BigInt(verifiedHex)) : null,
        lastUpdatedIso: new Date().toISOString(),
      }));
    }
    void pollTelemetry();
    const timer = setInterval(() => void pollTelemetry(), 8_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [net.key, net.rpcUrl]);

  const selectNetwork = useCallback(
    async (nextKey: NetworkKey) => {
      const target = NETWORK_CONFIGS[nextKey];
      if (!target) return;
      setSwitchError(null);

      if (isConnected && chainId !== target.chain.id && connector) {
        setSwitchingTo(target);
        try {
          const provider = (await connector.getProvider()) as {
            request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
          };
          try {
            await provider.request({
              method: "wallet_switchEthereumChain",
              params: [{ chainId: target.hexChainId }],
            });
          } catch (switchErr: unknown) {
            const errObj = switchErr as {
              code?: number;
              message?: string;
              cause?: { code?: number; message?: string };
              data?: { originalError?: { code?: number } };
            };
            const code =
              errObj?.code ??
              errObj?.data?.originalError?.code ??
              errObj?.cause?.code;
            const msg = String(
              errObj?.message ?? errObj?.cause?.message ?? switchErr,
            );
            if (code === 4902 || /unrecognized|not added|unknown chain|chainId/i.test(msg)) {
              await provider.request({
                method: "wallet_addEthereumChain",
                params: [walletAddChainParams(target)],
              });
            } else {
              throw switchErr;
            }
          }
        } catch (err) {
          setSwitchError(`Could not switch wallet to ${target.label}: ${explainError(err)}`);
          setSwitchingTo(null);
          return;
        } finally {
          setSwitchingTo(null);
        }
      }

      setSelectedKey(target.key);
      setAutoSelectedOnce(true);
      try {
        localStorage.setItem(STORAGE_KEY, target.key);
      } catch {
        // Ignore storage restrictions
      }
    },
    [chainId, connector, isConnected],
  );

  const deployments = useMemo<QlearDeploymentAddresses>(() => {
    const envBase = staticEnvDeployments(net.key);
    const dynamic = serverDeployments[net.key];
    return {
      chainId: net.chain.id,
      tusd8: dynamic?.tusd8 ?? envBase.tusd8,
      treasury: envBase.treasury ?? dynamic?.treasury,
      treasuryFactory: envBase.treasuryFactory ?? dynamic?.treasuryFactory,
      slaNote: envBase.slaNote ?? dynamic?.slaNote,
      erc8004Registry: envBase.erc8004Registry ?? dynamic?.erc8004Registry,
      erc6551Registry: envBase.erc6551Registry ?? dynamic?.erc6551Registry,
      noteAccountImpl: envBase.noteAccountImpl ?? dynamic?.noteAccountImpl,
      pqcVerifier: envBase.pqcVerifier ?? dynamic?.pqcVerifier ?? OFFICIAL_MLDSA65_VERIFIER,
      deployBlock: dynamic?.deployBlock ?? envBase.deployBlock,
    };
  }, [net.chain.id, net.key, serverDeployments]);

  return (
    <NetworkContext.Provider
      value={{
        net,
        availableNetworks,
        deployments,
        telemetry,
        relayStatus,
        switchingTo,
        switchError,
        selectNetwork,
        refreshDeployments,
      }}
    >
      {children}
    </NetworkContext.Provider>
  );
}

export function useNetwork(): NetworkContextValue {
  const ctx = useContext(NetworkContext);
  if (!ctx) throw new Error("useNetwork must be used inside <NetworkProvider>");
  return ctx;
}
