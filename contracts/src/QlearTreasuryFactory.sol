// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPQCVerifier} from "./interfaces/IPQCVerifier.sol";
import {QlearSLANote} from "./QlearSLANote.sol";
import {QlearERC8004Registry} from "./QlearERC8004Registry.sol";
import {QlearHybridTreasury} from "./QlearHybridTreasury.sol";

/// @title QlearTreasuryFactory
/// @notice Deploys isolated `QlearHybridTreasury` instances bound to any user or browser session's
///         ECDSA owner key, emergency brake key, and NIST FIPS 204 ML-DSA-65 public key hash.
contract QlearTreasuryFactory {
    IERC20 public immutable token;
    QlearSLANote public immutable slaNote;
    QlearERC8004Registry public immutable registry8004;
    IPQCVerifier public immutable defaultPqcVerifier;

    address[] private _allTreasuries;
    mapping(address owner => address[]) private _treasuriesByOwner;

    event TreasuryCreated(
        address indexed treasury,
        address indexed owner,
        address indexed brakeKey,
        bytes32 pqcPublicKeyHash,
        address pqcVerifier,
        uint256 treasuryDailyCeiling
    );

    error ZeroAddress();

    constructor(
        IERC20 token_,
        QlearSLANote slaNote_,
        QlearERC8004Registry registry8004_,
        IPQCVerifier defaultPqcVerifier_
    ) {
        if (
            address(token_) == address(0)
                || address(slaNote_) == address(0)
                || address(registry8004_) == address(0)
                || address(defaultPqcVerifier_) == address(0)
        ) {
            revert ZeroAddress();
        }
        token = token_;
        slaNote = slaNote_;
        registry8004 = registry8004_;
        defaultPqcVerifier = defaultPqcVerifier_;
    }

    function createTreasury(
        address owner_,
        address brakeKey_,
        bytes32 pqcPublicKeyHash_,
        uint256 treasuryDailyCeiling_
    ) external returns (address treasuryAddr) {
        return createTreasuryWithVerifier(
            owner_, brakeKey_, pqcPublicKeyHash_, treasuryDailyCeiling_, defaultPqcVerifier
        );
    }

    function createTreasuryWithVerifier(
        address owner_,
        address brakeKey_,
        bytes32 pqcPublicKeyHash_,
        uint256 treasuryDailyCeiling_,
        IPQCVerifier verifier_
    ) public returns (address treasuryAddr) {
        IPQCVerifier activeVerifier = address(verifier_) == address(0) ? defaultPqcVerifier : verifier_;
        QlearHybridTreasury treasury = new QlearHybridTreasury(
            token,
            slaNote,
            registry8004,
            activeVerifier,
            owner_,
            brakeKey_,
            pqcPublicKeyHash_,
            treasuryDailyCeiling_
        );
        treasuryAddr = address(treasury);
        _allTreasuries.push(treasuryAddr);
        _treasuriesByOwner[owner_].push(treasuryAddr);

        emit TreasuryCreated(
            treasuryAddr,
            owner_,
            brakeKey_ == address(0) ? owner_ : brakeKey_,
            pqcPublicKeyHash_,
            address(activeVerifier),
            treasuryDailyCeiling_
        );
    }

    function totalTreasuries() external view returns (uint256) {
        return _allTreasuries.length;
    }

    function treasuriesOf(address owner_) external view returns (address[] memory) {
        return _treasuriesByOwner[owner_];
    }

    function treasuryAt(uint256 index) external view returns (address) {
        return _allTreasuries[index];
    }
}
