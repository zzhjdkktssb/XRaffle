// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {VRFCoordinatorV2_5Mock} from "@chainlink/contracts/src/v0.8/vrf/mocks/VRFCoordinatorV2_5Mock.sol";

/// @title MockVRFCoordinator
/// @notice Local-test wrapper around Chainlink's official VRFCoordinatorV2_5Mock.
/// @dev Constructor args are the official mock's base fee, gas price, and wei-per-unit-LINK.
contract MockVRFCoordinator is VRFCoordinatorV2_5Mock {
    constructor(uint96 baseFee, uint96 gasPrice, int256 weiPerUnitLink)
        VRFCoordinatorV2_5Mock(baseFee, gasPrice, weiPerUnitLink)
    {}

    /// @notice Most recently issued request id (s_nextRequestId starts at 1 and is incremented on request).
    function lastRequestId() external view returns (uint256) {
        return s_nextRequestId - 1;
    }
}
