// SPDX-License-Identifier: Apache-2.0
pragma solidity >=0.6.0 <0.9.0;
pragma experimental ABIEncoderV2;

import "./IHederaTokenService.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import "@openzeppelin/contracts/token/ERC721/extensions/IERC721Metadata.sol";
import "@hiero-ledger/hiero-contracts/token-service/IHRC719.sol";
import {IHederaTokenService as IHederaTokenServiceV2} from "@hiero-ledger/hiero-contracts/token-service/IHederaTokenService.sol";

/**
 * Based on the HAPI baseline `HtsGasBaselineContract` (hiero-consensus-node, gasbaseline), split by function group so
 * that each contract fits the code size limit. Every function is a pass-through of the call to the HTS system contract,
 * which also emits an event with the response code and the result, because the return data of a transaction is not in
 * its receipt (the ERC views, which are `view`, emit nothing). The bytecode defines the baselines: do not share these
 * contracts with other tests.
 */
contract HtsViewsGasBaselineContract {
    IHederaTokenService private constant HTS = IHederaTokenService(address(0x167));

    event IsFrozenResult(int64 responseCode, bool frozen);
    event IsKycResult(int64 responseCode, bool kycGranted);
    event AllowanceResult(int64 responseCode, uint256 amount);
    event GetApprovedResult(int64 responseCode, address approved);
    event IsApprovedForAllResult(int64 responseCode, bool approved);
    event GetTokenCustomFeesResult(int64 responseCode, IHederaTokenService.FixedFee[] fixedFees, IHederaTokenService.FractionalFee[] fractionalFees, IHederaTokenService.RoyaltyFee[] royaltyFees);
    event GetTokenDefaultFreezeStatusResult(int64 responseCode, bool defaultFreezeStatus);
    event GetTokenDefaultKycStatusResult(int64 responseCode, bool defaultKycStatus);
    event GetTokenExpiryInfoResult(int64 responseCode, IHederaTokenService.Expiry expiry);
    event GetFungibleTokenInfoResult(int64 responseCode, IHederaTokenService.FungibleTokenInfo fungibleTokenInfo);
    event GetTokenInfoResult(int64 responseCode, IHederaTokenService.TokenInfo tokenInfo);
    event GetTokenKeyResult(int64 responseCode, IHederaTokenService.KeyValue key);
    event GetNonFungibleTokenInfoResult(int64 responseCode, IHederaTokenService.NonFungibleTokenInfo nonFungibleTokenInfo);
    event IsTokenResult(int64 responseCode, bool isToken);
    event GetTokenTypeResult(int64 responseCode, int32 tokenType);
    event Hrc719IsAssociatedResult(bool result);

    function isFrozenCall(address token, address account) external returns (int64 responseCode, bool frozen) {
        (responseCode, frozen) = HTS.isFrozen(token, account);
        emit IsFrozenResult(responseCode, frozen);
    }
    function isKycCall(address token, address account) external returns (int64 responseCode, bool kycGranted) {
        (responseCode, kycGranted) = HTS.isKyc(token, account);
        emit IsKycResult(responseCode, kycGranted);
    }
    function allowanceCall(address token, address owner, address spender)
        external
        returns (int64 responseCode, uint256 amount)
    {
        (responseCode, amount) = HTS.allowance(token, owner, spender);
        emit AllowanceResult(responseCode, amount);
    }
    function getApprovedCall(address token, uint256 serialNumber)
        external
        returns (int64 responseCode, address approved)
    {
        (responseCode, approved) = IHederaTokenServiceV2(address(0x167)).getApproved(token, serialNumber);
        emit GetApprovedResult(responseCode, approved);
    }
    function isApprovedForAllCall(address token, address owner, address operator)
        external
        returns (int64 responseCode, bool approved)
    {
        (responseCode, approved) = HTS.isApprovedForAll(token, owner, operator);
        emit IsApprovedForAllResult(responseCode, approved);
    }
    function getTokenCustomFeesCall(address token)
        external
        returns (
            int64 responseCode,
            IHederaTokenService.FixedFee[] memory fixedFees,
            IHederaTokenService.FractionalFee[] memory fractionalFees,
            IHederaTokenService.RoyaltyFee[] memory royaltyFees
        )
    {
        (responseCode, fixedFees, fractionalFees, royaltyFees) = HTS.getTokenCustomFees(token);
        emit GetTokenCustomFeesResult(responseCode, fixedFees, fractionalFees, royaltyFees);
    }
    function getTokenDefaultFreezeStatusCall(address token)
        external
        returns (int64 responseCode, bool defaultFreezeStatus)
    {
        (responseCode, defaultFreezeStatus) = HTS.getTokenDefaultFreezeStatus(token);
        emit GetTokenDefaultFreezeStatusResult(responseCode, defaultFreezeStatus);
    }
    function getTokenDefaultKycStatusCall(address token) external returns (int64 responseCode, bool defaultKycStatus) {
        (responseCode, defaultKycStatus) = HTS.getTokenDefaultKycStatus(token);
        emit GetTokenDefaultKycStatusResult(responseCode, defaultKycStatus);
    }
    function getTokenExpiryInfoCall(address token)
        external
        returns (int64 responseCode, IHederaTokenService.Expiry memory expiry)
    {
        (responseCode, expiry) = HTS.getTokenExpiryInfo(token);
        emit GetTokenExpiryInfoResult(responseCode, expiry);
    }
    function getFungibleTokenInfoCall(address token)
        external
        returns (int64 responseCode, IHederaTokenService.FungibleTokenInfo memory fungibleTokenInfo)
    {
        (responseCode, fungibleTokenInfo) = HTS.getFungibleTokenInfo(token);
        emit GetFungibleTokenInfoResult(responseCode, fungibleTokenInfo);
    }
    function getTokenInfoCall(address token)
        external
        returns (int64 responseCode, IHederaTokenService.TokenInfo memory tokenInfo)
    {
        (responseCode, tokenInfo) = HTS.getTokenInfo(token);
        emit GetTokenInfoResult(responseCode, tokenInfo);
    }
    function getTokenKeyCall(address token, uint256 keyType)
        external
        returns (int64 responseCode, IHederaTokenService.KeyValue memory key)
    {
        (responseCode, key) = HTS.getTokenKey(token, keyType);
        emit GetTokenKeyResult(responseCode, key);
    }
    function getNonFungibleTokenInfoCall(address token, int64 serialNumber)
        external
        returns (int64 responseCode, IHederaTokenService.NonFungibleTokenInfo memory nonFungibleTokenInfo)
    {
        (responseCode, nonFungibleTokenInfo) = HTS.getNonFungibleTokenInfo(token, serialNumber);
        emit GetNonFungibleTokenInfoResult(responseCode, nonFungibleTokenInfo);
    }
    function isTokenCall(address token) external returns (int64 responseCode, bool isToken) {
        (responseCode, isToken) = HTS.isToken(token);
        emit IsTokenResult(responseCode, isToken);
    }
    function getTokenTypeCall(address token) external returns (int64 responseCode, int32 tokenType) {
        (responseCode, tokenType) = HTS.getTokenType(token);
        emit GetTokenTypeResult(responseCode, tokenType);
    }
    function erc20NameCall(address token) external view returns (string memory) {
        return IERC20Metadata(token).name();
    }
    function erc20SymbolCall(address token) external view returns (string memory) {
        return IERC20Metadata(token).symbol();
    }
    function erc20DecimalsCall(address token) external view returns (uint8) {
        return IERC20Metadata(token).decimals();
    }
    function erc20TotalSupplyCall(address token) external view returns (uint256) {
        return IERC20Metadata(token).totalSupply();
    }
    function erc20BalanceOfCall(address token, address account) external view returns (uint256) {
        return IERC20Metadata(token).balanceOf(account);
    }
    function erc20AllowanceCall(address token, address owner, address spender) external view returns (uint256) {
        return IERC20Metadata(token).allowance(owner, spender);
    }
    function erc721TokenUriCall(address token, uint256 tokenId) external view returns (string memory) {
        return IERC721Metadata(token).tokenURI(tokenId);
    }
    function erc721OwnerOfCall(address token, uint256 tokenId) external view returns (address) {
        return IERC721Metadata(token).ownerOf(tokenId);
    }
    function erc721GetApprovedCall(address token, uint256 tokenId) external view returns (address) {
        return IERC721Metadata(token).getApproved(tokenId);
    }
    function erc721IsApprovedForAllCall(address token, address owner, address operator)
        external
        view
        returns (bool)
    {
        return IERC721Metadata(token).isApprovedForAll(owner, operator);
    }
    function hrc719IsAssociatedCall(address token) external returns (bool result) {
        result = IHRC719(token).isAssociated();
        emit Hrc719IsAssociatedResult(result);
    }
}
