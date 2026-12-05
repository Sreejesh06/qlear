import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatHex, keccak256, pad, toHex, type PublicClient } from "viem";
import { describe, expect, it, vi } from "vitest";
import {
  AEVUM_CHAIN_ID,
  AEVUM_MLDSA65_VERIFIER_ADDRESS,
  buildQuantumGovernanceDigest,
  encodeEthActMLDSA65Calldata,
  generateMLDSA65FromMnemonic,
  generateMLDSA65Keypair,
  generateMLDSA65Mnemonic,
  hashMLDSA65PublicKey,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SECRET_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  signDeterministicTestAdapter,
  signMLDSA65,
  signMLDSA65Hex,
  signQuantumGovernanceAction,
  validateBip39Mnemonic,
  verifyMLDSA65,
  verifyMLDSA65OnChain,
} from "../src/index.js";

const GO_SDK_TEST_MNEMONIC_24 =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art";
const WEAK_MNEMONIC_12 =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";

describe("NIST FIPS 204 ML-DSA-65 Post-Quantum Cryptography & QDay Go SDK parity", () => {
  it("matches QDay's official Go qday-pqc-sdk/v2/ FIPS 204 mnemonic derivation vector byte-for-byte", () => {
    const kp = generateMLDSA65FromMnemonic(GO_SDK_TEST_MNEMONIC_24, "");
    expect(kp.publicKey.length).toBe(ML_DSA_65_PUBLIC_KEY_BYTES);
    expect(kp.secretKey.length).toBe(ML_DSA_65_SECRET_KEY_BYTES);

    // Exact FIPS 204 vector from qday-pqc-sdk/pqc/mnemonic_test.go (TestGenerateFromMnemonicFIPS204Vector)
    expect(kp.publicKeySha256Hex).toBe(
      "0xcd6dc13965e07fb0d7c176ad62d662fee3394df1536a1e39f00b947cd6e1bba8",
    );
    expect(bytesToHex(sha256(kp.secretKey))).toBe(
      "0xdc24f4fe338a8af8301582f6d2e37dc1fda08241e6640db8d29200345fc7e188",
    );
    expect(bytesToHex(kp.publicKey.slice(0, 32))).toBe(
      "0x80dfd50b9c923fb686cfac8c0fa5eb8878482e551459b5ef2e353b1772b9ec7c",
    );
    expect(hashMLDSA65PublicKey(kp.publicKey)).toBe(kp.publicKeyHash);
  });

  it("enforces >=192-bit (18- or 24-word) BIP-39 mnemonic entropy and passphrase separation", () => {
    const mn18 = generateMLDSA65Mnemonic(18);
    const mn24 = generateMLDSA65Mnemonic(24);
    expect(mn18.split(" ")).toHaveLength(18);
    expect(mn24.split(" ")).toHaveLength(24);
    expect(validateBip39Mnemonic(mn18)).toBe(true);
    expect(validateBip39Mnemonic("invalid words here")).toBe(false);

    expect(() => generateMLDSA65FromMnemonic(WEAK_MNEMONIC_12)).toThrow(/Insufficient mnemonic entropy/);

    const kpPlain = generateMLDSA65FromMnemonic(GO_SDK_TEST_MNEMONIC_24, "");
    const kpPass = generateMLDSA65FromMnemonic(GO_SDK_TEST_MNEMONIC_24, "quantum-passphrase");
    expect(kpPlain.publicKeyHex).not.toBe(kpPass.publicKeyHex);
  });

  it("produces 3,309-byte FIPS 204 detached signatures and rejects tampered messages, signatures, or keys", () => {
    const kp = generateMLDSA65Keypair();
    const otherKp = generateMLDSA65Keypair();
    const message = new TextEncoder().encode("qlear-quantum-seal-digest");

    const sig = signMLDSA65(message, kp.secretKey, { deterministic: true });
    const sigHex = signMLDSA65Hex(message, kp.secretKey, { deterministic: true });
    expect(sig.length).toBe(ML_DSA_65_SIGNATURE_BYTES);
    expect(sigHex).toBe(bytesToHex(sig));

    expect(verifyMLDSA65(kp.publicKey, message, sig)).toBe(true);
    expect(verifyMLDSA65(kp.publicKeyHex, bytesToHex(message), sigHex)).toBe(true);

    // 1-bit flip in signature must fail cleanly with false
    const flippedSig = new Uint8Array(sig);
    flippedSig[120] = flippedSig[120]! ^ 0x01;
    expect(verifyMLDSA65(kp.publicKey, message, flippedSig)).toBe(false);

    // Wrong message or wrong public key or malformed length returns false without throwing
    expect(verifyMLDSA65(kp.publicKey, new TextEncoder().encode("tampered"), sig)).toBe(false);
    expect(verifyMLDSA65(otherKp.publicKey, message, sig)).toBe(false);
    expect(verifyMLDSA65("0x1234", message, sig)).toBe(false);
  });

  it("packs selectorless eth-act/ml-dsa-fv v3 calldata and supports raw + IPQCVerifier on-chain verification", async () => {
    const kp = generateMLDSA65FromMnemonic(GO_SDK_TEST_MNEMONIC_24);
    const digest = "0x1111111111111111111111111111111111111111111111111111111111111111" as const;
    const sig = signMLDSA65(digest, kp.secretKey, { deterministic: true });

    const calldata = encodeEthActMLDSA65Calldata(kp.publicKey, sig, digest);
    // (1952 + 3309 + 32) bytes = 5293 bytes -> 2 + 5293*2 = 10588 hex chars
    expect(calldata.length).toBe(2 + (1952 + 3309 + 32) * 2);

    const callSpy = vi.fn(async () => ({ data: pad(toHex(1n), { size: 32 }) }));
    const readContractSpy = vi.fn(async () => true);
    const mockClient = {
      call: callSpy,
      readContract: readContractSpy,
    } as unknown as PublicClient;

    const rawRes = await verifyMLDSA65OnChain(mockClient, {
      publicKey: kp.publicKey,
      message: digest,
      signature: sig,
      verifierAddress: AEVUM_MLDSA65_VERIFIER_ADDRESS,
    });
    expect(rawRes).toEqual({
      valid: true,
      verifierAddress: AEVUM_MLDSA65_VERIFIER_ADDRESS,
      mode: "eth-act-raw",
    });
    expect(callSpy).toHaveBeenCalledOnce();

    const adapterAddr = "0x9999999999999999999999999999999999999999";
    const adapterRes = await verifyMLDSA65OnChain(mockClient, {
      publicKey: kp.publicKey,
      message: digest,
      signature: sig,
      verifierAddress: adapterAddr,
    });
    expect(adapterRes.valid).toBe(true);
    expect(adapterRes.mode).toBe("ipqc-interface");
    expect(readContractSpy).toHaveBeenCalledOnce();
  });

  it("computes EIP-712 QuantumSeal digests across all 6 governance actions and matches CrystalDilithiumAdapter", () => {
    const kp = generateMLDSA65FromMnemonic(GO_SDK_TEST_MNEMONIC_24);
    const treasury = "0x1111111111111111111111111111111111111111";
    const newOwner = "0x2222222222222222222222222222222222222222";

    // Zero brakeKey must normalize to newOwner matching QlearHybridTreasury.rotateOwnerWithQuantumSeal
    const rotateZeroBrake = buildQuantumGovernanceDigest({
      kind: "ROTATE_OWNER",
      chainId: AEVUM_CHAIN_ID,
      treasury,
      pqcNonce: 0n,
      deadline: 1_900_000_000n,
      newOwner,
      newBrakeKey: "0x0000000000000000000000000000000000000000",
    });
    const rotateExplicitOwnerBrake = buildQuantumGovernanceDigest({
      kind: "ROTATE_OWNER",
      chainId: AEVUM_CHAIN_ID,
      treasury,
      pqcNonce: 0n,
      deadline: 1_900_000_000n,
      newOwner,
      newBrakeKey: newOwner,
    });
    expect(rotateZeroBrake).toBe(rotateExplicitOwnerBrake);

    const digests = new Set([
      buildQuantumGovernanceDigest({
        kind: "UNFREEZE",
        chainId: AEVUM_CHAIN_ID,
        treasury,
        pqcNonce: 1n,
        deadline: 1_900_000_000n,
      }),
      rotateZeroBrake,
      buildQuantumGovernanceDigest({
        kind: "SWEEP_TREASURY",
        chainId: AEVUM_CHAIN_ID,
        treasury,
        pqcNonce: 2n,
        deadline: 1_900_000_000n,
        to: newOwner,
        amount: 500_000n,
      }),
      buildQuantumGovernanceDigest({
        kind: "UPDATE_CEILING",
        chainId: AEVUM_CHAIN_ID,
        treasury,
        pqcNonce: 3n,
        deadline: 1_900_000_000n,
        newCeiling: 10_000_000n,
      }),
      buildQuantumGovernanceDigest({
        kind: "RESET_STRIKES",
        chainId: AEVUM_CHAIN_ID,
        treasury,
        pqcNonce: 4n,
        deadline: 1_900_000_000n,
        agent: newOwner,
      }),
      buildQuantumGovernanceDigest({
        kind: "UPDATE_VERIFIER",
        chainId: AEVUM_CHAIN_ID,
        treasury,
        pqcNonce: 5n,
        deadline: 1_900_000_000n,
        newVerifier: AEVUM_MLDSA65_VERIFIER_ADDRESS,
        newPqcPublicKeyHash: kp.publicKeyHash,
      }),
    ]);
    expect(digests.size).toBe(6);

    const signed = signQuantumGovernanceAction(
      {
        kind: "UNFREEZE",
        chainId: AEVUM_CHAIN_ID,
        treasury,
        pqcNonce: 0n,
        deadline: 1_900_000_000n,
      },
      kp.secretKey,
      { deterministic: true },
    );
    expect(verifyMLDSA65(kp.publicKey, signed.digest, signed.pqcSignature)).toBe(true);

    // Verify CrystalDilithiumAdapter deterministic signature layout (header[0..32], mid[1632..1664], tail[3277..3309])
    const detSig = signDeterministicTestAdapter(kp.publicKey, signed.digest);
    expect(detSig.length).toBe(ML_DSA_65_SIGNATURE_BYTES);
    const domainTag = keccak256(new TextEncoder().encode("QLEAR_CRYSTAL_DILITHIUM_DET_V1"));
    const expectedHeader = keccak256(concatHex([domainTag, kp.publicKeyHash, signed.digest]));
    expect(bytesToHex(detSig.slice(0, 32))).toBe(expectedHeader);
  });
});
