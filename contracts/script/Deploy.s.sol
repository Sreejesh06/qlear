// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPQCVerifier} from "../src/interfaces/IPQCVerifier.sol";
import {EthActMLDSA65Adapter} from "../src/pqc/EthActMLDSA65Adapter.sol";
import {CrystalDilithiumAdapter} from "../src/mocks/CrystalDilithiumAdapter.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";
import {QlearERC6551Registry} from "../src/QlearERC6551Registry.sol";
import {QlearNoteAccount} from "../src/QlearNoteAccount.sol";
import {QlearERC8004Registry} from "../src/QlearERC8004Registry.sol";
import {QlearSLANote} from "../src/QlearSLANote.sol";
import {QlearHybridTreasury} from "../src/QlearHybridTreasury.sol";
import {QlearTreasuryFactory} from "../src/QlearTreasuryFactory.sol";

/// @title Deploy
/// @notice Deploys the complete Qlear protocol suite on QDay Aevum Testnet (44005),
///         Local Aevum Shanghai Fork (440050), or Local Anvil Shanghai (31337).
contract Deploy is Script {
    address public constant AEVUM_TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;
    address public constant AEVUM_ETH_ACT_VERIFIER = 0x3066c6fff86d50FcEC743A6CD9f363e710919919;
    address public constant AEVUM_OFFICIAL_ERC8004 = 0xF45E7f39Caba1d2055f613970575a7e7069636Be;

    uint256 public constant ANVIL_CHAIN = 31337;
    uint256 public constant FORK_CHAIN = 440050;
    uint256 public constant DEFAULT_CEILING = 5_000e6; // 5,000 tUSD8 (6 decimals)

    string internal constant ANVIL_MNEMONIC = "test test test test test test test test test test test junk";

    struct DeploymentSuite {
        address token;
        address pqcVerifier;
        address tbaRegistry;
        address noteAccountImpl;
        address registry8004;
        address slaNote;
        address treasury;
        address treasuryFactory;
    }

    function run() external returns (DeploymentSuite memory suite) {
        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();

        bool isLocalChain = block.chainid == ANVIL_CHAIN || block.chainid == FORK_CHAIN;
        address treasuryOwner = vm.envOr("TREASURY_OWNER", deployer);
        address brakeKey = vm.envOr("BRAKE_KEY", treasuryOwner);
        require(
            isLocalChain || (!isAnvilAccount(treasuryOwner) && !isAnvilAccount(deployer)),
            "Public anvil account refused on live testnet"
        );

        // 1. Resolve settlement asset (Official tUSD8 on Aevum 44005 / Fork 440050; MockUSD8 only on 31337)
        if (AEVUM_TUSD8.code.length > 0) {
            suite.token = AEVUM_TUSD8;
        } else {
            require(block.chainid == ANVIL_CHAIN, "Official tUSD8 missing on non-anvil chain");
            MockUSD8 mock = new MockUSD8();
            mock.mint(treasuryOwner, 1_000e6);
            suite.token = address(mock);
        }

        // 2. Resolve crypto-agile PQC verifier (live eth-act/ml-dsa-fv on Aevum/Fork; deterministic stand-in on 31337)
        if (AEVUM_ETH_ACT_VERIFIER.code.length > 0) {
            EthActMLDSA65Adapter adapter = new EthActMLDSA65Adapter(AEVUM_ETH_ACT_VERIFIER);
            suite.pqcVerifier = address(adapter);
        } else {
            require(block.chainid == ANVIL_CHAIN, "Live ML-DSA-65 verifier missing on non-anvil chain");
            CrystalDilithiumAdapter det = new CrystalDilithiumAdapter();
            suite.pqcVerifier = address(det);
        }

        // 3. Deploy ERC-6551 Registry + Note Vault implementation
        {
            QlearERC6551Registry tbaRegistry = new QlearERC6551Registry();
            QlearNoteAccount noteAccountImpl = new QlearNoteAccount();
            suite.tbaRegistry = address(tbaRegistry);
            suite.noteAccountImpl = address(noteAccountImpl);

            // 4. Deploy ERC-8004 Trustless Agents Triad Registry & wire SLA Clearing Note
            QlearERC8004Registry registry8004 = new QlearERC8004Registry(deployer, AEVUM_OFFICIAL_ERC8004);
            QlearSLANote slaNote = new QlearSLANote(
                IERC20(suite.token), tbaRegistry, address(noteAccountImpl), registry8004, deployer
            );
            registry8004.setSLANoteContract(address(slaNote));
            suite.registry8004 = address(registry8004);
            suite.slaNote = address(slaNote);

            // 5. Register initial verified x402 vendor handles for immediate Verification & Judge Theatre
            address alphaVendor = vm.envOr(
                "ALPHA_VENDOR_WALLET", address(uint160(uint256(keccak256("qlear.vendor.alpha-data.qday"))))
            );
            address faultyVendor = vm.envOr(
                "FAULTY_VENDOR_WALLET",
                address(uint160(uint256(keccak256("qlear.vendor.faulty-inference.qday"))))
            );
            registry8004.registerVerifiedPayee(
                "alpha-data.qday",
                alphaVendor,
                alphaVendor,
                "https://qlear.qday.info/vendors/alpha-data.json",
                96,
                true
            );
            registry8004.registerVerifiedPayee(
                "faulty-inference.qday",
                faultyVendor,
                faultyVendor,
                "https://qlear.qday.info/vendors/faulty-inference.json",
                88,
                true
            );

            if (treasuryOwner != deployer) {
                registry8004.setRegistrar(treasuryOwner, true);
            }
        }

        // 6. Deploy canonical QlearHybridTreasury & QlearTreasuryFactory
        {
            bytes32 defaultPqcHash =
                vm.envOr("PQC_PUBLIC_KEY_HASH", keccak256("qlear.genesis.mldsa65.pubkey.placeholder"));
            uint256 ceiling = vm.envOr("TREASURY_DAILY_CEILING", DEFAULT_CEILING);

            QlearHybridTreasury treasury = new QlearHybridTreasury(
                IERC20(suite.token),
                QlearSLANote(suite.slaNote),
                QlearERC8004Registry(suite.registry8004),
                IPQCVerifier(suite.pqcVerifier),
                treasuryOwner,
                brakeKey,
                defaultPqcHash,
                ceiling
            );
            QlearTreasuryFactory factory = new QlearTreasuryFactory(
                IERC20(suite.token),
                QlearSLANote(suite.slaNote),
                QlearERC8004Registry(suite.registry8004),
                IPQCVerifier(suite.pqcVerifier)
            );
            suite.treasury = address(treasury);
            suite.treasuryFactory = address(factory);
        }

        vm.stopBroadcast();

        console.log("chainId              ", block.chainid);
        console.log("tUSD8                ", suite.token);
        console.log("PQCVerifier          ", suite.pqcVerifier);
        console.log("QlearERC6551Registry ", suite.tbaRegistry);
        console.log("QlearNoteAccountImpl ", suite.noteAccountImpl);
        console.log("QlearERC8004Registry ", suite.registry8004);
        console.log("QlearSLANote         ", suite.slaNote);
        console.log("QlearHybridTreasury  ", suite.treasury);
        console.log("QlearTreasuryFactory ", suite.treasuryFactory);
    }

    function isAnvilAccount(address candidate) internal pure returns (bool) {
        for (uint32 i = 0; i < 10; i++) {
            if (vm.addr(vm.deriveKey(ANVIL_MNEMONIC, i)) == candidate) return true;
        }
        return false;
    }
}
