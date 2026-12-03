// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import {VRFConsumerBaseV2Plus} from "@chainlink/contracts/src/v0.8/vrf/dev/VRFConsumerBaseV2Plus.sol";
import {VRFV2PlusClient} from "@chainlink/contracts/src/v0.8/vrf/dev/libraries/VRFV2PlusClient.sol";
import "./XLotteryLogic.sol";

/// @notice Escrowed stablecoin raffle. VRF v2.5 picks winner indices; proofs bind them to the snapshot.
/// Dispute and claim accounting live in XLotteryLogic so this consumer stays within the deployment limit.
contract XLottery is ReentrancyGuard, Pausable, VRFConsumerBaseV2Plus {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_WINNERS = 100;
    uint256 public constant MIN_CHALLENGE_PERIOD = 1 hours;
    uint256 public constant MAX_CHALLENGE_PERIOD = 30 days;
    uint256 public constant MIN_DISPUTE_WINDOW = 72 hours;
    uint256 public constant MAX_DISPUTE_WINDOW = 90 days;
    uint256 public constant MIN_CLAIM_PERIOD = 1 days;
    uint256 public constant MAX_CLAIM_PERIOD = 90 days;
    uint256 public constant MAX_RESOLUTION_DELAY = 30 days;
    uint256 public constant MIN_DISPUTE_BOND = 1;
    uint256 public constant MAX_DISPUTE_BOND = 1_000_000_000 ether;
    uint256 public constant MIN_CALLBACK_GAS = 100_000;
    uint256 public constant MAX_CALLBACK_GAS = 2_500_000;
    uint256 public constant MIN_VRF_TIMEOUT = 1 hours;
    uint256 public constant MAX_VRF_TIMEOUT = 30 days;
    uint256 public constant MAX_ROSTER_URI_BYTES = 256;

    XLotteryLogic.Store internal store;
    uint256 public nextLotteryId;
    uint256 public subscriptionId;
    bytes32 public keyHash;
    uint32 public callbackGasLimit = 200_000;
    uint16 public requestConfirmations = 3;
    bool public nativePayment;
    mapping(uint256 => uint256) public vrfRequestToLottery;
    mapping(uint256 => bool) public vrfRequestKnown;
    mapping(uint256 => uint256) public lotteryRandomWord;
    mapping(uint256 => uint256) public drawnAt;
    mapping(address => bool) public authorizedBackends;
    uint256 public challengePeriod = 24 hours;
    uint256 public disputeWindow = 7 days;
    uint256 public disputeBondAmount = 1;
    uint256 public claimPeriod = 7 days;
    uint256 public resolutionDelay;
    uint256 public vrfFulfillmentTimeout = 7 days;
    mapping(address => bool) public allowedStakeTokens;
    bool public enforceStakeTokenWhitelist = true;
    address public guardian;
    address public treasury;
    address[] private _council;
    mapping(address => bool) public isCouncilMember;
    uint256 public councilThreshold;

    event LotteryCreated(uint256 indexed lotteryId, address indexed organizer, string xPostId, uint256 prizeValue);
    event Staked(uint256 indexed lotteryId, uint256 amount);
    event ParticipantsRootSubmitted(uint256 indexed lotteryId, bytes32 root, uint256 participantCount, string rosterURI, bytes32 rosterHash);
    event SnapshotLocked(uint256 indexed lotteryId);
    event RandomnessRequested(uint256 indexed lotteryId, uint256 requestId);
    event RandomnessFulfilled(uint256 indexed lotteryId, uint256 indexed requestId, uint256 randomWord);
    event RandomnessFulfillmentIgnored(uint256 indexed requestId, uint256 indexed lotteryId);
    event WinnersDrawn(uint256 indexed lotteryId, address[] winners);
    event PrizeClaimed(uint256 indexed lotteryId, address indexed winner, uint256 amount);
    event PrizesMarkedDistributed(uint256 indexed lotteryId);
    event StakeRefunded(uint256 indexed lotteryId, address indexed organizer, uint256 amount);
    event UnclaimedStakeRefunded(uint256 indexed lotteryId, address indexed organizer, uint256 amount);
    event CompensationPaid(uint256 indexed lotteryId, address indexed winner, uint256 amount);
    event DisputeRaised(uint256 indexed lotteryId, address indexed raiser);
    event DisputeOpened(uint256 indexed lotteryId, address indexed raiser, bytes32 evidenceHash, uint256 bond);
    event DisputeBondReturned(uint256 indexed lotteryId, address indexed raiser, uint256 bond);
    event DisputeBondForfeited(uint256 indexed lotteryId, address indexed raiser, address indexed to, uint256 bond);
    event DisputeRejected(uint256 indexed lotteryId, uint8 restoredStatus);
    event StakeSlashed(uint256 indexed lotteryId, address indexed to, uint256 amount);
    event RemainingStakeRefunded(uint256 indexed lotteryId, address indexed organizer, uint256 amount);
    event RootChallenged(uint256 indexed lotteryId, address indexed challenger, bytes32 reason, uint256 bond);
    event RootChallengeResolved(uint256 indexed lotteryId, bool accepted, bytes32 newRoot, uint256 newCount);
    event CouncilUpdated(address[] members, uint256 threshold);
    event GuardianUpdated(address indexed guardian);
    event TreasuryUpdated(address indexed treasury);
    event DisputeParamsUpdated(uint256 window, uint256 bondAmount, uint256 resolutionDelay);
    event ClaimPeriodUpdated(uint256 claimPeriod);
    event StakeTokenAllowed(address indexed token, bool allowed);
    event StakeTokenWhitelistEnforcement(bool enabled);
    event ProposalCreated(uint256 indexed proposalId, uint256 indexed lotteryId, XLotteryLogic.ProposalType action, address target, uint256 amount);
    event ProposalConfirmed(uint256 indexed proposalId, address indexed member, uint256 confirmations);
    event ProposalReady(uint256 indexed proposalId, uint256 eta);
    event ProposalExecuted(uint256 indexed proposalId);
    event LotteryCancelled(uint256 indexed lotteryId, address indexed caller, uint256 refundedStake);

    modifier onlyCouncil() {
        require(isCouncilMember[msg.sender], "Not council");
        _;
    }

    constructor(address _vrfCoordinator, uint256 _subscriptionId, bytes32 _keyHash) VRFConsumerBaseV2Plus(_vrfCoordinator) {
        subscriptionId = _subscriptionId;
        keyHash = _keyHash;
        guardian = msg.sender;
        treasury = msg.sender;
        address[] memory initial = new address[](1);
        initial[0] = msg.sender;
        _setCouncil(initial, 1);
    }

    function pendingVrfRequests() external view returns (uint256) {
        return store.pendingVrfRequests;
    }

    function drawRequestedAt(uint256 lotteryId) external view returns (uint256) {
        return store.drawRequestedAt[lotteryId];
    }

    function lotteryVrfRequestId(uint256 lotteryId) external view returns (uint256) {
        return store.lotteryVrfRequestId[lotteryId];
    }

    function vrfRequestSettled(uint256 requestId) external view returns (bool) {
        return store.vrfRequestSettled[requestId];
    }

    function nextProposalId() external view returns (uint256) {
        return store.nextProposalId;
    }

    function hasClaimed(uint256 lotteryId, address account) external view returns (bool) {
        return store.hasClaimed[lotteryId][account];
    }

    function winnerPosition(uint256 lotteryId, address account) external view returns (uint256) {
        return store.winnerPosition[lotteryId][account];
    }

    function compensated(uint256 lotteryId, address account) external view returns (bool) {
        return store.compensated[lotteryId][account];
    }

    function hasDisputed(uint256 lotteryId, address account) external view returns (bool) {
        return store.hasDisputed[lotteryId][account];
    }

    function proposalConfirmed(uint256 proposalId, address account) external view returns (bool) {
        return store.proposalConfirmed[proposalId][account];
    }

    function disputes(uint256 lotteryId)
        external
        view
        returns (address raiser, bytes32 evidenceHash, uint256 bond, uint256 raisedAt, XLotteryLogic.Status statusBefore, bool open)
    {
        XLotteryLogic.DisputeInfo storage info = store.disputes[lotteryId];
        return (info.raiser, info.evidenceHash, info.bond, info.raisedAt, info.statusBefore, info.open);
    }

    function rootChallenges(uint256 lotteryId)
        external
        view
        returns (address challenger, bytes32 reason, uint256 bond, bool open)
    {
        XLotteryLogic.RootChallenge storage info = store.rootChallenges[lotteryId];
        return (info.challenger, info.reason, info.bond, info.open);
    }

    function proposals(uint256 proposalId)
        external
        view
        returns (
            uint256 lotteryId,
            XLotteryLogic.ProposalType action,
            address target,
            uint256 amount,
            uint256 confirmations,
            uint256 eta,
            bool executed
        )
    {
        XLotteryLogic.Proposal storage info = store.proposals[proposalId];
        return (info.lotteryId, info.action, info.target, info.amount, info.confirmations, info.eta, info.executed);
    }

    function setAuthorizedBackend(address backend, bool authorized) external onlyOwner {
        authorizedBackends[backend] = authorized;
    }

    function setChallengePeriod(uint256 period) external onlyOwner {
        _checkBounds(period, MIN_CHALLENGE_PERIOD, MAX_CHALLENGE_PERIOD, "Bad challenge period");
        challengePeriod = period;
    }

    function setClaimPeriod(uint256 period) external onlyOwner {
        _checkBounds(period, MIN_CLAIM_PERIOD, MAX_CLAIM_PERIOD, "Bad claim period");
        claimPeriod = period;
        emit ClaimPeriodUpdated(period);
    }

    function setSubscriptionId(uint256 _subscriptionId) external onlyOwner {
        require(store.pendingVrfRequests == 0, "VRF requests pending");
        subscriptionId = _subscriptionId;
    }

    function setKeyHash(bytes32 _keyHash) external onlyOwner {
        require(store.pendingVrfRequests == 0, "VRF requests pending");
        keyHash = _keyHash;
    }

    function setNativePayment(bool useNative) external onlyOwner {
        require(store.pendingVrfRequests == 0, "VRF requests pending");
        nativePayment = useNative;
    }

    function setCallbackGasLimit(uint32 _callbackGasLimit) external onlyOwner {
        require(store.pendingVrfRequests == 0, "VRF requests pending");
        require(_callbackGasLimit >= MIN_CALLBACK_GAS && _callbackGasLimit <= MAX_CALLBACK_GAS, "Bad callback gas");
        callbackGasLimit = _callbackGasLimit;
    }

    function setGuardian(address _guardian) external onlyOwner {
        require(_guardian != address(0), "Zero guardian");
        guardian = _guardian;
        emit GuardianUpdated(_guardian);
    }

    function setTreasury(address _treasury) external onlyOwner {
        require(_treasury != address(0), "Zero treasury");
        treasury = _treasury;
        emit TreasuryUpdated(_treasury);
    }

    function setDisputeParams(uint256 window, uint256 bondAmount, uint256 delay) external onlyOwner {
        _checkBounds(window, MIN_DISPUTE_WINDOW, MAX_DISPUTE_WINDOW, "Bad dispute window");
        _checkBounds(bondAmount, MIN_DISPUTE_BOND, MAX_DISPUTE_BOND, "Bad dispute bond");
        require(delay <= MAX_RESOLUTION_DELAY, "Bad resolution delay");
        disputeWindow = window;
        disputeBondAmount = bondAmount;
        resolutionDelay = delay;
        emit DisputeParamsUpdated(window, bondAmount, delay);
    }

    function setCouncil(address[] calldata members, uint256 threshold) external onlyOwner {
        _setCouncil(members, threshold);
    }

    function setStakeTokenAllowed(address token, bool allowed) external onlyOwner {
        require(token != address(0), "Zero token");
        allowedStakeTokens[token] = allowed;
        emit StakeTokenAllowed(token, allowed);
    }

    function setEnforceStakeTokenWhitelist(bool enabled) external onlyOwner {
        enforceStakeTokenWhitelist = enabled;
        emit StakeTokenWhitelistEnforcement(enabled);
    }

    function requireWinnerProofs() external pure returns (bool) {
        return true;
    }

    function setVrfFulfillmentTimeout(uint256 timeout) external onlyOwner {
        _checkBounds(timeout, MIN_VRF_TIMEOUT, MAX_VRF_TIMEOUT, "Bad VRF timeout");
        vrfFulfillmentTimeout = timeout;
    }

    function pause() external {
        require(msg.sender == owner() || msg.sender == guardian, "Not pauser");
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    function getCouncil() external view returns (address[] memory) {
        return _council;
    }

    function getLottery(uint256 lotteryId) external view returns (XLotteryLogic.Lottery memory) {
        return store.lotteries[lotteryId];
    }

    function getWinners(uint256 lotteryId) external view returns (address[] memory) {
        return store.lotteries[lotteryId].winners;
    }

    function createLottery(
        string calldata xPostId,
        uint256 prizeValue,
        address stakeToken,
        uint256 drawTime,
        uint256 winnerCount
    ) external whenNotPaused returns (uint256 lotteryId) {
        return _createLottery(xPostId, prizeValue, stakeToken, drawTime, winnerCount);
    }

    function createAndStake(
        string calldata xPostId,
        uint256 prizeValue,
        address stakeToken,
        uint256 drawTime,
        uint256 winnerCount
    ) external nonReentrant whenNotPaused returns (uint256 lotteryId) {
        lotteryId = _createLottery(xPostId, prizeValue, stakeToken, drawTime, winnerCount);
        _stake(lotteryId);
    }

    function stakeForLottery(uint256 lotteryId) external nonReentrant whenNotPaused {
        _stake(lotteryId);
    }

    function submitParticipantsRoot(
        uint256 lotteryId,
        bytes32 root,
        uint256 participantCount,
        string calldata rosterURI,
        bytes32 rosterHash
    ) external whenNotPaused {
        require(authorizedBackends[msg.sender], "Not authorized backend");
        XLotteryLogic.Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.status == XLotteryLogic.Status.Staked, "Invalid status");
        require(!lottery.rootChallenged, "Root challenged");
        require(block.timestamp >= lottery.drawTime, "Registration still open");
        require(root != bytes32(0), "Empty root");
        require(rosterHash != bytes32(0), "Empty roster hash");
        require(bytes(rosterURI).length > 0 && bytes(rosterURI).length <= MAX_ROSTER_URI_BYTES, "Bad roster URI");
        require(participantCount >= lottery.winnerCount, "Not enough participants");
        if (lottery.participantsRoot != bytes32(0)) {
            require(block.timestamp < lottery.snapshotTime + lottery.challengePeriod, "Challenge period ended");
        }
        lottery.participantsRoot = root;
        lottery.participantCount = participantCount;
        lottery.rosterURI = rosterURI;
        lottery.rosterHash = rosterHash;
        lottery.snapshotTime = block.timestamp;
        emit ParticipantsRootSubmitted(lotteryId, root, participantCount, rosterURI, rosterHash);
    }

    function challengeRoot(uint256 lotteryId, bytes32 reason) external nonReentrant whenNotPaused {
        XLotteryLogic.challengeRoot(store, lotteryId, reason);
    }

    function resolveRootChallenge(
        uint256 lotteryId,
        bool accept,
        bytes32 newRoot,
        uint256 newCount,
        string calldata newURI,
        bytes32 newHash
    ) external onlyCouncil nonReentrant {
        require(councilThreshold == 1, "Use proposeResolution");
        XLotteryLogic.resolveRootChallenge(store, lotteryId, accept, newRoot, newCount, newURI, newHash, treasury, owner());
    }

    function lockSnapshot(uint256 lotteryId) external whenNotPaused {
        XLotteryLogic.Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.status == XLotteryLogic.Status.Staked, "Invalid status");
        require(lottery.participantsRoot != bytes32(0), "No root");
        require(!lottery.rootChallenged, "Root challenged");
        require(block.timestamp >= lottery.snapshotTime + lottery.challengePeriod, "Challenge period not ended");
        lottery.status = XLotteryLogic.Status.SnapshotLocked;
        emit SnapshotLocked(lotteryId);
    }

    function requestDraw(uint256 lotteryId) external whenNotPaused {
        XLotteryLogic.Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.status == XLotteryLogic.Status.SnapshotLocked, "Not locked");
        require(block.timestamp >= lottery.drawTime, "Too early");
        uint256 requestId = s_vrfCoordinator.requestRandomWords(
            VRFV2PlusClient.RandomWordsRequest({
                keyHash: keyHash,
                subId: subscriptionId,
                requestConfirmations: requestConfirmations,
                callbackGasLimit: callbackGasLimit,
                numWords: 1,
                extraArgs: VRFV2PlusClient._argsToBytes(VRFV2PlusClient.ExtraArgsV1({nativePayment: nativePayment}))
            })
        );
        vrfRequestToLottery[requestId] = lotteryId;
        store.lotteryVrfRequestId[lotteryId] = requestId;
        vrfRequestKnown[requestId] = true;
        store.pendingVrfRequests += 1;
        store.drawRequestedAt[lotteryId] = block.timestamp;
        lottery.status = XLotteryLogic.Status.Drawing;
        emit RandomnessRequested(lotteryId, requestId);
    }

    function fulfillRandomWords(uint256 requestId, uint256[] calldata randomWords) internal override {
        if (!vrfRequestKnown[requestId]) {
            emit RandomnessFulfillmentIgnored(requestId, 0);
            return;
        }
        uint256 lotteryId = vrfRequestToLottery[requestId];
        if (store.vrfRequestSettled[requestId]) {
            emit RandomnessFulfillmentIgnored(requestId, lotteryId);
            return;
        }
        store.vrfRequestSettled[requestId] = true;
        if (store.pendingVrfRequests > 0) store.pendingVrfRequests -= 1;
        XLotteryLogic.Lottery storage lottery = store.lotteries[lotteryId];
        if (lottery.status != XLotteryLogic.Status.Drawing || randomWords.length == 0) {
            emit RandomnessFulfillmentIgnored(requestId, lotteryId);
            return;
        }
        lotteryRandomWord[lotteryId] = randomWords[0];
        drawnAt[lotteryId] = block.timestamp;
        lottery.status = XLotteryLogic.Status.Drawn;
        emit RandomnessFulfilled(lotteryId, requestId, randomWords[0]);
    }

    function setWinnersWithProofs(uint256 lotteryId, address[] calldata winners, bytes32[][] calldata proofs)
        external
        whenNotPaused
    {
        XLotteryLogic.commitWinners(store, lotteryId, lotteryRandomWord[lotteryId], winners, proofs);
    }

    function verifyParticipant(uint256 lotteryId, uint256 index, address participant, bytes32[] calldata proof)
        external
        view
        returns (bool)
    {
        return XLotteryLogic.verify(store.lotteries[lotteryId].participantsRoot, index, participant, proof);
    }

    function markPrizesDistributed(uint256 lotteryId) external whenNotPaused {
        XLotteryLogic.Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.organizer == msg.sender, "Not organizer");
        require(
            lottery.status == XLotteryLogic.Status.Drawn || lottery.status == XLotteryLogic.Status.Completed,
            "Not drawn"
        );
        require(lottery.winners.length == lottery.winnerCount, "Winners not set");
        lottery.prizesDistributed = true;
        if (lottery.status == XLotteryLogic.Status.Drawn) lottery.status = XLotteryLogic.Status.Completed;
        emit PrizesMarkedDistributed(lotteryId);
    }

    function claim(uint256 lotteryId) external nonReentrant whenNotPaused {
        XLotteryLogic.claim(store, lotteryId);
    }

    function claimableAmount(uint256 lotteryId, address account) external view returns (uint256) {
        return XLotteryLogic.claimableAmount(store, lotteryId, account);
    }

    function refundUnclaimed(uint256 lotteryId) external nonReentrant whenNotPaused {
        _refundUnclaimed(lotteryId);
    }

    function refundStake(uint256 lotteryId) external nonReentrant whenNotPaused {
        _refundUnclaimed(lotteryId);
    }

    function raiseDispute(uint256 lotteryId) external nonReentrant {
        XLotteryLogic.raiseDispute(store, lotteryId, bytes32(0), 0, new bytes32[](0));
    }

    function raiseDispute(uint256 lotteryId, bytes32 evidenceHash) external nonReentrant {
        XLotteryLogic.raiseDispute(store, lotteryId, evidenceHash, 0, new bytes32[](0));
    }

    function raiseDisputeWithProof(
        uint256 lotteryId,
        bytes32 evidenceHash,
        uint256 participantIndex,
        bytes32[] calldata proof
    ) external nonReentrant {
        XLotteryLogic.raiseDispute(store, lotteryId, evidenceHash, participantIndex, proof);
    }

    function cancelLottery(uint256 lotteryId) external nonReentrant {
        XLotteryLogic.Lottery storage lottery = store.lotteries[lotteryId];
        require(msg.sender == lottery.organizer || msg.sender == owner(), "Not authorized");
        if (paused()) require(msg.sender == owner(), "Paused");
        XLotteryLogic.Status status = lottery.status;
        if (status == XLotteryLogic.Status.Drawing) {
            require(store.drawRequestedAt[lotteryId] != 0, "Draw not requested");
            require(block.timestamp >= store.drawRequestedAt[lotteryId] + vrfFulfillmentTimeout, "VRF timeout not reached");
            _settlePendingDraw(lotteryId);
        } else if (status == XLotteryLogic.Status.Created) {
            // Unstaked lotteries can be dropped by the organizer.
        } else if (
            status == XLotteryLogic.Status.Staked &&
            lottery.participantsRoot == bytes32(0) &&
            block.timestamp < lottery.drawTime
        ) {
            // Registration is still open and no roster has been committed.
        } else {
            revert("Cannot cancel");
        }
        _refundAndCancel(lotteryId);
    }

    function compensateWinner(uint256 lotteryId, address winner, uint256 amount) external onlyCouncil nonReentrant {
        require(councilThreshold == 1, "Use proposeResolution");
        XLotteryLogic.openProposal(
            store,
            lotteryId,
            XLotteryLogic.ProposalType.Compensate,
            winner,
            amount,
            false,
            false,
            bytes32(0),
            0,
            "",
            bytes32(0),
            councilThreshold,
            treasury,
            owner()
        );
    }

    function proposeResolution(uint256 lotteryId, XLotteryLogic.ProposalType action, address target, uint256 amount)
        external
        onlyCouncil
        nonReentrant
        returns (uint256)
    {
        require(store.lotteries[lotteryId].status == XLotteryLogic.Status.Disputed, "Not disputed");
        require(store.disputes[lotteryId].open, "No open dispute");
        require(
            action == XLotteryLogic.ProposalType.Compensate ||
                action == XLotteryLogic.ProposalType.RejectDispute ||
                action == XLotteryLogic.ProposalType.SlashToTreasury ||
                action == XLotteryLogic.ProposalType.RefundRemaining ||
                action == XLotteryLogic.ProposalType.CancelLottery,
            "Bad action"
        );
        return
            XLotteryLogic.openProposal(
                store,
                lotteryId,
                action,
                target,
                amount,
                false,
                false,
                bytes32(0),
                0,
                "",
                bytes32(0),
                councilThreshold,
                treasury,
                owner()
            );
    }

    function proposeCancel(uint256 lotteryId) external onlyCouncil nonReentrant returns (uint256) {
        XLotteryLogic.Status status = store.lotteries[lotteryId].status;
        require(
            status == XLotteryLogic.Status.Staked ||
                status == XLotteryLogic.Status.SnapshotLocked ||
                status == XLotteryLogic.Status.Drawing ||
                status == XLotteryLogic.Status.Drawn ||
                status == XLotteryLogic.Status.Disputed,
            "Cannot cancel"
        );
        if (status == XLotteryLogic.Status.Staked) {
            require(store.lotteries[lotteryId].participantsRoot != bytes32(0), "Use cancelLottery");
        }
        return
            XLotteryLogic.openProposal(
                store,
                lotteryId,
                XLotteryLogic.ProposalType.CancelLottery,
                address(0),
                0,
                false,
                false,
                bytes32(0),
                0,
                "",
                bytes32(0),
                councilThreshold,
                treasury,
                owner()
            );
    }

    function proposeRootChallengeResolution(
        uint256 lotteryId,
        bool accept,
        bytes32 newRoot,
        uint256 newCount,
        string calldata newURI,
        bytes32 newHash
    ) external onlyCouncil nonReentrant returns (uint256) {
        require(store.rootChallenges[lotteryId].open, "No challenge");
        return
            XLotteryLogic.openProposal(
                store,
                lotteryId,
                accept ? XLotteryLogic.ProposalType.AcceptRootChallenge : XLotteryLogic.ProposalType.RejectRootChallenge,
                address(0),
                0,
                true,
                accept,
                newRoot,
                newCount,
                newURI,
                newHash,
                councilThreshold,
                treasury,
                owner()
            );
    }

    function confirmProposal(uint256 proposalId) external onlyCouncil nonReentrant {
        XLotteryLogic.confirmProposal(store, proposalId, councilThreshold, treasury, owner());
    }

    function executeProposal(uint256 proposalId) external nonReentrant {
        XLotteryLogic.executeProposal(store, proposalId, councilThreshold, treasury, owner());
    }

    function participantLeaf(uint256 index, address account) external pure returns (bytes32) {
        return XLotteryLogic.participantLeaf(index, account);
    }

    function deriveWinningIndices(uint256 randomWord, uint256 participantCount, uint256 winnerCount)
        external
        pure
        returns (uint256[] memory)
    {
        return XLotteryLogic.deriveWinningIndices(randomWord, participantCount, winnerCount);
    }

    function _createLottery(
        string calldata xPostId,
        uint256 prizeValue,
        address stakeToken,
        uint256 drawTime,
        uint256 winnerCount
    ) internal returns (uint256 lotteryId) {
        require(stakeToken != address(0), "Zero stake token");
        if (enforceStakeTokenWhitelist) require(allowedStakeTokens[stakeToken], "Stake token not allowed");
        require(prizeValue > 0, "Invalid prize value");
        _validateXPostId(xPostId);
        require(drawTime > block.timestamp, "Draw time must be in future");
        require(winnerCount > 0 && winnerCount <= MAX_WINNERS, "Invalid winner count");
        _checkBounds(challengePeriod, MIN_CHALLENGE_PERIOD, MAX_CHALLENGE_PERIOD, "Bad challenge period");
        _checkBounds(disputeWindow, MIN_DISPUTE_WINDOW, MAX_DISPUTE_WINDOW, "Bad dispute window");
        _checkBounds(disputeBondAmount, MIN_DISPUTE_BOND, MAX_DISPUTE_BOND, "Bad dispute bond");
        _checkBounds(claimPeriod, MIN_CLAIM_PERIOD, MAX_CLAIM_PERIOD, "Bad claim period");
        require(resolutionDelay <= MAX_RESOLUTION_DELAY, "Bad resolution delay");
        lotteryId = nextLotteryId++;
        XLotteryLogic.Lottery storage lottery = store.lotteries[lotteryId];
        lottery.organizer = msg.sender;
        lottery.xPostId = xPostId;
        lottery.prizeValue = prizeValue;
        lottery.stakeToken = IERC20(stakeToken);
        lottery.drawTime = drawTime;
        lottery.winnerCount = winnerCount;
        lottery.status = XLotteryLogic.Status.Created;
        lottery.challengePeriod = challengePeriod;
        lottery.disputeWindow = disputeWindow;
        lottery.disputeBondAmount = disputeBondAmount;
        lottery.claimPeriod = claimPeriod;
        lottery.resolutionDelay = resolutionDelay;
        emit LotteryCreated(lotteryId, msg.sender, xPostId, prizeValue);
    }

    function _stake(uint256 lotteryId) internal {
        XLotteryLogic.Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.organizer == msg.sender, "Not organizer");
        require(lottery.status == XLotteryLogic.Status.Created, "Invalid status");
        require(lottery.prizeValue > 0, "Invalid prize value");
        uint256 amount = lottery.prizeValue;
        lottery.stakeAmount = amount;
        lottery.status = XLotteryLogic.Status.Staked;
        _pullExact(lottery.stakeToken, msg.sender, amount);
        emit Staked(lotteryId, amount);
    }

    function _refundUnclaimed(uint256 lotteryId) internal {
        XLotteryLogic.Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.organizer == msg.sender, "Not organizer");
        require(
            lottery.status == XLotteryLogic.Status.Drawn || lottery.status == XLotteryLogic.Status.Completed,
            "Not completed"
        );
        require(lottery.winners.length == lottery.winnerCount && lottery.winnersSetAt != 0, "Winners not set");
        require(lottery.stakeAmount > 0, "No stake");
        require(!store.disputes[lotteryId].open, "Dispute open");
        require(block.timestamp > lottery.winnersSetAt + lottery.disputeWindow, "Dispute window open");
        require(block.timestamp > lottery.winnersSetAt + lottery.claimPeriod, "Claim period open");
        uint256 amount = lottery.stakeAmount;
        lottery.stakeAmount = 0;
        lottery.status = XLotteryLogic.Status.Completed;
        lottery.stakeToken.safeTransfer(msg.sender, amount);
        emit UnclaimedStakeRefunded(lotteryId, msg.sender, amount);
        emit StakeRefunded(lotteryId, msg.sender, amount);
    }

    function _refundAndCancel(uint256 lotteryId) internal {
        XLotteryLogic.Lottery storage lottery = store.lotteries[lotteryId];
        uint256 amount = lottery.stakeAmount;
        lottery.stakeAmount = 0;
        lottery.status = XLotteryLogic.Status.Cancelled;
        if (amount > 0) lottery.stakeToken.safeTransfer(lottery.organizer, amount);
        emit LotteryCancelled(lotteryId, msg.sender, amount);
    }

    function _settlePendingDraw(uint256 lotteryId) internal {
        uint256 requestId = store.lotteryVrfRequestId[lotteryId];
        if (requestId == 0 || store.vrfRequestSettled[requestId]) return;
        store.vrfRequestSettled[requestId] = true;
        if (store.pendingVrfRequests > 0) store.pendingVrfRequests -= 1;
    }

    function _validateXPostId(string calldata xPostId) internal pure {
        bytes memory raw = bytes(xPostId);
        require(raw.length >= 1 && raw.length <= 19, "Bad post id");
        for (uint256 i = 0; i < raw.length; i++) {
            require(raw[i] >= bytes1(uint8(48)) && raw[i] <= bytes1(uint8(57)), "Bad post id");
        }
    }

    function _checkBounds(uint256 value, uint256 minValue, uint256 maxValue, string memory reason) internal pure {
        require(value >= minValue && value <= maxValue, reason);
        require(maxValue < type(uint256).max / 2, "Window overflow");
    }

    function _pullExact(IERC20 token, address from, uint256 amount) internal {
        uint256 beforeBal = token.balanceOf(address(this));
        token.safeTransferFrom(from, address(this), amount);
        require(token.balanceOf(address(this)) - beforeBal == amount, "Fee-on-transfer tokens not supported");
    }

    function _setCouncil(address[] memory members, uint256 threshold) internal {
        require(members.length > 0, "Empty council");
        require(threshold > 0 && threshold <= members.length, "Bad threshold");
        for (uint256 i = 0; i < _council.length; i++) isCouncilMember[_council[i]] = false;
        delete _council;
        for (uint256 i = 0; i < members.length; i++) {
            address member = members[i];
            require(member != address(0), "Zero member");
            require(!isCouncilMember[member], "Duplicate member");
            isCouncilMember[member] = true;
            _council.push(member);
        }
        councilThreshold = threshold;
        emit CouncilUpdated(members, threshold);
    }
}
