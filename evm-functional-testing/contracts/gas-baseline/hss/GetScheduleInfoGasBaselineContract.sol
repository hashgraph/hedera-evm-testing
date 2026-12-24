// SPDX-License-Identifier: Apache-2.0
pragma solidity >=0.4.9 <0.9.0;
pragma experimental ABIEncoderV2;

import "@hiero-ledger/hiero-contracts/schedule-service/HederaScheduleService.sol";
import "@hiero-ledger/hiero-contracts/common/HederaResponseCodes.sol";

/// Based on the HAPI baseline `GetScheduleInfo`, with an event for the token info it returns.
contract GetScheduleInfoGasBaselineContract is HederaScheduleService {
    event FungibleTokenInfoResult(int64 responseCode, IHederaTokenService.FungibleTokenInfo fungibleTokenInfo);
    event NonFungibleTokenInfoResult(int64 responseCode, IHederaTokenService.NonFungibleTokenInfo nonFungibleTokenInfo);

    function getFungibleCreateTokenInfo(address scheduleAddress) external returns (int64 responseCode, IHederaTokenService.FungibleTokenInfo memory fungibleTokenInfo) {
        (responseCode, fungibleTokenInfo) = getScheduledCreateFungibleTokenInfo(scheduleAddress);
        emit FungibleTokenInfoResult(responseCode, fungibleTokenInfo);
        if (responseCode != HederaResponseCodes.SUCCESS) {
            revert();
        }
        return (responseCode, fungibleTokenInfo);
    }

    function getNonFungibleCreateTokenInfo(address scheduleAddress) external returns (int64 responseCode, IHederaTokenService.NonFungibleTokenInfo memory nonFungibleTokenInfo) {
        (responseCode, nonFungibleTokenInfo) = getScheduledCreateNonFungibleTokenInfo(scheduleAddress);
        emit NonFungibleTokenInfoResult(responseCode, nonFungibleTokenInfo);
        if (responseCode != HederaResponseCodes.SUCCESS) {
            revert();
        }
        return (responseCode, nonFungibleTokenInfo);
    }
}
