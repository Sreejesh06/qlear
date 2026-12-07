"use client";

import { useEffect, useRef, useState } from "react";
import { parseAbi } from "viem";
import {
  useAccount,
  useConnect,
  useConnectors,
  useDisconnect,
  useReadContract,
  type Connector,
} from "wagmi";
import {
  TUSD8_ADDRESS,
  TUSD8_DECIMALS,
  formatTusd8,
  shortHex,
  walletAddChainParams,
} from "@/lib/chains";
import { explainError } from "@/lib/errors";
import { useNetwork } from "@/lib/network";
import { InsetButton } from "./ui/inset-button";

const erc20BalanceAbi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
]);

interface EIP1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

/**
 * EIP-6963 & Injected Browser Wallet Connector.
 * Enforces QDay Aevum connection sequence:
 *   1. wallet_switchEthereumChain / wallet_addEthereumChain (0xabe5 or 0x6b6f2)
 *   2. eth_requestAccounts / wagmi connectAsync
 */
export function ConnectWalletButton() {
  const { net, deployments } = useNetwork();
  const {
    address,
    isConnected,
    chainId,
    connector: activeConnector,
  } = useAccount();
  const connectors = useConnectors();
  const { connectAsync } = useConnect();
  const { disconnect } = useDisconnect();

  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const tusd8Address = deployments.tusd8 ?? TUSD8_ADDRESS;
  const onTargetChain = isConnected && chainId === net.chain.id;

  const tusd8Balance = useReadContract({
    address: tusd8Address,
    abi: erc20BalanceAbi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: net.chain.id,
    query: { enabled: onTargetChain && Boolean(address) },
  });

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function handleClickOutside(e: MouseEvent) {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("keydown", handleKey);
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open]);

  async function ensureChainBeforeAccounts(provider: EIP1193Provider) {
    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: net.hexChainId }],
      });
    } catch (switchErr: unknown) {
      const code = (switchErr as { code?: number })?.code;
      const msg = String(
        (switchErr as { message?: string })?.message ?? switchErr,
      );
      if (
        code === 4902 ||
        /unrecognized|not added|unknown chain|chainId/i.test(msg)
      ) {
        await provider.request({
          method: "wallet_addEthereumChain",
          params: [walletAddChainParams(net)],
        });
        await provider.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: net.hexChainId }],
        });
      } else {
        throw switchErr;
      }
    }
  }

  async function handleConnect(connector: Connector) {
    setErrorMsg(null);
    setBusyId(connector.uid);
    try {
      const rawProvider = (await connector.getProvider().catch(() => null)) as
        | EIP1193Provider
        | null;
      const fallbackWindowProvider =
        typeof window !== "undefined"
          ? ((window as unknown as { ethereum?: EIP1193Provider }).ethereum ??
            null)
          : null;
      const provider = rawProvider ?? fallbackWindowProvider;

      if (!provider) {
        throw new Error(
          "No EIP-6963 or injected wallet extension detected. Use the built-in ephemeral session + ML-DSA-65 signer on this page, or install MetaMask / Rabby.",
        );
      }

      // Mandatory: switch/add target Aevum chain (0xabe5 / 0x6b6f2) BEFORE eth_requestAccounts
      await ensureChainBeforeAccounts(provider);
      await connectAsync({ connector, chainId: net.chain.id });
      setOpen(false);
    } catch (err) {
      setErrorMsg(explainError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleWatchAsset() {
    if (!activeConnector) return;
    try {
      const provider =
        (await activeConnector.getProvider()) as EIP1193Provider;
      await provider.request({
        method: "wallet_watchAsset",
        params: [
          {
            type: "ERC20",
            options: {
              address: tusd8Address,
              symbol: "tUSD8",
              decimals: TUSD8_DECIMALS,
            },
          },
        ] as unknown as unknown[],
      });
    } catch {
      // Wallet declined or unsupported
    }
  }

  const dedupedConnectors = connectors.filter(
    (c, idx, arr) => arr.findIndex((other) => other.name === c.name) === idx,
  );

  return (
    <div className="relative" ref={wrapperRef}>
      {isConnected && address ? (
        <InsetButton
          variant="obsidian"
          size="sm"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="dialog"
        >
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: onTargetChain ? "#f2af29" : "#ad343e" }}
            aria-hidden="true"
          />
          <span className="mono tabular-nums">{shortHex(address, 6, 4)}</span>
          {onTargetChain && tusd8Balance.data !== undefined && (
            <span className="mono hidden border-l border-[#e0e0ce]/20 pl-2 text-[#f2af29] tabular-nums md:inline">
              {formatTusd8(tusd8Balance.data)} tUSD8
            </span>
          )}
        </InsetButton>
      ) : (
        <InsetButton
          variant="obsidian"
          size="sm"
          onClick={() => {
            setErrorMsg(null);
            setOpen((v) => !v);
          }}
          aria-expanded={open}
          aria-haspopup="dialog"
        >
          <span>Connect Wallet</span>
        </InsetButton>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Browser wallet connection"
          className="absolute right-0 z-50 mt-2 w-80 rounded-xl border border-[#e0e0ce]/22 bg-[#141414] p-4 text-[#e0e0ce] shadow-[0_18px_38px_rgba(0,0,0,0.68)]"
        >
          {isConnected && address ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between border-b border-[#e0e0ce]/16 pb-2.5">
                <div>
                  <div className="text-[11px] font-semibold tracking-wider text-[#e0e0ce]/60 uppercase">
                    {activeConnector?.name ?? "Connected Wallet"}
                  </div>
                  <div className="mono text-sm font-semibold text-[#e0e0ce] tabular-nums">
                    {shortHex(address, 10, 6)}
                  </div>
                </div>
                <span className="mono text-xs text-[#f2af29] tabular-nums">
                  Chain {chainId}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="text-[#e0e0ce]/70">tUSD8 Balance (6 dec)</span>
                <span className="mono font-semibold text-[#e0e0ce] tabular-nums">
                  {tusd8Balance.data !== undefined
                    ? `${formatTusd8(tusd8Balance.data)} tUSD8`
                    : "—"}
                </span>
              </div>

              <div className="flex gap-2 pt-1">
                <InsetButton
                  variant="obsidian"
                  size="sm"
                  className="flex-1"
                  onClick={() => void handleWatchAsset()}
                >
                  Track tUSD8
                </InsetButton>
                <InsetButton
                  variant="crimson"
                  size="sm"
                  className="flex-1"
                  onClick={() => {
                    disconnect();
                    setOpen(false);
                  }}
                >
                  Disconnect
                </InsetButton>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div>
                <div className="font-display text-lg text-[#e0e0ce]">
                  Connect Browser Wallet
                </div>
                <p className="mt-0.5 text-xs text-[#e0e0ce]/74">
                  Switches wallet to{" "}
                  <span className="mono font-semibold text-[#f2af29]">
                    {net.shortLabel} ({net.hexChainId})
                  </span>{" "}
                  before requesting account permissions. Optional for Judge
                  Theatre.
                </p>
              </div>

              <div className="flex flex-col gap-2">
                {dedupedConnectors.map((connector) => (
                  <InsetButton
                    key={connector.uid}
                    variant="obsidian"
                    size="sm"
                    disabled={Boolean(busyId)}
                    onClick={() => void handleConnect(connector)}
                    className="w-full justify-between"
                  >
                    <span>
                      {connector.name === "Injected"
                        ? "Browser Wallet (MetaMask / Rabby)"
                        : connector.name}
                    </span>
                    <span className="mono text-[11px] text-[#f2af29]">
                      {busyId === connector.uid ? "Switching..." : "EIP-6963"}
                    </span>
                  </InsetButton>
                ))}
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#ad343e] bg-[#ad343e]/25 p-2.5 text-xs text-[#e0e0ce]"
                >
                  {errorMsg}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
