// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IOfficialERC8004Identity {
    function balanceOf(address owner) external view returns (uint256);
}

interface IQlearSLANoteValidationHook {
    function hasPendingValidation(bytes32 requestHash) external view returns (bool);
    function onValidationResponse(
        bytes32 requestHash,
        uint8 score,
        string calldata responseURI,
        bytes32 responseHash,
        string calldata tag
    ) external;
}

/// @title QlearERC8004Registry
/// @notice Implements the ERC-8004 Trustless Agents Triad for Qlear on QDay Aevum:
///         1. Identity & Confirmation of Payee (CoP): handle -> verified recipient wallet + optional check
///            against the Official Aevum ERC-8004 Identity Registry (0xF45E7f39Caba1d2055f613970575a7e7069636Be).
///         2. Reputation Registry: weighted objective SLA completion & breach scores plus client feedback.
///         3. Validation Registry: standardized `validationRequest` and `validationResponse(requestHash, score, ...)`
///            that automatically settles or chargeback-refunds bound Qlear SLA Clearing Notes.
contract QlearERC8004Registry {
    address public constant OFFICIAL_AEVUM_ERC8004 = 0xF45E7f39Caba1d2055f613970575a7e7069636Be;

    struct PayeeProfile {
        uint256 agentId;
        address wallet;
        address operator;
        string handle;
        string metadataURI;
        bool verified;
        bool active;
        uint64 registeredAt;
    }

    struct ReputationStats {
        uint8 score; // 0..100
        uint32 completedSLAs;
        uint32 breachedSLAs;
        uint32 feedbackCount;
        uint256 cumulativeScorePoints;
        uint256 settledVolumeUSD8;
    }

    struct ValidationRecord {
        address requester;
        address validatorAddress;
        uint256 agentId;
        string requestURI;
        string responseURI;
        bytes32 responseHash;
        string tag;
        uint8 response;
        uint64 requestedAt;
        uint64 lastUpdate;
        bool exists;
        bool responded;
    }

    address public admin;
    address public slaNoteContract;
    address public immutable officialIdentityRegistry;
    uint256 public totalAgents;

    mapping(uint256 agentId => PayeeProfile) private _profiles;
    mapping(bytes32 handleHash => uint256 agentId) private _handleToAgentId;
    mapping(address wallet => uint256 primaryAgentId) public primaryAgentOf;
    mapping(uint256 agentId => ReputationStats) private _reputation;
    mapping(address registrar => bool authorized) public isRegistrar;

    mapping(bytes32 requestHash => ValidationRecord) private _validations;
    mapping(uint256 agentId => bytes32[]) private _agentValidationHashes;

    event PayeeRegistered(
        uint256 indexed agentId,
        bytes32 indexed handleHash,
        string handle,
        address indexed wallet,
        bool verified
    );
    event PayeeVerificationUpdated(uint256 indexed agentId, bool verified, bool active, uint8 reputationScore);
    event ReputationUpdated(
        uint256 indexed agentId,
        uint8 newScore,
        uint32 completedSLAs,
        uint32 breachedSLAs,
        string reasonTag
    );
    event SLABreachRecorded(
        uint256 indexed agentId,
        bytes32 indexed requestHash,
        uint8 validationScore,
        string tag
    );
    event ValidationRequested(
        bytes32 indexed requestHash,
        uint256 indexed agentId,
        address indexed validatorAddress,
        address requester,
        string requestURI
    );
    event ValidationResponded(
        bytes32 indexed requestHash,
        uint256 indexed agentId,
        address indexed validatorAddress,
        uint8 response,
        bytes32 responseHash,
        string tag
    );

    error Unauthorized();
    error ZeroAddress();
    error EmptyHandle();
    error HandleAlreadyRegistered(string handle);
    error AgentNotFound(uint256 agentId);
    error InvalidScore(uint8 score);
    error ValidationAlreadyRequested(bytes32 requestHash);
    error ValidationNotFound(bytes32 requestHash);
    error ValidationAlreadyResponded(bytes32 requestHash);
    error UnauthorizedValidator(address caller, address expected);

    modifier onlyAdmin() {
        if (msg.sender != admin) revert Unauthorized();
        _;
    }

    modifier onlyRegistrar() {
        if (msg.sender != admin && !isRegistrar[msg.sender]) revert Unauthorized();
        _;
    }

    constructor(address admin_, address officialIdentityRegistry_) {
        if (admin_ == address(0)) revert ZeroAddress();
        admin = admin_;
        isRegistrar[admin_] = true;
        officialIdentityRegistry =
            officialIdentityRegistry_ == address(0) ? OFFICIAL_AEVUM_ERC8004 : officialIdentityRegistry_;
    }

    function setSLANoteContract(address slaNoteContract_) external onlyAdmin {
        if (slaNoteContract_ == address(0)) revert ZeroAddress();
        slaNoteContract = slaNoteContract_;
    }

    function setRegistrar(address registrar, bool allowed) external onlyAdmin {
        if (registrar == address(0)) revert ZeroAddress();
        isRegistrar[registrar] = allowed;
    }

    function transferAdmin(address newAdmin) external onlyAdmin {
        if (newAdmin == address(0)) revert ZeroAddress();
        admin = newAdmin;
        isRegistrar[newAdmin] = true;
    }

    // -------------------------------------------------------------------------
    // 1. Identity & Confirmation of Payee (CoP) Registry
    // -------------------------------------------------------------------------

    /// @notice Register and optionally verify a vendor or agent payee handle.
    function registerVerifiedPayee(
        string calldata handle,
        address wallet,
        address operator,
        string calldata metadataURI,
        uint8 initialScore,
        bool verified
    ) external onlyRegistrar returns (uint256 agentId) {
        if (initialScore > 100) revert InvalidScore(initialScore);
        agentId = _createProfile(handle, wallet, operator == address(0) ? wallet : operator, metadataURI, verified);
        _reputation[agentId].score = initialScore;
        emit PayeeVerificationUpdated(agentId, verified, true, initialScore);
    }

    /// @notice Self-register an unverified payee profile (requires registrar CoP verification or official ERC-8004 badge).
    function registerPayee(
        string calldata handle,
        address wallet,
        string calldata metadataURI
    ) external returns (uint256 agentId) {
        bool hasOfficial = hasOfficialIdentity(wallet);
        agentId = _createProfile(handle, wallet, msg.sender, metadataURI, hasOfficial);
        uint8 baseScore = hasOfficial ? 85 : 50;
        _reputation[agentId].score = baseScore;
        emit PayeeVerificationUpdated(agentId, hasOfficial, true, baseScore);
    }

    function setPayeeVerification(
        uint256 agentId,
        bool verified,
        bool active,
        uint8 updatedScore
    ) external onlyRegistrar {
        if (agentId == 0 || agentId > totalAgents) revert AgentNotFound(agentId);
        if (updatedScore > 100) revert InvalidScore(updatedScore);

        _profiles[agentId].verified = verified;
        _profiles[agentId].active = active;
        _reputation[agentId].score = updatedScore;

        emit PayeeVerificationUpdated(agentId, verified, active, updatedScore);
    }

    /// @notice Confirmation of Payee (CoP): verify that `handle` resolves exactly to `expectedWallet` and is verified.
    function verifyPayee(
        string calldata handle,
        address expectedWallet
    )
        external
        view
        returns (bool verified, uint256 agentId, uint8 reputationScore, bool officialLinked)
    {
        if (bytes(handle).length == 0 || expectedWallet == address(0)) {
            return (false, 0, 0, false);
        }

        agentId = _handleToAgentId[keccak256(bytes(handle))];
        officialLinked = hasOfficialIdentity(expectedWallet);
        if (agentId == 0) {
            return (false, 0, 0, officialLinked);
        }

        PayeeProfile storage p = _profiles[agentId];
        reputationScore = _reputation[agentId].score;
        verified = p.active && (p.verified || officialLinked) && p.wallet == expectedWallet;
    }

    /// @notice Check whether `wallet` holds an identity NFT on QDay's Official Aevum ERC-8004 contract.
    function hasOfficialIdentity(address wallet) public view returns (bool) {
        if (wallet == address(0) || officialIdentityRegistry.code.length == 0) {
            return false;
        }
        (bool ok, bytes memory data) = officialIdentityRegistry.staticcall(
            abi.encodeWithSelector(IOfficialERC8004Identity.balanceOf.selector, wallet)
        );
        if (!ok || data.length < 32) {
            return false;
        }
        return abi.decode(data, (uint256)) > 0;
    }

    function resolveHandle(
        string calldata handle
    ) external view returns (PayeeProfile memory profile, ReputationStats memory stats) {
        uint256 agentId = _handleToAgentId[keccak256(bytes(handle))];
        if (agentId == 0) revert AgentNotFound(0);
        return (_profiles[agentId], _reputation[agentId]);
    }

    function getAgent(
        uint256 agentId
    ) external view returns (PayeeProfile memory profile, ReputationStats memory stats) {
        if (agentId == 0 || agentId > totalAgents) revert AgentNotFound(agentId);
        return (_profiles[agentId], _reputation[agentId]);
    }

    // -------------------------------------------------------------------------
    // 2. Reputation Registry
    // -------------------------------------------------------------------------

    /// @notice Record subjective client feedback (0..100) for a registered agent.
    function submitFeedback(uint256 agentId, uint8 score, string calldata tag) external {
        if (agentId == 0 || agentId > totalAgents) revert AgentNotFound(agentId);
        if (score > 100) revert InvalidScore(score);

        ReputationStats storage r = _reputation[agentId];
        uint256 priorWeight = uint256(r.completedSLAs) + uint256(r.breachedSLAs) + uint256(r.feedbackCount) + 1;
        uint256 blended = (uint256(r.score) * priorWeight + uint256(score)) / (priorWeight + 1);
        r.feedbackCount += 1;
        r.cumulativeScorePoints += score;
        r.score = uint8(blended);

        emit ReputationUpdated(agentId, r.score, r.completedSLAs, r.breachedSLAs, tag);
    }

    /// @notice Called by `QlearSLANote` upon SLA settlement or timeout/breach chargeback.
    function recordSLAOutcome(
        uint256 agentId,
        bytes32 requestHash,
        bool passed,
        uint8 score,
        uint256 amountUSD8,
        string calldata tag
    ) external {
        if (msg.sender != slaNoteContract) revert Unauthorized();
        if (agentId == 0 || agentId > totalAgents) return;

        ReputationStats storage r = _reputation[agentId];
        if (passed) {
            r.completedSLAs += 1;
            r.settledVolumeUSD8 += amountUSD8;
            // Reward passing SLA toward validation score, capped at 100.
            uint256 updated = (uint256(r.score) * 4 + uint256(score)) / 5;
            r.score = uint8(updated > 100 ? 100 : updated);
        } else {
            r.breachedSLAs += 1;
            // Apply deterministic SLA breach penalty (-15 points floor 0, weighted with breach score).
            uint256 blended = (uint256(r.score) * 3 + uint256(score)) / 4;
            r.score = blended > 15 ? uint8(blended - 15) : 0;
            emit SLABreachRecorded(agentId, requestHash, score, tag);
        }

        emit ReputationUpdated(agentId, r.score, r.completedSLAs, r.breachedSLAs, tag);
    }

    // -------------------------------------------------------------------------
    // 3. Validation Registry (EIP-8004 Standard Interface)
    // -------------------------------------------------------------------------

    /// @notice Request objective validation for an agent task or SLA Clearing Note.
    function validationRequest(
        address validatorAddress,
        uint256 agentId,
        string calldata requestURI,
        bytes32 requestHash
    ) external {
        if (agentId == 0 || agentId > totalAgents) revert AgentNotFound(agentId);
        if (_validations[requestHash].exists) revert ValidationAlreadyRequested(requestHash);

        PayeeProfile storage p = _profiles[agentId];
        bool authorizedCaller = msg.sender == slaNoteContract
            || msg.sender == p.wallet
            || msg.sender == p.operator
            || msg.sender == admin;
        if (!authorizedCaller) revert Unauthorized();

        _validations[requestHash] = ValidationRecord({
            requester: msg.sender,
            validatorAddress: validatorAddress,
            agentId: agentId,
            requestURI: requestURI,
            responseURI: "",
            responseHash: bytes32(0),
            tag: "",
            response: 0,
            requestedAt: uint64(block.timestamp),
            lastUpdate: uint64(block.timestamp),
            exists: true,
            responded: false
        });
        _agentValidationHashes[agentId].push(requestHash);

        emit ValidationRequested(requestHash, agentId, validatorAddress, msg.sender, requestURI);
    }

    /// @notice Submit objective validation score (0..100) and evidence hash.
    /// @dev If `requestHash` backs an active Qlear SLA Note, automatically triggers instant settlement
    ///      (when `response >= minValidationScore`) or automatic on-chain chargeback refund (`response < minValidationScore`).
    function validationResponse(
        bytes32 requestHash,
        uint8 response,
        string calldata responseURI,
        bytes32 responseHash,
        string calldata tag
    ) external {
        if (response > 100) revert InvalidScore(response);
        ValidationRecord storage rec = _validations[requestHash];
        if (!rec.exists) revert ValidationNotFound(requestHash);
        if (rec.responded) revert ValidationAlreadyResponded(requestHash);

        if (rec.validatorAddress != address(0) && msg.sender != rec.validatorAddress) {
            revert UnauthorizedValidator(msg.sender, rec.validatorAddress);
        }

        rec.responded = true;
        rec.validatorAddress = msg.sender;
        rec.response = response;
        rec.responseURI = responseURI;
        rec.responseHash = responseHash;
        rec.tag = tag;
        rec.lastUpdate = uint64(block.timestamp);

        emit ValidationResponded(requestHash, rec.agentId, msg.sender, response, responseHash, tag);

        if (
            slaNoteContract != address(0)
                && IQlearSLANoteValidationHook(slaNoteContract).hasPendingValidation(requestHash)
        ) {
            IQlearSLANoteValidationHook(slaNoteContract).onValidationResponse(
                requestHash, response, responseURI, responseHash, tag
            );
        }
    }

    /// @notice EIP-8004 standard validation status query.
    function getValidationStatus(
        bytes32 requestHash
    )
        external
        view
        returns (
            address validatorAddress,
            uint256 agentId,
            uint8 response,
            bytes32 responseHash,
            string memory tag,
            uint256 lastUpdate
        )
    {
        ValidationRecord storage rec = _validations[requestHash];
        return (rec.validatorAddress, rec.agentId, rec.response, rec.responseHash, rec.tag, rec.lastUpdate);
    }

    /// @notice Extended validation record reader for UI and SDK inspection.
    function getValidationRecord(bytes32 requestHash) external view returns (ValidationRecord memory) {
        return _validations[requestHash];
    }

    /// @notice EIP-8004 standard summary aggregator across validator addresses and optional tag filter.
    function getSummary(
        uint256 agentId,
        address[] calldata validatorAddresses,
        string calldata tag
    ) external view returns (uint64 count, uint8 averageResponse) {
        bytes32[] storage hashes = _agentValidationHashes[agentId];
        bytes32 filterTagHash = keccak256(bytes(tag));
        bool filterByTag = bytes(tag).length > 0;
        bool filterByValidators = validatorAddresses.length > 0;

        uint256 totalScore;
        for (uint256 i = 0; i < hashes.length; i++) {
            ValidationRecord storage rec = _validations[hashes[i]];
            if (!rec.responded) continue;
            if (filterByTag && keccak256(bytes(rec.tag)) != filterTagHash) continue;
            if (filterByValidators && !_containsAddress(validatorAddresses, rec.validatorAddress)) continue;

            count += 1;
            totalScore += rec.response;
        }
        averageResponse = count == 0 ? 0 : uint8(totalScore / count);
    }

    function _createProfile(
        string calldata handle,
        address wallet,
        address operator,
        string calldata metadataURI,
        bool verified
    ) private returns (uint256 agentId) {
        if (wallet == address(0)) revert ZeroAddress();
        if (bytes(handle).length == 0) revert EmptyHandle();

        bytes32 handleHash = keccak256(bytes(handle));
        if (_handleToAgentId[handleHash] != 0) revert HandleAlreadyRegistered(handle);

        totalAgents += 1;
        agentId = totalAgents;

        _profiles[agentId] = PayeeProfile({
            agentId: agentId,
            wallet: wallet,
            operator: operator,
            handle: handle,
            metadataURI: metadataURI,
            verified: verified,
            active: true,
            registeredAt: uint64(block.timestamp)
        });
        _handleToAgentId[handleHash] = agentId;
        if (primaryAgentOf[wallet] == 0) {
            primaryAgentOf[wallet] = agentId;
        }

        emit PayeeRegistered(agentId, handleHash, handle, wallet, verified);
    }

    function _containsAddress(address[] calldata list, address target) private pure returns (bool) {
        for (uint256 i = 0; i < list.length; i++) {
            if (list[i] == target) return true;
        }
        return false;
    }
}
