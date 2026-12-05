// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";
import {QlearERC6551Registry} from "../src/QlearERC6551Registry.sol";
import {QlearNoteAccount} from "../src/QlearNoteAccount.sol";
import {QlearERC8004Registry} from "../src/QlearERC8004Registry.sol";
import {QlearSLANote} from "../src/QlearSLANote.sol";
import {EthActMLDSA65Adapter} from "../src/pqc/EthActMLDSA65Adapter.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {IERC6551Account, IERC6551Executable} from "../src/interfaces/IERC6551.sol";
import {TestSigning} from "./Helpers.sol";

contract MockRawSelectorlessVerifier {
    fallback(bytes calldata input) external returns (bytes memory) {
        if (input.length < 5261) revert("short calldata");
        bool ok = input[0] == 0xAA && input[1952] == 0xBB;
        return abi.encode(ok ? uint256(1) : uint256(0));
    }
}

contract MockOfficialIdentityBadge {
    mapping(address owner => uint256 count) public balanceOf;

    function grantBadge(address wallet) external {
        balanceOf[wallet] = 1;
    }
}

contract QlearSLANoteAnd8004Test is Test {
    MockUSD8 internal tusd8;
    MockOfficialIdentityBadge internal official8004;
    QlearERC6551Registry internal tbaRegistry;
    QlearNoteAccount internal noteAccountImpl;
    QlearERC8004Registry internal registry8004;
    QlearSLANote internal slaNote;

    address internal admin = makeAddr("admin");
    address internal buyer = makeAddr("buyer");
    address internal validator = makeAddr("validator");
    address internal vendor = makeAddr("alphaVendor");
    address internal faultyVendor = makeAddr("faultyVendor");
    address internal feeTreasury = makeAddr("feeTreasury");

    uint256 internal factorKey;
    address internal factor;

    bytes32 internal constant SCHEMA_HASH = keccak256("{\"symbol\":\"QDAY\",\"price\":number}");

    function setUp() public {
        (factor, factorKey) = makeAddrAndKey("factorLP");

        tusd8 = new MockUSD8();
        official8004 = new MockOfficialIdentityBadge();
        tbaRegistry = new QlearERC6551Registry();
        noteAccountImpl = new QlearNoteAccount();

        vm.startPrank(admin);
        registry8004 = new QlearERC8004Registry(admin, address(official8004));
        slaNote = new QlearSLANote(
            IERC20(address(tusd8)), tbaRegistry, address(noteAccountImpl), registry8004, admin
        );
        registry8004.setSLANoteContract(address(slaNote));

        registry8004.registerVerifiedPayee(
            "alpha-data.qday", vendor, vendor, "https://qlear.qday.info/vendors/alpha.json", 95, true
        );
        registry8004.registerVerifiedPayee(
            "faulty-inference.qday",
            faultyVendor,
            faultyVendor,
            "https://qlear.qday.info/vendors/faulty.json",
            88,
            true
        );
        vm.stopPrank();

        tusd8.mint(buyer, 500e6);
        tusd8.mint(factor, 500e6);
    }

    // -------------------------------------------------------------------------
    // ERC-8004 Identity, Confirmation of Payee, Reputation & Validation Triad
    // -------------------------------------------------------------------------

    function test_erc8004_verifyPayee_exactConfirmationOfPayee() public view {
        assertEq(tusd8.decimals(), 6);
        (bool verified, uint256 agentId, uint8 repScore, bool officialLinked) =
            registry8004.verifyPayee("alpha-data.qday", vendor);
        assertTrue(verified);
        assertEq(agentId, 1);
        assertEq(repScore, 95);
        assertFalse(officialLinked);
    }

    function test_erc8004_spoofedWalletOrUnknownHandleFailsCoP() public {
        address attacker = makeAddr("spoofedAttacker");
        (bool verifiedSpoof,,,) = registry8004.verifyPayee("alpha-data.qday", attacker);
        assertFalse(verifiedSpoof);

        (bool verifiedMissing,,,) = registry8004.verifyPayee("unknown-vendor.qday", vendor);
        assertFalse(verifiedMissing);

        (bool verifiedEmpty,,,) = registry8004.verifyPayee("", vendor);
        assertFalse(verifiedEmpty);
    }

    function test_erc8004_officialIdentityBadgeBridgeAutoVerifiesPayee() public {
        address bridgedVendor = makeAddr("bridgedOfficialVendor");
        official8004.grantBadge(bridgedVendor);

        vm.prank(bridgedVendor);
        uint256 agentId = registry8004.registerPayee(
            "bridged-official.qday", bridgedVendor, "https://qlear.qday.info/vendors/bridged.json"
        );

        (bool verified, uint256 resolvedId, uint8 score, bool officialLinked) =
            registry8004.verifyPayee("bridged-official.qday", bridgedVendor);
        assertTrue(verified);
        assertEq(resolvedId, agentId);
        assertEq(score, 85);
        assertTrue(officialLinked);
    }

    function test_erc8004_selfRegisteredWithoutBadgeRequiresRegistrarApproval() public {
        address unverifiedVendor = makeAddr("unverifiedVendor");
        vm.prank(unverifiedVendor);
        uint256 agentId =
            registry8004.registerPayee("pending.qday", unverifiedVendor, "https://pending.example/meta.json");

        (bool verifiedBefore,,,) = registry8004.verifyPayee("pending.qday", unverifiedVendor);
        assertFalse(verifiedBefore);

        vm.prank(admin);
        registry8004.setPayeeVerification(agentId, true, true, 90);

        (bool verifiedAfter,, uint8 scoreAfter,) = registry8004.verifyPayee("pending.qday", unverifiedVendor);
        assertTrue(verifiedAfter);
        assertEq(scoreAfter, 90);
    }

    function test_erc8004_reputationClientFeedbackAndSummaryAggregation() public {
        registry8004.submitFeedback(1, 100, "low-latency");
        (, QlearERC8004Registry.ReputationStats memory stats) = registry8004.getAgent(1);
        assertEq(stats.feedbackCount, 1);
        assertGe(stats.score, 95);

        bytes32 req1 = keccak256("standalone-req-1");
        bytes32 req2 = keccak256("standalone-req-2");

        vm.startPrank(vendor);
        registry8004.validationRequest(validator, 1, "ipfs://req1", req1);
        registry8004.validationRequest(validator, 1, "ipfs://req2", req2);
        vm.stopPrank();

        vm.startPrank(validator);
        registry8004.validationResponse(req1, 90, "ipfs://res1", keccak256("r1"), "sla-v1");
        registry8004.validationResponse(req2, 100, "ipfs://res2", keccak256("r2"), "sla-v1");
        vm.stopPrank();

        address[] memory filter = new address[](1);
        filter[0] = validator;
        (uint64 count, uint8 avg) = registry8004.getSummary(1, filter, "sla-v1");
        assertEq(count, 2);
        assertEq(avg, 95);
    }

    function test_erc8004_unauthorizedValidatorRejected() public {
        bytes32 req = keccak256("guarded-req");
        vm.prank(vendor);
        registry8004.validationRequest(validator, 1, "ipfs://req", req);

        address impostor = makeAddr("impostorValidator");
        vm.prank(impostor);
        vm.expectRevert(
            abi.encodeWithSelector(
                QlearERC8004Registry.UnauthorizedValidator.selector, impostor, validator
            )
        );
        registry8004.validationResponse(req, 100, "ipfs://forged", keccak256("forged"), "sla-v1");
    }

    // -------------------------------------------------------------------------
    // ERC-6551 Self-Custodying SLA Clearing Notes & Receivable Factoring
    // -------------------------------------------------------------------------

    function _openSampleNote(
        bytes32 orderId,
        string memory handle,
        address vendorAddr,
        uint256 amount
    ) internal returns (uint256 noteId, address vault, bytes32 requestHash) {
        vm.startPrank(buyer);
        tusd8.approve(address(slaNote), amount);
        (noteId, vault, requestHash) = slaNote.openNote(
            QlearSLANote.OpenNoteParams({
                orderId: orderId,
                buyer: buyer,
                refundRecipient: buyer,
                payeeHandle: handle,
                vendorWallet: vendorAddr,
                amount: amount,
                minValidationScore: 85,
                deadline: uint64(block.timestamp + 1 hours),
                schemaHash: SCHEMA_HASH,
                validator: validator,
                orderURI: "https://qlear.qday.info/api/x402/market-intel"
            })
        );
        vm.stopPrank();
    }

    function test_slaNote_mintsDeterministicERC6551VaultAndLocksPrincipal() public {
        address predictedVault = slaNote.vaultOf(1);
        (uint256 noteId, address vault,) =
            _openSampleNote(keccak256("order-1"), "alpha-data.qday", vendor, 50_000); // 0.05 tUSD8

        assertEq(noteId, 1);
        assertEq(vault, predictedVault);
        assertEq(slaNote.ownerOf(1), vendor);
        assertEq(tusd8.balanceOf(vault), 50_000);
        assertEq(QlearNoteAccount(payable(vault)).owner(), vendor);

        (uint256 chainId, address tokenContract, uint256 boundTokenId) =
            QlearNoteAccount(payable(vault)).token();
        assertEq(chainId, block.chainid);
        assertEq(tokenContract, address(slaNote));
        assertEq(boundTokenId, 1);
        assertEq(slaNote.totalFunded(), 50_000);
        assertEq(slaNote.totalLocked(), 50_000);
    }

    function test_slaNote_escrowLockPreventsVendorFromPullingUnvalidatedFunds() public {
        (, address vault,) = _openSampleNote(keccak256("order-rug-check"), "alpha-data.qday", vendor, 50_000);

        // Vendor owns the ERC-721 SLA Note, so vendor is `QlearNoteAccount.owner()`,
        // but direct `execute` against the locked tUSD8 asset MUST revert while escrow is active.
        bytes memory transferCall = abi.encodeWithSelector(IERC20.transfer.selector, vendor, 50_000);
        vm.prank(vendor);
        vm.expectRevert(QlearNoteAccount.EscrowLockedAssetProtected.selector);
        QlearNoteAccount(payable(vault)).execute(address(tusd8), 0, transferCall, 0);

        // Direct call to `disburseEscrow` by vendor also reverts.
        vm.prank(vendor);
        vm.expectRevert(QlearNoteAccount.OnlySLANoteController.selector);
        QlearNoteAccount(payable(vault)).disburseEscrow(
            address(tusd8), vendor, 50_000, 100, "RUG", bytes32(0)
        );
    }

    function test_slaNote_passingValidationSettlesToVendorAndAppendsVaultHistory() public {
        (uint256 noteId, address vault, bytes32 requestHash) =
            _openSampleNote(keccak256("order-settle"), "alpha-data.qday", vendor, 50_000);

        uint256 vendorBefore = tusd8.balanceOf(vendor);
        bytes32 payloadHash = keccak256("{\"symbol\":\"QDAY\",\"price\":1.24}");

        vm.prank(validator);
        registry8004.validationResponse(
            requestHash, 100, "https://qlear.qday.info/proofs/1", payloadHash, "sla-v1"
        );

        assertEq(tusd8.balanceOf(vault), 0);
        assertEq(tusd8.balanceOf(vendor) - vendorBefore, 50_000);
        assertEq(slaNote.totalLocked(), 0);
        assertEq(slaNote.totalSettled(), 50_000);

        QlearSLANote.SLANote memory n = slaNote.getNote(noteId);
        assertEq(uint8(n.status), uint8(QlearSLANote.NoteStatus.Settled));
        assertEq(n.finalScore, 100);
        assertEq(n.deliveryHash, payloadHash);

        QlearNoteAccount.HistoryEntry[] memory history = slaNote.getNoteHistory(noteId);
        assertEq(history.length, 2);
        assertEq(history[0].action, "FUNDED");
        assertEq(history[1].action, "SETTLED");
        assertEq(history[1].validationScore, 100);
    }

    function test_slaNote_clearingFeeSplitAt25Bps() public {
        vm.prank(admin);
        slaNote.setClearingFee(25, feeTreasury); // 0.25% clearing fee

        (, address vault, bytes32 requestHash) =
            _openSampleNote(keccak256("order-fee"), "alpha-data.qday", vendor, 100e6); // 100.00 tUSD8

        vm.prank(validator);
        registry8004.validationResponse(requestHash, 98, "ipfs://ok", keccak256("ok"), "sla-v1");

        // 0.25% of 100.00 tUSD8 = 0.25 tUSD8 (250,000 units), vendor receives 99.75 tUSD8 (99,750,000 units)
        assertEq(tusd8.balanceOf(feeTreasury), 250_000);
        assertEq(tusd8.balanceOf(vendor), 99_750_000);
        assertEq(tusd8.balanceOf(vault), 0);
    }

    function test_slaNote_lowScoreExecutesAutomaticOnChainChargebackRefundAndPenalizesReputation() public {
        uint256 buyerBefore = tusd8.balanceOf(buyer);
        (uint256 noteId, address vault, bytes32 requestHash) =
            _openSampleNote(keccak256("order-breach"), "faulty-inference.qday", faultyVendor, 80_000); // 0.08 tUSD8

        assertEq(tusd8.balanceOf(buyer), buyerBefore - 80_000);

        vm.prank(validator);
        registry8004.validationResponse(
            requestHash, 12, "https://qlear.qday.info/proofs/corrupted", keccak256("corrupted"), "SchemaMismatch"
        );

        // Full 0.08 tUSD8 automatically refunded from ERC-6551 Note Vault to buyer!
        assertEq(tusd8.balanceOf(vault), 0);
        assertEq(tusd8.balanceOf(buyer), buyerBefore);
        assertEq(tusd8.balanceOf(faultyVendor), 0);
        assertEq(slaNote.totalLocked(), 0);
        assertEq(slaNote.totalRefunded(), 80_000);

        QlearSLANote.SLANote memory n = slaNote.getNote(noteId);
        assertEq(uint8(n.status), uint8(QlearSLANote.NoteStatus.ChargebackRefunded));
        assertEq(n.finalScore, 12);

        (, QlearERC8004Registry.ReputationStats memory rep) = registry8004.getAgent(2);
        assertEq(rep.breachedSLAs, 1);
        assertLt(rep.score, 88);
    }

    function test_slaNote_timeoutDeadlineChargebackAndLateValidationSafety() public {
        uint256 buyerBefore = tusd8.balanceOf(buyer);
        (uint256 noteId, address vault, bytes32 requestHash) =
            _openSampleNote(keccak256("order-timeout"), "faulty-inference.qday", faultyVendor, 80_000);

        // Cannot claim timeout before deadline
        vm.expectRevert();
        slaNote.claimTimeoutChargeback(noteId);

        vm.warp(block.timestamp + 2 hours);
        slaNote.claimTimeoutChargeback(noteId);

        assertEq(tusd8.balanceOf(vault), 0);
        assertEq(tusd8.balanceOf(buyer), buyerBefore);
        assertEq(slaNote.totalRefunded(), 80_000);

        // Late validator submission after timeout records validation status without reverting or double-spending
        vm.prank(validator);
        registry8004.validationResponse(requestHash, 100, "ipfs://too-late", keccak256("late"), "sla-v1");
        assertEq(tusd8.balanceOf(faultyVendor), 0);
        assertEq(slaNote.totalSettled(), 0);
    }

    function test_slaNote_factorNoteOneTxReceivableFactoringSettlesToFactor() public {
        // Vendor opens 100 tUSD8 B2B SLA Note, factors it immediately to Factor LP for 98 tUSD8 (2% discount)
        (uint256 noteId, address vault, bytes32 requestHash) =
            _openSampleNote(keccak256("b2b-invoice-1"), "alpha-data.qday", vendor, 100e6);

        vm.prank(factor);
        tusd8.approve(address(slaNote), 98e6);

        vm.prank(vendor);
        slaNote.factorNote(noteId, factor, 98e6);

        // Vendor immediately holds 98 tUSD8 liquid working capital; Factor now owns the ERC-721 Note & ERC-6551 Vault
        assertEq(tusd8.balanceOf(vendor), 98e6);
        assertEq(slaNote.ownerOf(noteId), factor);
        assertEq(QlearNoteAccount(payable(vault)).owner(), factor);

        uint256 factorBeforeSettlement = tusd8.balanceOf(factor);

        // When SLA validates (96/100 >= 85), the full 100 tUSD8 in the ERC-6551 vault settles to Factor!
        vm.prank(validator);
        registry8004.validationResponse(requestHash, 96, "ipfs://delivered", keccak256("ok"), "sla-v1");

        assertEq(tusd8.balanceOf(factor) - factorBeforeSettlement, 100e6);
        assertEq(tusd8.balanceOf(vault), 0);

        QlearNoteAccount.HistoryEntry[] memory history = slaNote.getNoteHistory(noteId);
        assertEq(history.length, 3);
        assertEq(history[0].action, "FUNDED");
        assertEq(history[1].action, "FACTORED");
        assertEq(history[2].action, "SETTLED");
    }

    function test_slaNote_factorNoteWithGaslessEIP3009Authorization() public {
        (uint256 noteId,, bytes32 requestHash) =
            _openSampleNote(keccak256("b2b-invoice-eip3009"), "alpha-data.qday", vendor, 50e6);

        uint256 price = 49e6;
        uint256 validBefore = block.timestamp + 1 hours;
        bytes32 nonce = slaNote.factorAuthorizationNonce(noteId, vendor, price);
        (uint8 v, bytes32 r, bytes32 s,) = TestSigning.signReceive3009(
            vm,
            factorKey,
            tusd8.DOMAIN_SEPARATOR(),
            TestSigning.Auth3009({
                from: factor,
                to: address(slaNote),
                value: price,
                validAfter: 0,
                validBefore: validBefore,
                nonce: nonce
            })
        );

        vm.prank(vendor);
        slaNote.factorNoteWithAuthorization(noteId, factor, price, 0, validBefore, v, r, s);

        assertEq(slaNote.ownerOf(noteId), factor);
        assertEq(tusd8.balanceOf(vendor), 49e6);

        vm.prank(validator);
        registry8004.validationResponse(requestHash, 95, "ipfs://ok", keccak256("ok"), "sla-v1");
        assertEq(slaNote.totalSettled(), 50e6);
    }

    function test_slaNote_factoredNoteStillProtectsBuyerWithChargebackOnSLABreach() public {
        uint256 buyerBefore = tusd8.balanceOf(buyer);
        (uint256 noteId,, bytes32 requestHash) =
            _openSampleNote(keccak256("b2b-factored-breach"), "faulty-inference.qday", faultyVendor, 40e6);

        vm.prank(factor);
        tusd8.approve(address(slaNote), 38e6);

        vm.prank(faultyVendor);
        slaNote.factorNote(noteId, factor, 38e6);

        // Vendor fails SLA (score 20 < 85): buyer STILL receives 100% automatic chargeback refund!
        vm.prank(validator);
        registry8004.validationResponse(requestHash, 20, "ipfs://failed", keccak256("bad"), "SLABreach");

        assertEq(tusd8.balanceOf(buyer), buyerBefore);
    }

    function test_slaNote_postSettlementVaultOwnerCanExecuteArbitraryCalls() public {
        (, address vault, bytes32 requestHash) =
            _openSampleNote(keccak256("post-settle-exec"), "alpha-data.qday", vendor, 10_000);

        vm.prank(validator);
        registry8004.validationResponse(requestHash, 100, "ipfs://ok", keccak256("ok"), "sla-v1");

        // Send a stray token into the vault after settlement; owner can recover it via ERC-6551 `execute`
        tusd8.mint(vault, 5_000);
        bytes memory transferCall = abi.encodeWithSelector(IERC20.transfer.selector, vendor, 5_000);
        vm.prank(vendor);
        QlearNoteAccount(payable(vault)).execute(address(tusd8), 0, transferCall, 0);
        assertEq(tusd8.balanceOf(vault), 0);
    }

    function test_slaNote_revertsOnDuplicateOrderOrInvalidBounds() public {
        bytes32 orderId = keccak256("dup-order");
        _openSampleNote(orderId, "alpha-data.qday", vendor, 10_000);

        vm.startPrank(buyer);
        tusd8.approve(address(slaNote), 10_000);
        vm.expectRevert(abi.encodeWithSelector(QlearSLANote.DuplicateOrder.selector, orderId));
        slaNote.openNote(
            QlearSLANote.OpenNoteParams({
                orderId: orderId,
                buyer: buyer,
                refundRecipient: buyer,
                payeeHandle: "alpha-data.qday",
                vendorWallet: vendor,
                amount: 10_000,
                minValidationScore: 85,
                deadline: uint64(block.timestamp + 1 hours),
                schemaHash: SCHEMA_HASH,
                validator: validator,
                orderURI: "https://qlear.qday.info/orders/dup"
            })
        );
        vm.stopPrank();
    }

    function test_ethActAdapter_validatesExactFIPS204LengthsAndSelectorlessStaticcall() public {
        MockRawSelectorlessVerifier rawMock = new MockRawSelectorlessVerifier();
        EthActMLDSA65Adapter adapter = new EthActMLDSA65Adapter(address(rawMock));

        bytes memory validPk = new bytes(1952);
        bytes memory validSig = new bytes(3309);
        validPk[0] = 0xAA;
        validSig[0] = 0xBB;

        assertTrue(adapter.verify(validPk, hex"deadbeef", validSig));

        // Flip signature marker byte -> raw verifier returns 0 -> false
        validSig[0] = 0xCC;
        assertFalse(adapter.verify(validPk, hex"deadbeef", validSig));

        // Invalid key or signature byte lengths return false immediately without reverting
        assertFalse(adapter.verify(new bytes(1951), hex"deadbeef", validSig));
        assertFalse(adapter.verify(validPk, hex"deadbeef", new bytes(3308)));

        // Verifier pointing to EOA (empty code) returns false safely
        EthActMLDSA65Adapter emptyCodeAdapter = new EthActMLDSA65Adapter(makeAddr("noCodeVerifier"));
        validSig[0] = 0xBB;
        assertFalse(emptyCodeAdapter.verify(validPk, hex"deadbeef", validSig));
    }

    function test_erc6551_idempotentCreateAccountAndERC165ERC1271Interfaces() public {
        (uint256 vendorPk) = 0xBEEF77;
        address signedVendor = vm.addr(vendorPk);
        vm.prank(admin);
        registry8004.registerVerifiedPayee(
            "signed-vendor.qday", signedVendor, signedVendor, "https://qlear.qday.info/sv.json", 92, true
        );

        (, address vault,) =
            _openSampleNote(keccak256("erc6551-interfaces"), "signed-vendor.qday", signedVendor, 25_000);

        // Idempotent createAccount returns existing vault address without reverting
        address secondCall =
            tbaRegistry.createAccount(address(noteAccountImpl), bytes32(0), block.chainid, address(slaNote), 1);
        assertEq(secondCall, vault);

        QlearNoteAccount acct = QlearNoteAccount(payable(vault));
        assertTrue(acct.supportsInterface(type(IERC165).interfaceId));
        assertTrue(acct.supportsInterface(type(IERC6551Account).interfaceId));
        assertTrue(acct.supportsInterface(type(IERC6551Executable).interfaceId));
        assertTrue(acct.supportsInterface(type(IERC1271).interfaceId));
        assertEq(acct.isValidSigner(signedVendor, ""), IERC6551Account.isValidSigner.selector);
        assertEq(acct.isValidSigner(buyer, ""), bytes4(0));
        assertEq(acct.historyLength(), 1);
        assertGe(acct.state(), 1);

        bytes32 digest = keccak256("note-vault-erc1271-check");
        bytes memory sig = TestSigning.signDigest(vm, vendorPk, digest);
        assertEq(acct.isValidSignature(digest, sig), IERC1271.isValidSignature.selector);
    }

    function test_slaNote_adminFeeBoundsAndAdminTransfer() public {
        vm.prank(buyer);
        vm.expectRevert(QlearSLANote.Unauthorized.selector);
        slaNote.setClearingFee(25, feeTreasury);

        vm.startPrank(admin);
        vm.expectRevert(abi.encodeWithSelector(QlearSLANote.FeeTooHigh.selector, 51));
        slaNote.setClearingFee(51, feeTreasury);

        address nextAdmin = makeAddr("nextProtocolAdmin");
        slaNote.transferAdmin(nextAdmin);
        vm.stopPrank();

        assertEq(slaNote.admin(), nextAdmin);
    }
}
