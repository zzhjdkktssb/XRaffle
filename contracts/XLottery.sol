// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {VRFConsumerBaseV2Plus} from "@chainlink/contracts/src/v0.8/vrf/dev/VRFConsumerBaseV2Plus.sol";
import {VRFV2PlusClient} from "@chainlink/contracts/src/v0.8/vrf/dev/libraries/VRFV2PlusClient.sol";

/// @notice Lottery escrow with 100% stablecoin stake. Randomness comes from Chainlink VRF v2.5.
/// Ownership is provided by VRFConsumerBaseV2Plus (ConfirmedOwner), not OpenZeppelin Ownable.
/// Dispute resolution uses a council multisig plus an optional execution timelock.
/// Emergency pause is triggered by the owner or guardian; only the owner can unpause.
contract XLottery is ReentrancyGuard, Pausable, VRFConsumerBaseV2Plus {
    using SafeERC20 for IERC20;

    enum Status {
        Created,
        Staked,
        SnapshotLocked,
        Drawing,
        Drawn,
        Completed,
        Disputed,
        Compensated,
        Cancelled
    }

    enum ProposalType {
        Compensate,
        RejectDispute,
        SlashToTreasury,
        RefundRemaining
    }

    struct Lottery {
        address organizer;
        string xPostId;
        uint256 prizeValue;
        uint256 stakeAmount;
        IERC20 stakeToken;
        uint256 drawTime;
        Status status;
        bytes32 participantsRoot;
        uint256 snapshotTime;
        address[] winners;
        uint256 winnerCount;
        bool prizesDistributed;
    }

    struct DisputeInfo {
        address raiser;
        bytes32 evidenceHash;
        uint256 bond;
        uint256 raisedAt;
        Status statusBefore;
        bool open;
    }

    struct Proposal {
        uint256 lotteryId;
        ProposalType action;
        address target;
        uint256 amount;
        uint256 confirmations;
        uint256 eta;
        bool executed;
    }

    uint256 public nextLotteryId;
    mapping(uint256 => Lottery) public lotteries;

    uint256 public subscriptionId;
    bytes32 public keyHash;
    uint32 public callbackGasLimit = 200000;
    uint16 public requestConfirmations = 3;
    /// @notice If true, VRF v2.5 charges the subscription's native ETH balance; otherwise LINK.
    bool public nativePayment;

    mapping(uint256 => uint256) public vrfRequestToLottery;
    mapping(uint256 => uint256) public lotteryRandomWord;
    mapping(uint256 => uint256) public drawnAt;
    mapping(address => bool) public authorizedBackends;
    uint256 public challengePeriod = 24 hours;
    mapping(uint256 => mapping(address => bool)) public compensated;

    /// @notice Window after VRF fulfillment during which a dispute may be raised.
    uint256 public disputeWindow = 7 days;
    /// @notice Optional bond (in the lottery's stake token) required to raise a dispute. Default 0 keeps current tests working.
    uint256 public disputeBondAmount;
    /// @notice Delay after a proposal reaches threshold before it can be executed. Default 0 = no wait.
    uint256 public resolutionDelay;
    /// @notice If true, setWinners must go through setWinnersWithProofs (Merkle-verified).
    bool public requireWinnerProofs;
    /// @notice How long a lottery may stay in Drawing before owner/organizer can cancel a stuck VRF request.
    uint256 public vrfFulfillmentTimeout = 7 days;
    mapping(uint256 => uint256) public drawRequestedAt;
    address public guardian;
    address public treasury;
    address[] private _council;
    mapping(address => bool) public isCouncilMember;
    uint256 public councilThreshold;

    mapping(uint256 => DisputeInfo) public disputes;
    uint256 public nextProposalId;
    mapping(uint256 => Proposal) public proposals;
    mapping(uint256 => mapping(address => bool)) public proposalConfirmed;

    event LotteryCreated(uint256 indexed lotteryId, address indexed organizer, string xPostId, uint256 prizeValue);
    event Staked(uint256 indexed lotteryId, uint256 amount);
    event ParticipantsRootSubmitted(uint256 indexed lotteryId, bytes32 root);
    event SnapshotLocked(uint256 indexed lotteryId);
    event RandomnessRequested(uint256 indexed lotteryId, uint256 requestId);
    event RandomnessFulfilled(uint256 indexed lotteryId, uint256 indexed requestId, uint256 randomWord);
    event WinnersDrawn(uint256 indexed lotteryId, address[] winners);
    event PrizesMarkedDistributed(uint256 indexed lotteryId);
    event StakeRefunded(uint256 indexed lotteryId, address indexed organizer, uint256 amount);
    event CompensationPaid(uint256 indexed lotteryId, address indexed winner, uint256 amount);
    event DisputeRaised(uint256 indexed lotteryId, address indexed raiser);
    event DisputeOpened(uint256 indexed lotteryId, address indexed raiser, bytes32 evidenceHash, uint256 bond);
    event DisputeBondReturned(uint256 indexed lotteryId, address indexed raiser, uint256 bond);
    event DisputeBondForfeited(uint256 indexed lotteryId, address indexed raiser, address indexed to, uint256 bond);
    event DisputeRejected(uint256 indexed lotteryId, uint8 restoredStatus);
    event StakeSlashed(uint256 indexed lotteryId, address indexed to, uint256 amount);
    event RemainingStakeRefunded(uint256 indexed lotteryId, address indexed organizer, uint256 amount);
    event CouncilUpdated(address[] members, uint256 threshold);
    event GuardianUpdated(address indexed guardian);
    event TreasuryUpdated(address indexed treasury);
    event DisputeParamsUpdated(uint256 window, uint256 bondAmount, uint256 resolutionDelay);
    event ProposalCreated(uint256 indexed proposalId, uint256 indexed lotteryId, ProposalType action, address target, uint256 amount);
    event ProposalConfirmed(uint256 indexed proposalId, address indexed member, uint256 confirmations);
    event ProposalReady(uint256 indexed proposalId, uint256 eta);
    event ProposalExecuted(uint256 indexed proposalId);
    event LotteryCancelled(uint256 indexed lotteryId, address indexed caller, uint256 refundedStake);
    event WinnerProofsRequired(bool required);
    event VrfFulfillmentTimeoutUpdated(uint256 timeout);

    modifier onlyCouncil() {
        require(isCouncilMember[msg.sender], "Not council");
        _;
    }

    constructor(
        address _vrfCoordinator,
        uint256 _subscriptionId,
        bytes32 _keyHash
    ) VRFConsumerBaseV2Plus(_vrfCoordinator) {
        subscriptionId = _subscriptionId;
        keyHash = _keyHash;
        guardian = msg.sender;
        treasury = msg.sender;
        address[] memory initial = new address[](1);
        initial[0] = msg.sender;
        _setCouncil(initial, 1);
    }

    function setAuthorizedBackend(address backend, bool authorized) external onlyOwner {
        authorizedBackends[backend] = authorized;
    }

    function setChallengePeriod(uint256 period) external onlyOwner {
        challengePeriod = period;
    }

    function setSubscriptionId(uint256 _subscriptionId) external onlyOwner {
        subscriptionId = _subscriptionId;
    }

    function setKeyHash(bytes32 _keyHash) external onlyOwner {
        keyHash = _keyHash;
    }

    function setNativePayment(bool useNative) external onlyOwner {
        nativePayment = useNative;
    }

    function setCallbackGasLimit(uint32 _callbackGasLimit) external onlyOwner {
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
        disputeWindow = window;
        disputeBondAmount = bondAmount;
        resolutionDelay = delay;
        emit DisputeParamsUpdated(window, bondAmount, delay);
    }

    function setCouncil(address[] calldata members, uint256 threshold) external onlyOwner {
        _setCouncil(members, threshold);
    }

    function setRequireWinnerProofs(bool required) external onlyOwner {
        requireWinnerProofs = required;
        emit WinnerProofsRequired(required);
    }

    function setVrfFulfillmentTimeout(uint256 timeout) external onlyOwner {
        require(timeout >= 1 hours, "Timeout too short");
        vrfFulfillmentTimeout = timeout;
        emit VrfFulfillmentTimeoutUpdated(timeout);
    }

    /// @notice Emergency pause. Owner or guardian can halt create/stake/draw/refund paths immediately.
    function pause() external {
        require(msg.sender == owner() || msg.sender == guardian, "Not pauser");
        _pause();
    }

    /// @notice Resume path: only the owner can unpause, so a compromised guardian cannot resume alone.
    function unpause() external onlyOwner {
        _unpause();
    }

    function getCouncil() external view returns (address[] memory) {
        return _council;
    }

    function createLottery(
        string calldata xPostId,
        uint256 prizeValue,
        address stakeToken,
        uint256 drawTime,
        uint256 winnerCount
    ) external whenNotPaused returns (uint256 lotteryId) {
        require(stakeToken != address(0), "Zero stake token");
        require(prizeValue > 0, "Invalid prize value");
        require(bytes(xPostId).length > 0, "Empty post id");
        require(drawTime > block.timestamp, "Draw time must be in future");
        require(winnerCount > 0, "Invalid winner count");

        lotteryId = nextLotteryId++;
        Lottery storage lottery = lotteries[lotteryId];

        lottery.organizer = msg.sender;
        lottery.xPostId = xPostId;
        lottery.prizeValue = prizeValue;
        lottery.stakeToken = IERC20(stakeToken);
        lottery.drawTime = drawTime;
        lottery.winnerCount = winnerCount;
        lottery.status = Status.Created;

        emit LotteryCreated(lotteryId, msg.sender, xPostId, prizeValue);
    }

    function stakeForLottery(uint256 lotteryId) external nonReentrant whenNotPaused {
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.organizer == msg.sender, "Not organizer");
        require(lottery.status == Status.Created, "Invalid status");
        require(lottery.prizeValue > 0, "Invalid prize value");

        uint256 amount = lottery.prizeValue;
        lottery.stakeAmount = amount;
        lottery.status = Status.Staked;
        _pullExact(lottery.stakeToken, msg.sender, amount);

        emit Staked(lotteryId, amount);
    }

    function submitParticipantsRoot(uint256 lotteryId, bytes32 root) external whenNotPaused {
        require(authorizedBackends[msg.sender], "Not authorized backend");
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.status == Status.Staked, "Invalid status");

        lottery.participantsRoot = root;
        lottery.snapshotTime = block.timestamp;

        emit ParticipantsRootSubmitted(lotteryId, root);
    }

    function lockSnapshot(uint256 lotteryId) external whenNotPaused {
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.status == Status.Staked, "Invalid status");
        require(lottery.participantsRoot != bytes32(0), "No root");
        require(block.timestamp >= lottery.snapshotTime + challengePeriod, "Challenge period not ended");

        lottery.status = Status.SnapshotLocked;
        emit SnapshotLocked(lotteryId);
    }

    function requestDraw(uint256 lotteryId) external whenNotPaused {
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.status == Status.SnapshotLocked, "Not locked");
        require(block.timestamp >= lottery.drawTime, "Too early");

        uint256 requestId = s_vrfCoordinator.requestRandomWords(
            VRFV2PlusClient.RandomWordsRequest({
                keyHash: keyHash,
                subId: subscriptionId,
                requestConfirmations: requestConfirmations,
                callbackGasLimit: callbackGasLimit,
                numWords: 1,
                extraArgs: VRFV2PlusClient._argsToBytes(
                    VRFV2PlusClient.ExtraArgsV1({nativePayment: nativePayment})
                )
            })
        );

        vrfRequestToLottery[requestId] = lotteryId;
        drawRequestedAt[lotteryId] = block.timestamp;
        lottery.status = Status.Drawing;

        emit RandomnessRequested(lotteryId, requestId);
    }

    function fulfillRandomWords(uint256 requestId, uint256[] calldata randomWords) internal override {
        uint256 lotteryId = vrfRequestToLottery[requestId];
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.status == Status.Drawing, "Invalid status");
        require(randomWords.length > 0, "No random words");

        // Store the VRF seed for the backend to select winners off-chain, then call setWinners.
        lotteryRandomWord[lotteryId] = randomWords[0];
        drawnAt[lotteryId] = block.timestamp;
        lottery.status = Status.Drawn;
        emit RandomnessFulfilled(lotteryId, requestId, randomWords[0]);
    }

    /**
     * @notice Authorized backend sets the winners after off-chain selection using VRF random number
     */
    function setWinners(uint256 lotteryId, address[] calldata winners) external whenNotPaused {
        require(!requireWinnerProofs, "Proofs required");
        _setWinners(lotteryId, winners);
    }

    /**
     * @notice Authorized backend sets winners and proves each one is in the submitted Merkle snapshot.
     */
    function setWinnersWithProofs(
        uint256 lotteryId,
        address[] calldata winners,
        bytes32[][] calldata proofs
    ) external whenNotPaused {
        require(proofs.length == winners.length, "Proof length");
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.participantsRoot != bytes32(0), "No root");
        for (uint256 i = 0; i < winners.length; i++) {
            require(_isParticipant(lotteryId, winners[i], proofs[i]), "Winner not in snapshot");
        }
        _setWinners(lotteryId, winners);
    }

    function verifyParticipant(
        uint256 lotteryId,
        address participant,
        bytes32[] calldata proof
    ) external view returns (bool) {
        Lottery storage lottery = lotteries[lotteryId];
        bytes32 leaf = keccak256(abi.encodePacked(participant));
        return MerkleProof.verify(proof, lottery.participantsRoot, leaf);
    }

    function markPrizesDistributed(uint256 lotteryId) external whenNotPaused {
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.organizer == msg.sender, "Not organizer");
        require(lottery.status == Status.Drawn, "Not drawn");

        lottery.prizesDistributed = true;
        lottery.status = Status.Completed;
        emit PrizesMarkedDistributed(lotteryId);
    }

    function refundStake(uint256 lotteryId) external nonReentrant whenNotPaused {
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.organizer == msg.sender, "Not organizer");
        require(lottery.status == Status.Completed, "Not completed");
        require(lottery.stakeAmount > 0, "No stake");
        require(!disputes[lotteryId].open, "Dispute open");
        if (disputeWindow > 0) {
            uint256 start = drawnAt[lotteryId];
            require(start != 0 && block.timestamp > start + disputeWindow, "Dispute window open");
        }

        uint256 amount = lottery.stakeAmount;
        lottery.stakeAmount = 0;
        lottery.stakeToken.safeTransfer(msg.sender, amount);
        emit StakeRefunded(lotteryId, msg.sender, amount);
    }

    function raiseDispute(uint256 lotteryId) external nonReentrant {
        _raiseDispute(lotteryId, bytes32(0));
    }

    function raiseDispute(uint256 lotteryId, bytes32 evidenceHash) external nonReentrant {
        _raiseDispute(lotteryId, evidenceHash);
    }

    /**
     * @notice Cancel a lottery that has not been drawn. Refunds any stake to the organizer.
     *         A lottery stuck in Drawing can be cancelled after vrfFulfillmentTimeout.
     *         The owner may cancel even while the contract is paused (rescue path).
     */
    function cancelLottery(uint256 lotteryId) external nonReentrant {
        Lottery storage lottery = lotteries[lotteryId];
        require(msg.sender == lottery.organizer || msg.sender == owner(), "Not authorized");
        if (paused()) {
            require(msg.sender == owner(), "Paused");
        }

        Status status = lottery.status;
        if (status == Status.Drawing) {
            require(drawRequestedAt[lotteryId] != 0, "Draw not requested");
            require(
                block.timestamp >= drawRequestedAt[lotteryId] + vrfFulfillmentTimeout,
                "VRF timeout not reached"
            );
        } else {
            require(
                status == Status.Created || status == Status.Staked || status == Status.SnapshotLocked,
                "Cannot cancel"
            );
        }

        uint256 amount = lottery.stakeAmount;
        lottery.stakeAmount = 0;
        lottery.status = Status.Cancelled;
        if (amount > 0) {
            lottery.stakeToken.safeTransfer(lottery.organizer, amount);
        }
        emit LotteryCancelled(lotteryId, msg.sender, amount);
    }

    /**
     * @notice Immediate compensation when the council threshold is 1 (default: deployer is a 1-of-1 council).
     *         For a larger council, use proposeResolution + confirmProposal (+ executeProposal if a delay is set).
     */
    function compensateWinner(
        uint256 lotteryId,
        address winner,
        uint256 amount
    ) external onlyCouncil nonReentrant {
        require(councilThreshold == 1, "Use proposeResolution");
        _compensateWinner(lotteryId, winner, amount);
    }

    function proposeResolution(
        uint256 lotteryId,
        ProposalType action,
        address target,
        uint256 amount
    ) external onlyCouncil nonReentrant returns (uint256 proposalId) {
        require(lotteries[lotteryId].status == Status.Disputed, "Not disputed");
        require(disputes[lotteryId].open, "No open dispute");

        proposalId = nextProposalId++;
        proposals[proposalId] = Proposal({
            lotteryId: lotteryId,
            action: action,
            target: target,
            amount: amount,
            confirmations: 0,
            eta: 0,
            executed: false
        });
        emit ProposalCreated(proposalId, lotteryId, action, target, amount);
        _confirmProposal(proposalId);
    }

    function confirmProposal(uint256 proposalId) external onlyCouncil nonReentrant {
        _confirmProposal(proposalId);
    }

    function executeProposal(uint256 proposalId) external nonReentrant {
        _executeProposal(proposalId);
    }

    function distributeCryptoPrize(
        uint256 lotteryId,
        address winner,
        uint256 amount
    ) external nonReentrant whenNotPaused {
        Lottery storage lottery = lotteries[lotteryId];
        require(msg.sender == lottery.organizer || msg.sender == owner(), "Not authorized");
        require(lottery.status == Status.Drawn, "Not drawn");
        require(_isListedWinner(lottery, winner), "Not a listed winner");
        require(amount > 0 && amount <= lottery.stakeAmount, "Insufficient stake");

        lottery.stakeAmount -= amount;
        lottery.stakeToken.safeTransfer(winner, amount);
    }

    function getLottery(uint256 lotteryId) external view returns (Lottery memory) {
        return lotteries[lotteryId];
    }

    function getWinners(uint256 lotteryId) external view returns (address[] memory) {
        return lotteries[lotteryId].winners;
    }

    function _setWinners(uint256 lotteryId, address[] calldata winners) internal {
        require(authorizedBackends[msg.sender], "Not authorized backend");
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.status == Status.Drawn, "Not drawn yet");
        require(winners.length == lottery.winnerCount, "Invalid winner count");
        require(lottery.winners.length == 0, "Winners already set");
        for (uint256 i = 0; i < winners.length; i++) {
            require(winners[i] != address(0), "Zero winner");
            for (uint256 j = 0; j < i; j++) {
                require(winners[i] != winners[j], "Duplicate winner");
            }
        }
        lottery.winners = winners;
        emit WinnersDrawn(lotteryId, winners);
    }

    function _isParticipant(
        uint256 lotteryId,
        address participant,
        bytes32[] calldata proof
    ) internal view returns (bool) {
        bytes32 leaf = keccak256(abi.encodePacked(participant));
        return MerkleProof.verify(proof, lotteries[lotteryId].participantsRoot, leaf);
    }

    function _isListedWinner(Lottery storage lottery, address account) internal view returns (bool) {
        for (uint256 i = 0; i < lottery.winners.length; i++) {
            if (lottery.winners[i] == account) {
                return true;
            }
        }
        return false;
    }

    function _isInterestedParty(Lottery storage lottery, address account) internal view returns (bool) {
        if (account == lottery.organizer || account == owner() || isCouncilMember[account]) {
            return true;
        }
        return _isListedWinner(lottery, account);
    }

    function _pullExact(IERC20 token, address from, uint256 amount) internal {
        uint256 beforeBal = token.balanceOf(address(this));
        token.safeTransferFrom(from, address(this), amount);
        require(token.balanceOf(address(this)) - beforeBal == amount, "Fee-on-transfer tokens not supported");
    }

    function _setCouncil(address[] memory members, uint256 threshold) internal {
        require(members.length > 0, "Empty council");
        require(threshold > 0 && threshold <= members.length, "Bad threshold");
        for (uint256 i = 0; i < _council.length; i++) {
            isCouncilMember[_council[i]] = false;
        }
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

    function _raiseDispute(uint256 lotteryId, bytes32 evidenceHash) internal {
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.status == Status.Drawn || lottery.status == Status.Completed, "Invalid status");
        require(!disputes[lotteryId].open, "Dispute already open");
        if (disputeWindow > 0) {
            uint256 start = drawnAt[lotteryId];
            require(start != 0 && block.timestamp <= start + disputeWindow, "Dispute window closed");
        }

        uint256 bond = disputeBondAmount;
        if (bond == 0) {
            require(_isInterestedParty(lottery, msg.sender), "Not eligible to dispute");
        }

        disputes[lotteryId] = DisputeInfo({
            raiser: msg.sender,
            evidenceHash: evidenceHash,
            bond: bond,
            raisedAt: block.timestamp,
            statusBefore: lottery.status,
            open: true
        });
        lottery.status = Status.Disputed;

        if (bond > 0) {
            _pullExact(lottery.stakeToken, msg.sender, bond);
        }

        emit DisputeRaised(lotteryId, msg.sender);
        emit DisputeOpened(lotteryId, msg.sender, evidenceHash, bond);
    }

    function _confirmProposal(uint256 proposalId) internal {
        require(proposalId < nextProposalId, "Unknown proposal");
        Proposal storage proposal = proposals[proposalId];
        require(!proposal.executed, "Already executed");
        require(!proposalConfirmed[proposalId][msg.sender], "Already confirmed");

        proposalConfirmed[proposalId][msg.sender] = true;
        proposal.confirmations += 1;
        emit ProposalConfirmed(proposalId, msg.sender, proposal.confirmations);

        if (proposal.confirmations >= councilThreshold && proposal.eta == 0) {
            proposal.eta = block.timestamp + resolutionDelay;
            emit ProposalReady(proposalId, proposal.eta);
            if (resolutionDelay == 0) {
                _executeProposal(proposalId);
            }
        }
    }

    function _executeProposal(uint256 proposalId) internal {
        Proposal storage proposal = proposals[proposalId];
        require(proposalId < nextProposalId, "Unknown proposal");
        require(!proposal.executed, "Already executed");
        require(proposal.confirmations >= councilThreshold, "Threshold not met");
        require(proposal.eta != 0 && block.timestamp >= proposal.eta, "Timelock not elapsed");

        proposal.executed = true;
        uint256 lotteryId = proposal.lotteryId;

        if (proposal.action == ProposalType.Compensate) {
            _compensateWinner(lotteryId, proposal.target, proposal.amount);
        } else if (proposal.action == ProposalType.RejectDispute) {
            _rejectDispute(lotteryId);
        } else if (proposal.action == ProposalType.SlashToTreasury) {
            _slashToTreasury(lotteryId, proposal.amount);
        } else if (proposal.action == ProposalType.RefundRemaining) {
            _refundRemaining(lotteryId);
        } else {
            revert("Unknown action");
        }

        emit ProposalExecuted(proposalId);
    }

    function _compensateWinner(uint256 lotteryId, address winner, uint256 amount) internal {
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.status == Status.Disputed, "Not disputed");
        require(!compensated[lotteryId][winner], "Already compensated");
        require(amount <= lottery.stakeAmount, "Insufficient stake");
        if (lottery.winners.length > 0) {
            require(_isListedWinner(lottery, winner), "Not a listed winner");
        }

        compensated[lotteryId][winner] = true;
        lottery.stakeAmount -= amount;
        lottery.stakeToken.safeTransfer(winner, amount);
        emit CompensationPaid(lotteryId, winner, amount);
        _maybeReturnBond(lotteryId);
    }

    function _rejectDispute(uint256 lotteryId) internal {
        Lottery storage lottery = lotteries[lotteryId];
        DisputeInfo storage dispute = disputes[lotteryId];
        require(lottery.status == Status.Disputed && dispute.open, "No open dispute");

        Status restored = dispute.statusBefore;
        if (restored != Status.Drawn && restored != Status.Completed) {
            restored = Status.Completed;
        }
        lottery.status = restored;
        dispute.open = false;
        _forfeitBond(lotteryId, treasury);
        emit DisputeRejected(lotteryId, uint8(restored));
    }

    function _slashToTreasury(uint256 lotteryId, uint256 amount) internal {
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.status == Status.Disputed, "Not disputed");
        require(treasury != address(0), "Treasury not set");
        require(amount > 0 && amount <= lottery.stakeAmount, "Bad slash amount");

        lottery.stakeAmount -= amount;
        lottery.stakeToken.safeTransfer(treasury, amount);
        if (lottery.stakeAmount == 0) {
            lottery.status = Status.Compensated;
            disputes[lotteryId].open = false;
        }
        emit StakeSlashed(lotteryId, treasury, amount);
        _maybeReturnBond(lotteryId);
    }

    function _refundRemaining(uint256 lotteryId) internal {
        Lottery storage lottery = lotteries[lotteryId];
        require(lottery.status == Status.Disputed, "Not disputed");
        uint256 amount = lottery.stakeAmount;
        require(amount > 0, "No stake");

        lottery.stakeAmount = 0;
        lottery.status = Status.Compensated;
        disputes[lotteryId].open = false;
        lottery.stakeToken.safeTransfer(lottery.organizer, amount);
        emit RemainingStakeRefunded(lotteryId, lottery.organizer, amount);
        _maybeReturnBond(lotteryId);
    }

    function _maybeReturnBond(uint256 lotteryId) internal {
        DisputeInfo storage dispute = disputes[lotteryId];
        if (!dispute.open || dispute.bond == 0 || dispute.raiser == address(0)) {
            return;
        }
        // Bond is returned once the dispute is upheld by a compensation or slash/refund action.
        uint256 bond = dispute.bond;
        dispute.bond = 0;
        lotteries[lotteryId].stakeToken.safeTransfer(dispute.raiser, bond);
        emit DisputeBondReturned(lotteryId, dispute.raiser, bond);
    }

    function _forfeitBond(uint256 lotteryId, address to) internal {
        DisputeInfo storage dispute = disputes[lotteryId];
        uint256 bond = dispute.bond;
        if (bond == 0 || dispute.raiser == address(0)) {
            return;
        }
        dispute.bond = 0;
        address recipient = to == address(0) ? treasury : to;
        lotteries[lotteryId].stakeToken.safeTransfer(recipient, bond);
        emit DisputeBondForfeited(lotteryId, dispute.raiser, recipient, bond);
    }
}
