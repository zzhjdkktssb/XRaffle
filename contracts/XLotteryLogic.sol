// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @notice Winner proofs, claims, disputes, and council execution. Linked externally so XLottery stays deployable.
library XLotteryLogic {
    using SafeERC20 for IERC20;

    uint256 internal constant MAX_WINNERS = 100;
    uint256 internal constant MIN_DISPUTE_BOND = 1;
    uint256 internal constant MAX_DISPUTES_PER_LOTTERY = 3;
    uint256 internal constant MAX_ROOT_CHALLENGES = 3;
    uint256 internal constant MAX_ROSTER_URI_BYTES = 256;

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
        RefundRemaining,
        CancelLottery,
        AcceptRootChallenge,
        RejectRootChallenge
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
        uint256 participantCount;
        string rosterURI;
        bytes32 rosterHash;
        uint256 challengePeriod;
        uint256 disputeWindow;
        uint256 disputeBondAmount;
        uint256 claimPeriod;
        uint256 resolutionDelay;
        uint256 winnersSetAt;
        uint256 prizePerWinner;
        uint256 remainder;
        bool rootChallenged;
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

    struct RootChallenge {
        address challenger;
        bytes32 reason;
        uint256 bond;
        bool open;
    }

    struct RootResolution {
        bool accept;
        bytes32 newRoot;
        uint256 newCount;
        string uri;
        bytes32 contentHash;
        bool present;
    }

    struct Store {
        mapping(uint256 => Lottery) lotteries;
        mapping(uint256 => DisputeInfo) disputes;
        mapping(uint256 => RootChallenge) rootChallenges;
        mapping(uint256 => mapping(address => bool)) compensated;
        mapping(uint256 => mapping(address => bool)) hasClaimed;
        mapping(uint256 => mapping(address => uint256)) winnerPosition;
        mapping(uint256 => mapping(address => bool)) hasDisputed;
        mapping(uint256 => uint256) disputeCount;
        mapping(uint256 => mapping(address => bool)) hasChallengedRoot;
        mapping(uint256 => uint256) rootChallengeCount;
        mapping(uint256 => Proposal) proposals;
        mapping(uint256 => mapping(address => bool)) proposalConfirmed;
        mapping(uint256 => RootResolution) rootResolutions;
        uint256 nextProposalId;
        mapping(uint256 => uint256) lotteryVrfRequestId;
        mapping(uint256 => bool) vrfRequestSettled;
        mapping(uint256 => uint256) drawRequestedAt;
        uint256 pendingVrfRequests;
    }

    event WinnersDrawn(uint256 indexed lotteryId, address[] winners);
    event PrizeClaimed(uint256 indexed lotteryId, address indexed winner, uint256 amount);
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
    event ProposalCreated(uint256 indexed proposalId, uint256 indexed lotteryId, ProposalType action, address target, uint256 amount);
    event ProposalConfirmed(uint256 indexed proposalId, address indexed member, uint256 confirmations);
    event ProposalReady(uint256 indexed proposalId, uint256 eta);
    event ProposalExecuted(uint256 indexed proposalId);
    event LotteryCancelled(uint256 indexed lotteryId, address indexed caller, uint256 refundedStake);

    function participantLeaf(uint256 index, address account) public pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(index, account))));
    }

    function verify(bytes32 root, uint256 index, address account, bytes32[] calldata proof) external pure returns (bool) {
        return MerkleProof.verify(proof, root, participantLeaf(index, account));
    }

    function deriveWinningIndices(uint256 randomWord, uint256 participantCount, uint256 winnerCount)
        public
        pure
        returns (uint256[] memory indices)
    {
        require(winnerCount > 0 && winnerCount <= MAX_WINNERS, "Invalid winner count");
        require(participantCount >= winnerCount, "Not enough participants");
        indices = new uint256[](winnerCount);
        for (uint256 i = 0; i < winnerCount; i++) {
            uint256 salt = 0;
            uint256 idx;
            while (true) {
                idx = uint256(keccak256(abi.encode(randomWord, i, salt))) % participantCount;
                bool duplicate = false;
                for (uint256 j = 0; j < i; j++) {
                    if (indices[j] == idx) {
                        duplicate = true;
                        break;
                    }
                }
                if (!duplicate) break;
                salt += 1;
                require(salt <= participantCount, "Probe failed");
            }
            indices[i] = idx;
        }
    }

    function commitWinners(
        Store storage store,
        uint256 lotteryId,
        uint256 randomWord,
        address[] calldata winners,
        bytes32[][] calldata proofs
    ) external {
        require(proofs.length == winners.length, "Proof length");
        Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.status == Status.Drawn, "Not drawn yet");
        require(lottery.winners.length == 0, "Winners already set");
        require(winners.length == lottery.winnerCount, "Invalid winner count");
        require(lottery.participantCount >= lottery.winnerCount, "Not enough participants");
        uint256[] memory indices = deriveWinningIndices(randomWord, lottery.participantCount, lottery.winnerCount);
        for (uint256 i = 0; i < winners.length; i++) {
            require(winners[i] != address(0), "Zero winner");
            require(store.winnerPosition[lotteryId][winners[i]] == 0, "Duplicate winner");
            require(
                MerkleProof.verify(proofs[i], lottery.participantsRoot, participantLeaf(indices[i], winners[i])),
                "Bad winner proof"
            );
            store.winnerPosition[lotteryId][winners[i]] = i + 1;
        }
        lottery.winners = winners;
        lottery.winnersSetAt = block.timestamp;
        lottery.prizePerWinner = lottery.stakeAmount / lottery.winnerCount;
        lottery.remainder = lottery.stakeAmount % lottery.winnerCount;
        emit WinnersDrawn(lotteryId, winners);
    }

    function claim(Store storage store, uint256 lotteryId) external {
        Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.status == Status.Drawn || lottery.status == Status.Completed, "Cannot claim");
        require(!store.disputes[lotteryId].open, "Dispute open");
        uint256 pos = store.winnerPosition[lotteryId][msg.sender];
        require(pos != 0, "Not a winner");
        require(!store.hasClaimed[lotteryId][msg.sender], "Already claimed");
        uint256 amount = lottery.prizePerWinner;
        if (pos == 1) amount += lottery.remainder;
        require(amount > 0 && amount <= lottery.stakeAmount, "Nothing to claim");
        store.hasClaimed[lotteryId][msg.sender] = true;
        lottery.stakeAmount -= amount;
        if (lottery.stakeAmount == 0) lottery.status = Status.Completed;
        lottery.stakeToken.safeTransfer(msg.sender, amount);
        emit PrizeClaimed(lotteryId, msg.sender, amount);
    }

    function claimableAmount(Store storage store, uint256 lotteryId, address account) external view returns (uint256) {
        if (store.hasClaimed[lotteryId][account]) return 0;
        uint256 pos = store.winnerPosition[lotteryId][account];
        if (pos == 0) return 0;
        Lottery storage lottery = store.lotteries[lotteryId];
        uint256 amount = lottery.prizePerWinner;
        if (pos == 1) amount += lottery.remainder;
        return amount;
    }

    function raiseDispute(
        Store storage store,
        uint256 lotteryId,
        bytes32 evidenceHash,
        uint256 participantIndex,
        bytes32[] calldata proof
    ) external {
        Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.status == Status.Drawn || lottery.status == Status.Completed, "Invalid status");
        require(lottery.winners.length == lottery.winnerCount && lottery.winnersSetAt != 0, "Winners not set");
        require(!store.disputes[lotteryId].open, "Dispute already open");
        require(msg.sender != lottery.organizer, "Organizer cannot dispute");
        require(!store.hasDisputed[lotteryId][msg.sender], "Already disputed");
        require(store.disputeCount[lotteryId] < MAX_DISPUTES_PER_LOTTERY, "Too many disputes");
        require(block.timestamp <= lottery.winnersSetAt + lottery.disputeWindow, "Dispute window closed");
        if (store.winnerPosition[lotteryId][msg.sender] == 0) {
            require(
                MerkleProof.verify(proof, lottery.participantsRoot, participantLeaf(participantIndex, msg.sender)),
                "Not eligible to dispute"
            );
        }
        uint256 bond = lottery.disputeBondAmount;
        require(bond >= MIN_DISPUTE_BOND, "Bond required");
        store.hasDisputed[lotteryId][msg.sender] = true;
        store.disputeCount[lotteryId] += 1;
        store.disputes[lotteryId] = DisputeInfo({
            raiser: msg.sender,
            evidenceHash: evidenceHash,
            bond: bond,
            raisedAt: block.timestamp,
            statusBefore: lottery.status,
            open: true
        });
        lottery.status = Status.Disputed;
        _pullExact(lottery.stakeToken, msg.sender, bond);
        emit DisputeRaised(lotteryId, msg.sender);
        emit DisputeOpened(lotteryId, msg.sender, evidenceHash, bond);
    }

    function challengeRoot(Store storage store, uint256 lotteryId, bytes32 reason) external {
        Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.status == Status.Staked, "Invalid status");
        require(lottery.participantsRoot != bytes32(0), "No root");
        require(!store.rootChallenges[lotteryId].open, "Already challenged");
        require(block.timestamp < lottery.snapshotTime + lottery.challengePeriod, "Challenge period ended");
        require(msg.sender != lottery.organizer, "Organizer cannot challenge");
        require(!store.hasChallengedRoot[lotteryId][msg.sender], "Already challenged");
        require(store.rootChallengeCount[lotteryId] < MAX_ROOT_CHALLENGES, "Too many challenges");
        uint256 bond = lottery.disputeBondAmount;
        require(bond >= MIN_DISPUTE_BOND, "Bond required");
        store.hasChallengedRoot[lotteryId][msg.sender] = true;
        store.rootChallengeCount[lotteryId] += 1;
        store.rootChallenges[lotteryId] = RootChallenge({challenger: msg.sender, reason: reason, bond: bond, open: true});
        lottery.rootChallenged = true;
        _pullExact(lottery.stakeToken, msg.sender, bond);
        emit RootChallenged(lotteryId, msg.sender, reason, bond);
    }

    function resolveRootChallenge(
        Store storage store,
        uint256 lotteryId,
        bool accept,
        bytes32 newRoot,
        uint256 newCount,
        string calldata newURI,
        bytes32 newHash,
        address treasury_,
        address owner_
    ) external {
        _resolveRootChallenge(store, lotteryId, accept, newRoot, newCount, newURI, newHash, treasury_, owner_);
    }

    function openProposal(
        Store storage store,
        uint256 lotteryId,
        ProposalType action,
        address target,
        uint256 amount,
        bool hasRoot,
        bool accept,
        bytes32 newRoot,
        uint256 newCount,
        string calldata newURI,
        bytes32 newHash,
        uint256 councilThreshold,
        address treasury_,
        address owner_
    ) external returns (uint256 proposalId) {
        proposalId = _createProposal(store, lotteryId, action, target, amount);
        if (hasRoot) {
            store.rootResolutions[proposalId] = RootResolution({
                accept: accept,
                newRoot: newRoot,
                newCount: newCount,
                uri: newURI,
                contentHash: newHash,
                present: true
            });
        }
        _confirm(store, proposalId, councilThreshold, treasury_, owner_);
    }

    function confirmProposal(
        Store storage store,
        uint256 proposalId,
        uint256 councilThreshold,
        address treasury_,
        address owner_
    ) external {
        _confirm(store, proposalId, councilThreshold, treasury_, owner_);
    }

    function executeProposal(
        Store storage store,
        uint256 proposalId,
        uint256 councilThreshold,
        address treasury_,
        address owner_
    ) external {
        _execute(store, proposalId, councilThreshold, treasury_, owner_);
    }

    function _createProposal(
        Store storage store,
        uint256 lotteryId,
        ProposalType action,
        address target,
        uint256 amount
    ) private returns (uint256 proposalId) {
        proposalId = store.nextProposalId++;
        store.proposals[proposalId] = Proposal({
            lotteryId: lotteryId,
            action: action,
            target: target,
            amount: amount,
            confirmations: 0,
            eta: 0,
            executed: false
        });
        emit ProposalCreated(proposalId, lotteryId, action, target, amount);
    }

    function _confirm(
        Store storage store,
        uint256 proposalId,
        uint256 councilThreshold,
        address treasury_,
        address owner_
    ) private {
        require(proposalId < store.nextProposalId, "Unknown proposal");
        Proposal storage proposal = store.proposals[proposalId];
        require(!proposal.executed, "Already executed");
        require(!store.proposalConfirmed[proposalId][msg.sender], "Already confirmed");
        store.proposalConfirmed[proposalId][msg.sender] = true;
        proposal.confirmations += 1;
        emit ProposalConfirmed(proposalId, msg.sender, proposal.confirmations);
        if (proposal.confirmations >= councilThreshold && proposal.eta == 0) {
            uint256 delay = store.lotteries[proposal.lotteryId].resolutionDelay;
            proposal.eta = block.timestamp + delay;
            emit ProposalReady(proposalId, proposal.eta);
            if (delay == 0) _execute(store, proposalId, councilThreshold, treasury_, owner_);
        }
    }

    function _execute(
        Store storage store,
        uint256 proposalId,
        uint256 councilThreshold,
        address treasury_,
        address owner_
    ) private {
        Proposal storage proposal = store.proposals[proposalId];
        require(proposalId < store.nextProposalId, "Unknown proposal");
        require(!proposal.executed, "Already executed");
        require(proposal.confirmations >= councilThreshold, "Threshold not met");
        require(proposal.eta != 0 && block.timestamp >= proposal.eta, "Timelock not elapsed");
        proposal.executed = true;
        uint256 lotteryId = proposal.lotteryId;
        ProposalType action = proposal.action;
        address target = proposal.target;
        uint256 amount = proposal.amount;
        if (action == ProposalType.Compensate) {
            _compensate(store, lotteryId, target, amount);
        } else if (action == ProposalType.RejectDispute) {
            _reject(store, lotteryId, treasury_, owner_);
        } else if (action == ProposalType.SlashToTreasury) {
            _slash(store, lotteryId, amount, treasury_);
        } else if (action == ProposalType.RefundRemaining) {
            _refundRemaining(store, lotteryId);
        } else if (action == ProposalType.CancelLottery) {
            _cancel(store, lotteryId);
        } else if (action == ProposalType.AcceptRootChallenge || action == ProposalType.RejectRootChallenge) {
            RootResolution storage pending = store.rootResolutions[proposalId];
            require(pending.present, "Missing root resolution");
            _resolveRootChallenge(
                store,
                lotteryId,
                pending.accept,
                pending.newRoot,
                pending.newCount,
                pending.uri,
                pending.contentHash,
                treasury_,
                owner_
            );
        } else {
            revert("Unknown action");
        }
        emit ProposalExecuted(proposalId);
    }

    function _compensate(Store storage store, uint256 lotteryId, address winner, uint256 amount) private {
        Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.status == Status.Disputed, "Not disputed");
        require(lottery.winners.length == lottery.winnerCount, "Winners not set");
        require(store.winnerPosition[lotteryId][winner] != 0, "Not a listed winner");
        require(!store.compensated[lotteryId][winner], "Already compensated");
        require(amount > 0 && amount <= lottery.stakeAmount, "Insufficient stake");
        store.compensated[lotteryId][winner] = true;
        lottery.stakeAmount -= amount;
        _returnBond(store, lotteryId);
        lottery.stakeToken.safeTransfer(winner, amount);
        emit CompensationPaid(lotteryId, winner, amount);
    }

    function _reject(Store storage store, uint256 lotteryId, address treasury_, address owner_) private {
        Lottery storage lottery = store.lotteries[lotteryId];
        DisputeInfo storage dispute = store.disputes[lotteryId];
        require(lottery.status == Status.Disputed && dispute.open, "No open dispute");
        _forfeitBond(store, lotteryId, treasury_ == address(0) ? owner_ : treasury_);
        Status restored = dispute.statusBefore;
        if (restored != Status.Drawn && restored != Status.Completed) restored = Status.Completed;
        lottery.status = restored;
        dispute.open = false;
        emit DisputeRejected(lotteryId, uint8(restored));
    }

    function _slash(Store storage store, uint256 lotteryId, uint256 amount, address treasury_) private {
        Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.status == Status.Disputed, "Not disputed");
        require(treasury_ != address(0), "Treasury not set");
        require(amount > 0 && amount <= lottery.stakeAmount, "Bad slash amount");
        lottery.stakeAmount -= amount;
        bool closed = lottery.stakeAmount == 0;
        if (closed) lottery.status = Status.Compensated;
        _returnBond(store, lotteryId);
        if (closed) store.disputes[lotteryId].open = false;
        lottery.stakeToken.safeTransfer(treasury_, amount);
        emit StakeSlashed(lotteryId, treasury_, amount);
    }

    function _refundRemaining(Store storage store, uint256 lotteryId) private {
        Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.status == Status.Disputed, "Not disputed");
        uint256 amount = lottery.stakeAmount;
        require(amount > 0, "No stake");
        _returnBond(store, lotteryId);
        lottery.stakeAmount = 0;
        lottery.status = Status.Compensated;
        store.disputes[lotteryId].open = false;
        lottery.stakeToken.safeTransfer(lottery.organizer, amount);
        emit RemainingStakeRefunded(lotteryId, lottery.organizer, amount);
    }

    function _cancel(Store storage store, uint256 lotteryId) private {
        Lottery storage lottery = store.lotteries[lotteryId];
        Status status = lottery.status;
        require(
            status == Status.Staked ||
                status == Status.SnapshotLocked ||
                status == Status.Drawing ||
                status == Status.Drawn ||
                status == Status.Disputed,
            "Cannot cancel"
        );
        if (status == Status.Drawing) _settleDraw(store, lotteryId);
        if (store.disputes[lotteryId].open) {
            _returnBond(store, lotteryId);
            store.disputes[lotteryId].open = false;
        }
        if (store.rootChallenges[lotteryId].open) {
            _returnChallengeBond(store, lotteryId);
            lottery.rootChallenged = false;
        }
        uint256 amount = lottery.stakeAmount;
        lottery.stakeAmount = 0;
        lottery.status = Status.Cancelled;
        if (amount > 0) lottery.stakeToken.safeTransfer(lottery.organizer, amount);
        emit LotteryCancelled(lotteryId, msg.sender, amount);
    }

    function _resolveRootChallenge(
        Store storage store,
        uint256 lotteryId,
        bool accept,
        bytes32 newRoot,
        uint256 newCount,
        string memory newURI,
        bytes32 newHash,
        address treasury_,
        address owner_
    ) private {
        RootChallenge storage challenge = store.rootChallenges[lotteryId];
        require(challenge.open, "No challenge");
        Lottery storage lottery = store.lotteries[lotteryId];
        require(lottery.status == Status.Staked, "Invalid status");
        challenge.open = false;
        lottery.rootChallenged = false;
        uint256 bond = challenge.bond;
        challenge.bond = 0;
        if (accept) {
            if (newRoot == bytes32(0)) {
                lottery.participantsRoot = bytes32(0);
                lottery.participantCount = 0;
                lottery.rosterURI = "";
                lottery.rosterHash = bytes32(0);
                lottery.snapshotTime = 0;
            } else {
                require(newCount >= lottery.winnerCount, "Not enough participants");
                require(newHash != bytes32(0), "Empty roster hash");
                require(bytes(newURI).length > 0 && bytes(newURI).length <= MAX_ROSTER_URI_BYTES, "Bad roster URI");
                lottery.participantsRoot = newRoot;
                lottery.participantCount = newCount;
                lottery.rosterURI = newURI;
                lottery.rosterHash = newHash;
                lottery.snapshotTime = block.timestamp;
            }
            lottery.stakeToken.safeTransfer(challenge.challenger, bond);
            emit DisputeBondReturned(lotteryId, challenge.challenger, bond);
        } else {
            address recipient = treasury_ == address(0) ? owner_ : treasury_;
            lottery.stakeToken.safeTransfer(recipient, bond);
            emit DisputeBondForfeited(lotteryId, challenge.challenger, recipient, bond);
        }
        emit RootChallengeResolved(lotteryId, accept, lottery.participantsRoot, lottery.participantCount);
    }

    function _returnBond(Store storage store, uint256 lotteryId) private {
        DisputeInfo storage dispute = store.disputes[lotteryId];
        uint256 bond = dispute.bond;
        if (bond == 0 || dispute.raiser == address(0)) return;
        dispute.bond = 0;
        store.lotteries[lotteryId].stakeToken.safeTransfer(dispute.raiser, bond);
        emit DisputeBondReturned(lotteryId, dispute.raiser, bond);
    }

    function _returnChallengeBond(Store storage store, uint256 lotteryId) private {
        RootChallenge storage challenge = store.rootChallenges[lotteryId];
        uint256 bond = challenge.bond;
        if (bond == 0 || challenge.challenger == address(0)) return;
        challenge.bond = 0;
        challenge.open = false;
        store.lotteries[lotteryId].stakeToken.safeTransfer(challenge.challenger, bond);
        emit DisputeBondReturned(lotteryId, challenge.challenger, bond);
    }

    function _forfeitBond(Store storage store, uint256 lotteryId, address to) private {
        DisputeInfo storage dispute = store.disputes[lotteryId];
        uint256 bond = dispute.bond;
        if (bond == 0 || dispute.raiser == address(0)) return;
        dispute.bond = 0;
        address recipient = to;
        store.lotteries[lotteryId].stakeToken.safeTransfer(recipient, bond);
        emit DisputeBondForfeited(lotteryId, dispute.raiser, recipient, bond);
    }

    function _settleDraw(Store storage store, uint256 lotteryId) private {
        uint256 requestId = store.lotteryVrfRequestId[lotteryId];
        if (requestId == 0 || store.vrfRequestSettled[requestId]) return;
        store.vrfRequestSettled[requestId] = true;
        if (store.pendingVrfRequests > 0) store.pendingVrfRequests -= 1;
    }

    function _pullExact(IERC20 token, address from, uint256 amount) private {
        uint256 beforeBal = token.balanceOf(address(this));
        token.safeTransferFrom(from, address(this), amount);
        require(token.balanceOf(address(this)) - beforeBal == amount, "Fee-on-transfer tokens not supported");
    }
}
