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

const erc20BalanceAbi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
]);

interface EIP1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

/**
 * EIP-6963 & Injected Browser Wallet Connector.
 * Enforces QDay Aevum connection sequence:
 *   1. eth_requestAccounts (unlock/authorize provider accounts)
 *   2. ensureChainBeforeAccounts: wallet_switchEthereumChain / wallet_addEthereumChain (0xabe5 or 0x6b6f2)
 *   3. wagmi connectAsync bound to the target chainId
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
      const currentHex = (await provider
        .request({ method: "eth_chainId" })
        .catch(() => null)) as string | null;
      if (currentHex && currentHex.toLowerCase() === net.hexChainId.toLowerCase()) {
        return;
      }
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: net.hexChainId }],
      });
    } catch (switchErr: unknown) {
      const errObj = switchErr as {
        code?: number;
        message?: string;
        cause?: { code?: number; message?: string };
        data?: { originalError?: { code?: number; message?: string } };
      };
      const code =
        errObj?.code ?? errObj?.data?.originalError?.code ?? errObj?.cause?.code;
      const msg = String(
        errObj?.message ??
          errObj?.data?.originalError?.message ??
          errObj?.cause?.message ??
          switchErr,
      );
      if (
        code === 4902 ||
        /unrecognized|not added|unknown chain|chainId/i.test(msg)
      ) {
        await provider.request({
          method: "wallet_addEthereumChain",
          params: [walletAddChainParams(net)],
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
          "No browser wallet detected. You can run every live demo step right away with no wallet needed, or install MetaMask / Rabby.",
        );
      }

      try {
        await provider.request({ method: "eth_requestAccounts" });
      } catch (reqErr: unknown) {
        const code =
          (reqErr as { code?: number })?.code ??
          (reqErr as { data?: { originalError?: { code?: number } } })?.data
            ?.originalError?.code;
        if (code === 4001 || code === -32002) throw reqErr;
      }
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
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="dialog"
          className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border border-white/14 bg-white/[0.08] px-3.5 py-1.5 font-sans text-xs font-semibold text-white transition-colors hover:bg-white/[0.14]"
        >
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: onTargetChain ? "#34d399" : "#fb7185" }}
            aria-hidden="true"
          />
          <span className="mono tabular-nums">{shortHex(address, 5, 4)}</span>
          {onTargetChain && tusd8Balance.data !== undefined && (
            <span className="mono hidden border-l border-white/15 pl-2 text-[#34d399] tabular-nums sm:inline">
              ${formatTusd8(tusd8Balance.data)}
            </span>
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setOpen((v) => !v);
          }}
          aria-expanded={open}
          aria-haspopup="dialog"
          className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-full bg-white px-4 py-1.5 font-sans text-xs font-semibold text-[#06050a] transition-colors hover:bg-white/90 sm:text-[13px]"
        >
          Connect Wallet
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Browser wallet connection"
          className="absolute right-0 z-50 mt-3 w-80 rounded-[24px] border border-white/12 bg-[#0f0c1a]/98 p-5 text-white shadow-[0_24px_60px_rgba(0,0,0,0.72)] backdrop-blur-xl"
        >
          {isConnected && address ? (
            <div className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div>
                  <div className="text-[11px] font-semibold tracking-wider text-white/46 uppercase">
                    {activeConnector?.name ?? "Connected Wallet"}
                  </div>
                  <div className="mono mt-0.5 text-sm font-semibold text-white tabular-nums">
                    {shortHex(address, 8, 6)}
                  </div>
                </div>
                <span className="rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-0.5 font-mono text-[11px] text-white/75 tabular-nums">
                  {net.key === "fork" ? "Sandbox" : "Testnet"}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="text-white/60">Available Balance</span>
                <span className="mono font-semibold text-white tabular-nums">
                  {tusd8Balance.data !== undefined
                    ? `$${formatTusd8(tusd8Balance.data)} tUSD8`
                    : "—"}
                </span>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleWatchAsset()}
                  className="btn-pill-glass min-h-9 flex-1 px-3 py-1.5 text-xs"
                >
                  Add Token
                </button>
                <button
                  type="button"
                  onClick={() => {
                    disconnect();
                    setOpen(false);
                  }}
                  className="inline-flex min-h-9 flex-1 cursor-pointer items-center justify-center rounded-full border border-[#fb7185]/30 bg-[#fb7185]/12 px-3 py-1.5 font-sans text-xs font-semibold text-[#fb7185] hover:bg-[#fb7185]/20"
                >
                  Disconnect
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3.5">
              <div>
                <div className="font-display text-lg font-bold text-white">
                  Connect Wallet
                </div>
                <p className="mt-1 text-xs leading-relaxed text-white/65">
                  Optional — every demo and vault feature works immediately with
                  no wallet extension. Connecting switches your wallet to{" "}
                  <span className="font-semibold text-white">
                    {net.key === "fork" ? "Local Sandbox" : "QDay Aevum Testnet"}
                  </span>{" "}
                  first.
                </p>
              </div>

              <div className="flex flex-col gap-2">
                {dedupedConnectors.map((connector) => (
                  <button
                    key={connector.uid}
                    type="button"
                    disabled={Boolean(busyId)}
                    onClick={() => void handleConnect(connector)}
                    className="flex min-h-10 w-full cursor-pointer items-center justify-between rounded-2xl border border-white/10 bg-[#11131d] px-3.5 py-2 font-sans text-xs font-semibold text-white transition-colors hover:border-white/22 hover:bg-white/[0.08] disabled:opacity-50"
                  >
                    <span>
                      {connector.name === "Injected"
                        ? "Browser Wallet (MetaMask / Rabby)"
                        : connector.name}
                    </span>
                    <span className="text-[11px] font-medium text-white/50">
                      {busyId === connector.uid ? "Connecting..." : "Connect →"}
                    </span>
                  </button>
                ))}
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-2xl border border-[#fb7185]/30 bg-[#fb7185]/12 p-3 text-xs leading-relaxed text-[#fb7185]"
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
