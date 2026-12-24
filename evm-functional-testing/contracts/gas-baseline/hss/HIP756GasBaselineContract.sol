// SPDX-License-Identifier: Apache-2.0
pragma solidity >=0.4.9 <0.9.0;
pragma experimental ABIEncoderV2;

import "@hiero-ledger/hiero-contracts/schedule-service/HederaScheduleService.sol";
import "@hiero-ledger/hiero-contracts/common/HederaResponseCodes.sol";
import "@hiero-ledger/hiero-contracts/token-service/IHederaTokenService.sol";
import "@hiero-ledger/hiero-contracts/token-service/KeyHelper.sol";

/// Based on the HAPI baseline `HIP756Contract` (only the functions of the baseline), with an event for the result.
contract HIP756GasBaselineContract is HederaScheduleService, KeyHelper {
    event ScheduleCreated(int64 responseCode, address scheduleAddress);

    function scheduleCreateFT(address autoRenew, address treasury) external payable returns (int64 responseCode, address scheduleAddress) {
        IHederaTokenService.HederaToken memory token;
        token.treasury = treasury;
        IHederaTokenService.Expiry memory expiry;
        expiry.autoRenewAccount = autoRenew;
        token.expiry = expiry;

        token.name = "test";
        token.symbol = "TTT";

        bytes memory tokenCreateBytes = abi.encodeWithSelector(IHederaTokenService.createFungibleToken.selector, token, 1000, 10);
        (responseCode, scheduleAddress) = scheduleNative(address(0x167), tokenCreateBytes, address(this));
        emit ScheduleCreated(responseCode, scheduleAddress);
        if (responseCode != HederaResponseCodes.SUCCESS) {
            revert("Failed to schedule");
        }
    }

    function scheduleCreateNFT(address autoRenew, address treasury) external payable returns (int64 responseCode, address scheduleAddress) {
        IHederaTokenService.HederaToken memory token;
        token.name = "nft";
        token.symbol = "nft";
        token.treasury = address(treasury);
        IHederaTokenService.Expiry memory expiry;
        expiry.autoRenewAccount = autoRenew;
        token.expiry = expiry;
        token.tokenKeys = new IHederaTokenService.TokenKey[](1);
        IHederaTokenService.TokenKey memory tokenSupplyKey = KeyHelper.getSingleKey(KeyHelper.KeyType.SUPPLY, KeyHelper.KeyValueType.CONTRACT_ID, address(this));
        token.tokenKeys[0] = tokenSupplyKey;
        bytes memory tokenCreateBytes = abi.encodeWithSelector(IHederaTokenService.createNonFungibleToken.selector, token);
        (responseCode, scheduleAddress) = scheduleNative(address(0x167), tokenCreateBytes, address(this));
        emit ScheduleCreated(responseCode, scheduleAddress);
        if (responseCode != HederaResponseCodes.SUCCESS) {
            revert("Failed to schedule");
        }
    }

    // Setup of the `getScheduledCreate*TokenInfo` baselines, not a function of the HAPI baseline: the token create of
    // `scheduleCreateFT` and `scheduleCreateNFT` has no expiry, which the info functions of the consensus node need.
    function scheduleCreateFTWithExpiry(address autoRenew, address treasury) external returns (int64 responseCode, address scheduleAddress) {
        IHederaTokenService.HederaToken memory token;
        token.treasury = treasury;
        IHederaTokenService.Expiry memory expiry;
        expiry.second = int64(uint64(block.timestamp + 7_000_000));
        expiry.autoRenewAccount = autoRenew;
        token.expiry = expiry;
        token.name = "test";
        token.symbol = "TTT";
        bytes memory tokenCreateBytes = abi.encodeWithSelector(IHederaTokenService.createFungibleToken.selector, token, 1000, 10);
        (responseCode, scheduleAddress) = scheduleNative(address(0x167), tokenCreateBytes, address(this));
        emit ScheduleCreated(responseCode, scheduleAddress);
        if (responseCode != HederaResponseCodes.SUCCESS) {
            revert("Failed to schedule");
        }
    }

    function scheduleCreateNFTWithExpiry(address autoRenew, address treasury) external returns (int64 responseCode, address scheduleAddress) {
        IHederaTokenService.HederaToken memory token;
        token.name = "nft";
        token.symbol = "nft";
        token.treasury = address(treasury);
        IHederaTokenService.Expiry memory expiry;
        expiry.second = int64(uint64(block.timestamp + 7_000_000));
        expiry.autoRenewAccount = autoRenew;
        token.expiry = expiry;
        token.tokenKeys = new IHederaTokenService.TokenKey[](1);
        token.tokenKeys[0] = KeyHelper.getSingleKey(KeyHelper.KeyType.SUPPLY, KeyHelper.KeyValueType.CONTRACT_ID, address(this));
        bytes memory tokenCreateBytes = abi.encodeWithSelector(IHederaTokenService.createNonFungibleToken.selector, token);
        (responseCode, scheduleAddress) = scheduleNative(address(0x167), tokenCreateBytes, address(this));
        emit ScheduleCreated(responseCode, scheduleAddress);
        if (responseCode != HederaResponseCodes.SUCCESS) {
            revert("Failed to schedule");
        }
    }
}
