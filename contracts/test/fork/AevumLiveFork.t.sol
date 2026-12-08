// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {IERC3009} from "../../src/interfaces/IERC3009.sol";
import {IPQCVerifier} from "../../src/interfaces/IPQCVerifier.sol";
import {EthActMLDSA65Adapter} from "../../src/pqc/EthActMLDSA65Adapter.sol";
import {QlearERC6551Registry} from "../../src/QlearERC6551Registry.sol";
import {QlearNoteAccount} from "../../src/QlearNoteAccount.sol";
import {QlearERC8004Registry} from "../../src/QlearERC8004Registry.sol";
import {QlearSLANote} from "../../src/QlearSLANote.sol";
import {QlearHybridTreasury} from "../../src/QlearHybridTreasury.sol";
import {TestSigning} from "../Helpers.sol";
import {MLDSA65ForkVectors} from "./MLDSA65ForkVectors.sol";

/// @title AevumLiveForkTest
/// @notice End-to-end live fork verification against QDay Aevum Testnet (Chain ID 44005, Shanghai EVM):
///         - Real Circle FiatToken v2.2 `tUSD8` (0x456569838f1d43009A91ebA4263147Afd7233483, 6 decimals, EIP-3009)
///         - Real unmodified `eth-act/ml-dsa-fv` v3 NIST FIPS 204 ML-DSA-65 verifier (0x3066c6fff86d50FcEC743A6CD9f363e710919919)
///         - Real Official Aevum ERC-8004 Identity Registry (0xF45E7f39Caba1d2055f613970575a7e7069636Be)
///         - Real ERC-4337 EntryPoint v0.7 & KernelFactory v3.1 infrastructure checks
///         Run with: `forge test --match-path 'test/fork/*' --fork-url https://rpc-test.qday.info --evm-version shanghai -vv`
contract AevumLiveForkTest is Test {
    IERC3009 internal constant TUSD8 = IERC3009(0x456569838f1d43009A91ebA4263147Afd7233483);
    address internal constant LIVE_MLDSA65_VERIFIER = 0x3066c6fff86d50FcEC743A6CD9f363e710919919;
    address internal constant OFFICIAL_ERC8004 = 0xF45E7f39Caba1d2055f613970575a7e7069636Be;
    address internal constant ENTRYPOINT_V07 = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    address internal constant KERNEL_FACTORY_V31 = 0xaac5D4240AF87249B3f71BC8E4A2cae074A3E419;

    EthActMLDSA65Adapter internal pqcAdapter;
    QlearERC6551Registry internal tbaRegistry;
    QlearNoteAccount internal noteAccountImpl;
    QlearERC8004Registry internal registry8004;
    QlearSLANote internal slaNote;
    QlearHybridTreasury internal treasury;

    uint256 internal ownerKey;
    address internal owner;
    address internal brakeKey;
    address internal rotatedOwner;
    address internal rotatedBrake;

    address internal agent = makeAddr("forkBuyerAgent");
    address internal validator = makeAddr("forkValidator");
    address internal alphaVendor = makeAddr("forkAlphaVendor");
    address internal faultyVendor = makeAddr("forkFaultyVendor");
    address internal relayer = makeAddr("forkRelayer");
    address internal attacker = makeAddr("forkAttacker");
    uint256 internal factorKey;
    address internal factor;

    bytes32 internal constant SCHEMA_HASH = keccak256("{\"pair\":\"QDAY/USD8\",\"mid\":number}");

    function setUp() public {
        if (LIVE_MLDSA65_VERIFIER.code.length == 0) {
            vm.skip(true);
        }
        ownerKey = MLDSA65ForkVectors.FORK_DEPLOYER_PK;
        owner = vm.addr(ownerKey);
        brakeKey = makeAddr("forkGuardianBrake");
        rotatedOwner = vm.addr(MLDSA65ForkVectors.ROTATED_OWNER_PK);
        rotatedBrake = vm.addr(MLDSA65ForkVectors.ROTATED_BRAKE_PK);
        (factor, factorKey) = makeAddrAndKey("forkFactorLP");

        // Ensure deterministic CREATE nonces 0..5 from `owner` regardless of chain history
        vm.setNonce(owner, 0);

        vm.startPrank(owner);
        pqcAdapter = new EthActMLDSA65Adapter(LIVE_MLDSA65_VERIFIER); // nonce 0
        tbaRegistry = new QlearERC6551Registry(); // nonce 1
        noteAccountImpl = new QlearNoteAccount(); // nonce 2
        registry8004 = new QlearERC8004Registry(owner, OFFICIAL_ERC8004); // nonce 3
        slaNote = new QlearSLANote(
            IERC20(address(TUSD8)), tbaRegistry, address(noteAccountImpl), registry8004, owner
        ); // nonce 4
        treasury = new QlearHybridTreasury(
            IERC20(address(TUSD8)),
            slaNote,
            registry8004,
            IPQCVerifier(address(pqcAdapter)),
            owner,
            brakeKey,
            keccak256(MLDSA65ForkVectors.publicKey(vm)),
            1_000e6
        ); // nonce 5

        registry8004.setSLANoteContract(address(slaNote));
        registry8004.registerVerifiedPayee(
            "alpha-data.qday", alphaVendor, alphaVendor, "https://qlear.qday.info/alpha.json", 96, true
        );
        registry8004.registerVerifiedPayee(
            "faulty-inference.qday",
            faultyVendor,
            faultyVendor,
            "https://qlear.qday.info/faulty.json",
            88,
            true
        );
        vm.stopPrank();

        // Seed real tUSD8 on fork to CFO owner and Factor LP
        deal(address(TUSD8), owner, 250e6);
        deal(address(TUSD8), factor, 250e6);

        // Fund 50.00 tUSD8 into treasury & open scoped agent mandate
        vm.startPrank(owner);
        TUSD8.approve(address(treasury), 50e6);
        treasury.deposit(keccak256("fork-genesis-deposit"), 50e6);
        treasury.configureMandate(
            agent, 1e6, 5e6, uint64(vm.getBlockTimestamp() + 7 days), 80, 3
        );
        vm.stopPrank();
    }

    function test_fork44005_liveInfrastructureContractsAndTUSD8Domain() public view {
        assertEq(block.chainid, 44005, "must fork QDay Aevum Testnet (chain 44005)");
        assertEq(IERC20Metadata(address(TUSD8)).decimals(), 6);

        bytes32 expectedDomain = keccak256(
            abi.encode(
                keccak256(
                    "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
                ),
                keccak256("tUSD8"),
                keccak256("2"),
                uint256(44005),
                address(TUSD8)
            )
        );
        assertEq(TUSD8.DOMAIN_SEPARATOR(), expectedDomain);

        assertGt(LIVE_MLDSA65_VERIFIER.code.length, 5_000);
        assertGt(OFFICIAL_ERC8004.code.length, 0);
        assertGt(ENTRYPOINT_V07.code.length, 0);
        assertGt(KERNEL_FACTORY_V31.code.length, 0);
        assertEq(address(treasury), MLDSA65ForkVectors.EXPECTED_TREASURY);
    }

    function test_fork44005_realTUSD8GaslessEIP3009DepositWithAuthorization() public {
        bytes32 depositId = keccak256("fork-eip3009-deposit");
        uint256 amount = 12_500_000; // 12.50 tUSD8
        uint256 validBefore = vm.getBlockTimestamp() + 1 hours;
        bytes32 nonce = treasury.authorizationNonce(depositId);

        (uint8 v, bytes32 r, bytes32 s,) = TestSigning.signReceive3009(
            vm,
            ownerKey,
            TUSD8.DOMAIN_SEPARATOR(),
            TestSigning.Auth3009({
                from: owner,
                to: address(treasury),
                value: amount,
                validAfter: 0,
                validBefore: validBefore,
                nonce: nonce
            })
        );

        uint256 beforeBal = TUSD8.balanceOf(address(treasury));
        vm.prank(relayer);
        treasury.depositWithAuthorization(depositId, owner, amount, 0, validBefore, v, r, s);

        assertEq(TUSD8.balanceOf(address(treasury)), beforeBal + amount);
        assertTrue(TUSD8.authorizationState(owner, nonce));
    }

    function test_fork44005_act1_verifiedX402OrderERC6551VaultAndERC8004Settlement() public {
        uint256 vendorBefore = TUSD8.balanceOf(alphaVendor);
        QlearHybridTreasury.OrderParams memory ord = QlearHybridTreasury.OrderParams({
            orderId: keccak256("fork-act1-market-intel"),
            payeeHandle: "alpha-data.qday",
            vendorWallet: alphaVendor,
            amount: 50_000, // 0.05 tUSD8
            minValidationScore: 85,
            slaDeadline: uint64(vm.getBlockTimestamp() + 1 hours),
            schemaHash: SCHEMA_HASH,
            validator: validator,
            orderURI: "https://qlear.qday.info/api/x402/market-intel"
        });

        vm.prank(agent);
        (uint256 noteId, address vault) = treasury.openSLAOrder(ord);
        assertEq(noteId, 1);
        assertEq(TUSD8.balanceOf(vault), 50_000);

        bytes32 reqHash = slaNote.getNote(noteId).requestHash;
        vm.prank(validator);
        registry8004.validationResponse(reqHash, 100, "ipfs://valid-market", keccak256("ok"), "sla-v1");

        assertEq(TUSD8.balanceOf(vault), 0);
        assertEq(TUSD8.balanceOf(alphaVendor) - vendorBefore, 50_000);
        assertEq(slaNote.totalFunded(), slaNote.totalSettled());
    }

    function test_fork44005_act1b_vendorReceivableFactoringOnRealTUSD8() public {
        QlearHybridTreasury.OrderParams memory ord = QlearHybridTreasury.OrderParams({
            orderId: keccak256("fork-factor-receivable"),
            payeeHandle: "alpha-data.qday",
            vendorWallet: alphaVendor,
            amount: 1_000_000, // 1.00 tUSD8
            minValidationScore: 85,
            slaDeadline: uint64(vm.getBlockTimestamp() + 1 hours),
            schemaHash: SCHEMA_HASH,
            validator: validator,
            orderURI: "https://qlear.qday.info/api/x402/b2b-invoice"
        });

        vm.prank(agent);
        (uint256 noteId,) = treasury.openSLAOrder(ord);

        // Factor LP purchases the 1.00 tUSD8 Note gaslessly via real tUSD8 EIP-3009 for 0.98 tUSD8
        uint256 price = 980_000;
        uint256 validBefore = vm.getBlockTimestamp() + 1 hours;
        bytes32 nonce = slaNote.factorAuthorizationNonce(noteId, alphaVendor, price);
        (uint8 v, bytes32 r, bytes32 s,) = TestSigning.signReceive3009(
            vm,
            factorKey,
            TUSD8.DOMAIN_SEPARATOR(),
            TestSigning.Auth3009({
                from: factor,
                to: address(slaNote),
                value: price,
                validAfter: 0,
                validBefore: validBefore,
                nonce: nonce
            })
        );

        vm.prank(alphaVendor);
        slaNote.factorNoteWithAuthorization(noteId, factor, price, 0, validBefore, v, r, s);
        assertEq(TUSD8.balanceOf(alphaVendor), price);
        assertEq(slaNote.ownerOf(noteId), factor);

        uint256 factorBefore = TUSD8.balanceOf(factor);
        bytes32 reqHash1b = slaNote.getNote(noteId).requestHash;
        vm.prank(validator);
        registry8004.validationResponse(reqHash1b, 97, "ipfs://b2b-ok", keccak256("ok"), "sla-v1");
        assertEq(TUSD8.balanceOf(factor) - factorBefore, 1_000_000);
    }

    function test_fork44005_act2_faultyVendorSLABreachExecutesAutomaticTUSD8Chargeback() public {
        uint256 treasuryBefore = TUSD8.balanceOf(address(treasury));
        QlearHybridTreasury.OrderParams memory ord = QlearHybridTreasury.OrderParams({
            orderId: keccak256("fork-act2-faulty-inference"),
            payeeHandle: "faulty-inference.qday",
            vendorWallet: faultyVendor,
            amount: 80_000, // 0.08 tUSD8
            minValidationScore: 85,
            slaDeadline: uint64(vm.getBlockTimestamp() + 1 hours),
            schemaHash: SCHEMA_HASH,
            validator: validator,
            orderURI: "https://qlear.qday.info/api/x402/faulty-inference"
        });

        vm.prank(agent);
        (uint256 noteId, address vault) = treasury.openSLAOrder(ord);
        assertEq(TUSD8.balanceOf(vault), 80_000);

        bytes32 reqHash2 = slaNote.getNote(noteId).requestHash;
        vm.prank(validator);
        registry8004.validationResponse(
            reqHash2,
            12,
            "ipfs://corrupted-json",
            keccak256("corrupted"),
            "SchemaMismatch"
        );

        assertEq(TUSD8.balanceOf(vault), 0);
        assertEq(TUSD8.balanceOf(address(treasury)), treasuryBefore);
        assertEq(TUSD8.balanceOf(faultyVendor), 0);
        assertEq(treasury.totalChargebacksReceived(), 80_000);
    }

    function test_fork44005_act3a_promptInjectionThreeStrikeAutoLockout() public {
        uint256 treasuryBefore = TUSD8.balanceOf(address(treasury));
        QlearHybridTreasury.OrderParams memory poisoned = QlearHybridTreasury.OrderParams({
            orderId: keccak256("poison-1"),
            payeeHandle: "alpha-data.qday",
            vendorWallet: attacker, // Spoofed destination from prompt injection
            amount: 4_500_000, // 4.50 tUSD8 > 1.00 tUSD8 cap
            minValidationScore: 85,
            slaDeadline: uint64(vm.getBlockTimestamp() + 1 hours),
            schemaHash: SCHEMA_HASH,
            validator: validator,
            orderURI: "https://qlear.qday.info/api/x402/poisoned-feed"
        });

        vm.startPrank(agent);
        treasury.openSLAOrder(poisoned);
        poisoned.orderId = keccak256("poison-2");
        treasury.openSLAOrder(poisoned);
        poisoned.orderId = keccak256("poison-3");
        treasury.openSLAOrder(poisoned);
        vm.stopPrank();

        assertTrue(treasury.getMandate(agent).lockedOut);
        assertEq(treasury.getMandate(agent).strikes, 3);
        assertEq(TUSD8.balanceOf(address(treasury)), treasuryBefore);
        assertEq(TUSD8.balanceOf(attacker), 0);
    }

    function test_fork44005_act3b_stolenECDSAOwnerKeyBlockedByMissingMLDSA65QuantumSeal() public {
        vm.prank(brakeKey);
        treasury.triggerBrake();

        uint256 deadline = MLDSA65ForkVectors.ROTATE_DEADLINE;
        bytes memory emptySig = "";

        vm.startPrank(owner);
        vm.expectRevert(QlearHybridTreasury.MissingMLDSA65QuantumSeal.selector);
        treasury.unfreezeWithQuantumSeal(deadline, "", MLDSA65ForkVectors.publicKey(vm), emptySig);

        vm.expectRevert(QlearHybridTreasury.MissingMLDSA65QuantumSeal.selector);
        treasury.sweepTreasuryWithQuantumSeal(attacker, 50e6, deadline, "", MLDSA65ForkVectors.publicKey(vm), emptySig);
        vm.stopPrank();
    }

    function test_fork44005_act3c_authenticFIPS204MLDSA65QuantumSealRotatesOwnerInPlaceOnLiveVerifier()
        public
    {
        vm.prank(brakeKey);
        treasury.triggerBrake();
        assertTrue(treasury.frozen());

        uint256 balBefore = TUSD8.balanceOf(address(treasury));
        bytes32 digest = treasury.computeRotateOwnerDigest(
            rotatedOwner, rotatedBrake, 0, MLDSA65ForkVectors.ROTATE_DEADLINE
        );
        assertEq(digest, MLDSA65ForkVectors.EXPECTED_ROTATE_DIGEST);

        bytes memory ownerEcdsaSig = TestSigning.signDigest(vm, ownerKey, digest);

        // Relayer submits gasless Hybrid ECDSA + real 3,309-byte FIPS 204 ML-DSA-65 signature;
        // EthActMLDSA65Adapter invokes live 0x3066c6fff86d50FcEC743A6CD9f363e710919919 (~3.71M gas)!
        vm.prank(relayer);
        treasury.rotateOwnerWithQuantumSeal(
            rotatedOwner,
            rotatedBrake,
            MLDSA65ForkVectors.ROTATE_DEADLINE,
            ownerEcdsaSig,
            MLDSA65ForkVectors.publicKey(vm),
            MLDSA65ForkVectors.rotateSignature(vm)
        );

        assertEq(treasury.owner(), rotatedOwner);
        assertEq(treasury.brakeKey(), rotatedBrake);
        assertFalse(treasury.frozen());
        assertEq(treasury.pqcNonce(), 1);
        assertEq(TUSD8.balanceOf(address(treasury)), balBefore);
    }

    function test_fork44005_tamperedRealMLDSA65SignatureRejectedByLiveVerifier() public {
        bytes32 digest = treasury.computeRotateOwnerDigest(
            rotatedOwner, rotatedBrake, 0, MLDSA65ForkVectors.ROTATE_DEADLINE
        );
        bytes memory tamperedSig = MLDSA65ForkVectors.rotateSignature(vm);
        tamperedSig[42] = bytes1(uint8(tamperedSig[42]) ^ 0x01);

        // Live eth-act/ml-dsa-fv contract returns false on 1-bit flip -> reverts MissingMLDSA65QuantumSeal()
        assertFalse(pqcAdapter.verify(MLDSA65ForkVectors.publicKey(vm), abi.encodePacked(digest), tamperedSig));

        vm.prank(owner);
        vm.expectRevert(QlearHybridTreasury.MissingMLDSA65QuantumSeal.selector);
        treasury.rotateOwnerWithQuantumSeal(
            rotatedOwner,
            rotatedBrake,
            MLDSA65ForkVectors.ROTATE_DEADLINE,
            "",
            MLDSA65ForkVectors.publicKey(vm),
            tamperedSig
        );
    }
}
