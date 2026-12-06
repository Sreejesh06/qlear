import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  encodeFunctionData,
  http,
  keccak256,
  parseAbiParameters,
  toBytes,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { AEVUM_FORK_CHAIN_ID, aevumFork, aevumRpcUrl, aevumTestnet, forkRpcUrl } from "./chains";

export const QUANTUM_ACTIONS = {
  UNFREEZE: keccak256(toBytes("UNFREEZE_TREASURY")),
  ROTATE_OWNER: keccak256(toBytes("ROTATE_OWNER_AND_BRAKE")),
  SWEEP: keccak256(toBytes("SWEEP_TREASURY")),
  UPDATE_CEILING: keccak256(toBytes("UPDATE_TREASURY_CEILING")),
  RESET_STRIKES: keccak256(toBytes("RESET_AGENT_STRIKES")),
} as const;

export const slaOrderEip712Types = {
  SLAOrder: [
    { name: "agent", type: "address" },
    { name: "orderId", type: "bytes32" },
    { name: "payeeHandleHash", type: "bytes32" },
    { name: "vendorWallet", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "minValidationScore", type: "uint8" },
    { name: "slaDeadline", type: "uint64" },
    { name: "schemaHash", type: "bytes32" },
    { name: "validator", type: "address" },
    { name: "orderURIHash", type: "bytes32" },
    { name: "epoch", type: "uint64" },
    { name: "nonce", type: "uint256" },
    { name: "sigDeadline", type: "uint256" },
  ],
} as const;

export const quantumSealEip712Types = {
  QuantumSeal: [
    { name: "action", type: "bytes32" },
    { name: "paramsHash", type: "bytes32" },
    { name: "pqcNonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export function treasuryDomain(chainId: number, treasury: Address) {
  return {
    name: "QlearHybridTreasury",
    version: "1",
    chainId,
    verifyingContract: treasury,
  } as const;
}

export function buildSlaOrderTypedData(params: {
  chainId: number;
  treasury: Address;
  agent: Address;
  orderId: Hex;
  payeeHandle: string;
  vendorWallet: Address;
  amount: bigint;
  minValidationScore: number;
  slaDeadline: bigint;
  schemaHash: Hex;
  validator: Address;
  orderURI: string;
  epoch: bigint;
  nonce: bigint;
  sigDeadline: bigint;
}) {
  return {
    domain: treasuryDomain(params.chainId, params.treasury),
    types: slaOrderEip712Types,
    primaryType: "SLAOrder" as const,
    message: {
      agent: params.agent,
      orderId: params.orderId,
      payeeHandleHash: keccak256(toBytes(params.payeeHandle)),
      vendorWallet: params.vendorWallet,
      amount: params.amount,
      minValidationScore: params.minValidationScore,
      slaDeadline: params.slaDeadline,
      schemaHash: params.schemaHash,
      validator: params.validator,
      orderURIHash: keccak256(toBytes(params.orderURI)),
      epoch: params.epoch,
      nonce: params.nonce,
      sigDeadline: params.sigDeadline,
    },
  };
}

export type QuantumSealPayloadSpec =
  | { kind: "unfreeze"; treasury: Address }
  | { kind: "rotate_owner"; newOwner: Address; newBrakeKey: Address }
  | { kind: "sweep"; to: Address; amount: bigint }
  | { kind: "update_ceiling"; newCeiling: bigint }
  | { kind: "reset_strikes"; agent: Address };

export function computeQuantumParamsAndAction(spec: QuantumSealPayloadSpec): {
  action: Hex;
  paramsHash: Hex;
} {
  switch (spec.kind) {
    case "unfreeze":
      return {
        action: QUANTUM_ACTIONS.UNFREEZE,
        paramsHash: keccak256(
          encodeAbiParameters(parseAbiParameters("address, bool"), [spec.treasury, true]),
        ),
      };
    case "rotate_owner":
      return {
        action: QUANTUM_ACTIONS.ROTATE_OWNER,
        paramsHash: keccak256(
          encodeAbiParameters(parseAbiParameters("address, address"), [
            spec.newOwner,
            spec.newBrakeKey,
          ]),
        ),
      };
    case "sweep":
      return {
        action: QUANTUM_ACTIONS.SWEEP,
        paramsHash: keccak256(
          encodeAbiParameters(parseAbiParameters("address, uint256"), [
            spec.to,
            spec.amount,
          ]),
        ),
      };
    case "update_ceiling":
      return {
        action: QUANTUM_ACTIONS.UPDATE_CEILING,
        paramsHash: keccak256(
          encodeAbiParameters(parseAbiParameters("uint256"), [spec.newCeiling]),
        ),
      };
    case "reset_strikes":
      return {
        action: QUANTUM_ACTIONS.RESET_STRIKES,
        paramsHash: keccak256(
          encodeAbiParameters(parseAbiParameters("address"), [spec.agent]),
        ),
      };
  }
}

export function buildQuantumSealTypedData(params: {
  chainId: number;
  treasury: Address;
  pqcNonce: bigint;
  deadline: bigint;
  spec: QuantumSealPayloadSpec;
}) {
  const { action, paramsHash } = computeQuantumParamsAndAction(params.spec);
  return {
    domain: treasuryDomain(params.chainId, params.treasury),
    types: quantumSealEip712Types,
    primaryType: "QuantumSeal" as const,
    message: {
      action,
      paramsHash,
      pqcNonce: params.pqcNonce,
      deadline: params.deadline,
    },
  };
}

export function createBrowserPublicClient(chainId: number) {
  const isFork = chainId === AEVUM_FORK_CHAIN_ID;
  return createPublicClient({
    chain: isFork ? aevumFork : aevumTestnet,
    transport: http(isFork ? forkRpcUrl : aevumRpcUrl, { retryCount: 3 }),
  });
}

/**
 * Signs a legacy EVM transaction locally in the browser using an ephemeral session key
 * so `/api/relay` (`broadcast_signed_tx`) can submit it without the private key ever leaving the browser.
 */
export async function signBrowserSessionLegacyTx(params: {
  chainId: number;
  privateKey: Hex;
  to: Address;
  data: Hex;
  gasLimit?: bigint;
}): Promise<Hex> {
  const isFork = params.chainId === AEVUM_FORK_CHAIN_ID;
  const chain = isFork ? aevumFork : aevumTestnet;
  const rpc = isFork ? forkRpcUrl : aevumRpcUrl;
  const account = privateKeyToAccount(params.privateKey);

  const pub = createPublicClient({ chain, transport: http(rpc) });
  const wallet = createWalletClient({ account, chain, transport: http(rpc) });

  const [nonce, gasPrice, estimatedGas] = await Promise.all([
    pub.getTransactionCount({ address: account.address, blockTag: "pending" }),
    pub.getGasPrice().catch(() => 1_000_000_000n),
    params.gasLimit
      ? Promise.resolve(params.gasLimit)
      : pub
          .estimateGas({ account: account.address, to: params.to, data: params.data })
          .then((g) => (g * 130n) / 100n)
          .catch(() => 350_000n),
  ]);

  const effectiveGasPrice = gasPrice < 1_000_000_000n ? 1_000_000_000n : gasPrice;

  return wallet.signTransaction({
    account,
    to: params.to,
    data: params.data,
    nonce,
    gas: estimatedGas,
    gasPrice: effectiveGasPrice,
    type: "legacy",
  });
}

export { encodeFunctionData };
