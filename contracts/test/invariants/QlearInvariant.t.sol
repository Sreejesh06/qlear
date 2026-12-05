// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockUSD8} from "../../src/mocks/MockUSD8.sol";
import {CrystalDilithiumAdapter} from "../../src/mocks/CrystalDilithiumAdapter.sol";
import {IPQCVerifier} from "../../src/interfaces/IPQCVerifier.sol";
import {QlearERC6551Registry} from "../../src/QlearERC6551Registry.sol";
import {QlearNoteAccount} from "../../src/QlearNoteAccount.sol";
import {QlearERC8004Registry} from "../../src/QlearERC8004Registry.sol";
import {QlearSLANote} from "../../src/QlearSLANote.sol";
import {QlearHybridTreasury} from "../../src/QlearHybridTreasury.sol";

/// @notice Bounded stateful handler driving arbitrary sequences of deposits, orders, receivable factoring,
///         passing/failing ERC-8004 validations, timeout chargebacks, policy breaches, emergency brakes,
///         and ML-DSA-65 quantum-sealed treasury sweeps and unfreezes.
contract QlearProtocolHandler is Test {
    MockUSD8 public immutable tusd8;
    CrystalDilithiumAdapter public immutable pqc;
    QlearERC8004Registry public immutable registry8004;
    QlearSLANote public immutable slaNote;
    QlearHybridTreasury public immutable treasury;

    address public immutable owner;
    address public immutable brakeKey;
    address public immutable agent;
    address public immutable validator;
    address public immutable vendor;
    address public immutable factor;
    bytes public pqcPublicKey;

    struct HandlerActors {
        address owner;
        address brakeKey;
        address agent;
        address validator;
        address vendor;
        address factor;
    }

    uint256 public actionSeq;

    constructor(
        MockUSD8 tusd8_,
        CrystalDilithiumAdapter pqc_,
        QlearERC8004Registry registry8004_,
        QlearSLANote slaNote_,
        QlearHybridTreasury treasury_,
        HandlerActors memory actors_,
        bytes memory pqcPublicKey_
    ) {
        tusd8 = tusd8_;
        pqc = pqc_;
        registry8004 = registry8004_;
        slaNote = slaNote_;
        treasury = treasury_;
        owner = actors_.owner;
        brakeKey = actors_.brakeKey;
        agent = actors_.agent;
        validator = actors_.validator;
        vendor = actors_.vendor;
        factor = actors_.factor;
        pqcPublicKey = pqcPublicKey_;
    }

    function handlerDeposit(uint256 rawAmount) external {
        uint256 amount = bound(rawAmount, 10_000, 100e6);
        actionSeq += 1;
        tusd8.mint(owner, amount);
        vm.startPrank(owner);
        tusd8.approve(address(treasury), amount);
        treasury.deposit(keccak256(abi.encode("inv-dep", actionSeq)), amount);
        vm.stopPrank();
    }

    function handlerOpenValidOrder(uint256 rawAmount) external {
        if (treasury.frozen()) return;
        QlearHybridTreasury.AgentMandate memory m = treasury.getMandate(agent);
        if (!m.active || m.lockedOut || block.timestamp > m.validUntil) return;

        uint256 amount = bound(rawAmount, 1_000, m.maxPerTx);
        if (tusd8.balanceOf(address(treasury)) < amount) return;

        actionSeq += 1;
        QlearHybridTreasury.OrderParams memory p = QlearHybridTreasury.OrderParams({
            orderId: keccak256(abi.encode("inv-order", actionSeq)),
            payeeHandle: "alpha-data.qday",
            vendorWallet: vendor,
            amount: amount,
            minValidationScore: 85,
            slaDeadline: uint64(block.timestamp + 1 hours),
            schemaHash: keccak256("schema-v1"),
            validator: validator,
            orderURI: "https://qlear.qday.info/inv"
        });

        (bool allowed,,,) = treasury.checkOrder(agent, p);
        if (!allowed) return;

        vm.prank(agent);
        treasury.openSLAOrder(p);
    }

    function handlerTriggerPolicyStrike(bool spoofPayee, uint256 rawOverAmount) external {
        if (treasury.frozen()) return;
        QlearHybridTreasury.AgentMandate memory m = treasury.getMandate(agent);
        if (!m.active || m.lockedOut || block.timestamp > m.validUntil) return;

        actionSeq += 1;
        uint256 amt = spoofPayee ? 10_000 : bound(rawOverAmount, m.maxPerTx + 1, m.maxPerTx * 10);
        address targetVendor = spoofPayee ? address(0xBEEF) : vendor;

        QlearHybridTreasury.OrderParams memory bad = QlearHybridTreasury.OrderParams({
            orderId: keccak256(abi.encode("inv-strike", actionSeq)),
            payeeHandle: "alpha-data.qday",
            vendorWallet: targetVendor,
            amount: amt,
            minValidationScore: 85,
            slaDeadline: uint64(block.timestamp + 1 hours),
            schemaHash: keccak256("schema-v1"),
            validator: validator,
            orderURI: "https://qlear.qday.info/inv-bad"
        });

        vm.prank(agent);
        treasury.openSLAOrder(bad);
    }

    function handlerFactorNote(uint256 rawNoteIdx, uint256 rawPriceBps) external {
        uint256 count = slaNote.totalNotes();
        if (count == 0) return;

        uint256 noteId = bound(rawNoteIdx, 1, count);
        QlearSLANote.SLANote memory n = slaNote.getNote(noteId);
        if (n.status != QlearSLANote.NoteStatus.Funded) return;

        address seller = slaNote.ownerOf(noteId);
        if (seller == factor) return;

        uint256 bps = bound(rawPriceBps, 8000, 10_000);
        uint256 price = (n.amount * bps) / 10_000;
        if (price == 0) price = 1;

        tusd8.mint(factor, price);
        vm.prank(factor);
        tusd8.approve(address(slaNote), price);

        vm.prank(seller);
        slaNote.factorNote(noteId, factor, price);
    }

    function handlerResolveValidation(uint256 rawNoteIdx, uint8 rawScore) external {
        uint256 count = slaNote.totalNotes();
        if (count == 0) return;

        uint256 noteId = bound(rawNoteIdx, 1, count);
        QlearSLANote.SLANote memory n = slaNote.getNote(noteId);
        if (n.status != QlearSLANote.NoteStatus.Funded) return;

        uint8 score = uint8(bound(rawScore, 0, 100));
        vm.prank(validator);
        registry8004.validationResponse(n.requestHash, score, "ipfs://inv", keccak256("inv"), "sla-v1");
    }

    function handlerTimeoutNote(uint256 rawNoteIdx) external {
        uint256 count = slaNote.totalNotes();
        if (count == 0) return;

        uint256 noteId = bound(rawNoteIdx, 1, count);
        QlearSLANote.SLANote memory n = slaNote.getNote(noteId);
        if (n.status != QlearSLANote.NoteStatus.Funded) return;

        vm.warp(uint256(n.deadline) + 1);
        slaNote.claimTimeoutChargeback(noteId);
    }

    function handlerBrakeAndQuantumUnfreeze(bool doUnfreeze) external {
        if (!treasury.frozen()) {
            vm.prank(brakeKey);
            treasury.triggerBrake();
        }
        if (doUnfreeze && treasury.frozen()) {
            uint256 deadline = block.timestamp + 1 hours;
            bytes32 digest = treasury.computeUnfreezeDigest(treasury.pqcNonce(), deadline);
            bytes memory sig = pqc.signDeterministic(pqcPublicKey, abi.encodePacked(digest));
            vm.prank(owner);
            treasury.unfreezeWithQuantumSeal(deadline, "", pqcPublicKey, sig);
        }
    }

    function handlerQuantumResetStrikes() external {
        QlearHybridTreasury.AgentMandate memory m = treasury.getMandate(agent);
        if (!m.lockedOut) return;

        uint256 deadline = block.timestamp + 1 hours;
        bytes32 digest = treasury.computeResetStrikesDigest(agent, treasury.pqcNonce(), deadline);
        bytes memory sig = pqc.signDeterministic(pqcPublicKey, abi.encodePacked(digest));
        vm.prank(owner);
        treasury.resetAgentStrikesWithQuantumSeal(agent, deadline, "", pqcPublicKey, sig);
    }

    function handlerQuantumSweep(uint256 rawAmount) external {
        uint256 bal = tusd8.balanceOf(address(treasury));
        if (bal == 0) return;

        uint256 amount = bound(rawAmount, 1, bal);
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 digest = treasury.computeSweepDigest(owner, amount, treasury.pqcNonce(), deadline);
        bytes memory sig = pqc.signDeterministic(pqcPublicKey, abi.encodePacked(digest));
        vm.prank(owner);
        treasury.sweepTreasuryWithQuantumSeal(owner, amount, deadline, "", pqcPublicKey, sig);
    }
}

contract QlearInvariantTest is Test {
    MockUSD8 internal tusd8;
    CrystalDilithiumAdapter internal pqc;
    QlearERC6551Registry internal tbaRegistry;
    QlearNoteAccount internal noteAccountImpl;
    QlearERC8004Registry internal registry8004;
    QlearSLANote internal slaNote;
    QlearHybridTreasury internal treasury;
    QlearProtocolHandler internal handler;

    address internal owner = makeAddr("invOwner");
    address internal brakeKey = makeAddr("invBrake");
    address internal agent = makeAddr("invAgent");
    address internal validator = makeAddr("invValidator");
    address internal vendor = makeAddr("invVendor");
    address internal factor = makeAddr("invFactor");

    function setUp() public {
        tusd8 = new MockUSD8();
        pqc = new CrystalDilithiumAdapter();
        tbaRegistry = new QlearERC6551Registry();
        noteAccountImpl = new QlearNoteAccount();

        bytes memory pqcPk = pqc.deriveTestPublicKey(keccak256("inv-mldsa65-seed"));

        vm.startPrank(owner);
        registry8004 = new QlearERC8004Registry(owner, address(0));
        slaNote = new QlearSLANote(
            IERC20(address(tusd8)), tbaRegistry, address(noteAccountImpl), registry8004, owner
        );
        registry8004.setSLANoteContract(address(slaNote));
        registry8004.registerVerifiedPayee(
            "alpha-data.qday", vendor, vendor, "https://qlear.qday.info/inv.json", 95, true
        );

        treasury = new QlearHybridTreasury(
            IERC20(address(tusd8)),
            slaNote,
            registry8004,
            IPQCVerifier(address(pqc)),
            owner,
            brakeKey,
            keccak256(pqcPk),
            10_000e6
        );

        tusd8.mint(owner, 500e6);
        tusd8.approve(address(treasury), 500e6);
        treasury.deposit(keccak256("inv-init"), 500e6);
        treasury.configureMandate(agent, 5e6, 50e6, uint64(block.timestamp + 365 days), 40, 3);
        vm.stopPrank();

        handler = new QlearProtocolHandler(
            tusd8,
            pqc,
            registry8004,
            slaNote,
            treasury,
            QlearProtocolHandler.HandlerActors({
                owner: owner,
                brakeKey: brakeKey,
                agent: agent,
                validator: validator,
                vendor: vendor,
                factor: factor
            }),
            pqcPk
        );
        targetContract(address(handler));
    }

    /// @notice Conservation Law 1: Every funded tUSD8 unit is strictly Settled, Refunded, or currently Locked.
    function invariant_slaNoteEscrowConservation() public view {
        assertEq(
            slaNote.totalFunded(),
            slaNote.totalSettled() + slaNote.totalRefunded() + slaNote.totalLocked()
        );
    }

    /// @notice Conservation Law 2: Sum of live ERC-6551 Note Vault tUSD8 balances equals `slaNote.totalLocked()`.
    function invariant_erc6551VaultBalancesEqualTotalLocked() public view {
        uint256 count = slaNote.totalNotes();
        uint256 actualLockedInVaults;
        for (uint256 i = 1; i <= count; i++) {
            QlearSLANote.SLANote memory n = slaNote.getNote(i);
            uint256 vaultBal = tusd8.balanceOf(n.vault);
            if (n.status == QlearSLANote.NoteStatus.Funded) {
                assertEq(vaultBal, n.amount);
                actualLockedInVaults += vaultBal;
            } else {
                assertEq(vaultBal, 0);
            }
        }
        assertEq(actualLockedInVaults, slaNote.totalLocked());
    }

    /// @notice Conservation Law 3: Treasury balance + outflows == total deposits + returned SLA chargebacks.
    function invariant_treasuryBalanceAccountingConservation() public view {
        assertEq(
            treasury.totalDeposited() + treasury.totalChargebacksReceived(),
            tusd8.balanceOf(address(treasury)) + treasury.totalOrderFunded() + treasury.totalSwept()
        );
    }

    /// @notice Safety Law 4: Strikes never exceed `maxStrikes`, and reaching `maxStrikes` always sets `lockedOut`.
    function invariant_strikeTripwireMonotonicSafety() public view {
        QlearHybridTreasury.AgentMandate memory m = treasury.getMandate(agent);
        assertLe(m.strikes, m.maxStrikes);
        if (m.strikes >= m.maxStrikes && m.maxStrikes > 0) {
            assertTrue(m.lockedOut);
        }
    }
}
