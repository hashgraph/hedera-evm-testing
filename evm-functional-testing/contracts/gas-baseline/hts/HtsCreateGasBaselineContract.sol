// SPDX-License-Identifier: Apache-2.0
pragma solidity >=0.6.0 <0.9.0;
pragma experimental ABIEncoderV2;

import {IHederaTokenService} from "@hiero-ledger/hiero-contracts/token-service/IHederaTokenService.sol";


/**
 * Based on the HAPI baseline `HtsGasBaselineContract` (hiero-consensus-node, gasbaseline), split by function group so
 * that each contract fits the code size limit. Every function is a pass-through of the call to the HTS system contract,
 * which also emits an event with the response code and the result, because the return data of a transaction is not in
 * its receipt (the ERC views, which are `view`, emit nothing). The bytecode defines the baselines: do not share these
 * contracts with other tests.
 */
contract HtsCreateGasBaselineContract {
    IHederaTokenService private constant HTS = IHederaTokenService(address(0x167));

    event CreateFungibleTokenResult(int64 responseCode, address tokenAddress);
    event CreateFungibleTokenWithCustomFeesResult(int64 responseCode, address tokenAddress);
    event CreateNonFungibleTokenResult(int64 responseCode, address tokenAddress);
    event CreateNonFungibleTokenWithCustomFeesResult(int64 responseCode, address tokenAddress);

    function createFungibleTokenCall(
        IHederaTokenService.HederaToken memory token,
        int64 initialTotalSupply,
        int32 decimals
    ) external payable returns (int64 responseCode, address tokenAddress) {
        (responseCode, tokenAddress) = HTS.createFungibleToken{value: msg.value}(token, initialTotalSupply, decimals);
        emit CreateFungibleTokenResult(responseCode, tokenAddress);
    }
    function createFungibleTokenWithCustomFeesCall(
        IHederaTokenService.HederaToken memory token,
        int64 initialTotalSupply,
        int32 decimals,
        IHederaTokenService.FixedFee[] memory fixedFees,
        IHederaTokenService.FractionalFee[] memory fractionalFees
    ) external payable returns (int64 responseCode, address tokenAddress) {
        (responseCode, tokenAddress) = HTS.createFungibleTokenWithCustomFees{value: msg.value}(
            token, initialTotalSupply, decimals, fixedFees, fractionalFees
        );
        emit CreateFungibleTokenWithCustomFeesResult(responseCode, tokenAddress);
    }
    function createNonFungibleTokenCall(IHederaTokenService.HederaToken memory token)
        external
        payable
        returns (int64 responseCode, address tokenAddress)
    {
        (responseCode, tokenAddress) = HTS.createNonFungibleToken{value: msg.value}(token);
        emit CreateNonFungibleTokenResult(responseCode, tokenAddress);
    }
    function createNonFungibleTokenWithCustomFeesCall(
        IHederaTokenService.HederaToken memory token,
        IHederaTokenService.FixedFee[] memory fixedFees,
        IHederaTokenService.RoyaltyFee[] memory royaltyFees
    ) external payable returns (int64 responseCode, address tokenAddress) {
        (responseCode, tokenAddress) = HTS.createNonFungibleTokenWithCustomFees{value: msg.value}(token, fixedFees, royaltyFees);
        emit CreateNonFungibleTokenWithCustomFeesResult(responseCode, tokenAddress);
    }
}
