// SPDX-License-Identifier: Apache-2.0
pragma solidity >=0.4.9 <0.9.0;
pragma experimental ABIEncoderV2;

import "@hiero-ledger/hiero-contracts/schedule-service/HederaScheduleService.sol";
import "@hiero-ledger/hiero-contracts/common/HederaResponseCodes.sol";

/// Based on the HAPI baseline `HRC755Contract`, with an event for each response code.
contract HRC755GasBaselineContract is HederaScheduleService {
    event ScheduleAuthorized(int64 responseCode);
    event ScheduleSigned(int64 responseCode);

    function authorizeScheduleCall(address schedule) external returns (int64 responseCode)
    {
        (responseCode) = HederaScheduleService.authorizeSchedule(schedule);
        emit ScheduleAuthorized(responseCode);
        require(responseCode == HederaResponseCodes.SUCCESS, "Authorize schedule failed");
    }

    function signScheduleCall(address schedule, bytes memory signatureMap) external returns (int64 responseCode) {
        (responseCode) = HederaScheduleService.signSchedule(schedule, signatureMap);
        emit ScheduleSigned(responseCode);
        require(responseCode == HederaResponseCodes.SUCCESS, "Sign schedule failed");
    }
}
