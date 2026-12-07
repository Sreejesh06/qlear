import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type Account,
  type Address,
  type Chain,
  type Hash,
  type Hex,
  type HttpTransport,
  type PublicClient,
  type TransactionReceipt,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

/** QDay Aevum Testnet chain ID (0xabe5). */
export const AEVUM_CHAIN_ID = 44005 as const;
export const AEVUM_CHAIN_HEX = "0xabe5" as const;

/** Local Anvil Shanghai fork of Aevum Testnet (isolated chain ID preventing EIP-712 replay). */
export const AEVUM_FORK_CHAIN_ID = 440050 as const;
export const AEVUM_FORK_CHAIN_HEX = "0x6b6f2" as const;

/** Empty local Anvil Shanghai chain ID. */
export const LOCAL_ANVIL_CHAIN_ID = 31337 as const;
export const LOCAL_ANVIL_CHAIN_HEX = "0x7a69" as const;

export const AEVUM_RPC_URL = "https://rpc-test.qday.info" as const;
export const AEVUM_FORK_RPC_URL = "http://127.0.0.1:8555" as const;
export const LOCAL_ANVIL_RPC_URL = "http://127.0.0.1:8545" as const;

export const AEVUM_EXPLORER_URL = "https://explorer-test.qday.info" as const;
export const AEVUM_EXPLORER_API_URL = "https://explorer-test.qday.info/api" as const;
export const AEVUM_BUNDLER_URL = "https://bundler.qday.info" as const;

/** Maximum block span accepted by eth_getLogs on QDay Aevum RPC. */
export const MAX_LOG_RANGE = 1000n;

/** Minimum legacy gas price floor on Aevum Testnet (1 gwei) to avoid 7-wei base-fee underpricing. */
export const AEVUM_MIN_LEGACY_GAS_PRICE = 1_000_000_000n;

/** Canonical protocol and infrastructure addresses deployed on QDay Aevum Testnet (Chain 44005). */
export const AEVUM_OFFICIAL_ADDRESSES = {
  tusd8: "0x456569838f1d43009A91ebA4263147Afd7233483",
  entryPointV07: "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
  kernelFactoryV31: "0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419",
  kernelEcdsaValidator: "0x845ADb2C711129d4f3966735eD98a9F09fC4cE57",
  officialErc8004Registry: "0xF45E7f39Caba1d2055f613970575a7e7069636Be",
  mldsa65Verifier: "0x3066c6fff86d50FcEC743A6CD9f363e710919919",
  multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11",
} as const satisfies Record<string, Address>;

export interface AevumQlearDeployment {
  readonly chainId: typeof AEVUM_CHAIN_ID;
  readonly deployBlock: 5168304;
  readonly EthActMLDSA65Adapter: Address;
  readonly QlearERC6551Registry: Address;
  readonly QlearNoteAccountImpl: Address;
  readonly QlearERC8004Registry: Address;
  readonly QlearSLANote: Address;
  readonly QlearHybridTreasury: Address;
  readonly QlearTreasuryFactory: Address;
  readonly contracts: {
    readonly EthActMLDSA65Adapter: Address;
    readonly QlearERC6551Registry: Address;
    readonly QlearNoteAccountImpl: Address;
    readonly QlearERC8004Registry: Address;
    readonly QlearSLANote: Address;
    readonly QlearHybridTreasury: Address;
    readonly QlearTreasuryFactory: Address;
  };
}

/** Blockscout-verified Qlear protocol deployment on live QDay Aevum Testnet (Chain 44005). */
export const AEVUM_QLEAR_DEPLOYMENT: AevumQlearDeployment = {
  chainId: AEVUM_CHAIN_ID,
  deployBlock: 5168304,
  EthActMLDSA65Adapter: "0xfdc9B7A3b3D0B24DcfFbbfDdd9c8144Cd946369f",
  QlearERC6551Registry: "0x955c73f386DBB2816855F2fe96042329FCCbbce4",
  QlearNoteAccountImpl: "0x6FC02Ff417181B62ecA6dc14eeBd3d7F5480863d",
  QlearERC8004Registry: "0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484",
  QlearSLANote: "0x697a58B63C09C671A243cbc49bBb752A495eD4d7",
  QlearHybridTreasury: "0x8a01bb316BBd412E83341F97177A2b4d80708e61",
  QlearTreasuryFactory: "0x09852710873F0Af09dc18323bdb6C6F183230f52",
  contracts: {
    EthActMLDSA65Adapter: "0xfdc9B7A3b3D0B24DcfFbbfDdd9c8144Cd946369f",
    QlearERC6551Registry: "0x955c73f386DBB2816855F2fe96042329FCCbbce4",
    QlearNoteAccountImpl: "0x6FC02Ff417181B62ecA6dc14eeBd3d7F5480863d",
    QlearERC8004Registry: "0x59fE6a4bCFA7fBCa1F79af0dFd71df470BBa2484",
    QlearSLANote: "0x697a58B63C09C671A243cbc49bBb752A495eD4d7",
    QlearHybridTreasury: "0x8a01bb316BBd412E83341F97177A2b4d80708e61",
    QlearTreasuryFactory: "0x09852710873F0Af09dc18323bdb6C6F183230f52",
  },
};

/**
 * QDay Aevum Testnet chain definition.
 * Notes for callers:
 *  - EVM hardfork is Shanghai (no Cancun MCOPY / TSTORE / TLOAD / blob opcodes).
 *  - eth_getLogs accepts at most 1,000 blocks per request.
 *  - Public RPC is HTTPS-only (no WebSocket endpoint).
 *  - Legacy (type 0) transactions avoid EIP-1559 7-wei base-fee underpricing.
 */
export const aevumTestnet: Chain = defineChain({
  id: AEVUM_CHAIN_ID,
  name: "QDay Aevum Testnet",
  nativeCurrency: { name: "Test QDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: {
    default: { http: [AEVUM_RPC_URL] },
  },
  blockExplorers: {
    default: { name: "Aevum Explorer", url: AEVUM_EXPLORER_URL },
  },
  contracts: {
    multicall3: { address: AEVUM_OFFICIAL_ADDRESSES.multicall3 },
  },
  testnet: true,
});

/** Local Shanghai fork of QDay Aevum Testnet running on port 8555 under Chain ID 440050. */
export const aevumFork: Chain = defineChain({
  ...aevumTestnet,
  id: AEVUM_FORK_CHAIN_ID,
  name: "Aevum Local Shanghai Fork",
  rpcUrls: {
    default: { http: [AEVUM_FORK_RPC_URL] },
  },
  blockExplorers: undefined,
});

/** Empty local Anvil Shanghai chain running on port 8545 under Chain ID 31337. */
export const localAnvil: Chain = defineChain({
  id: LOCAL_ANVIL_CHAIN_ID,
  name: "Local Anvil (Shanghai)",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: [LOCAL_ANVIL_RPC_URL] },
  },
  testnet: true,
});

export const SUPPORTED_CHAINS: readonly [Chain, Chain, Chain] = [aevumTestnet, aevumFork, localAnvil];

export function getChainById(chainId: number): Chain {
  switch (chainId) {
    case AEVUM_CHAIN_ID:
      return aevumTestnet;
    case AEVUM_FORK_CHAIN_ID:
      return aevumFork;
    case LOCAL_ANVIL_CHAIN_ID:
      return localAnvil;
    default:
      throw new Error(`Unsupported Qlear chainId: ${chainId}. Expected 44005, 440050, or 31337.`);
  }
}

export function defaultRpcUrlForChain(chainId: number): string {
  const chain = getChainById(chainId);
  return chain.rpcUrls.default.http[0]!;
}

export interface TransportOptions {
  rpcUrl?: string;
  retryCount?: number;
  retryDelay?: number;
  timeoutMs?: number;
}

/**
 * Builds an HTTP transport with automatic retries (default retryCount = 4) for resilient
 * HTTPS polling on QDay Aevum Testnet and local Shanghai forks.
 */
export function createQlearTransport(chainId: number = AEVUM_CHAIN_ID, options: TransportOptions = {}): HttpTransport {
  const url = options.rpcUrl ?? defaultRpcUrlForChain(chainId);
  return http(url, {
    retryCount: options.retryCount ?? 4,
    retryDelay: options.retryDelay ?? 300,
    timeout: options.timeoutMs ?? 15_000,
  });
}

export function createQlearPublicClient(
  chainId: number = AEVUM_CHAIN_ID,
  options: TransportOptions = {},
): PublicClient {
  const chain = getChainById(chainId);
  return createPublicClient({
    chain,
    transport: createQlearTransport(chainId, options),
  });
}

export function createQlearWalletClient(
  account: Account | Hex,
  chainId: number = AEVUM_CHAIN_ID,
  options: TransportOptions = {},
): WalletClient {
  const chain = getChainById(chainId);
  const resolvedAccount = typeof account === "string" ? privateKeyToAccount(account) : account;
  return createWalletClient({
    account: resolvedAccount,
    chain,
    transport: createQlearTransport(chainId, options),
  });
}

export interface LegacyTxRequest {
  to: Address;
  data?: Hex;
  value?: bigint;
  gas?: bigint;
  gasPrice?: bigint;
  nonce?: number;
}

/**
 * Resolves a safe legacy gasPrice for Aevum Testnet or local forks, enforcing a 1 gwei
 * minimum floor on Chain 44005 so transactions never stall on Aevum's 7-wei base fee.
 */
export async function resolveLegacyGasPrice(publicClient: PublicClient, chainId?: number): Promise<bigint> {
  const rpcGasPrice = await publicClient.getGasPrice();
  const activeChainId = chainId ?? publicClient.chain?.id ?? AEVUM_CHAIN_ID;
  if (activeChainId === AEVUM_CHAIN_ID && rpcGasPrice < AEVUM_MIN_LEGACY_GAS_PRICE) {
    return AEVUM_MIN_LEGACY_GAS_PRICE;
  }
  return rpcGasPrice > 0n ? rpcGasPrice : AEVUM_MIN_LEGACY_GAS_PRICE;
}

/**
 * Sends an explicit type-0 legacy transaction and optionally waits for confirmation.
 */
export async function sendLegacyTransaction(params: {
  publicClient: PublicClient;
  walletClient: WalletClient;
  request: LegacyTxRequest;
  waitForReceipt?: boolean;
}): Promise<{ hash: Hash; receipt?: TransactionReceipt }> {
  const { publicClient, walletClient, request, waitForReceipt = true } = params;
  if (!walletClient.account) {
    throw new Error("walletClient must have an attached account to send legacy transactions");
  }
  const chain = walletClient.chain ?? publicClient.chain ?? aevumTestnet;
  const gasPrice = request.gasPrice ?? (await resolveLegacyGasPrice(publicClient, chain.id));

  const hash = await walletClient.sendTransaction({
    account: walletClient.account,
    chain,
    type: "legacy",
    to: request.to,
    data: request.data,
    value: request.value ?? 0n,
    gas: request.gas,
    gasPrice,
    nonce: request.nonce,
  });

  if (!waitForReceipt) {
    return { hash };
  }
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  return { hash, receipt };
}

/** EIP-3085 parameters for wallet_addEthereumChain (always switch/add chain BEFORE eth_requestAccounts). */
export interface AddEthereumChainParameter {
  chainId: Hex;
  chainName: string;
  nativeCurrency: {
    name: string;
    symbol: string;
    decimals: number;
  };
  rpcUrls: string[];
  blockExplorerUrls?: string[];
}

export function getAddEthereumChainParameter(
  chainId: typeof AEVUM_CHAIN_ID | typeof AEVUM_FORK_CHAIN_ID = AEVUM_CHAIN_ID,
): AddEthereumChainParameter {
  if (chainId === AEVUM_FORK_CHAIN_ID) {
    return {
      chainId: AEVUM_FORK_CHAIN_HEX,
      chainName: aevumFork.name,
      nativeCurrency: aevumFork.nativeCurrency,
      rpcUrls: [AEVUM_FORK_RPC_URL],
    };
  }
  return {
    chainId: AEVUM_CHAIN_HEX,
    chainName: aevumTestnet.name,
    nativeCurrency: aevumTestnet.nativeCurrency,
    rpcUrls: [AEVUM_RPC_URL],
    blockExplorerUrls: [AEVUM_EXPLORER_URL],
  };
}

/** Known default Anvil test account addresses (0..9). Must never be used as relayers on Chain 44005. */
export const ANVIL_DEFAULT_ADDRESSES = new Set<string>(
  [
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
  ].map((addr) => addr.toLowerCase()),
);

export function isAnvilDefaultAddress(address: string): boolean {
  return ANVIL_DEFAULT_ADDRESSES.has(address.toLowerCase());
}

export function isAnvilDefaultPrivateKey(privateKey: Hex): boolean {
  const account = privateKeyToAccount(privateKey);
  return isAnvilDefaultAddress(account.address);
}

/** Refuses publicly known Anvil keys on live Aevum Testnet (Chain 44005). */
export function assertSafeRelayerKey(chainId: number, privateKey: Hex): Account {
  const account = privateKeyToAccount(privateKey);
  if (chainId === AEVUM_CHAIN_ID && isAnvilDefaultAddress(account.address)) {
    throw new Error(
      `Refusing to use publicly known Anvil test account ${account.address} on live Aevum Testnet (${AEVUM_CHAIN_ID}).`,
    );
  }
  return account;
}

export function txUrl(hash: string, explorerBase: string = AEVUM_EXPLORER_URL): string {
  return `${explorerBase.replace(/\/$/, "")}/tx/${hash}`;
}

export function addressUrl(address: string, explorerBase: string = AEVUM_EXPLORER_URL): string {
  return `${explorerBase.replace(/\/$/, "")}/address/${address}`;
}

export function blockUrl(blockNumber: bigint | number | string, explorerBase: string = AEVUM_EXPLORER_URL): string {
  return `${explorerBase.replace(/\/$/, "")}/block/${String(blockNumber)}`;
}
