import fs from "node:fs";
import path from "node:path";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  getAddress,
  http,
  isAddress,
  isHex,
  parseAbi,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import {
  generatePrivateKey,
  nonceManager,
  privateKeyToAccount,
  type PrivateKeyAccount,
} from "viem/accounts";
import {
  AEVUM_CHAIN_ID,
  AEVUM_FORK_CHAIN_ID,
  DEFAULT_AEVUM_DEPLOYMENTS,
  OFFICIAL_MLDSA65_VERIFIER,
  TUSD8_ADDRESS,
  aevumFork,
  aevumRpcUrl,
  aevumTestnet,
  forkRpcUrl,
  isAnvilAccount,
  parseAddressOrUndefined,
  type QlearDeploymentAddresses,
} from "./chains";
import { qlearErc8004RegistryAbi, qlearSlaNoteAbi, tusd8Abi } from "./contracts";

export interface ExtendedDeploymentAddresses extends QlearDeploymentAddresses {
  treasuryFactory?: Address;
}

const TUSD8_MASTER_MINTER: Address = "0x4d4b7031D35B74215bebe33F6AF6e682Ea99d0b1";

const fiatTokenMinterAbi = parseAbi([
  "function configureMinter(address minter, uint256 minterAllowedAmount) returns (bool)",
  "function mint(address _to, uint256 _amount) returns (bool)",
]);

function readJsonIfExists(filePath: string): unknown {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  } catch {
    return null;
  }
}

function candidatePaths(relFromRepoRoot: string): string[] {
  const cwd = process.cwd();
  return [
    path.resolve(/* turbopackIgnore: true */ cwd, "..", relFromRepoRoot),
    path.resolve(/* turbopackIgnore: true */ cwd, relFromRepoRoot),
  ];
}

function pickAddr(record: Record<string, unknown> | undefined, keys: string[]): Address | undefined {
  if (!record) return undefined;
  for (const k of keys) {
    const val = record[k];
    if (typeof val === "string" && isAddress(val.trim())) {
      return getAddress(val.trim());
    }
  }
  return undefined;
}

function loadFromAddressesJson(chainId: number): Partial<ExtendedDeploymentAddresses> {
  const keyAlias = chainId === AEVUM_FORK_CHAIN_ID ? "fork" : "aevum";
  for (const p of candidatePaths("deployments/addresses.json")) {
    const raw = readJsonIfExists(p);
    if (!raw || typeof raw !== "object") continue;
    const root = raw as Record<string, unknown>;
    const chainsObj =
      (root.chains as Record<string, unknown> | undefined) ??
      (root.networks as Record<string, unknown> | undefined) ??
      root;

    const sub =
      (chainsObj[String(chainId)] as Record<string, unknown> | undefined) ??
      (chainsObj[keyAlias] as Record<string, unknown> | undefined) ??
      (Number(root.chainId) === chainId ? root : undefined);

    if (!sub || typeof sub !== "object") continue;
    const contractsSub =
      typeof sub.contracts === "object" && sub.contracts !== null
        ? { ...sub, ...(sub.contracts as Record<string, unknown>) }
        : sub;

    return {
      tusd8: pickAddr(contractsSub, ["tUSD8", "tusd8", "token", "TUSD8"]),
      treasury: pickAddr(contractsSub, ["treasury", "hybridTreasury", "QlearHybridTreasury"]),
      treasuryFactory: pickAddr(contractsSub, ["treasuryFactory", "QlearTreasuryFactory"]),
      slaNote: pickAddr(contractsSub, ["slaNote", "QlearSLANote"]),
      erc8004Registry: pickAddr(contractsSub, [
        "erc8004Registry",
        "registry8004",
        "QlearERC8004Registry",
      ]),
      erc6551Registry: pickAddr(contractsSub, [
        "erc6551Registry",
        "tbaRegistry",
        "QlearERC6551Registry",
      ]),
      noteAccountImpl: pickAddr(contractsSub, [
        "noteAccountImpl",
        "QlearNoteAccount",
        "QlearNoteAccountImpl",
      ]),
      pqcVerifier: pickAddr(contractsSub, [
        "pqcVerifier",
        "PQCVerifier",
        "EthActMLDSA65Adapter",
      ]),
      deployBlock:
        contractsSub.deployBlock !== undefined ? String(contractsSub.deployBlock) : undefined,
    };
  }
  return {};
}

function loadFromFoundryBroadcast(chainId: number): Partial<ExtendedDeploymentAddresses> {
  for (const p of candidatePaths(`contracts/broadcast/Deploy.s.sol/${chainId}/run-latest.json`)) {
    const raw = readJsonIfExists(p);
    if (!raw || typeof raw !== "object") continue;
    const txs = (raw as { transactions?: unknown[] }).transactions;
    if (!Array.isArray(txs)) continue;

    const byName: Record<string, Address> = {};
    for (const item of txs) {
      if (!item || typeof item !== "object") continue;
      const rec = item as {
        transactionType?: string;
        contractName?: string;
        contractAddress?: string;
      };
      if (
        rec.contractName &&
        rec.contractAddress &&
        isAddress(rec.contractAddress) &&
        (!rec.transactionType || rec.transactionType === "CREATE")
      ) {
        byName[rec.contractName] = getAddress(rec.contractAddress);
      }
    }

    return {
      tusd8: byName.MockUSD8,
      treasury: byName.QlearHybridTreasury,
      treasuryFactory: byName.QlearTreasuryFactory,
      slaNote: byName.QlearSLANote,
      erc8004Registry: byName.QlearERC8004Registry,
      erc6551Registry: byName.QlearERC6551Registry,
      noteAccountImpl: byName.QlearNoteAccount,
      pqcVerifier: byName.EthActMLDSA65Adapter ?? byName.CrystalDilithiumAdapter,
    };
  }
  return {};
}

export function resolveServerDeployments(chainId: number): ExtendedDeploymentAddresses {
  const isFork = chainId === AEVUM_FORK_CHAIN_ID;
  const fromJson = loadFromAddressesJson(chainId);
  const fromBroadcast = loadFromFoundryBroadcast(chainId);
  const liveFallback = isFork ? undefined : DEFAULT_AEVUM_DEPLOYMENTS;

  const envTreasury = parseAddressOrUndefined(
    isFork ? process.env.NEXT_PUBLIC_TREASURY_FORK : process.env.NEXT_PUBLIC_TREASURY_AEVUM,
  );
  const envFactory = parseAddressOrUndefined(
    isFork
      ? process.env.NEXT_PUBLIC_TREASURY_FACTORY_FORK
      : process.env.NEXT_PUBLIC_TREASURY_FACTORY_AEVUM,
  );
  const envNote = parseAddressOrUndefined(
    isFork ? process.env.NEXT_PUBLIC_SLA_NOTE_FORK : process.env.NEXT_PUBLIC_SLA_NOTE_AEVUM,
  );
  const env8004 = parseAddressOrUndefined(
    isFork ? process.env.NEXT_PUBLIC_ERC8004_FORK : process.env.NEXT_PUBLIC_ERC8004_AEVUM,
  );
  const env6551 = parseAddressOrUndefined(
    isFork
      ? process.env.NEXT_PUBLIC_ERC6551_REGISTRY_FORK
      : process.env.NEXT_PUBLIC_ERC6551_REGISTRY_AEVUM,
  );
  const envImpl = parseAddressOrUndefined(
    isFork
      ? process.env.NEXT_PUBLIC_NOTE_ACCOUNT_IMPL_FORK
      : process.env.NEXT_PUBLIC_NOTE_ACCOUNT_IMPL_AEVUM,
  );
  const envVerifier = parseAddressOrUndefined(
    isFork
      ? process.env.NEXT_PUBLIC_PQC_VERIFIER_FORK
      : process.env.NEXT_PUBLIC_PQC_VERIFIER_AEVUM,
  );

  return {
    chainId,
    tusd8: fromJson.tusd8 ?? fromBroadcast.tusd8 ?? liveFallback?.tusd8 ?? TUSD8_ADDRESS,
    treasury:
      envTreasury ?? fromJson.treasury ?? fromBroadcast.treasury ?? liveFallback?.treasury,
    treasuryFactory:
      envFactory ??
      fromJson.treasuryFactory ??
      fromBroadcast.treasuryFactory ??
      liveFallback?.treasuryFactory,
    slaNote: envNote ?? fromJson.slaNote ?? fromBroadcast.slaNote ?? liveFallback?.slaNote,
    erc8004Registry:
      env8004 ??
      fromJson.erc8004Registry ??
      fromBroadcast.erc8004Registry ??
      liveFallback?.erc8004Registry,
    erc6551Registry:
      env6551 ??
      fromJson.erc6551Registry ??
      fromBroadcast.erc6551Registry ??
      liveFallback?.erc6551Registry,
    noteAccountImpl:
      envImpl ??
      fromJson.noteAccountImpl ??
      fromBroadcast.noteAccountImpl ??
      liveFallback?.noteAccountImpl,
    pqcVerifier:
      envVerifier ??
      fromJson.pqcVerifier ??
      fromBroadcast.pqcVerifier ??
      liveFallback?.pqcVerifier ??
      OFFICIAL_MLDSA65_VERIFIER,
    deployBlock:
      fromJson.deployBlock ??
      (!isFork ? process.env.NEXT_PUBLIC_DEPLOY_BLOCK_AEVUM?.trim() : undefined) ??
      liveFallback?.deployBlock,
  };
}

export function getPublicClientForChain(chainId: number): PublicClient {
  if (chainId === AEVUM_FORK_CHAIN_ID) {
    return createPublicClient({
      chain: aevumFork,
      transport: http(forkRpcUrl, { retryCount: 2, retryDelay: 150 }),
    });
  }
  return createPublicClient({
    chain: aevumTestnet,
    transport: http(aevumRpcUrl, { retryCount: 3, retryDelay: 300 }),
  });
}

export async function isLocalForkReachable(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch(forkRpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { result?: string };
    return Boolean(data.result && Number(BigInt(data.result)) === AEVUM_FORK_CHAIN_ID);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

let cachedEnvRelayer: PrivateKeyAccount | null | undefined;
let ephemeralForkRelayer: PrivateKeyAccount | null = null;

function loadConfiguredRelayer(): PrivateKeyAccount | null {
  if (cachedEnvRelayer !== undefined) return cachedEnvRelayer;
  const raw = process.env.RELAYER_PRIVATE_KEY?.trim();
  if (!raw) {
    cachedEnvRelayer = null;
    return null;
  }
  const normalized = (raw.startsWith("0x") ? raw : `0x${raw}`) as Hex;
  if (!isHex(normalized) || normalized.length !== 66) {
    cachedEnvRelayer = null;
    return null;
  }
  cachedEnvRelayer = privateKeyToAccount(normalized, { nonceManager });
  return cachedEnvRelayer;
}

export async function forkRpc(method: string, params: unknown[]): Promise<unknown> {
  const res = await fetch(forkRpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = (await res.json()) as { result?: unknown; error?: { message?: string } };
  if (json.error) {
    throw new Error(json.error.message ?? `Fork RPC ${method} failed`);
  }
  return json.result;
}

export async function resolveRelayerAccount(chainId: number): Promise<{
  account?: PrivateKeyAccount;
  mode: "live_44005" | "fork_440050" | "readonly_44005";
  reason?: string;
}> {
  const configured = loadConfiguredRelayer();

  if (chainId === AEVUM_FORK_CHAIN_ID) {
    const forkUp = await isLocalForkReachable();
    if (!forkUp) {
      return {
        mode: "readonly_44005",
        reason: "Local Aevum Fork (127.0.0.1:8555) is not running.",
      };
    }
    if (configured) {
      await forkRpc("anvil_setBalance", [configured.address, "0x56BC75E2D63100000"]).catch(
        () => null,
      );
      return { account: configured, mode: "fork_440050" };
    }
    if (!ephemeralForkRelayer) {
      // Runtime-generated ephemeral signer for local Anvil fork only (zero keys in repo).
      ephemeralForkRelayer = privateKeyToAccount(generatePrivateKey(), { nonceManager });
    }
    await forkRpc("anvil_setBalance", [
      ephemeralForkRelayer.address,
      "0x56BC75E2D63100000",
    ]).catch(() => null);
    return { account: ephemeralForkRelayer, mode: "fork_440050" };
  }

  // Chain 44005: strictly refuse public Anvil accounts
  if (!configured) {
    return {
      mode: "readonly_44005",
      reason:
        "RELAYER_PRIVATE_KEY is unset on Chain 44005. Operating in Read-Only RPC Inspection mode (connect a browser wallet on 44005 or switch to Local Fork 440050 to broadcast transactions).",
    };
  }

  if (isAnvilAccount(configured.address)) {
    return {
      mode: "readonly_44005",
      reason:
        "Refused public Anvil default key on live Chain 44005. Configure a dedicated testnet relayer key.",
    };
  }

  return { account: configured, mode: "live_44005" };
}

export function createRelayerWalletClient(chainId: number, account: PrivateKeyAccount) {
  const chain = chainId === AEVUM_FORK_CHAIN_ID ? aevumFork : aevumTestnet;
  const rpc = chainId === AEVUM_FORK_CHAIN_ID ? forkRpcUrl : aevumRpcUrl;
  return createWalletClient({
    account,
    chain,
    transport: http(rpc, { retryCount: 2 }),
  });
}

/**
 * Strictly local-fork helper (Chain 440050 only): funds `recipient` with gas and forked 6-decimal tUSD8
 * using the official FiatToken masterMinter flow from `Makefile`.
 */
export async function fundTusd8OnLocalFork(
  recipient: Address,
  amountRaw: bigint,
  tusd8Addr: Address = TUSD8_ADDRESS,
): Promise<void> {
  const forkUp = await isLocalForkReachable();
  if (!forkUp) throw new Error("Local fork 440050 is not reachable.");

  await forkRpc("anvil_setBalance", [recipient, "0x8AC7230489E80000"]); // 10 tQDAY
  if (amountRaw <= 0n) return;

  await forkRpc("anvil_impersonateAccount", [TUSD8_MASTER_MINTER]);
  await forkRpc("anvil_setBalance", [TUSD8_MASTER_MINTER, "0x56BC75E2D63100000"]);

  const configureData = encodeFunctionData({
    abi: fiatTokenMinterAbi,
    functionName: "configureMinter",
    args: [TUSD8_MASTER_MINTER, 1_000_000_000_000_000n],
  });
  await forkRpc("eth_sendTransaction", [
    { from: TUSD8_MASTER_MINTER, to: tusd8Addr, data: configureData },
  ]);

  const mintData = encodeFunctionData({
    abi: fiatTokenMinterAbi,
    functionName: "mint",
    args: [recipient, amountRaw],
  });
  await forkRpc("eth_sendTransaction", [
    { from: TUSD8_MASTER_MINTER, to: tusd8Addr, data: mintData },
  ]);
  await forkRpc("anvil_stopImpersonatingAccount", [TUSD8_MASTER_MINTER]).catch(() => null);
}

export async function resolveRegisteredVendorWallet(
  chainId: number,
  handle: string,
  fallback: Address,
): Promise<Address> {
  const dep = resolveServerDeployments(chainId);
  if (!dep.erc8004Registry) return fallback;
  try {
    const client = getPublicClientForChain(chainId);
    const [profile] = await client.readContract({
      address: dep.erc8004Registry,
      abi: qlearErc8004RegistryAbi,
      functionName: "resolveHandle",
      args: [handle],
    });
    if (profile.wallet && isAddress(profile.wallet)) {
      return getAddress(profile.wallet);
    }
  } catch {
    // Contract not deployed on this chain or handle not registered yet
  }
  return fallback;
}

export function parseNoteHeaderId(rawHeader: string | null): bigint | null {
  if (!rawHeader) return null;
  const trimmed = rawHeader.trim();
  if (!trimmed) return null;

  if (/^#?\d+$/.test(trimmed)) {
    const n = BigInt(trimmed.replace(/^#/, ""));
    return n > 0n ? n : null;
  }
  const colonMatch = /^\d+:(\d+)$/.exec(trimmed);
  if (colonMatch?.[1]) {
    const n = BigInt(colonMatch[1]);
    return n > 0n ? n : null;
  }
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as { noteId?: string | number };
      if (parsed.noteId !== undefined && /^\d+$/.test(String(parsed.noteId))) {
        const n = BigInt(parsed.noteId);
        return n > 0n ? n : null;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function verifyPaymentNoteOnChain(params: {
  chainId: number;
  noteHeader: string;
  expectedPayeeHandle: string;
  minAmountRaw: bigint;
}): Promise<{
  verified: boolean;
  noteId?: bigint;
  vault?: Address;
  vaultBalance?: bigint;
  requestHash?: Hex;
  status?: number;
  error?: string;
}> {
  const noteId = parseNoteHeaderId(params.noteHeader);
  if (!noteId) {
    return {
      verified: false,
      error: `Malformed X-Payment-Note header "${params.noteHeader}" (expected positive integer SLA Note ID).`,
    };
  }

  const dep = resolveServerDeployments(params.chainId);
  if (!dep.slaNote) {
    return {
      verified: false,
      noteId,
      error: `QlearSLANote is not deployed on Chain ${params.chainId}.`,
    };
  }

  try {
    const client = getPublicClientForChain(params.chainId);
    const note = await client.readContract({
      address: dep.slaNote,
      abi: qlearSlaNoteAbi,
      functionName: "getNote",
      args: [noteId],
    });

    if (note.payeeHandle.toLowerCase() !== params.expectedPayeeHandle.toLowerCase()) {
      return {
        verified: false,
        noteId,
        error: `SLA Note #${noteId} is bound to payee "${note.payeeHandle}", not "${params.expectedPayeeHandle}".`,
      };
    }

    if (note.amount < params.minAmountRaw) {
      return {
        verified: false,
        noteId,
        error: `SLA Note #${noteId} principal (${note.amount.toString()}) is below required quote (${params.minAmountRaw.toString()}).`,
      };
    }

    // Status 1 = Funded in ERC-6551 Vault, Status 2 = Settled
    if (note.status !== 1 && note.status !== 2) {
      return {
        verified: false,
        noteId,
        status: note.status,
        error: `SLA Note #${noteId} is not active (status=${note.status}).`,
      };
    }

    const vaultBal = await client.readContract({
      address: dep.tusd8,
      abi: tusd8Abi,
      functionName: "balanceOf",
      args: [note.vault],
    });

    if (note.status === 1 && vaultBal < params.minAmountRaw) {
      return {
        verified: false,
        noteId,
        vault: note.vault,
        vaultBalance: vaultBal,
        error: `ERC-6551 Note Vault ${note.vault} holds ${vaultBal.toString()} base units (< ${params.minAmountRaw.toString()}).`,
      };
    }

    return {
      verified: true,
      noteId,
      vault: note.vault,
      vaultBalance: vaultBal,
      requestHash: note.requestHash,
      status: note.status,
    };
  } catch (err) {
    return {
      verified: false,
      noteId,
      error: `On-chain SLA Note lookup failed on Chain ${params.chainId}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function inferTargetChainId(req: Request): Promise<number> {
  const url = new URL(req.url);
  const explicit =
    req.headers.get("x-payment-chain") ??
    req.headers.get("x-chain-id") ??
    url.searchParams.get("chainId");

  if (explicit) {
    const parsed = Number(explicit);
    if (parsed === AEVUM_FORK_CHAIN_ID || parsed === AEVUM_CHAIN_ID) {
      return parsed;
    }
  }

  // If fork is running and has deployed contracts while 44005 env is unset, default to 440050
  const forkDep = resolveServerDeployments(AEVUM_FORK_CHAIN_ID);
  const liveDep = resolveServerDeployments(AEVUM_CHAIN_ID);
  if (forkDep.slaNote && !liveDep.slaNote && (await isLocalForkReachable())) {
    return AEVUM_FORK_CHAIN_ID;
  }
  return AEVUM_CHAIN_ID;
}
