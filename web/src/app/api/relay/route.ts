import { evaluateSLADelivery } from "@qlear/sdk/slaVerifier";
import { authorizationWindow, tusd8Domain, receiveWithAuthorizationTypes } from "@qlear/sdk/tusd8";
import { NextResponse } from "next/server";
import {
  decodeEventLog,
  encodeFunctionData,
  getAddress,
  isAddress,
  isHex,
  parseSignature,
  parseTransaction,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { AEVUM_CHAIN_ID, AEVUM_FORK_CHAIN_ID } from "@/lib/chains";
import {
  qlearErc8004RegistryAbi,
  qlearHybridTreasuryAbi,
  qlearSlaNoteAbi,
  qlearTreasuryFactoryAbi,
  tusd8Abi,
} from "@/lib/contracts";
import { explainError } from "@/lib/errors";
import {
  createRelayerWalletClient,
  forkRpc,
  fundTusd8OnLocalFork,
  getPublicClientForChain,
  isLocalForkReachable,
  resolveRelayerAccount,
  resolveServerDeployments,
} from "@/lib/serverChain";

export const runtime = "nodejs";

const PER_IP_PER_MINUTE = 30;
const PER_SENDER_PER_MINUTE = 15;
const LIVE_DRIPS_PER_IP_PER_HOUR = 3;
const DAILY_TX_LIMIT = Number(process.env.RELAYER_DAILY_TX_LIMIT ?? 500);
const MAX_EIP3009_WINDOW = 3600n;

const rateBuckets = new Map<string, number[]>();
function isRateLimited(bucket: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const recent = (rateBuckets.get(bucket) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  rateBuckets.set(bucket, recent);
  if (rateBuckets.size > 5_000) {
    for (const [k, stamps] of rateBuckets) {
      if (stamps.every((t) => now - t >= windowMs)) rateBuckets.delete(k);
    }
  }
  return recent.length > limit;
}

let utcDay = "";
let txSentToday = 0;
function checkDailyCap(): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== utcDay) {
    utcDay = today;
    txSentToday = 0;
  }
  return txSentToday >= DAILY_TX_LIMIT;
}

function getClientIp(req: Request): string {
  const trusted = process.env.TRUSTED_IP_HEADER?.trim().toLowerCase();
  if (trusted) return req.headers.get(trusted)?.split(",")[0]?.trim() || "local";
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",").at(-1)?.trim() || "local";
  return req.headers.get("x-real-ip")?.trim() || "local";
}

function fail(error: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status });
}

async function isAuthorizedQlearTreasury(
  chainId: number,
  candidate: Address,
): Promise<boolean> {
  const dep = resolveServerDeployments(chainId);
  if (dep.treasury && dep.treasury.toLowerCase() === candidate.toLowerCase()) {
    return true;
  }
  if (!dep.slaNote) return false;
  try {
    const client = getPublicClientForChain(chainId);
    const noteContract = await client.readContract({
      address: candidate,
      abi: [
        {
          type: "function",
          name: "slaNote",
          stateMutability: "view",
          inputs: [],
          outputs: [{ name: "", type: "address" }],
        },
      ] as const,
      functionName: "slaNote",
    });
    return noteContract.toLowerCase() === dep.slaNote.toLowerCase();
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const rawChain = Number(url.searchParams.get("chainId") ?? AEVUM_CHAIN_ID);
  const chainId = rawChain === AEVUM_FORK_CHAIN_ID ? AEVUM_FORK_CHAIN_ID : AEVUM_CHAIN_ID;

  const [relayerInfo, forkReachable] = await Promise.all([
    resolveRelayerAccount(chainId),
    isLocalForkReachable(),
  ]);

  const liveDeployments = resolveServerDeployments(AEVUM_CHAIN_ID);
  const forkDeployments = resolveServerDeployments(AEVUM_FORK_CHAIN_ID);
  const activeDep = chainId === AEVUM_FORK_CHAIN_ID ? forkDeployments : liveDeployments;

  return NextResponse.json(
    {
      enabled: Boolean(relayerInfo.account && (activeDep.treasury || activeDep.treasuryFactory)),
      mode: relayerInfo.mode,
      relayer: relayerInfo.account?.address ?? null,
      reason: relayerInfo.reason,
      forkReachable,
      deployments: {
        "44005": liveDeployments,
        "440050": forkDeployments,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: Request) {
  const ip = getClientIp(req);
  if (isRateLimited(`ip:${ip}`, PER_IP_PER_MINUTE)) {
    return fail("Relayer rate limit exceeded for this IP. Wait 60 seconds.", 429);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return fail("Invalid JSON request body.");
  }

  const chainId =
    Number(body.chainId) === AEVUM_FORK_CHAIN_ID ? AEVUM_FORK_CHAIN_ID : AEVUM_CHAIN_ID;
  const action = typeof body.action === "string" ? body.action : "";
  const dep = resolveServerDeployments(chainId);
  const client = getPublicClientForChain(chainId);

  // Read-only / eth_call simulation drill works even without a funded relayer key!
  if (action === "quantum_theft_drill_simulate") {
    const treasury = typeof body.treasury === "string" && isAddress(body.treasury)
      ? getAddress(body.treasury)
      : dep.treasury;
    const newOwner = typeof body.newOwner === "string" && isAddress(body.newOwner)
      ? getAddress(body.newOwner)
      : undefined;
    const deadline = BigInt(String(body.deadline ?? Math.floor(Date.now() / 1000) + 600));
    const stolenOwnerSig =
      typeof body.stolenOwnerSig === "string" && isHex(body.stolenOwnerSig)
        ? body.stolenOwnerSig
        : ("0x" as Hex);

    if (!treasury || !newOwner) {
      return fail("Missing treasury or attacker target owner address.");
    }
    if (!(await isAuthorizedQlearTreasury(chainId, treasury))) {
      return fail("Target address is not a verified QlearHybridTreasury contract.", 403);
    }

    try {
      await client.simulateContract({
        address: treasury,
        abi: qlearHybridTreasuryAbi,
        functionName: "rotateOwnerWithQuantumSeal",
        args: [newOwner, newOwner, deadline, stolenOwnerSig, "0x", "0x"],
      });
      return fail("Unexpected: simulation succeeded without ML-DSA-65 signature.", 500);
    } catch (simErr) {
      const explained = explainError(simErr);
      let minedRevertHash: Hex | null = null;
      let minedBlock: string | null = null;
      let minedGasUsed: string | null = null;

      // On local fork 440050, optionally broadcast the deliberate revert so judges can inspect a real mined revert receipt
      if (chainId === AEVUM_FORK_CHAIN_ID && body.mineOnFork === true) {
        const relayerInfo = await resolveRelayerAccount(chainId);
        if (relayerInfo.account) {
          try {
            const wallet = createRelayerWalletClient(chainId, relayerInfo.account);
            const data = encodeFunctionData({
              abi: qlearHybridTreasuryAbi,
              functionName: "rotateOwnerWithQuantumSeal",
              args: [newOwner, newOwner, deadline, stolenOwnerSig, "0x", "0x"],
            });
            const txHash = await wallet.sendTransaction({
              to: treasury,
              data,
              gas: 220_000n,
              type: "legacy",
            });
            const receipt = await client.waitForTransactionReceipt({ hash: txHash });
            minedRevertHash = txHash;
            minedBlock = receipt.blockNumber.toString();
            minedGasUsed = receipt.gasUsed.toString();
          } catch {
            // Simulation already proved revert if node rejects pre-broadcast reverted tx
          }
        }
      }

      return NextResponse.json({
        rejected: true,
        errorName: "MissingMLDSA65QuantumSeal",
        detail: explained,
        minedRevertHash,
        blockNumber: minedBlock,
        gasUsed: minedGasUsed,
      });
    }
  }

  // All state-mutating relayed actions require an active relayer account
  const relayerInfo = await resolveRelayerAccount(chainId);
  if (!relayerInfo.account) {
    return fail(
      relayerInfo.reason ??
        `Relayer is disabled on Chain ${chainId} (${relayerInfo.mode}). Connect a browser wallet or run Local Fork 440050.`,
      503,
      { mode: relayerInfo.mode },
    );
  }
  if (checkDailyCap()) {
    return fail("Relayer daily transaction ceiling reached.", 503);
  }

  const relayerAccount = relayerInfo.account;
  const wallet = createRelayerWalletClient(chainId, relayerAccount);

  try {
    // 1. Provision isolated browser-session QlearHybridTreasury bound to the judge's in-browser ML-DSA-65 keypair
    if (action === "provision_session") {
      const cfoOwner =
        typeof body.cfoOwner === "string" && isAddress(body.cfoOwner)
          ? getAddress(body.cfoOwner)
          : undefined;
      const pqcPublicKeyHash =
        typeof body.pqcPublicKeyHash === "string" &&
        isHex(body.pqcPublicKeyHash) &&
        body.pqcPublicKeyHash.length === 66
          ? body.pqcPublicKeyHash
          : undefined;

      if (!cfoOwner || !pqcPublicKeyHash) {
        return fail("Missing cfoOwner or 32-byte pqcPublicKeyHash.");
      }
      if (isRateLimited(`sender:${cfoOwner.toLowerCase()}`, PER_SENDER_PER_MINUTE)) {
        return fail("Too many session provisioning calls for this key.", 429);
      }
      if (!dep.treasuryFactory) {
        return fail(`QlearTreasuryFactory is not deployed on Chain ${chainId}.`, 503);
      }

      if (chainId === AEVUM_FORK_CHAIN_ID) {
        // Fund ephemeral CFO owner with gas + 10.00 forked tUSD8 (10_000_000 base units, 6 decimals)
        await fundTusd8OnLocalFork(cfoOwner, 10_000_000n, dep.tusd8);
      } else {
        // On live Chain 44005, drip 0.004 tQDAY gas and 0.20 tUSD8 (200_000 base units) when needed, capped at 3 drips/IP/hour
        const [gasBal, cfoTusd8Bal, relayerTusd8Bal] = await Promise.all([
          client.getBalance({ address: cfoOwner }),
          client.readContract({
            address: dep.tusd8,
            abi: tusd8Abi,
            functionName: "balanceOf",
            args: [cfoOwner],
          }),
          client.readContract({
            address: dep.tusd8,
            abi: tusd8Abi,
            functionName: "balanceOf",
            args: [relayerAccount.address],
          }),
        ]);

        const needsGasDrip = gasBal < 1_000_000_000_000_000n;
        const needsTusd8Drip = cfoTusd8Bal < 200_000n && relayerTusd8Bal >= 400_000n;

        if (needsGasDrip || needsTusd8Drip) {
          if (
            isRateLimited(
              `live-drip:${ip}`,
              LIVE_DRIPS_PER_IP_PER_HOUR,
              3_600_000,
            )
          ) {
            return fail(
              "Live Chain 44005 session drip limit reached (max 3 per IP per hour). Connect a funded wallet or switch to Local Fork 440050.",
              429,
            );
          }

          if (needsGasDrip) {
            const dripHash = await wallet.sendTransaction({
              to: cfoOwner,
              value: 4_000_000_000_000_000n,
              type: "legacy",
            });
            txSentToday++;
            await client.waitForTransactionReceipt({ hash: dripHash });
          }

          if (needsTusd8Drip) {
            const transferCall = {
              account: relayerAccount,
              address: dep.tusd8,
              abi: tusd8Abi,
              functionName: "transfer",
              args: [cfoOwner, 200_000n],
            } as const;
            await client.simulateContract(transferCall);
            const tusd8Hash = await wallet.writeContract({
              ...transferCall,
              type: "legacy",
            });
            txSentToday++;
            await client.waitForTransactionReceipt({ hash: tusd8Hash });
          }
        }
      }

      const ceiling = 250_000_000n; // 250.00 tUSD8 daily ceiling (6 decimals)
      const call = {
        account: relayerAccount,
        address: dep.treasuryFactory,
        abi: qlearTreasuryFactoryAbi,
        functionName: "createTreasury",
        args: [cfoOwner, cfoOwner, pqcPublicKeyHash, ceiling],
      } as const;
      const sim = await client.simulateContract(call);
      const hash = await wallet.writeContract({
        ...call,
        type: "legacy",
      });
      txSentToday++;
      const receipt = await client.waitForTransactionReceipt({ hash });

      let sessionTreasury: Address = sim.result;
      for (const log of receipt.logs) {
        try {
          const decoded = decodeEventLog({
            abi: qlearTreasuryFactoryAbi,
            data: log.data,
            topics: log.topics,
          });
          if (decoded.eventName === "TreasuryCreated") {
            sessionTreasury = decoded.args.treasury;
          }
        } catch {
          // Non-matching event log
        }
      }

      return NextResponse.json({
        hash,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        sessionTreasury,
        relayer: relayerAccount.address,
      });
    }

    // 2. Fund local fork address with forked 6-decimal tUSD8 (strictly Chain 440050 only)
    if (action === "fork_faucet") {
      if (chainId !== AEVUM_FORK_CHAIN_ID) {
        return fail("Fork faucet is restricted strictly to Local Aevum Fork (440050).", 403);
      }
      const recipient =
        typeof body.recipient === "string" && isAddress(body.recipient)
          ? getAddress(body.recipient)
          : undefined;
      const amountRaw = BigInt(String(body.amountRaw ?? "10000000")); // default 10.00 tUSD8
      if (!recipient || amountRaw <= 0n || amountRaw > 1_000_000_000n) {
        return fail("Invalid fork faucet recipient or amount (max 1,000 tUSD8).");
      }
      await fundTusd8OnLocalFork(recipient, amountRaw, dep.tusd8);
      return NextResponse.json({
        funded: true,
        recipient,
        amountRaw: amountRaw.toString(),
      });
    }

    // 3. Broadcast a pre-signed raw legacy transaction targeting whitelisted Qlear contracts
    if (action === "broadcast_signed_tx") {
      const signedTx =
        typeof body.signedTx === "string" && isHex(body.signedTx) ? body.signedTx : undefined;
      if (!signedTx) return fail("Missing hex signedTx.");

      const parsed = parseTransaction(signedTx);
      const target = parsed.to ? getAddress(parsed.to) : undefined;
      if (!target) return fail("Contract creation via raw relay is forbidden.", 403);

      const allowedStatic = [
        dep.treasury,
        dep.slaNote,
        dep.erc8004Registry,
        dep.treasuryFactory,
      ]
        .filter((a): a is Address => Boolean(a))
        .some((a) => a.toLowerCase() === target.toLowerCase());

      const allowedDynamic = allowedStatic || (await isAuthorizedQlearTreasury(chainId, target));
      if (!allowedDynamic) {
        return fail("Target contract is not whitelisted by the Qlear relayer.", 403);
      }

      const hash = await client.sendRawTransaction({ serializedTransaction: signedTx });
      txSentToday++;
      const receipt = await client.waitForTransactionReceipt({ hash });
      return NextResponse.json({
        hash,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        status: receipt.status,
      });
    }

    // 4. Gasless EIP-3009 Deposit (`QlearHybridTreasury.depositWithAuthorization`)
    if (action === "deposit_with_authorization") {
      const treasury =
        typeof body.treasury === "string" && isAddress(body.treasury)
          ? getAddress(body.treasury)
          : dep.treasury;
      const depositId =
        typeof body.depositId === "string" && isHex(body.depositId) && body.depositId.length === 66
          ? body.depositId
          : undefined;
      const from =
        typeof body.from === "string" && isAddress(body.from)
          ? getAddress(body.from)
          : undefined;
      const amount = BigInt(String(body.amount ?? "0"));
      const validAfter = BigInt(String(body.validAfter ?? "0"));
      const validBefore = BigInt(String(body.validBefore ?? "0"));
      const signature =
        typeof body.signature === "string" && isHex(body.signature) ? body.signature : undefined;

      if (!treasury || !depositId || !from || amount <= 0n || !signature) {
        return fail("Malformed depositWithAuthorization request.");
      }
      if (!(await isAuthorizedQlearTreasury(chainId, treasury))) {
        return fail("Target contract is not an authorized QlearHybridTreasury.", 403);
      }
      const nowSec = BigInt(Math.floor(Date.now() / 1000));
      if (validBefore > nowSec + MAX_EIP3009_WINDOW + 120n) {
        return fail("EIP-3009 authorization window exceeds 1-hour maximum.");
      }
      if (isRateLimited(`sender:${from.toLowerCase()}`, PER_SENDER_PER_MINUTE)) {
        return fail("Too many relayed requests from this address.", 429);
      }

      const { v, r, s, yParity } = parseSignature(signature);
      const vNum = v !== undefined ? Number(v) : 27 + (yParity ?? 0);

      const call = {
        account: relayerAccount,
        address: treasury,
        abi: qlearHybridTreasuryAbi,
        functionName: "depositWithAuthorization",
        args: [depositId, from, amount, validAfter, validBefore, vNum, r, s],
      } as const;
      await client.simulateContract(call);
      const hash = await wallet.writeContract({ ...call, type: "legacy" });
      txSentToday++;
      const receipt = await client.waitForTransactionReceipt({ hash });

      return NextResponse.json({
        hash,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
      });
    }

    // 5. Gasless EIP-712 Agent SLA Order (`QlearHybridTreasury.openSLAOrderWithSig`)
    if (action === "open_sla_order_with_sig") {
      const treasury =
        typeof body.treasury === "string" && isAddress(body.treasury)
          ? getAddress(body.treasury)
          : dep.treasury;
      const agent =
        typeof body.agent === "string" && isAddress(body.agent)
          ? getAddress(body.agent)
          : undefined;
      const sigDeadline = BigInt(String(body.sigDeadline ?? "0"));
      const agentSig =
        typeof body.agentSig === "string" && isHex(body.agentSig) ? body.agentSig : undefined;
      const rawParams = body.params as Record<string, unknown> | undefined;

      if (!treasury || !agent || !agentSig || !rawParams) {
        return fail("Malformed openSLAOrderWithSig payload.");
      }
      if (!(await isAuthorizedQlearTreasury(chainId, treasury))) {
        return fail("Target contract is not an authorized QlearHybridTreasury.", 403);
      }

      const orderId = String(rawParams.orderId ?? "") as Hex;
      const payeeHandle = String(rawParams.payeeHandle ?? "");
      const vendorWallet = getAddress(String(rawParams.vendorWallet ?? ""));
      const amount = BigInt(String(rawParams.amount ?? "0"));
      const minValidationScore = Number(rawParams.minValidationScore ?? 85);
      const slaDeadline = BigInt(String(rawParams.slaDeadline ?? "0"));
      const schemaHash = String(rawParams.schemaHash ?? "") as Hex;
      const validator = rawParams.validator && isAddress(String(rawParams.validator))
        ? getAddress(String(rawParams.validator))
        : relayerAccount.address;
      const orderURI = String(rawParams.orderURI ?? "");

      const orderTuple = {
        orderId,
        payeeHandle,
        vendorWallet,
        amount,
        minValidationScore,
        slaDeadline,
        schemaHash,
        validator,
        orderURI,
      } as const;

      const call = {
        account: relayerAccount,
        address: treasury,
        abi: qlearHybridTreasuryAbi,
        functionName: "openSLAOrderWithSig",
        args: [agent, orderTuple, sigDeadline, agentSig],
      } as const;
      await client.simulateContract(call);
      const hash = await wallet.writeContract({ ...call, type: "legacy" });
      txSentToday++;
      const receipt = await client.waitForTransactionReceipt({ hash });

      let noteId = "0";
      let vault: Address | null = null;
      let blockedReason: number | null = null;
      let strikes: number | null = null;
      let maxStrikes: number | null = null;
      let lockedOut = false;

      for (const log of receipt.logs) {
        try {
          const decoded = decodeEventLog({
            abi: qlearHybridTreasuryAbi,
            data: log.data,
            topics: log.topics,
          });
          if (decoded.eventName === "SLAOrderOpened") {
            noteId = decoded.args.noteId.toString();
            vault = decoded.args.vault;
          } else if (decoded.eventName === "PaymentBlocked") {
            blockedReason = Number(decoded.args.reason);
            strikes = Number(decoded.args.strikes);
            maxStrikes = Number(decoded.args.maxStrikes);
          } else if (decoded.eventName === "AgentLockedOut") {
            lockedOut = true;
            strikes = Number(decoded.args.strikes);
          }
        } catch {
          // Other contract log (e.g., ERC20 Transfer / NoteOpened)
        }
      }

      return NextResponse.json({
        hash,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        noteId,
        vault,
        blockedReason,
        strikes,
        maxStrikes,
        lockedOut,
      });
    }

    // 6. Deterministic SLA Evaluation & On-Chain ERC-8004 `validationResponse`
    if (action === "evaluate_and_validate_sla") {
      if (!dep.slaNote || !dep.erc8004Registry) {
        return fail(`QlearSLANote / QlearERC8004Registry not deployed on Chain ${chainId}.`, 503);
      }
      const noteId = BigInt(String(body.noteId ?? "0"));
      const rawDeliveryBody = String(body.rawDeliveryBody ?? "");
      const deliveryHttpStatus = Number(body.deliveryHttpStatus ?? 200);
      const elapsedLatencyMs = Number(body.elapsedLatencyMs ?? 45);
      const requiredKeys = Array.isArray(body.requiredKeys)
        ? body.requiredKeys.filter((k): k is string => typeof k === "string")
        : undefined;

      const note = await client.readContract({
        address: dep.slaNote,
        abi: qlearSlaNoteAbi,
        functionName: "getNote",
        args: [noteId],
      });

      const verdict = evaluateSLADelivery({
        httpStatus: deliveryHttpStatus,
        elapsedLatencyMs,
        rawBody: rawDeliveryBody,
        sla: {
          minValidationScore: note.minValidationScore,
          maxLatencyMs: Number(body.maxLatencyMs ?? 3000),
          schemaHash: note.schemaHash,
          requiredKeys,
        },
        tag: verdictTagFor(rawDeliveryBody, note.minValidationScore, elapsedLatencyMs, requiredKeys, note.schemaHash, deliveryHttpStatus),
      });

      const responseURI = `https://qlear.qday.info/validations/${noteId.toString()}`;
      const call = {
        account: relayerAccount,
        address: dep.erc8004Registry,
        abi: qlearErc8004RegistryAbi,
        functionName: "validationResponse",
        args: [
          note.requestHash,
          verdict.score,
          responseURI,
          verdict.responseHash,
          verdict.tag,
        ],
      } as const;
      await client.simulateContract(call);
      const hash = await wallet.writeContract({ ...call, type: "legacy" });
      txSentToday++;
      const receipt = await client.waitForTransactionReceipt({ hash });

      const updatedNote = await client.readContract({
        address: dep.slaNote,
        abi: qlearSlaNoteAbi,
        functionName: "getNote",
        args: [noteId],
      });

      return NextResponse.json({
        hash,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
        verdict,
        finalStatus: updatedNote.status,
        finalScore: updatedNote.finalScore,
      });
    }

    // 7. Gasless Receivable Factoring (`QlearSLANote.factorNoteWithAuthorization`) + Fork Institutional Factor Desk
    if (action === "factor_note_with_authorization" || action === "fork_factor_desk") {
      if (!dep.slaNote) return fail("QlearSLANote not deployed.", 503);
      const noteId = BigInt(String(body.noteId ?? "0"));
      const note = await client.readContract({
        address: dep.slaNote,
        abi: qlearSlaNoteAbi,
        functionName: "getNote",
        args: [noteId],
      });
      if (note.status !== 1) {
        return fail(`SLA Note #${noteId} must be in Funded state (status=1) to factor.`);
      }

      if (action === "fork_factor_desk") {
        if (chainId !== AEVUM_FORK_CHAIN_ID) {
          return fail(
            "1-Click Institutional Factor Desk simulation runs on Local Fork 440050. On live Chain 44005, sign EIP-3009 authorization with a connected factor wallet.",
            403,
          );
        }
        const seller = await client.readContract({
          address: dep.slaNote,
          abi: qlearSlaNoteAbi,
          functionName: "ownerOf",
          args: [noteId],
        });
        // Institutional factor purchases the receivable at 99.00% of face value (100 bps liquidity discount)
        const purchasePrice = body.purchasePriceRaw
          ? BigInt(String(body.purchasePriceRaw))
          : (note.amount * 99n) / 100n;

        const factorAcct = privateKeyToAccount(generatePrivateKey());
        await fundTusd8OnLocalFork(factorAcct.address, purchasePrice, dep.tusd8);

        const nonce = await client.readContract({
          address: dep.slaNote,
          abi: qlearSlaNoteAbi,
          functionName: "factorAuthorizationNonce",
          args: [noteId, seller, purchasePrice],
        });
        const { validAfter, validBefore } = authorizationWindow(600);
        const factorSig = await factorAcct.signTypedData({
          domain: tusd8Domain(chainId, dep.tusd8),
          types: receiveWithAuthorizationTypes,
          primaryType: "ReceiveWithAuthorization",
          message: {
            from: factorAcct.address,
            to: dep.slaNote,
            value: purchasePrice,
            validAfter,
            validBefore,
            nonce,
          },
        });
        const { v, r, s, yParity } = parseSignature(factorSig);
        const vNum = v !== undefined ? Number(v) : 27 + (yParity ?? 0);

        const factorWalletClient = createRelayerWalletClient(chainId, factorAcct);
        const call = {
          account: factorAcct,
          address: dep.slaNote,
          abi: qlearSlaNoteAbi,
          functionName: "factorNoteWithAuthorization",
          args: [
            noteId,
            factorAcct.address,
            purchasePrice,
            validAfter,
            validBefore,
            vNum,
            r,
            s,
          ],
        } as const;
        await client.simulateContract(call);
        const hash = await factorWalletClient.writeContract({
          ...call,
          type: "legacy",
        });
        txSentToday++;
        const receipt = await client.waitForTransactionReceipt({ hash });

        return NextResponse.json({
          hash,
          blockNumber: receipt.blockNumber.toString(),
          gasUsed: receipt.gasUsed.toString(),
          seller,
          factor: factorAcct.address,
          purchasePriceRaw: purchasePrice.toString(),
          faceValueRaw: note.amount.toString(),
        });
      }

      // Standard relayed EIP-3009 factorNoteWithAuthorization (where factor signed in browser)
      const factor = getAddress(String(body.factor ?? ""));
      const purchasePrice = BigInt(String(body.purchasePrice ?? "0"));
      const validAfter = BigInt(String(body.validAfter ?? "0"));
      const validBefore = BigInt(String(body.validBefore ?? "0"));
      const signature = String(body.signature ?? "") as Hex;
      const { v, r, s, yParity } = parseSignature(signature);
      const vNum = v !== undefined ? Number(v) : 27 + (yParity ?? 0);

      // Note: factorNoteWithAuthorization requires msg.sender == seller || msg.sender == factor.
      // When relayed on fork for pre-registered vendor, impersonate seller if needed on fork.
      if (chainId === AEVUM_FORK_CHAIN_ID) {
        const seller = await client.readContract({
          address: dep.slaNote,
          abi: qlearSlaNoteAbi,
          functionName: "ownerOf",
          args: [noteId],
        });
        await forkRpc("anvil_impersonateAccount", [seller]);
        await forkRpc("anvil_setBalance", [seller, "0x8AC7230489E80000"]);
        const callData = encodeFunctionData({
          abi: qlearSlaNoteAbi,
          functionName: "factorNoteWithAuthorization",
          args: [noteId, factor, purchasePrice, validAfter, validBefore, vNum, r, s],
        });
        const txHash = (await forkRpc("eth_sendTransaction", [
          { from: seller, to: dep.slaNote, data: callData },
        ])) as Hex;
        await forkRpc("anvil_stopImpersonatingAccount", [seller]).catch(() => null);
        const receipt = await client.waitForTransactionReceipt({ hash: txHash });
        return NextResponse.json({
          hash: txHash,
          blockNumber: receipt.blockNumber.toString(),
          gasUsed: receipt.gasUsed.toString(),
          seller,
          factor,
          purchasePriceRaw: purchasePrice.toString(),
        });
      }

      return fail("On live Chain 44005, call factorNoteWithAuthorization directly from the seller or factor wallet.");
    }

    // 8. Quantum-Sealed Root Governance (`unfreeze`, `rotate_owner`, `update_ceiling`, `reset_strikes`, `sweep`)
    if (action === "quantum_sealed_governance") {
      const treasury =
        typeof body.treasury === "string" && isAddress(body.treasury)
          ? getAddress(body.treasury)
          : dep.treasury;
      const operation = String(body.operation ?? "");
      const deadline = BigInt(String(body.deadline ?? "0"));
      const ownerSig = String(body.ownerSig ?? "") as Hex;
      const pqcPublicKey = String(body.pqcPublicKey ?? "") as Hex;
      const pqcSignature = String(body.pqcSignature ?? "") as Hex;

      if (!treasury || !isHex(ownerSig) || !isHex(pqcPublicKey) || !isHex(pqcSignature)) {
        return fail("Malformed quantum-sealed governance parameters.");
      }
      if (!(await isAuthorizedQlearTreasury(chainId, treasury))) {
        return fail("Target address is not an authorized QlearHybridTreasury.", 403);
      }

      let hash: Hex;
      if (operation === "unfreeze") {
        const call = {
          account: relayerAccount,
          address: treasury,
          abi: qlearHybridTreasuryAbi,
          functionName: "unfreezeWithQuantumSeal",
          args: [deadline, ownerSig, pqcPublicKey, pqcSignature],
        } as const;
        await client.simulateContract(call);
        hash = await wallet.writeContract({
          ...call,
          gas: 5_500_000n,
          type: "legacy",
        });
      } else if (operation === "rotate_owner") {
        const newOwner = getAddress(String(body.newOwner ?? ""));
        const newBrakeKey = body.newBrakeKey
          ? getAddress(String(body.newBrakeKey))
          : newOwner;
        const call = {
          account: relayerAccount,
          address: treasury,
          abi: qlearHybridTreasuryAbi,
          functionName: "rotateOwnerWithQuantumSeal",
          args: [newOwner, newBrakeKey, deadline, ownerSig, pqcPublicKey, pqcSignature],
        } as const;
        await client.simulateContract(call);
        hash = await wallet.writeContract({
          ...call,
          gas: 5_500_000n,
          type: "legacy",
        });
      } else if (operation === "update_ceiling") {
        const newCeiling = BigInt(String(body.newCeiling ?? "0"));
        const call = {
          account: relayerAccount,
          address: treasury,
          abi: qlearHybridTreasuryAbi,
          functionName: "updateTreasuryCeilingWithQuantumSeal",
          args: [newCeiling, deadline, ownerSig, pqcPublicKey, pqcSignature],
        } as const;
        await client.simulateContract(call);
        hash = await wallet.writeContract({
          ...call,
          gas: 5_500_000n,
          type: "legacy",
        });
      } else if (operation === "reset_strikes") {
        const agent = getAddress(String(body.agent ?? ""));
        const call = {
          account: relayerAccount,
          address: treasury,
          abi: qlearHybridTreasuryAbi,
          functionName: "resetAgentStrikesWithQuantumSeal",
          args: [agent, deadline, ownerSig, pqcPublicKey, pqcSignature],
        } as const;
        await client.simulateContract(call);
        hash = await wallet.writeContract({
          ...call,
          gas: 5_500_000n,
          type: "legacy",
        });
      } else if (operation === "sweep") {
        const to = getAddress(String(body.to ?? ""));
        const amount = BigInt(String(body.amount ?? "0"));
        const call = {
          account: relayerAccount,
          address: treasury,
          abi: qlearHybridTreasuryAbi,
          functionName: "sweepTreasuryWithQuantumSeal",
          args: [to, amount, deadline, ownerSig, pqcPublicKey, pqcSignature],
        } as const;
        await client.simulateContract(call);
        hash = await wallet.writeContract({
          ...call,
          gas: 5_500_000n,
          type: "legacy",
        });
      } else {
        return fail(`Unsupported quantum governance operation "${operation}".`);
      }

      txSentToday++;
      const receipt = await client.waitForTransactionReceipt({ hash });
      return NextResponse.json({
        hash,
        blockNumber: receipt.blockNumber.toString(),
        gasUsed: receipt.gasUsed.toString(),
      });
    }

    return fail(`Unknown relay action "${action}".`);
  } catch (err) {
    return fail(explainError(err), 400);
  }
}

function verdictTagFor(
  rawBody: string,
  minValidationScore: number,
  elapsedLatencyMs: number,
  requiredKeys: string[] | undefined,
  schemaHash: Hex,
  httpStatus: number,
): string {
  const probe = evaluateSLADelivery({
    httpStatus,
    elapsedLatencyMs,
    rawBody,
    sla: { minValidationScore, maxLatencyMs: 3000, schemaHash, requiredKeys },
  });
  return probe.passed ? "sla-v1:verified" : `sla-v1:${probe.breachCode.toLowerCase()}`;
}
