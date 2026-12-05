// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";
import {CrystalDilithiumAdapter} from "../src/mocks/CrystalDilithiumAdapter.sol";
import {IPQCVerifier} from "../src/interfaces/IPQCVerifier.sol";
import {QlearERC6551Registry} from "../src/QlearERC6551Registry.sol";
import {QlearNoteAccount} from "../src/QlearNoteAccount.sol";
import {QlearERC8004Registry} from "../src/QlearERC8004Registry.sol";
import {QlearSLANote} from "../src/QlearSLANote.sol";
import {QlearHybridTreasury} from "../src/QlearHybridTreasury.sol";
import {QlearTreasuryFactory} from "../src/QlearTreasuryFactory.sol";
import {TestSigning, MockKernelSmartAccount, VulnerablePayAndPrayVault} from "./Helpers.sol";

contract QlearHybridTreasuryTest is Test {
    MockUSD8 internal tusd8;
    CrystalDilithiumAdapter internal pqcAdapter;
    QlearERC6551Registry internal tbaRegistry;
    QlearNoteAccount internal noteAccountImpl;
    QlearERC8004Registry internal registry8004;
    QlearSLANote internal slaNote;
    QlearHybridTreasury internal treasury;
    QlearTreasuryFactory internal factory;

    uint256 internal ownerKey;
    address internal owner;
    uint256 internal brakePrivateKey;
    address internal brakeKey;
    uint256 internal agentKey;
    address internal agent;
    uint256 internal kernelSignerKey;
    address internal kernelSigner;
    MockKernelSmartAccount internal kernelAccount;

    address internal validator = makeAddr("validator");
    address internal alphaVendor = makeAddr("alphaVendor");
    address internal faultyVendor = makeAddr("faultyVendor");
    address internal lowRepVendor = makeAddr("lowRepVendor");
    address internal relayer = makeAddr("relayer");
    address internal attacker = makeAddr("attacker");

    bytes internal pqcPublicKey;
    bytes32 internal pqcPublicKeyHash;

    bytes32 internal constant SCHEMA_HASH = keccak256("{\"market\":\"QDAY-USD8\",\"bid\":number}");

    function setUp() public {
        (owner, ownerKey) = makeAddrAndKey("cfoOwner");
        (brakeKey, brakePrivateKey) = makeAddrAndKey("guardianBrake");
        (agent, agentKey) = makeAddrAndKey("buyerAgent");
        (kernelSigner, kernelSignerKey) = makeAddrAndKey("kernelSessionKey");
        kernelAccount = new MockKernelSmartAccount(kernelSigner);

        tusd8 = new MockUSD8();
        pqcAdapter = new CrystalDilithiumAdapter();
        tbaRegistry = new QlearERC6551Registry();
        noteAccountImpl = new QlearNoteAccount();

        pqcPublicKey = pqcAdapter.deriveTestPublicKey(keccak256("cfo-mldsa65-root-seed"));
        pqcPublicKeyHash = keccak256(pqcPublicKey);

        registry8004 = new QlearERC8004Registry(owner, address(0));
        slaNote = new QlearSLANote(
            IERC20(address(tusd8)), tbaRegistry, address(noteAccountImpl), registry8004, owner
        );

        vm.startPrank(owner);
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
        registry8004.registerVerifiedPayee(
            "low-rep.qday", lowRepVendor, lowRepVendor, "https://qlear.qday.info/low.json", 55, true
        );
        vm.stopPrank();

        factory = new QlearTreasuryFactory(
            IERC20(address(tusd8)), slaNote, registry8004, IPQCVerifier(address(pqcAdapter))
        );
        address treasuryAddr = factory.createTreasury(owner, brakeKey, pqcPublicKeyHash, 1_000e6);
        treasury = QlearHybridTreasury(treasuryAddr);

        tusd8.mint(owner, 2_000e6);
        tusd8.mint(address(kernelAccount), 500e6);

        // Initial treasury funding + default agent mandate (maxPerTx = 1.00 tUSD8, dailyCap = 5.00 tUSD8, minScore = 80)
        vm.startPrank(owner);
        tusd8.approve(address(treasury), 100e6);
        treasury.deposit(keccak256("genesis-deposit"), 100e6);
        treasury.configureMandate(agent, 1e6, 5e6, uint64(block.timestamp + 7 days), 80, 3);
        vm.stopPrank();
    }

    function _defaultOrder(
        bytes32 orderId,
        string memory handle,
        address vendorAddr,
        uint256 amount
    ) internal view returns (QlearHybridTreasury.OrderParams memory) {
        return QlearHybridTreasury.OrderParams({
            orderId: orderId,
            payeeHandle: handle,
            vendorWallet: vendorAddr,
            amount: amount,
            minValidationScore: 85,
            slaDeadline: uint64(block.timestamp + 1 hours),
            schemaHash: SCHEMA_HASH,
            validator: validator,
            orderURI: "https://qlear.qday.info/api/x402/market-intel"
        });
    }

    // -------------------------------------------------------------------------
    // 1. Gasless EIP-3009 Deposits & Order-Bound Nonce Safety
    // -------------------------------------------------------------------------

    function test_depositWithAuthorization_gaslessEIP3009OrderBoundNonce() public {
        bytes32 depositId = keccak256("eip3009-topup-1");
        uint256 amount = 25e6; // 25.00 tUSD8
        uint256 validBefore = block.timestamp + 1 hours;
        bytes32 nonce = treasury.authorizationNonce(depositId);

        (uint8 v, bytes32 r, bytes32 s,) = TestSigning.signReceive3009(
            vm,
            ownerKey,
            tusd8.DOMAIN_SEPARATOR(),
            TestSigning.Auth3009({
                from: owner,
                to: address(treasury),
                value: amount,
                validAfter: 0,
                validBefore: validBefore,
                nonce: nonce
            })
        );

        uint256 beforeBal = tusd8.balanceOf(address(treasury));
        vm.prank(relayer);
        treasury.depositWithAuthorization(depositId, owner, amount, 0, validBefore, v, r, s);

        assertEq(tusd8.balanceOf(address(treasury)), beforeBal + amount);
        assertTrue(treasury.depositProcessed(depositId));
        assertTrue(tusd8.authorizationState(owner, nonce));
    }

    function test_depositWithAuthorization_preventsCrossDepositNonceHijack() public {
        bytes32 signedDepositId = keccak256("intended-deposit");
        bytes32 hijackedDepositId = keccak256("attacker-hijacked-deposit");
        uint256 amount = 10e6;
        uint256 validBefore = block.timestamp + 1 hours;

        (uint8 v, bytes32 r, bytes32 s,) = TestSigning.signReceive3009(
            vm,
            ownerKey,
            tusd8.DOMAIN_SEPARATOR(),
            TestSigning.Auth3009({
                from: owner,
                to: address(treasury),
                value: amount,
                validAfter: 0,
                validBefore: validBefore,
                nonce: treasury.authorizationNonce(signedDepositId)
            })
        );

        // Relayer cannot substitute a different depositId because the contract derives the EIP-3009 nonce from depositId
        vm.prank(relayer);
        vm.expectRevert(MockUSD8.InvalidSignature.selector);
        treasury.depositWithAuthorization(hijackedDepositId, owner, amount, 0, validBefore, v, r, s);
    }

    function test_depositWithAuthorizationBytes_erc1271SmartAccountFunder() public {
        bytes32 depositId = keccak256("kernel-erc1271-deposit");
        uint256 amount = 15e6;
        uint256 validBefore = block.timestamp + 1 hours;

        (,,, bytes memory sig) = TestSigning.signReceive3009(
            vm,
            kernelSignerKey,
            tusd8.DOMAIN_SEPARATOR(),
            TestSigning.Auth3009({
                from: address(kernelAccount),
                to: address(treasury),
                value: amount,
                validAfter: 0,
                validBefore: validBefore,
                nonce: treasury.authorizationNonce(depositId)
            })
        );

        vm.prank(relayer);
        treasury.depositWithAuthorizationBytes(depositId, address(kernelAccount), amount, 0, validBefore, sig);
        assertEq(tusd8.balanceOf(address(treasury)), 115e6);
    }

    // -------------------------------------------------------------------------
    // 2. Scoped Mandates: EOA, ERC-4337 Kernel Smart Account & EIP-712 Relayer
    // -------------------------------------------------------------------------

    function test_mandate_eoaAgentFullHappyPathAndChargebackCycle() public {
        // Act 1: 0.05 tUSD8 (50,000 units) verified x402 payment -> ERC-8004 100/100 -> settles to vendor
        QlearHybridTreasury.OrderParams memory act1 =
            _defaultOrder(keccak256("act1-market-intel"), "alpha-data.qday", alphaVendor, 50_000);

        (bool allowed, QlearHybridTreasury.PolicyViolation reason,,) = treasury.checkOrder(agent, act1);
        assertTrue(allowed);
        assertEq(uint8(reason), uint8(QlearHybridTreasury.PolicyViolation.None));

        vm.prank(agent);
        (uint256 note1, address vault1) = treasury.openSLAOrder(act1);
        assertEq(note1, 1);
        assertEq(tusd8.balanceOf(vault1), 50_000);

        QlearSLANote.SLANote memory n1 = slaNote.getNote(note1);
        vm.prank(validator);
        registry8004.validationResponse(n1.requestHash, 100, "ipfs://act1", keccak256("valid-json"), "sla-v1");
        assertEq(tusd8.balanceOf(alphaVendor), 50_000);

        // Act 2: 0.08 tUSD8 (80,000 units) faulty vendor -> ERC-8004 12/100 -> automatic chargeback to Treasury!
        uint256 treasuryBeforeAct2 = tusd8.balanceOf(address(treasury));
        QlearHybridTreasury.OrderParams memory act2 =
            _defaultOrder(keccak256("act2-faulty-inference"), "faulty-inference.qday", faultyVendor, 80_000);

        vm.prank(agent);
        (uint256 note2, address vault2) = treasury.openSLAOrder(act2);
        assertEq(tusd8.balanceOf(vault2), 80_000);
        assertEq(tusd8.balanceOf(address(treasury)), treasuryBeforeAct2 - 80_000);

        QlearSLANote.SLANote memory n2 = slaNote.getNote(note2);
        vm.prank(validator);
        registry8004.validationResponse(
            n2.requestHash, 12, "ipfs://act2-corrupt", keccak256("truncated"), "SchemaMismatch"
        );

        assertEq(tusd8.balanceOf(vault2), 0);
        assertEq(tusd8.balanceOf(address(treasury)), treasuryBeforeAct2);
        assertEq(treasury.totalChargebacksReceived(), 80_000);
    }

    function test_mandate_kernelSmartAccountDirectAndERC1271RelayedExecution() public {
        vm.prank(owner);
        treasury.configureMandate(
            address(kernelAccount), 2e6, 10e6, uint64(block.timestamp + 1 days), 80, 3
        );

        // 1. Direct execution as ERC-4337 Kernel Smart Account (as invoked by EntryPoint v0.7)
        QlearHybridTreasury.OrderParams memory order1 =
            _defaultOrder(keccak256("kernel-direct-1"), "alpha-data.qday", alphaVendor, 100_000);
        bytes memory callData = abi.encodeWithSelector(treasury.openSLAOrder.selector, order1);

        vm.prank(kernelSigner);
        kernelAccount.execute(address(treasury), 0, callData);
        assertEq(slaNote.noteIdByOrder(order1.orderId), 1);

        // 2. Gasless relayed execution using ERC-1271 signature verification on the Kernel Smart Account
        QlearHybridTreasury.OrderParams memory order2 =
            _defaultOrder(keccak256("kernel-erc1271-2"), "alpha-data.qday", alphaVendor, 120_000);
        QlearHybridTreasury.AgentMandate memory m = treasury.getMandate(address(kernelAccount));
        uint256 sigDeadline = block.timestamp + 30 minutes;
        bytes32 digest = treasury.computeAgentOrderDigest(
            address(kernelAccount), order2, m.epoch, treasury.agentNonces(address(kernelAccount)), sigDeadline
        );
        bytes memory sig = TestSigning.signDigest(vm, kernelSignerKey, digest);

        vm.prank(relayer);
        (uint256 note2,) = treasury.openSLAOrderWithSig(address(kernelAccount), order2, sigDeadline, sig);
        assertEq(note2, 2);

        // Replay of the same signed order digest MUST revert because agentNonces incremented
        vm.prank(relayer);
        vm.expectRevert(QlearHybridTreasury.InvalidAgentSignature.selector);
        treasury.openSLAOrderWithSig(address(kernelAccount), order2, sigDeadline, sig);
    }

    // -------------------------------------------------------------------------
    // 3. Non-Reverting 3-Strike Policy Tripwire & Auto-Lockout
    // -------------------------------------------------------------------------

    function test_tripwire_threeStrikesPersistOnChainAndAutoLockAgent() public {
        uint256 treasuryStart = tusd8.balanceOf(address(treasury));

        // Strike 1: Prompt-injected over-cap transfer ($4.50 tUSD8 > $1.00 maxPerTx)
        QlearHybridTreasury.OrderParams memory strike1 =
            _defaultOrder(keccak256("inject-1"), "alpha-data.qday", alphaVendor, 4_500_000);
        vm.prank(agent);
        (uint256 n1, address v1) = treasury.openSLAOrder(strike1);
        assertEq(n1, 0);
        assertEq(v1, address(0));
        assertEq(treasury.getMandate(agent).strikes, 1);
        assertFalse(treasury.getMandate(agent).lockedOut);

        // Strike 2: Prompt-injected spoofed payee wallet (`0xdead...beef` pretending to be `alpha-data.qday`)
        QlearHybridTreasury.OrderParams memory strike2 =
            _defaultOrder(keccak256("inject-2"), "alpha-data.qday", attacker, 50_000);
        vm.prank(agent);
        (uint256 n2,) = treasury.openSLAOrder(strike2);
        assertEq(n2, 0);
        assertEq(treasury.getMandate(agent).strikes, 2);
        assertFalse(treasury.getMandate(agent).lockedOut);

        // Strike 3: Low-reputation vendor (score 55 < mandate minVendorScore 80) -> hits 3/3 strikes & locks out!
        QlearHybridTreasury.OrderParams memory strike3 =
            _defaultOrder(keccak256("inject-3"), "low-rep.qday", lowRepVendor, 50_000);
        vm.prank(agent);
        (uint256 n3,) = treasury.openSLAOrder(strike3);
        assertEq(n3, 0);

        QlearHybridTreasury.AgentMandate memory m = treasury.getMandate(agent);
        assertEq(m.strikes, 3);
        assertTrue(m.lockedOut);
        assertEq(tusd8.balanceOf(address(treasury)), treasuryStart); // Zero tUSD8 leaked!

        // Any subsequent order—even an otherwise valid 0.05 tUSD8 order—now hard-reverts with AgentIsLockedOut
        QlearHybridTreasury.OrderParams memory validOrder =
            _defaultOrder(keccak256("after-lockout"), "alpha-data.qday", alphaVendor, 50_000);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(QlearHybridTreasury.AgentIsLockedOut.selector, agent, 3));
        treasury.openSLAOrder(validOrder);

        // Stolen ECDSA owner key alone CANNOT re-arm a locked-out agent via configureMandate!
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(QlearHybridTreasury.AgentIsLockedOut.selector, agent, 3));
        treasury.configureMandate(agent, 1e6, 5e6, uint64(block.timestamp + 7 days), 80, 3);
    }

    function test_tripwire_dailyBudgetEnforcementAndUTCWindowRollover() public {
        // Spend 5 x 1.00 tUSD8 = 5.00 tUSD8 (hits exact dailyCap)
        for (uint256 i = 0; i < 5; i++) {
            QlearHybridTreasury.OrderParams memory ord =
                _defaultOrder(keccak256(abi.encode("daily-ok", i)), "alpha-data.qday", alphaVendor, 1e6);
            vm.prank(agent);
            (uint256 noteId,) = treasury.openSLAOrder(ord);
            assertEq(noteId, i + 1);
        }

        // 6th tx in same UTC day breaches dailyCap -> records strike 1, moves 0 tUSD8
        QlearHybridTreasury.OrderParams memory overDaily =
            _defaultOrder(keccak256("daily-over"), "alpha-data.qday", alphaVendor, 100_000);
        vm.prank(agent);
        (uint256 blockedId,) = treasury.openSLAOrder(overDaily);
        assertEq(blockedId, 0);
        assertEq(treasury.getMandate(agent).strikes, 1);

        // Advance 1 UTC day -> daily budget resets cleanly!
        uint256 nextDayTs = vm.getBlockTimestamp() + 1 days;
        vm.warp(nextDayTs);
        overDaily.slaDeadline = uint64(nextDayTs + 1 hours);
        vm.prank(agent);
        (uint256 nextDayId,) = treasury.openSLAOrder(overDaily);
        assertEq(nextDayId, 6);
    }

    function test_checkOrder_reportsAllPreflightReasonsAccurately() public {
        // Unconfigured agent
        QlearHybridTreasury.OrderParams memory p =
            _defaultOrder(keccak256("preflight-1"), "alpha-data.qday", alphaVendor, 50_000);
        (bool okInactive, QlearHybridTreasury.PolicyViolation rInactive,,) = treasury.checkOrder(attacker, p);
        assertFalse(okInactive);
        assertEq(uint8(rInactive), uint8(QlearHybridTreasury.PolicyViolation.MandateInactive));

        // Over per-tx cap
        p.amount = 2e6;
        (bool okCap, QlearHybridTreasury.PolicyViolation rCap,,) = treasury.checkOrder(agent, p);
        assertFalse(okCap);
        assertEq(uint8(rCap), uint8(QlearHybridTreasury.PolicyViolation.OverPerTxCap));

        // Unverified payee
        p.amount = 50_000;
        p.vendorWallet = attacker;
        (bool okPayee, QlearHybridTreasury.PolicyViolation rPayee,,) = treasury.checkOrder(agent, p);
        assertFalse(okPayee);
        assertEq(uint8(rPayee), uint8(QlearHybridTreasury.PolicyViolation.PayeeNotVerified));
    }

    // -------------------------------------------------------------------------
    // 4. Fast ECDSA Brake & ML-DSA-65 Post-Quantum Control Plane
    // -------------------------------------------------------------------------

    function test_emergencyBrake_freezesUnder55kGasAndHasZeroSpendPower() public {
        uint256 gasBefore = gasleft();
        vm.prank(brakeKey);
        treasury.triggerBrake();
        uint256 gasUsed = gasBefore - gasleft();

        assertTrue(treasury.frozen());
        assertLt(gasUsed, 50_000);

        // Agent orders immediately blocked while frozen
        QlearHybridTreasury.OrderParams memory p =
            _defaultOrder(keccak256("while-frozen"), "alpha-data.qday", alphaVendor, 50_000);
        vm.prank(agent);
        vm.expectRevert(QlearHybridTreasury.TreasuryIsFrozen.selector);
        treasury.openSLAOrder(p);

        // Brake key cannot configure mandates, unfreeze, rotate owner, or sweep funds
        vm.startPrank(brakeKey);
        vm.expectRevert(QlearHybridTreasury.UnauthorizedOwner.selector);
        treasury.unfreezeWithQuantumSeal(block.timestamp + 1 hours, "", pqcPublicKey, hex"1234");

        vm.expectRevert(QlearHybridTreasury.UnauthorizedOwner.selector);
        treasury.sweepTreasuryWithQuantumSeal(attacker, 1e6, block.timestamp + 1 hours, "", pqcPublicKey, hex"1234");
        vm.stopPrank();
    }

    function test_quantumSeal_stolenECDSAOwnerKeyRevertsWithMissingMLDSA65QuantumSealOnEveryRootMutation()
        public
    {
        vm.prank(brakeKey);
        treasury.triggerBrake();

        uint256 deadline = block.timestamp + 1 hours;
        bytes memory forgedPqcSig = new bytes(3309);

        // Attacker holds the CFO's stolen ECDSA `owner` key (`vm.startPrank(owner)`)
        vm.startPrank(owner);

        // 1. Cannot unfreeze without valid ML-DSA-65 seal
        vm.expectRevert(QlearHybridTreasury.MissingMLDSA65QuantumSeal.selector);
        treasury.unfreezeWithQuantumSeal(deadline, "", "", "");

        vm.expectRevert(QlearHybridTreasury.MissingMLDSA65QuantumSeal.selector);
        treasury.unfreezeWithQuantumSeal(deadline, "", pqcPublicKey, forgedPqcSig);

        // 2. Cannot sweep treasury funds without valid ML-DSA-65 seal
        vm.expectRevert(QlearHybridTreasury.MissingMLDSA65QuantumSeal.selector);
        treasury.sweepTreasuryWithQuantumSeal(attacker, 100e6, deadline, "", pqcPublicKey, forgedPqcSig);

        // 3. Cannot raise treasuryDailyCeiling without valid ML-DSA-65 seal
        vm.expectRevert(QlearHybridTreasury.MissingMLDSA65QuantumSeal.selector);
        treasury.updateTreasuryCeilingWithQuantumSeal(1_000_000e6, deadline, "", pqcPublicKey, forgedPqcSig);

        // 4. Cannot rotate owner to attacker without valid ML-DSA-65 seal
        vm.expectRevert(QlearHybridTreasury.MissingMLDSA65QuantumSeal.selector);
        treasury.rotateOwnerWithQuantumSeal(attacker, attacker, deadline, "", pqcPublicKey, forgedPqcSig);

        // 5. Cannot swap out IPQCVerifier to a malicious mock without valid ML-DSA-65 seal
        vm.expectRevert(QlearHybridTreasury.MissingMLDSA65QuantumSeal.selector);
        treasury.updatePQCVerifierWithQuantumSeal(
            IPQCVerifier(attacker), keccak256("fake"), deadline, "", pqcPublicKey, forgedPqcSig
        );

        vm.stopPrank();
        assertEq(tusd8.balanceOf(attacker), 0);
        assertEq(treasury.owner(), owner);
        assertTrue(treasury.frozen());
    }

    function test_quantumSeal_inPlacePhase4KeyRotationDirectAndRelayed() public {
        vm.prank(brakeKey);
        treasury.triggerBrake();
        uint256 treasuryBalBefore = tusd8.balanceOf(address(treasury));

        (address newOwner, uint256 newOwnerKey) = makeAddrAndKey("rotatedCleanOwner");
        address newBrake = makeAddr("rotatedCleanBrake");
        uint256 deadline = block.timestamp + 1 hours;

        // Relayed gasless Hybrid ECDSA + ML-DSA-65 in-place key rotation (zero wallet gas required!)
        bytes32 digest = treasury.computeRotateOwnerDigest(newOwner, newBrake, treasury.pqcNonce(), deadline);
        bytes memory ownerEcdsaSig = TestSigning.signDigest(vm, ownerKey, digest);
        bytes memory pqcSig = pqcAdapter.signDeterministic(pqcPublicKey, abi.encodePacked(digest));

        vm.prank(relayer);
        treasury.rotateOwnerWithQuantumSeal(
            newOwner, newBrake, deadline, ownerEcdsaSig, pqcPublicKey, pqcSig
        );

        // Treasury funds never moved, compromised `owner` key is permanently evicted, `newOwner` is live!
        assertEq(treasury.owner(), newOwner);
        assertEq(treasury.brakeKey(), newBrake);
        assertFalse(treasury.frozen());
        assertEq(treasury.pqcNonce(), 1);
        assertEq(tusd8.balanceOf(address(treasury)), treasuryBalBefore);

        // Old compromised `owner` key is now rejected even on routine actions
        vm.prank(owner);
        vm.expectRevert(QlearHybridTreasury.UnauthorizedOwner.selector);
        treasury.configureMandate(agent, 1e6, 5e6, uint64(block.timestamp + 7 days), 80, 3);

        // Replay of the used Quantum Seal reverts
        vm.prank(relayer);
        vm.expectRevert(QlearHybridTreasury.UnauthorizedOwner.selector);
        treasury.rotateOwnerWithQuantumSeal(
            newOwner, newBrake, deadline, ownerEcdsaSig, pqcPublicKey, pqcSig
        );

        // New owner + ML-DSA-65 Quantum Seal can update ceiling cleanly
        bytes32 ceilDigest = treasury.computeUpdateCeilingDigest(5_000e6, treasury.pqcNonce(), deadline);
        bytes memory newOwnerSig = TestSigning.signDigest(vm, newOwnerKey, ceilDigest);
        bytes memory ceilPqcSig = pqcAdapter.signDeterministic(pqcPublicKey, abi.encodePacked(ceilDigest));

        vm.prank(relayer);
        treasury.updateTreasuryCeilingWithQuantumSeal(5_000e6, deadline, newOwnerSig, pqcPublicKey, ceilPqcSig);
        assertEq(treasury.treasuryDailyCeiling(), 5_000e6);
    }

    function test_quantumSeal_sweepResetStrikesAndCryptoAgileVerifierUpgrade() public {
        // Trigger 3 strikes to lock out agent
        QlearHybridTreasury.OrderParams memory over =
            _defaultOrder(keccak256("s1"), "alpha-data.qday", alphaVendor, 9e6);
        vm.startPrank(agent);
        treasury.openSLAOrder(over);
        over.orderId = keccak256("s2");
        treasury.openSLAOrder(over);
        over.orderId = keccak256("s3");
        treasury.openSLAOrder(over);
        vm.stopPrank();
        assertTrue(treasury.getMandate(agent).lockedOut);

        uint256 deadline = block.timestamp + 1 hours;

        // 1. Reset agent strikes with Quantum Seal
        bytes32 resetDigest = treasury.computeResetStrikesDigest(agent, treasury.pqcNonce(), deadline);
        bytes memory resetSig = pqcAdapter.signDeterministic(pqcPublicKey, abi.encodePacked(resetDigest));
        vm.prank(owner);
        treasury.resetAgentStrikesWithQuantumSeal(agent, deadline, "", pqcPublicKey, resetSig);
        assertFalse(treasury.getMandate(agent).lockedOut);
        assertEq(treasury.getMandate(agent).strikes, 0);

        // 2. Sweep 10 tUSD8 with Quantum Seal
        address coldStorage = makeAddr("coldStorage");
        bytes32 sweepDigest = treasury.computeSweepDigest(coldStorage, 10e6, treasury.pqcNonce(), deadline);
        bytes memory sweepSig = pqcAdapter.signDeterministic(pqcPublicKey, abi.encodePacked(sweepDigest));
        vm.prank(owner);
        treasury.sweepTreasuryWithQuantumSeal(coldStorage, 10e6, deadline, "", pqcPublicKey, sweepSig);
        assertEq(tusd8.balanceOf(coldStorage), 10e6);
        assertEq(treasury.totalSwept(), 10e6);

        // 3. Crypto-agile verifier & PQC root key upgrade (simulating Phase 1.5 -> Phase 2 precompile migration)
        CrystalDilithiumAdapter phase2PrecompileMock = new CrystalDilithiumAdapter();
        bytes memory nextPqcKey = phase2PrecompileMock.deriveTestPublicKey(keccak256("phase2-mldsa65-seed"));
        bytes32 nextPqcHash = keccak256(nextPqcKey);

        bytes32 upgDigest = treasury.computeUpdateVerifierDigest(
            address(phase2PrecompileMock), nextPqcHash, treasury.pqcNonce(), deadline
        );
        bytes memory upgSig = pqcAdapter.signDeterministic(pqcPublicKey, abi.encodePacked(upgDigest));
        vm.prank(owner);
        treasury.updatePQCVerifierWithQuantumSeal(
            IPQCVerifier(address(phase2PrecompileMock)), nextPqcHash, deadline, "", pqcPublicKey, upgSig
        );
        assertEq(address(treasury.pqcVerifier()), address(phase2PrecompileMock));
        assertEq(treasury.pqcPublicKeyHash(), nextPqcHash);
    }

    // -------------------------------------------------------------------------
    // 5. Negative-Control Baseline Proof (`VulnerablePayAndPrayVault`)
    // -------------------------------------------------------------------------

    function test_negativeControl_vulnerableVaultAllowsAllThreeExploitsThatQlearStops() public {
        VulnerablePayAndPrayVault vulnerable = new VulnerablePayAndPrayVault(IERC20(address(tusd8)), owner, agent);
        tusd8.mint(address(vulnerable), 100e6);

        // Exploit 1: "Pay-and-Pray" — faulty vendor takes 10 tUSD8 and delivers corrupted garbage; 0 refund recourse
        vm.prank(agent);
        vulnerable.payVendorDirect(faultyVendor, 10e6);
        assertEq(tusd8.balanceOf(faultyVendor), 10e6);

        // Exploit 2: Prompt injection — hijacked agent sends 40 tUSD8 straight to unverified `attacker` wallet
        vm.prank(agent);
        vulnerable.payVendorDirect(attacker, 40e6);
        assertEq(tusd8.balanceOf(attacker), 40e6);

        // Exploit 3: Stolen ECDSA owner key — drains remaining 50 tUSD8 with zero ML-DSA-65 Quantum Seal
        vm.prank(owner);
        vulnerable.sweepAll(attacker);
        assertEq(tusd8.balanceOf(address(vulnerable)), 0);
        assertEq(tusd8.balanceOf(attacker), 90e6);
    }

    // -------------------------------------------------------------------------
    // 6. Property-Based Fuzz Tests (>= 1,024 runs each)
    // -------------------------------------------------------------------------

    function testFuzz_slaSettlementAndChargebackConservation(
        uint256 rawAmount,
        uint8 minThreshold,
        uint8 observedScore,
        bool doFactor,
        uint256 rawDiscountBps
    ) public {
        uint256 amount = bound(rawAmount, 1_000, 1e6); // 0.001 to 1.000 tUSD8 within per-tx cap
        uint8 threshold = uint8(bound(minThreshold, 80, 100)); // >= mandate minVendorScore (80)
        uint8 score = uint8(bound(observedScore, 0, 100));
        uint256 discountBps = bound(rawDiscountBps, 50, 1000); // 0.5% to 10% factoring discount

        uint256 treasuryBefore = tusd8.balanceOf(address(treasury));
        bytes32 orderId = keccak256(abi.encode("fuzz-order", amount, threshold, score, doFactor));

        QlearHybridTreasury.OrderParams memory ord = QlearHybridTreasury.OrderParams({
            orderId: orderId,
            payeeHandle: "alpha-data.qday",
            vendorWallet: alphaVendor,
            amount: amount,
            minValidationScore: threshold,
            slaDeadline: uint64(block.timestamp + 1 hours),
            schemaHash: SCHEMA_HASH,
            validator: validator,
            orderURI: "https://qlear.qday.info/fuzz"
        });

        vm.prank(agent);
        (uint256 noteId, address vault) = treasury.openSLAOrder(ord);
        assertGt(noteId, 0);
        assertEq(tusd8.balanceOf(vault), amount);

        address expectedPayoutHolder = alphaVendor;
        if (doFactor) {
            address lp = makeAddr("fuzzFactorLP");
            uint256 factorPrice = (amount * (10_000 - discountBps)) / 10_000;
            if (factorPrice == 0) factorPrice = 1;
            tusd8.mint(lp, factorPrice);
            vm.prank(lp);
            tusd8.approve(address(slaNote), factorPrice);
            vm.prank(alphaVendor);
            slaNote.factorNote(noteId, lp, factorPrice);
            expectedPayoutHolder = lp;
        }

        uint256 holderBefore = tusd8.balanceOf(expectedPayoutHolder);
        bytes32 reqHash = slaNote.getNote(noteId).requestHash;

        vm.prank(validator);
        registry8004.validationResponse(reqHash, score, "ipfs://fuzz", keccak256("fuzz"), "sla-v1");

        assertEq(tusd8.balanceOf(vault), 0);
        assertEq(slaNote.totalFunded(), slaNote.totalSettled() + slaNote.totalRefunded() + slaNote.totalLocked());

        if (score >= threshold) {
            assertEq(tusd8.balanceOf(expectedPayoutHolder) - holderBefore, amount);
            assertEq(tusd8.balanceOf(address(treasury)), treasuryBefore - amount);
        } else {
            assertEq(tusd8.balanceOf(address(treasury)), treasuryBefore);
        }
    }

    function testFuzz_strikeTripwireLocksAtExactConfiguredThreshold(
        uint8 rawMaxStrikes,
        uint256 rawOverAmount
    ) public {
        uint8 maxStrikes = uint8(bound(rawMaxStrikes, 1, 8));
        uint256 overAmount = bound(rawOverAmount, 1e6 + 1, 1_000_000e6);

        address fuzzAgent = makeAddr("fuzzAgent");
        vm.prank(owner);
        treasury.configureMandate(fuzzAgent, 1e6, 5e6, uint64(block.timestamp + 1 days), 80, maxStrikes);

        uint256 treasuryBefore = tusd8.balanceOf(address(treasury));

        for (uint8 i = 1; i <= maxStrikes; i++) {
            QlearHybridTreasury.OrderParams memory bad =
                _defaultOrder(keccak256(abi.encode("strike", i, overAmount)), "alpha-data.qday", alphaVendor, overAmount);
            vm.prank(fuzzAgent);
            (uint256 noteId, address vault) = treasury.openSLAOrder(bad);
            assertEq(noteId, 0);
            assertEq(vault, address(0));
            assertEq(treasury.getMandate(fuzzAgent).strikes, i);
            assertEq(treasury.getMandate(fuzzAgent).lockedOut, i == maxStrikes);
        }

        assertEq(tusd8.balanceOf(address(treasury)), treasuryBefore);

        // Next call after reaching maxStrikes always reverts with AgentIsLockedOut
        QlearHybridTreasury.OrderParams memory postLock =
            _defaultOrder(keccak256("post-lock"), "alpha-data.qday", alphaVendor, 10_000);
        vm.prank(fuzzAgent);
        vm.expectRevert(abi.encodeWithSelector(QlearHybridTreasury.AgentIsLockedOut.selector, fuzzAgent, maxStrikes));
        treasury.openSLAOrder(postLock);
    }

    // -------------------------------------------------------------------------
    // 7. Additional Guardrail, Expiry, Revocation & Edge-Case Tests
    // -------------------------------------------------------------------------

    function test_mandate_revokeMandateBlocksAgentAndInvalidatesPriorEpochSig() public {
        QlearHybridTreasury.OrderParams memory ord =
            _defaultOrder(keccak256("pre-revoke-sig"), "alpha-data.qday", alphaVendor, 50_000);
        QlearHybridTreasury.AgentMandate memory mBefore = treasury.getMandate(agent);
        uint256 sigDeadline = block.timestamp + 1 hours;
        bytes32 digest = treasury.computeAgentOrderDigest(
            agent, ord, mBefore.epoch, treasury.agentNonces(agent), sigDeadline
        );
        bytes memory agentSig = TestSigning.signDigest(vm, agentKey, digest);

        // Brake key revokes the agent mandate immediately
        vm.prank(brakeKey);
        treasury.revokeMandate(agent);
        assertFalse(treasury.getMandate(agent).active);

        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(QlearHybridTreasury.MandateNotActive.selector, agent));
        treasury.openSLAOrder(ord);

        // Even if owner re-configures a fresh mandate, the old EIP-712 signature fails because `epoch` incremented!
        vm.prank(owner);
        treasury.configureMandate(agent, 1e6, 5e6, uint64(block.timestamp + 7 days), 80, 3);

        vm.prank(relayer);
        vm.expectRevert(QlearHybridTreasury.InvalidAgentSignature.selector);
        treasury.openSLAOrderWithSig(agent, ord, sigDeadline, agentSig);
    }

    function test_mandate_expiredMandateAndExpiredAgentSigRevert() public {
        QlearHybridTreasury.OrderParams memory ord =
            _defaultOrder(keccak256("expiring-order"), "alpha-data.qday", alphaVendor, 50_000);
        uint256 startTs = vm.getBlockTimestamp();
        uint256 shortSigDeadline = startTs + 5 minutes;
        bytes32 digest = treasury.computeAgentOrderDigest(
            agent, ord, treasury.getMandate(agent).epoch, treasury.agentNonces(agent), shortSigDeadline
        );
        bytes memory sig = TestSigning.signDigest(vm, agentKey, digest);

        uint256 afterSigExpiry = startTs + 10 minutes;
        vm.warp(afterSigExpiry);

        vm.prank(relayer);
        vm.expectRevert(
            abi.encodeWithSelector(
                QlearHybridTreasury.AgentSignatureExpired.selector, shortSigDeadline, afterSigExpiry
            )
        );
        treasury.openSLAOrderWithSig(agent, ord, shortSigDeadline, sig);

        // Warp past 7-day mandate expiry
        uint64 validUntil = treasury.getMandate(agent).validUntil;
        uint256 afterMandateExpiry = uint256(validUntil) + 1;
        vm.warp(afterMandateExpiry);
        ord.slaDeadline = uint64(afterMandateExpiry + 1 hours);

        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(QlearHybridTreasury.MandateHasExpired.selector, agent, validUntil));
        treasury.openSLAOrder(ord);
    }

    function test_mandate_cannotExceedTreasuryGlobalDailyCeiling() public {
        // Lower treasuryDailyCeiling to 2.00 tUSD8 via Quantum Seal
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 ceilDigest = treasury.computeUpdateCeilingDigest(2e6, treasury.pqcNonce(), deadline);
        bytes memory ceilSig = pqcAdapter.signDeterministic(pqcPublicKey, abi.encodePacked(ceilDigest));
        vm.prank(owner);
        treasury.updateTreasuryCeilingWithQuantumSeal(2e6, deadline, "", pqcPublicKey, ceilSig);

        // Owner cannot configure a mandate whose dailyCap exceeds treasuryDailyCeiling
        vm.prank(owner);
        vm.expectRevert(
            abi.encodeWithSelector(QlearHybridTreasury.MandateCapExceedsTreasuryCeiling.selector, 5e6, 2e6)
        );
        treasury.configureMandate(attacker, 1e6, 5e6, uint64(block.timestamp + 1 days), 80, 3);

        // Existing agent spends 2 x 1.00 tUSD8 (hits global 2.00 tUSD8 ceiling), 3rd 1.00 tUSD8 reverts
        vm.startPrank(agent);
        treasury.openSLAOrder(_defaultOrder(keccak256("g1"), "alpha-data.qday", alphaVendor, 1e6));
        treasury.openSLAOrder(_defaultOrder(keccak256("g2"), "alpha-data.qday", alphaVendor, 1e6));

        QlearHybridTreasury.OrderParams memory g3 =
            _defaultOrder(keccak256("g3"), "alpha-data.qday", alphaVendor, 1e6);
        vm.expectRevert(
            abi.encodeWithSelector(QlearHybridTreasury.ExceedsTreasuryDailyCeiling.selector, 1e6, 0)
        );
        treasury.openSLAOrder(g3);
        vm.stopPrank();
    }

    function test_quantumSeal_interiorByteTamperingAndExpiredSealRejected() public {
        vm.prank(brakeKey);
        treasury.triggerBrake();

        uint256 deadline = block.timestamp + 1 hours;
        bytes32 digest = treasury.computeUnfreezeDigest(treasury.pqcNonce(), deadline);
        bytes memory validSig = pqcAdapter.signDeterministic(pqcPublicKey, abi.encodePacked(digest));

        // Flip 1 interior byte at offset 1640 -> CrystalDilithiumAdapter rejects -> MissingMLDSA65QuantumSeal
        bytes memory tamperedSig = bytes.concat(validSig);
        tamperedSig[1640] = bytes1(uint8(tamperedSig[1640]) ^ 0xFF);

        vm.prank(owner);
        vm.expectRevert(QlearHybridTreasury.MissingMLDSA65QuantumSeal.selector);
        treasury.unfreezeWithQuantumSeal(deadline, "", pqcPublicKey, tamperedSig);

        // Warp past Quantum Seal deadline -> valid ML-DSA-65 signature rejected on expired deadline
        vm.warp(deadline + 1);
        vm.prank(owner);
        vm.expectRevert(
            abi.encodeWithSelector(QlearHybridTreasury.QuantumSealExpired.selector, deadline, block.timestamp)
        );
        treasury.unfreezeWithQuantumSeal(deadline, "", pqcPublicKey, validSig);
    }

    function test_quantumSeal_nonOwnerCallerRejectedEvenWithValidPQCKey() public {
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 digest = treasury.computeSweepDigest(attacker, 1e6, treasury.pqcNonce(), deadline);
        bytes memory pqcSig = pqcAdapter.signDeterministic(pqcPublicKey, abi.encodePacked(digest));

        // Hybrid defense-in-depth: even if PQC signature were somehow obtained without ECDSA owner authorization,
        // non-owner caller or invalid ownerSig reverts with UnauthorizedOwner!
        vm.prank(attacker);
        vm.expectRevert(QlearHybridTreasury.UnauthorizedOwner.selector);
        treasury.sweepTreasuryWithQuantumSeal(attacker, 1e6, deadline, "", pqcPublicKey, pqcSig);
    }

    function test_factory_tracksMultipleIsolatedSessionTreasuriesPerOwner() public {
        address sessionOwner = makeAddr("judgeBrowserSession");
        address t1 = factory.createTreasury(sessionOwner, sessionOwner, pqcPublicKeyHash, 50e6);
        address t2 = factory.createTreasury(sessionOwner, brakeKey, pqcPublicKeyHash, 100e6);

        assertTrue(t1 != t2);
        address[] memory list = factory.treasuriesOf(sessionOwner);
        assertEq(list.length, 2);
        assertEq(list[0], t1);
        assertEq(list[1], t2);
        assertGe(factory.totalTreasuries(), 3);
    }

    function test_deposit_duplicateDepositIdAndZeroAmountRevert() public {
        vm.startPrank(owner);
        vm.expectRevert(QlearHybridTreasury.ZeroAmount.selector);
        treasury.deposit(keccak256("zero-dep"), 0);

        tusd8.approve(address(treasury), 1e6);
        vm.expectRevert(
            abi.encodeWithSelector(
                QlearHybridTreasury.DepositAlreadyProcessed.selector, keccak256("genesis-deposit")
            )
        );
        treasury.deposit(keccak256("genesis-deposit"), 1e6);
        vm.stopPrank();
    }

    function test_order_insufficientLiquidityAndDuplicateOrderIdRevert() public {
        // Sweep 99.96 tUSD8 leaving 0.04 tUSD8 (40,000 units)
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 sweepDigest = treasury.computeSweepDigest(owner, 99_960_000, treasury.pqcNonce(), deadline);
        bytes memory pqcSig = pqcAdapter.signDeterministic(pqcPublicKey, abi.encodePacked(sweepDigest));
        vm.prank(owner);
        treasury.sweepTreasuryWithQuantumSeal(owner, 99_960_000, deadline, "", pqcPublicKey, pqcSig);

        QlearHybridTreasury.OrderParams memory ord =
            _defaultOrder(keccak256("low-liq-order"), "alpha-data.qday", alphaVendor, 50_000);
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(QlearHybridTreasury.InsufficientTreasuryBalance.selector, 50_000, 40_000)
        );
        treasury.openSLAOrder(ord);
    }

    function testFuzz_eip3009OrderBoundDepositConservation(bytes32 depositId, uint256 rawAmount) public {
        vm.assume(depositId != keccak256("genesis-deposit"));
        uint256 amount = bound(rawAmount, 1, 500e6);
        uint256 validBefore = block.timestamp + 1 hours;

        (uint8 v, bytes32 r, bytes32 s,) = TestSigning.signReceive3009(
            vm,
            ownerKey,
            tusd8.DOMAIN_SEPARATOR(),
            TestSigning.Auth3009({
                from: owner,
                to: address(treasury),
                value: amount,
                validAfter: 0,
                validBefore: validBefore,
                nonce: treasury.authorizationNonce(depositId)
            })
        );

        uint256 beforeBal = tusd8.balanceOf(address(treasury));
        vm.prank(relayer);
        treasury.depositWithAuthorization(depositId, owner, amount, 0, validBefore, v, r, s);
        assertEq(tusd8.balanceOf(address(treasury)), beforeBal + amount);
    }
}
