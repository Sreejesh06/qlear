import { defineChain, formatUnits, isAddress, parseUnits, type Address, type Chain } from "viem";

export const TUSD8_ADDRESS: Address = "0x456569838f1d43009A91ebA4263147Afd7233483";
export const TUSD8_DECIMALS = 6;

export const OFFICIAL_ERC8004_IDENTITY: Address = "0xF45E7f39Caba1d2055f613970575a7e7069636Be";
export const OFFICIAL_MLDSA65_VERIFIER: Address = "0x3066c6fff86d50FcEC743A6CD9f363e710919919";
export const ENTRYPOINT_V07: Address = "0x0000000071727De22E5E9d8BAf0edAc6f37da032";
export const KERNEL_FACTORY_V31: Address = "0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419";
export const AEVUM_BUNDLER_URL = "https://bundler.qday.info";
export const AEVUM_EXPLORER_URL = "https://explorer-test.qday.info";

export const AEVUM_CHAIN_ID = 44005;
export const AEVUM_CHAIN_ID_HEX = "0xabe5";

export const AEVUM_FORK_CHAIN_ID = 440050;
export const AEVUM_FORK_CHAIN_ID_HEX = "0x6b6f2";

export const aevumRpcUrl =
  process.env.NEXT_PUBLIC_AEVUM_RPC_URL?.trim() || "https://rpc-test.qday.info";
export const forkRpcUrl =
  process.env.NEXT_PUBLIC_FORK_RPC_URL?.trim() || "http://127.0.0.1:8555";

export const aevumTestnet = defineChain({
  id: AEVUM_CHAIN_ID,
  name: "QDay Aevum Testnet",
  nativeCurrency: { name: "Test QDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: {
    default: { http: [aevumRpcUrl] },
  },
  blockExplorers: {
    default: { name: "Aevum Explorer", url: AEVUM_EXPLORER_URL },
  },
  contracts: {
    multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" },
  },
  testnet: true,
});

export const aevumFork = defineChain({
  id: AEVUM_FORK_CHAIN_ID,
  name: "Aevum Shanghai Fork (Local)",
  nativeCurrency: { name: "Test QDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: {
    default: { http: [forkRpcUrl] },
  },
  contracts: {
    multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" },
  },
  testnet: true,
});

export type NetworkKey = "aevum" | "fork";

export interface QlearDeploymentAddresses {
  chainId: number;
  tusd8: Address;
  treasury?: Address;
  treasuryFactory?: Address;
  slaNote?: Address;
  erc8004Registry?: Address;
  erc6551Registry?: Address;
  noteAccountImpl?: Address;
  pqcVerifier: Address;
  deployBlock?: string;
}

/** Verified Qlear protocol deployment on live QDay Aevum Testnet (Chain 44005, Blockscout-verified). */
export const DEFAULT_AEVUM_DEPLOYMENTS: QlearDeploymentAddresses = {
  chainId: AEVUM_CHAIN_ID,
  tusd8: TUSD8_ADDRESS,
  treasury: "0x8a01bb316BBd412E83341F97177A2b4d80708e61",
  treasuryFactory: "0x09852710873F0Af09dc18323bdb6C6F183230f52",
  slaNote: "0x697a58B63C09C671A243cbc49bBb752A495eD4d7",
  erc8004Registry: "0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484",
  erc6551Registry: "0x955c73f386DBB2816855F2fe96042329FCCbbce4",
  noteAccountImpl: "0x6FC02Ff417181B62ecA6dc14eeBd3d7F5480863d",
  pqcVerifier: "0xfdc9B7A3b3D0B24DcfFbbfDdd9c8144Cd946369f",
  deployBlock: "5168304",
};

export interface NetworkConfig {
  key: NetworkKey;
  label: string;
  shortLabel: string;
  chain: Chain;
  hexChainId: `0x${string}`;
  rpcUrl: string;
  hasExplorer: boolean;
}

export const NETWORK_CONFIGS: Record<NetworkKey, NetworkConfig> = {
  aevum: {
    key: "aevum",
    label: "Aevum Testnet (44005)",
    shortLabel: "Chain 44005",
    chain: aevumTestnet,
    hexChainId: AEVUM_CHAIN_ID_HEX,
    rpcUrl: aevumRpcUrl,
    hasExplorer: true,
  },
  fork: {
    key: "fork",
    label: "Local Fork (440050)",
    shortLabel: "Fork 440050",
    chain: aevumFork,
    hexChainId: AEVUM_FORK_CHAIN_ID_HEX,
    rpcUrl: forkRpcUrl,
    hasExplorer: false,
  },
};

export const ANVIL_DEFAULT_ACCOUNTS: readonly Address[] = [
  "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
  "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
  "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
  "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
  "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
  "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955",
  "0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f",
  "0xa0Ee7A142d267C1f36714E4a8F75612F20a79720",
];

export function isAnvilAccount(addr: string | undefined | null): boolean {
  if (!addr) return false;
  const lower = addr.toLowerCase();
  return ANVIL_DEFAULT_ACCOUNTS.some((a) => a.toLowerCase() === lower);
}

/** Strict 6-decimal parser for tUSD8 (1.00 tUSD8 = 1,000,000 base units). */
export function parseTusd8(amount: string): bigint {
  const trimmed = amount.trim();
  if (!trimmed) return 0n;
  return parseUnits(trimmed, TUSD8_DECIMALS);
}

/** Strict 6-decimal formatter for tUSD8 with fixed fractional display when needed. */
export function formatTusd8(amount: bigint | undefined | null, minDecimals = 2): string {
  if (amount === undefined || amount === null) return "—";
  const raw = formatUnits(amount, TUSD8_DECIMALS);
  const [whole, frac = ""] = raw.split(".");
  const trimmedFrac = frac.replace(/0+$/, "");
  const paddedFrac =
    trimmedFrac.length < minDecimals ? trimmedFrac.padEnd(minDecimals, "0") : trimmedFrac;
  const formattedWhole = BigInt(whole || "0").toLocaleString("en-US");
  return paddedFrac.length > 0 ? `${formattedWhole}.${paddedFrac}` : formattedWhole;
}

export function shortHex(value: string | undefined | null, start = 6, end = 4): string {
  if (!value) return "—";
  if (value.length <= start + end + 2) return value;
  return `${value.slice(0, start)}...${value.slice(-end)}`;
}

export function explorerTxUrl(hash: string, chainId = AEVUM_CHAIN_ID): string | null {
  if (chainId !== AEVUM_CHAIN_ID) return null;
  return `${AEVUM_EXPLORER_URL}/tx/${hash}`;
}

export function explorerAddressUrl(addr: string, chainId = AEVUM_CHAIN_ID): string | null {
  if (chainId !== AEVUM_CHAIN_ID) return null;
  return `${AEVUM_EXPLORER_URL}/address/${addr}`;
}

export function parseAddressOrUndefined(raw: string | undefined | null): Address | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  return isAddress(trimmed) ? (trimmed as Address) : undefined;
}

export function walletAddChainParams(net: NetworkConfig) {
  return {
    chainId: net.hexChainId,
    chainName: net.chain.name,
    nativeCurrency: net.chain.nativeCurrency,
    rpcUrls: [net.rpcUrl],
    ...(net.hasExplorer ? { blockExplorerUrls: [AEVUM_EXPLORER_URL] } : {}),
  };
}
