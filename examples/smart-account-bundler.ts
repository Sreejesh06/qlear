import {
  AEVUM_BUNDLER_URL,
  AEVUM_CHAIN_ID,
  callQdayBundlerRpc,
  createQlearPublicClient,
  createQlearWalletClient,
  ENTRYPOINT_V07_ADDRESS,
  fetchBundlerGasFees,
  getKernelV31AccountAddress,
  getKernelV31Nonce,
  KERNEL_V31_FACTORY_ADDRESS,
  sendKernelV31UserOperation,
} from "@qlear/sdk";
import { formatGwei, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const SAMPLE_OWNER: Address = "0x3b087ca7f46c17f595113a64cbd843d9a0571492";

async function main() {
  const rpcUrl = process.env.QLEAR_RPC_URL ?? "https://rpc-test.qday.info";
  const bundlerUrl = process.env.QLEAR_BUNDLER_URL ?? AEVUM_BUNDLER_URL;
  const publicClient = createQlearPublicClient(AEVUM_CHAIN_ID, { rpcUrl });

  console.log("=== Qlear ERC-4337 Kernel v3.1 Bundler Inspection (QDay Aevum) ===");
  const entryPoints = await callQdayBundlerRpc<Address[]>("eth_supportedEntryPoints", [], {
    bundlerUrl,
  });
  console.log(`Bundler URL           : ${bundlerUrl}`);
  console.log(`Supported EntryPoints : ${entryPoints.join(", ")}`);

  const gasFees = await fetchBundlerGasFees(publicClient, { bundlerUrl });
  console.log(
    `rundler_maxPriorityFee: ${formatGwei(gasFees.rundlerPriorityFee)} gwei (buffered maxFeePerGas=${formatGwei(gasFees.maxFeePerGas)} gwei)`,
  );

  const ownerKey = process.env.SMART_ACCOUNT_OWNER_KEY as Hex | undefined;
  const ownerAddress = ownerKey ? privateKeyToAccount(ownerKey).address : SAMPLE_OWNER;

  const kernelAddress = await getKernelV31AccountAddress(publicClient, ownerAddress);
  const code = await publicClient.getCode({ address: kernelAddress });
  const isDeployed = Boolean(code && code !== "0x");
  const nonce = await getKernelV31Nonce(publicClient, kernelAddress);

  console.log(`KernelFactory v3.1    : ${KERNEL_V31_FACTORY_ADDRESS}`);
  console.log(`EntryPoint v0.7       : ${ENTRYPOINT_V07_ADDRESS}`);
  console.log(`Owner EOA             : ${ownerAddress}`);
  console.log(`Kernel v3.1 Account   : ${kernelAddress} (pre-deployed=${isDeployed})`);
  console.log(`EntryPoint v0.7 Nonce : 0x${nonce.toString(16).padStart(64, "0")}`);

  if (ownerKey && process.env.SUBMIT_LIVE_USEROP === "1") {
    const ownerAccount = privateKeyToAccount(ownerKey);
    const deployerWalletClient = createQlearWalletClient(ownerAccount, AEVUM_CHAIN_ID, { rpcUrl });
    const submitted = await sendKernelV31UserOperation({
      publicClient,
      deployerWalletClient,
      ownerAccount,
      calls: {
        target: ownerAccount.address,
        value: 0n,
        data: "0x",
      },
      bundlerOptions: { bundlerUrl },
    });
    console.log(`Submitted UserOpHash  : ${submitted.userOpHash}`);
    console.log(`Bundled L2 TxHash     : ${submitted.receipt?.transactionHash}`);
  } else {
    console.log(
      "Read-only check succeeded. Set SMART_ACCOUNT_OWNER_KEY and SUBMIT_LIVE_USEROP=1 to submit a live UserOperation.",
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
