import {
  concatHex,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  keccak256,
  pad,
  parseAbi,
  parseAbiParameters,
  toHex,
  zeroAddress,
  type Account,
  type Address,
  type Hash,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import {
  AEVUM_BUNDLER_URL,
  AEVUM_CHAIN_ID,
  AEVUM_MIN_LEGACY_GAS_PRICE,
  AEVUM_OFFICIAL_ADDRESSES,
  sendLegacyTransaction,
} from "./chain.js";
import { fetchWithRetry } from "./http.js";

/** ERC-4337 EntryPoint v0.7 deployed on QDay Aevum Testnet. */
export const ENTRYPOINT_V07_ADDRESS: Address = AEVUM_OFFICIAL_ADDRESSES.entryPointV07;

/** ZeroDev Kernel v3.1 account factory deployed on QDay Aevum Testnet. */
export const KERNEL_V31_FACTORY_ADDRESS: Address = AEVUM_OFFICIAL_ADDRESSES.kernelFactoryV31;

/** Kernel v3.1 ECDSA root validator module deployed on QDay Aevum Testnet. */
export const KERNEL_V31_ECDSA_VALIDATOR_ADDRESS: Address = AEVUM_OFFICIAL_ADDRESSES.kernelEcdsaValidator;

/** Explicit non-Python User-Agent header required when calling https://bundler.qday.info. */
export const QLEAR_BUNDLER_USER_AGENT = "Qlear-SDK/1.0 (+https://explorer-test.qday.info)" as const;

/** Default salt (bytes32(0)) for primary Kernel v3.1 smart account derivation. */
export const DEFAULT_KERNEL_SALT: Hex =
  "0x0000000000000000000000000000000000000000000000000000000000000000";

/** ERC-7579 single-call execution mode (`bytes32(0)`). */
export const ERC7579_EXEC_MODE_SINGLE: Hex =
  "0x0000000000000000000000000000000000000000000000000000000000000000";

/** ERC-7579 batch-call execution mode (`0x01` callType in leading byte). */
export const ERC7579_EXEC_MODE_BATCH: Hex =
  "0x0100000000000000000000000000000000000000000000000000000000000000";

/** Dummy 65-byte ECDSA signature (`v = 27`) used during `eth_estimateUserOperationGas`. */
export const DUMMY_ECDSA_USEROP_SIGNATURE: Hex =
  "0xfffffffffffffffffffffffffffffff0000000000000000000000000000000007aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1c";

export const kernelV31AccountAbi = parseAbi([
  "function initialize(bytes21 _rootValidator, address hook, bytes validatorData, bytes hookData, bytes[] initConfig)",
  "function execute(bytes32 execMode, bytes executionCalldata) payable",
]);

export const kernelV31FactoryAbi = parseAbi([
  "function getAddress(bytes data, bytes32 salt) view returns (address)",
  "function createAccount(bytes data, bytes32 salt) payable returns (address)",
]);

export const entryPointV07Abi = parseAbi([
  "function getNonce(address sender, uint192 key) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function depositTo(address account) payable",
  "function getUserOpHash((address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature) userOp) view returns (bytes32)",
]);

/**
 * Encodes `Kernel.initialize(...)` calldata for an ECDSA-owned Kernel v3.1 account on Aevum.
 */
export function encodeKernelV31InitData(
  owner: Address,
  ecdsaValidator: Address = KERNEL_V31_ECDSA_VALIDATOR_ADDRESS,
): Hex {
  const checksummedOwner = getAddress(owner);
  const rootValidator = concatHex(["0x01", getAddress(ecdsaValidator)]) as Hex;
  return encodeFunctionData({
    abi: kernelV31AccountAbi,
    functionName: "initialize",
    args: [rootValidator, zeroAddress, checksummedOwner, "0x", []],
  });
}

/**
 * Computes the 24-byte (`uint192`) EntryPoint v0.7 nonce key used by Kernel v3.1 root ECDSA validation:
 * `[0x00 mode][0x00 root vType][20-byte validator address][0x0000 subKey]`.
 */
export function buildKernelV31NonceKey(
  ecdsaValidator: Address = KERNEL_V31_ECDSA_VALIDATOR_ADDRESS,
  subKey: number = 0,
): bigint {
  if (!Number.isInteger(subKey) || subKey < 0 || subKey > 0xffff) {
    throw new Error(`Kernel nonce subKey must fit in uint16 (0..65535), got ${subKey}.`);
  }
  const validatorHex = getAddress(ecdsaValidator).slice(2).toLowerCase();
  const subKeyHex = subKey.toString(16).padStart(4, "0");
  return BigInt(`0x0000${validatorHex}${subKeyHex}`);
}

/**
 * Encodes `Kernel.execute` single-call calldata (`abi.encodePacked(target, uint256(value), data)`).
 */
export function encodeKernelV31ExecuteSingle(target: Address, value: bigint, callData: Hex = "0x"): Hex {
  const packedExecution = concatHex([
    getAddress(target),
    pad(toHex(value), { size: 32 }),
    callData,
  ]);
  return encodeFunctionData({
    abi: kernelV31AccountAbi,
    functionName: "execute",
    args: [ERC7579_EXEC_MODE_SINGLE, packedExecution],
  });
}

export interface KernelBatchCall {
  target: Address;
  value?: bigint;
  data?: Hex;
}

/**
 * Encodes `Kernel.execute` batch-call calldata (`abi.encode((address,uint256,bytes)[])`).
 */
export function encodeKernelV31ExecuteBatch(calls: readonly KernelBatchCall[]): Hex {
  if (calls.length === 0) {
    throw new Error("Kernel batch execution requires at least one call.");
  }
  const encodedArray = encodeAbiParameters(
    parseAbiParameters("(address target, uint256 value, bytes callData)[]"),
    [
      calls.map((c) => ({
        target: getAddress(c.target),
        value: c.value ?? 0n,
        callData: c.data ?? ("0x" as Hex),
      })),
    ],
  );
  return encodeFunctionData({
    abi: kernelV31AccountAbi,
    functionName: "execute",
    args: [ERC7579_EXEC_MODE_BATCH, encodedArray],
  });
}

/**
 * Queries `KernelFactory.getAddress(initData, salt)` for the deterministic smart account address.
 */
export async function getKernelV31AccountAddress(
  publicClient: PublicClient,
  owner: Address,
  options: {
    salt?: Hex;
    factoryAddress?: Address;
    ecdsaValidator?: Address;
  } = {},
): Promise<Address> {
  const initData = encodeKernelV31InitData(owner, options.ecdsaValidator);
  const salt = options.salt ?? DEFAULT_KERNEL_SALT;
  const factoryAddress = getAddress(options.factoryAddress ?? KERNEL_V31_FACTORY_ADDRESS);
  const predicted = await publicClient.readContract({
    address: factoryAddress,
    abi: kernelV31FactoryAbi,
    functionName: "getAddress",
    args: [initData, salt],
  });
  return getAddress(predicted);
}

/**
 * Mandatory Aevum Bundler Fix #1:
 * `KernelFactory v3.1` on Chain 44005 is unstaked on EntryPoint v0.7, so `bundler.qday.info`
 * rejects UserOperations carrying non-empty `factory` / `initCode` under ERC-7562 rules.
 *
 * This helper inspects `eth_getCode(accountAddress)` and, if empty, deploys the Kernel v3.1
 * smart account upfront via a plain legacy `KernelFactory.createAccount` transaction so every
 * subsequent `UserOperation` runs with empty `initCode`.
 */
export async function ensureKernelV31Deployed(params: {
  publicClient: PublicClient;
  walletClient: WalletClient;
  owner: Address;
  salt?: Hex;
  factoryAddress?: Address;
  ecdsaValidator?: Address;
}): Promise<{ accountAddress: Address; alreadyDeployed: boolean; deploymentTxHash?: Hash }> {
  const salt = params.salt ?? DEFAULT_KERNEL_SALT;
  const factoryAddress = getAddress(params.factoryAddress ?? KERNEL_V31_FACTORY_ADDRESS);
  const initData = encodeKernelV31InitData(params.owner, params.ecdsaValidator);

  const accountAddress = await getKernelV31AccountAddress(params.publicClient, params.owner, {
    salt,
    factoryAddress,
    ecdsaValidator: params.ecdsaValidator,
  });

  const existingCode = await params.publicClient.getCode({ address: accountAddress });
  if (existingCode && existingCode !== "0x") {
    return { accountAddress, alreadyDeployed: true };
  }

  const createCallData = encodeFunctionData({
    abi: kernelV31FactoryAbi,
    functionName: "createAccount",
    args: [initData, salt],
  });

  const { hash } = await sendLegacyTransaction({
    publicClient: params.publicClient,
    walletClient: params.walletClient,
    request: {
      to: factoryAddress,
      data: createCallData,
    },
    waitForReceipt: true,
  });

  const postDeployCode = await params.publicClient.getCode({ address: accountAddress });
  if (!postDeployCode || postDeployCode === "0x") {
    throw new Error(`KernelFactory.createAccount(${accountAddress}) mined in ${hash}, but runtime bytecode is empty.`);
  }

  return {
    accountAddress,
    alreadyDeployed: false,
    deploymentTxHash: hash,
  };
}

export interface BundlerRpcCallOptions {
  bundlerUrl?: string;
  fetchFn?: typeof globalThis.fetch;
  userAgent?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
}

/**
 * Invokes a JSON-RPC 2.0 method on `https://bundler.qday.info` with an explicit non-Python
 * `User-Agent` header so Cloudflare/WAF rules never reject bundler requests.
 */
export async function callQdayBundlerRpc<T = unknown>(
  method: string,
  params: unknown[],
  options: BundlerRpcCallOptions = {},
): Promise<T> {
  const bundlerUrl = options.bundlerUrl ?? AEVUM_BUNDLER_URL;
  const fetchImpl = options.fetchFn ?? globalThis.fetch;
  const userAgent = options.userAgent ?? QLEAR_BUNDLER_USER_AGENT;

  if (/python/i.test(userAgent)) {
    throw new Error(`Invalid bundler User-Agent "${userAgent}": must not use a Python User-Agent header.`);
  }

  const response = await fetchWithRetry(
    fetchImpl,
    bundlerUrl,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": userAgent,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method,
        params,
      }),
    },
    {
      timeoutMs: options.timeoutMs,
      maxRetries: options.maxRetries,
      retryDelayMs: options.retryDelayMs,
    },
  );

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Bundler HTTP ${response.status} on ${method}: ${errText.slice(0, 240)}`);
  }

  const payload = (await response.json()) as {
    result?: T;
    error?: { code: number; message: string; data?: unknown };
  };

  if (payload.error) {
    const detail = payload.error.data ? ` (${JSON.stringify(payload.error.data)})` : "";
    throw new Error(`Bundler RPC error [${payload.error.code}] on ${method}: ${payload.error.message}${detail}`);
  }
  if (payload.result === undefined) {
    throw new Error(`Bundler RPC ${method} returned an empty result.`);
  }
  return payload.result;
}

export interface BundlerGasFees {
  maxPriorityFeePerGas: bigint;
  maxFeePerGas: bigint;
  rundlerPriorityFee: bigint;
}

/**
 * Mandatory Aevum Bundler Fix #2:
 * Queries `rundler_maxPriorityFeePerGas` (~1.2 gwei) on `https://bundler.qday.info` with a
 * non-Python `User-Agent` and computes `maxFeePerGas` so UserOperations never underprice
 * against Aevum's 7-wei base fee.
 */
export async function fetchBundlerGasFees(
  publicClient?: PublicClient,
  options: BundlerRpcCallOptions = {},
): Promise<BundlerGasFees> {
  const rundlerHex = await callQdayBundlerRpc<Hex>("rundler_maxPriorityFeePerGas", [], options);
  const rundlerPriorityFee = BigInt(rundlerHex);
  const priorityFloor = 1_200_000_000n; // 1.2 gwei safety floor matching bundler.qday.info minimum
  // Add 10% headroom above rundler_maxPriorityFeePerGas to tolerate minor tip fluctuation.
  const bufferedPriority = (rundlerPriorityFee * 110n) / 100n;
  const maxPriorityFeePerGas = bufferedPriority > priorityFloor ? bufferedPriority : priorityFloor;

  let baseFeeEstimate = AEVUM_MIN_LEGACY_GAS_PRICE;
  if (publicClient) {
    const rpcGasPrice = await publicClient.getGasPrice().catch(() => AEVUM_MIN_LEGACY_GAS_PRICE);
    if (rpcGasPrice > baseFeeEstimate) {
      baseFeeEstimate = rpcGasPrice;
    }
  }

  const maxFeePerGas =
    maxPriorityFeePerGas > baseFeeEstimate ? maxPriorityFeePerGas + 100_000_000n : baseFeeEstimate + maxPriorityFeePerGas;

  return {
    maxPriorityFeePerGas,
    maxFeePerGas,
    rundlerPriorityFee,
  };
}

/** ERC-4337 EntryPoint v0.7 unpacked JSON-RPC UserOperation (no factory fields when pre-deployed). */
export interface UserOperationV07 {
  sender: Address;
  nonce: bigint;
  callData: Hex;
  callGasLimit: bigint;
  verificationGasLimit: bigint;
  preVerificationGas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  signature: Hex;
}

export interface PackedUserOperationV07 {
  sender: Address;
  nonce: bigint;
  initCode: Hex;
  callData: Hex;
  accountGasLimits: Hex;
  preVerificationGas: bigint;
  gasFees: Hex;
  paymasterAndData: Hex;
  signature: Hex;
}

export function packUint128Pair(high128: bigint, low128: bigint): Hex {
  const highHex = pad(toHex(high128), { size: 16 });
  const lowHex = pad(toHex(low128), { size: 16 });
  return concatHex([highHex, lowHex]);
}

export function toPackedUserOperationV07(userOp: UserOperationV07): PackedUserOperationV07 {
  return {
    sender: getAddress(userOp.sender),
    nonce: userOp.nonce,
    initCode: "0x",
    callData: userOp.callData,
    accountGasLimits: packUint128Pair(userOp.verificationGasLimit, userOp.callGasLimit),
    preVerificationGas: userOp.preVerificationGas,
    gasFees: packUint128Pair(userOp.maxPriorityFeePerGas, userOp.maxFeePerGas),
    paymasterAndData: "0x",
    signature: userOp.signature,
  };
}

export function formatUserOpV07ForRpc(userOp: UserOperationV07): Record<string, string> {
  return {
    sender: getAddress(userOp.sender),
    nonce: toHex(userOp.nonce),
    callData: userOp.callData,
    callGasLimit: toHex(userOp.callGasLimit),
    verificationGasLimit: toHex(userOp.verificationGasLimit),
    preVerificationGas: toHex(userOp.preVerificationGas),
    maxFeePerGas: toHex(userOp.maxFeePerGas),
    maxPriorityFeePerGas: toHex(userOp.maxPriorityFeePerGas),
    signature: userOp.signature,
  };
}

/**
 * Pure deterministic EntryPoint v0.7 `userOpHash` computation matching `EntryPoint.getUserOpHash`
 * (`UserOperationLib.hash` + `(userOpHash, entryPointAddress, chainId)` ABI encoding per ERC-4337 v0.7).
 */
export function computeEntryPointV07UserOpHash(
  userOp: UserOperationV07,
  chainId: number = AEVUM_CHAIN_ID,
  entryPointAddress: Address = ENTRYPOINT_V07_ADDRESS,
): Hex {
  const packed = toPackedUserOperationV07(userOp);
  const packedOpHash = keccak256(
    encodeAbiParameters(
      parseAbiParameters("address, uint256, bytes32, bytes32, bytes32, uint256, bytes32, bytes32"),
      [
        packed.sender,
        packed.nonce,
        keccak256(packed.initCode),
        keccak256(packed.callData),
        packed.accountGasLimits,
        packed.preVerificationGas,
        packed.gasFees,
        keccak256(packed.paymasterAndData),
      ],
    ),
  );

  return keccak256(
    encodeAbiParameters(parseAbiParameters("bytes32, address, uint256"), [
      packedOpHash,
      getAddress(entryPointAddress),
      BigInt(chainId),
    ]),
  );
}

export async function getKernelV31Nonce(
  publicClient: PublicClient,
  sender: Address,
  options: {
    entryPointAddress?: Address;
    ecdsaValidator?: Address;
    subKey?: number;
  } = {},
): Promise<bigint> {
  const entryPoint = getAddress(options.entryPointAddress ?? ENTRYPOINT_V07_ADDRESS);
  const key = buildKernelV31NonceKey(options.ecdsaValidator, options.subKey ?? 0);
  return publicClient.readContract({
    address: entryPoint,
    abi: entryPointV07Abi,
    functionName: "getNonce",
    args: [getAddress(sender), key],
  });
}

export interface BundlerGasEstimate {
  preVerificationGas: bigint;
  verificationGasLimit: bigint;
  callGasLimit: bigint;
}

export async function estimateKernelUserOperationGas(
  userOp: UserOperationV07,
  entryPointAddress: Address = ENTRYPOINT_V07_ADDRESS,
  options: BundlerRpcCallOptions = {},
): Promise<BundlerGasEstimate> {
  const rpcUserOp = formatUserOpV07ForRpc({
    ...userOp,
    signature: DUMMY_ECDSA_USEROP_SIGNATURE,
  });

  const raw = await callQdayBundlerRpc<{
    preVerificationGas: Hex;
    verificationGasLimit: Hex;
    callGasLimit: Hex;
  }>("eth_estimateUserOperationGas", [rpcUserOp, getAddress(entryPointAddress)], options);

  return {
    preVerificationGas: (BigInt(raw.preVerificationGas) * 115n) / 100n,
    verificationGasLimit: (BigInt(raw.verificationGasLimit) * 120n) / 100n,
    callGasLimit: (BigInt(raw.callGasLimit) * 120n) / 100n,
  };
}

export interface UserOperationReceiptResult {
  userOpHash: Hex;
  success: boolean;
  actualGasCost: bigint;
  actualGasUsed: bigint;
  transactionHash: Hash;
  blockNumber: bigint;
}

export async function waitForUserOperationReceipt(
  userOpHash: Hex,
  options: BundlerRpcCallOptions & { timeoutMs?: number; pollIntervalMs?: number } = {},
): Promise<UserOperationReceiptResult> {
  const timeoutMs = options.timeoutMs ?? 45_000;
  const pollIntervalMs = options.pollIntervalMs ?? 1500;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const receipt = await callQdayBundlerRpc<{
      userOpHash: Hex;
      success: boolean;
      actualGasCost: Hex;
      actualGasUsed: Hex;
      receipt: { transactionHash: Hash; blockNumber: Hex };
    } | null>("eth_getUserOperationReceipt", [userOpHash], options).catch(() => null);

    if (receipt && receipt.receipt?.transactionHash) {
      return {
        userOpHash: receipt.userOpHash,
        success: Boolean(receipt.success),
        actualGasCost: BigInt(receipt.actualGasCost),
        actualGasUsed: BigInt(receipt.actualGasUsed),
        transactionHash: receipt.receipt.transactionHash,
        blockNumber: BigInt(receipt.receipt.blockNumber),
      };
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  throw new Error(`Timed out after ${timeoutMs}ms waiting for UserOperation receipt ${userOpHash}.`);
}

/**
 * End-to-end Kernel v3.1 UserOperation submitter for QDay Aevum's live `bundler.qday.info`:
 *  1. Ensures the Kernel v3.1 smart account is deployed beforehand (`initCode = 0x`).
 *  2. Fetches `rundler_maxPriorityFeePerGas` with a non-Python `User-Agent`.
 *  3. Reads the Kernel v3.1 validator-scoped nonce from `EntryPoint v0.7`.
 *  4. Estimates gas via `eth_estimateUserOperationGas`, signs `EntryPoint.getUserOpHash` with the
 *     owner's ECDSA key (EIP-191 personal_sign), submits `eth_sendUserOperation`, and awaits receipt.
 */
export async function sendKernelV31UserOperation(params: {
  publicClient: PublicClient;
  deployerWalletClient: WalletClient;
  ownerAccount: Account;
  calls: KernelBatchCall | readonly KernelBatchCall[];
  salt?: Hex;
  entryPointAddress?: Address;
  factoryAddress?: Address;
  ecdsaValidator?: Address;
  bundlerOptions?: BundlerRpcCallOptions;
  waitForReceipt?: boolean;
}): Promise<{
  accountAddress: Address;
  deploymentTxHash?: Hash;
  userOpHash: Hex;
  receipt?: UserOperationReceiptResult;
}> {
  const entryPointAddress = getAddress(params.entryPointAddress ?? ENTRYPOINT_V07_ADDRESS);

  const { accountAddress, deploymentTxHash } = await ensureKernelV31Deployed({
    publicClient: params.publicClient,
    walletClient: params.deployerWalletClient,
    owner: params.ownerAccount.address,
    salt: params.salt,
    factoryAddress: params.factoryAddress,
    ecdsaValidator: params.ecdsaValidator,
  });

  const callData = Array.isArray(params.calls)
    ? params.calls.length === 1
      ? encodeKernelV31ExecuteSingle(
          params.calls[0]!.target,
          params.calls[0]!.value ?? 0n,
          params.calls[0]!.data ?? "0x",
        )
      : encodeKernelV31ExecuteBatch(params.calls)
    : encodeKernelV31ExecuteSingle(
        (params.calls as KernelBatchCall).target,
        (params.calls as KernelBatchCall).value ?? 0n,
        (params.calls as KernelBatchCall).data ?? "0x",
      );

  const [nonce, fees] = await Promise.all([
    getKernelV31Nonce(params.publicClient, accountAddress, {
      entryPointAddress,
      ecdsaValidator: params.ecdsaValidator,
    }),
    fetchBundlerGasFees(params.publicClient, params.bundlerOptions),
  ]);

  const draftUserOp: UserOperationV07 = {
    sender: accountAddress,
    nonce,
    callData,
    callGasLimit: 150_000n,
    verificationGasLimit: 180_000n,
    preVerificationGas: 60_000n,
    maxFeePerGas: fees.maxFeePerGas,
    maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
    signature: DUMMY_ECDSA_USEROP_SIGNATURE,
  };

  const gasEstimate = await estimateKernelUserOperationGas(
    draftUserOp,
    entryPointAddress,
    params.bundlerOptions,
  );

  const unsignedUserOp: UserOperationV07 = {
    ...draftUserOp,
    ...gasEstimate,
  };

  const onChainUserOpHash = await params.publicClient.readContract({
    address: entryPointAddress,
    abi: entryPointV07Abi,
    functionName: "getUserOpHash",
    args: [toPackedUserOperationV07(unsignedUserOp)],
  });

  if (!params.ownerAccount.signMessage) {
    throw new Error("ownerAccount must support signMessage to sign Kernel v3.1 UserOperations.");
  }
  const signature = await params.ownerAccount.signMessage({
    message: { raw: onChainUserOpHash },
  });

  const signedUserOp: UserOperationV07 = {
    ...unsignedUserOp,
    signature,
  };

  const userOpHash = await callQdayBundlerRpc<Hex>(
    "eth_sendUserOperation",
    [formatUserOpV07ForRpc(signedUserOp), entryPointAddress],
    params.bundlerOptions,
  );

  if (params.waitForReceipt === false) {
    return { accountAddress, deploymentTxHash, userOpHash };
  }

  const receipt = await waitForUserOperationReceipt(userOpHash, params.bundlerOptions);
  return {
    accountAddress,
    deploymentTxHash,
    userOpHash,
    receipt,
  };
}
