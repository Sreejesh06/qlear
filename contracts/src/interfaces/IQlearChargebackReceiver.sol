// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IQlearChargebackReceiver
/// @notice Optional callback implemented by treasuries to record returned SLA chargeback funds.
interface IQlearChargebackReceiver {
    function onChargebackRefund(uint256 noteId, bytes32 orderId, uint256 amount) external;
}
