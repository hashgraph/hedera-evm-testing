// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.10;

import "@hiero-ledger/hiero-contracts/schedule-service/HederaScheduleService.sol";
import "@hiero-ledger/hiero-contracts/common/HederaResponseCodes.sol";
import "@hiero-ledger/hiero-contracts/schedule-service/IHRC1215ScheduleFacade.sol";

/// Based on the HAPI baseline `HIP1215Contract` (hiero-consensus-node, gasbaseline), on the HederaScheduleService of
/// the hiero-contracts package. Each non-view function emits an
/// event with the response code and the result of the system contract, because the return data of a transaction is not
/// in its receipt. The bytecode defines the baselines: do not share this contract with other tests.
contract HIP1215GasBaselineContract is HederaScheduleService {
    event ScheduleCreated(int64 responseCode, address scheduleAddress);
    event ScheduleDeleted(int64 responseCode);

    uint256 internal constant SCHEDULE_GAS_LIMIT = 2_000_000;
    uint256 internal constant HAS_SCHEDULE_CAPACITY_GAS_LIMIT = 10_000;

    function scheduleCallExample(uint256 expiryShift)
    external returns (int64 responseCode, address scheduleAddress) {
        uint256 expirySecond = block.timestamp + expiryShift;
        // callData bytes for calling 'hasScheduleCapacity' on 'expirySecond' + 10 minutes time
        bytes memory hasScheduleCapacityBytes = abi.encodeWithSelector(IHRC1215.hasScheduleCapacity.selector, expirySecond + 600, HAS_SCHEDULE_CAPACITY_GAS_LIMIT);
        // schedule call
        (responseCode, scheduleAddress) = scheduleCall(HSS, expirySecond, SCHEDULE_GAS_LIMIT, 0, hasScheduleCapacityBytes);
        emit ScheduleCreated(responseCode, scheduleAddress);
        if (responseCode != HederaResponseCodes.SUCCESS) {
            revert("Failed to schedule");
        }
    }

    function scheduleCallWithPayerExample(address payer, uint256 expiryShift)
    external returns (int64 responseCode, address scheduleAddress) {
        uint256 expirySecond = block.timestamp + expiryShift;
        bytes memory hasScheduleCapacityBytes = abi.encodeWithSelector(IHRC1215.hasScheduleCapacity.selector, expirySecond + 600, HAS_SCHEDULE_CAPACITY_GAS_LIMIT);
        (responseCode, scheduleAddress) = scheduleCallWithPayer(HSS, payer, expirySecond, SCHEDULE_GAS_LIMIT, 0, hasScheduleCapacityBytes);
        emit ScheduleCreated(responseCode, scheduleAddress);
        if (responseCode != HederaResponseCodes.SUCCESS) {
            revert("Failed to schedule");
        }
    }

    function executeCallOnPayerSignatureExample(address payer, uint256 expiryShift)
    external returns (int64 responseCode, address scheduleAddress) {
        uint256 expirySecond = block.timestamp + expiryShift;
        bytes memory hasScheduleCapacityBytes = abi.encodeWithSelector(IHRC1215.hasScheduleCapacity.selector, expirySecond + 600, HAS_SCHEDULE_CAPACITY_GAS_LIMIT);
        (responseCode, scheduleAddress) = executeCallOnPayerSignature(HSS, payer, expirySecond, SCHEDULE_GAS_LIMIT, 0, hasScheduleCapacityBytes);
        emit ScheduleCreated(responseCode, scheduleAddress);
        if (responseCode != HederaResponseCodes.SUCCESS) {
            revert("Failed to schedule");
        }
    }

    function deleteScheduleExample(address scheduleAddress) external returns (int64 responseCode) {
        (responseCode) = deleteSchedule(scheduleAddress);
        emit ScheduleDeleted(responseCode);
        if (responseCode != HederaResponseCodes.SUCCESS) {
            revert("Failed to delete schedule");
        }
    }

    function deleteScheduleProxyExample(address scheduleAddress) external returns (int64 responseCode) {
        (responseCode) = IHRC1215ScheduleFacade(scheduleAddress).deleteSchedule();
        emit ScheduleDeleted(responseCode);
        if (responseCode != HederaResponseCodes.SUCCESS) {
            revert("Failed to delete schedule");
        }
    }

    function hasScheduleCapacityExample(uint256 expiryShift) view external returns (bool hasCapacity) {
        uint256 expirySecond = block.timestamp + expiryShift;
        return hasScheduleCapacity(expirySecond, SCHEDULE_GAS_LIMIT);
    }
}
