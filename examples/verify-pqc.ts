import {
  AEVUM_CHAIN_ID,
  AEVUM_MLDSA65_VERIFIER_ADDRESS,
  buildQuantumGovernanceDigest,
  createQlearPublicClient,
  generateMLDSA65FromMnemonic,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SECRET_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  signMLDSA65,
  verifyMLDSA65,
  verifyMLDSA65OnChain,
} from "@qlear/sdk";

const DEMO_MNEMONIC_24 =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art";

async function main() {
  const rpcUrl = process.env.QLEAR_RPC_URL ?? "https://rpc-test.qday.info";
  const client = createQlearPublicClient(AEVUM_CHAIN_ID, { rpcUrl });

  const keypair = generateMLDSA65FromMnemonic(DEMO_MNEMONIC_24, "");
  console.log("=== Qlear NIST FIPS 204 ML-DSA-65 Verifier Check ===");
  console.log(`Public key length : ${keypair.publicKey.length} bytes (expected ${ML_DSA_65_PUBLIC_KEY_BYTES})`);
  console.log(`Secret key length : ${keypair.secretKey.length} bytes (expected ${ML_DSA_65_SECRET_KEY_BYTES})`);
  console.log(`Public key SHA256 : ${keypair.publicKeySha256Hex}`);
  console.log(`Treasury pkHash   : ${keypair.publicKeyHash}`);

  const digest = buildQuantumGovernanceDigest({
    kind: "ROTATE_OWNER",
    chainId: AEVUM_CHAIN_ID,
    treasury: "0x1111111111111111111111111111111111111111",
    pqcNonce: 0n,
    deadline: 1_900_000_000n,
    newOwner: "0x2222222222222222222222222222222222222222",
    newBrakeKey: "0x3333333333333333333333333333333333333333",
  });

  const signature = signMLDSA65(digest, keypair.secretKey, { deterministic: true });
  console.log(`Signature length  : ${signature.length} bytes (expected ${ML_DSA_65_SIGNATURE_BYTES})`);
  console.log(`Governance digest : ${digest}`);

  const localValid = verifyMLDSA65(keypair.publicKey, digest, signature);
  console.log(`Local verification (untampered) : ${localValid}`);

  const tampered = new Uint8Array(signature);
  tampered[0] = tampered[0]! ^ 0x01;
  const localTampered = verifyMLDSA65(keypair.publicKey, digest, tampered);
  console.log(`Local verification (1-bit flip) : ${localTampered}`);

  const onChainValid = await verifyMLDSA65OnChain(client, {
    publicKey: keypair.publicKey,
    message: digest,
    signature,
    verifierAddress: AEVUM_MLDSA65_VERIFIER_ADDRESS,
  });
  console.log(
    `On-chain eth_call (${onChainValid.verifierAddress}) untampered : ${onChainValid.valid}`,
  );

  const onChainTampered = await verifyMLDSA65OnChain(client, {
    publicKey: keypair.publicKey,
    message: digest,
    signature: tampered,
    verifierAddress: AEVUM_MLDSA65_VERIFIER_ADDRESS,
  });
  console.log(
    `On-chain eth_call (${onChainTampered.verifierAddress}) 1-bit flip : ${onChainTampered.valid}`,
  );

  if (!localValid || localTampered || !onChainValid.valid || onChainTampered.valid) {
    throw new Error("ML-DSA-65 verification check failed.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
