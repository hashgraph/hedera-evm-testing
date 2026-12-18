// SPDX-License-Identifier: Apache-2.0
pragma solidity >=0.6.0 <0.9.0;
pragma experimental ABIEncoderV2;

import "./IHederaTokenService.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import "@hiero-ledger/hiero-contracts/token-service/IHRC719.sol";
import {IHederaTokenService as IHederaTokenServiceV2} from "@hiero-ledger/hiero-contracts/token-service/IHederaTokenService.sol";

/**
 * Based on the HAPI baseline `HtsGasBaselineContract` (hiero-consensus-node, gasbaseline), split by function group so
 * that each contract fits the code size limit. Every function is a pass-through of the call to the HTS system contract,
 * which also emits an event with the response code and the result, because the return data of a transaction is not in
 * its receipt (the ERC views, which are `view`, emit nothing). The bytecode defines the baselines: do not share these
 * contracts with other tests.
 */
contract HtsDispatchGasBaselineContract {
    IHederaTokenService private constant HTS = IHederaTokenService(address(0x167));

    event MintTokenResult(int64 responseCode, uint64 newTotalSupply, int64[] serialNumbers);
    event BurnTokenResult(int64 responseCode, uint64 newTotalSupply);
    event AssociateTokenResult(int64 responseCode);
    event DissociateTokenResult(int64 responseCode);
    event AssociateTokensResult(int64 responseCode);
    event DissociateTokensResult(int64 responseCode);
    event Hrc719AssociateResult(int64 responseCode);
    event Hrc719DissociateResult(int64 responseCode);
    event UpdateFungibleTokenCustomFeesResult(int64 responseCode);
    event UpdateNonFungibleTokenCustomFeesResult(int64 responseCode);
    event ApproveResult(int64 responseCode);
    event ApproveNFTResult(int64 responseCode);
    event SetApprovalForAllResult(int64 responseCode);
    event Erc20ApproveResult(bool result);
    event FreezeTokenResult(int64 responseCode);
    event UnfreezeTokenResult(int64 responseCode);
    event GrantTokenKycResult(int64 responseCode);
    event RevokeTokenKycResult(int64 responseCode);
    event PauseTokenResult(int64 responseCode);
    event UnpauseTokenResult(int64 responseCode);
    event WipeTokenAccountResult(int64 responseCode);
    event WipeTokenAccountNFTResult(int64 responseCode);
    event DeleteTokenResult(int64 responseCode);
    event UpdateTokenInfoResult(int64 responseCode);
    event UpdateTokenExpiryInfoResult(int64 responseCode);
    event UpdateTokenKeysResult(int64 responseCode);

    function mintTokenCall(address token, uint64 amount, bytes[] memory metadata)
        external
        returns (int64 responseCode, uint64 newTotalSupply, int64[] memory serialNumbers)
    {
        (responseCode, newTotalSupply, serialNumbers) = HTS.mintToken(token, amount, metadata);
        emit MintTokenResult(responseCode, newTotalSupply, serialNumbers);
    }
    function burnTokenCall(address token, uint64 amount, int64[] memory serialNumbers)
        external
        returns (int64 responseCode, uint64 newTotalSupply)
    {
        (responseCode, newTotalSupply) = HTS.burnToken(token, amount, serialNumbers);
        emit BurnTokenResult(responseCode, newTotalSupply);
    }
    function associateTokenCall(address account, address token) external returns (int64 responseCode) {
        responseCode = HTS.associateToken(account, token);
        emit AssociateTokenResult(responseCode);
    }
    function dissociateTokenCall(address account, address token) external returns (int64 responseCode) {
        responseCode = HTS.dissociateToken(account, token);
        emit DissociateTokenResult(responseCode);
    }
    function associateTokensCall(address account, address[] memory tokens) external returns (int64 responseCode) {
        responseCode = HTS.associateTokens(account, tokens);
        emit AssociateTokensResult(responseCode);
    }
    function dissociateTokensCall(address account, address[] memory tokens) external returns (int64 responseCode) {
        responseCode = HTS.dissociateTokens(account, tokens);
        emit DissociateTokensResult(responseCode);
    }
    function hrc719AssociateCall(address token) external returns (int64 responseCode) {
        responseCode = int64(int256(IHRC719(token).associate()));
        emit Hrc719AssociateResult(responseCode);
    }
    function hrc719DissociateCall(address token) external returns (int64 responseCode) {
        responseCode = int64(int256(IHRC719(token).dissociate()));
        emit Hrc719DissociateResult(responseCode);
    }
    function updateFungibleTokenCustomFeesCall(
        address token,
        IHederaTokenServiceV2.FixedFee[] memory fixedFees,
        IHederaTokenServiceV2.FractionalFee[] memory fractionalFees
    ) external returns (int64 responseCode) {
        responseCode = IHederaTokenServiceV2(address(0x167)).updateFungibleTokenCustomFees(token, fixedFees, fractionalFees);
        emit UpdateFungibleTokenCustomFeesResult(responseCode);
    }
    function updateNonFungibleTokenCustomFeesCall(
        address token,
        IHederaTokenServiceV2.FixedFee[] memory fixedFees,
        IHederaTokenServiceV2.RoyaltyFee[] memory royaltyFees
    ) external returns (int64 responseCode) {
        responseCode = IHederaTokenServiceV2(address(0x167)).updateNonFungibleTokenCustomFees(token, fixedFees, royaltyFees);
        emit UpdateNonFungibleTokenCustomFeesResult(responseCode);
    }
    function approveCall(address token, address spender, uint256 amount) external returns (int64 responseCode) {
        responseCode = HTS.approve(token, spender, amount);
        emit ApproveResult(responseCode);
    }
    function approveNFTCall(address token, address approved, uint256 serialNumber)
        external
        returns (int64 responseCode)
    {
        responseCode = IHederaTokenServiceV2(address(HTS)).approveNFT(token, approved, serialNumber);
        emit ApproveNFTResult(responseCode);
    }
    function setApprovalForAllCall(address token, address operator, bool approved)
        external
        returns (int64 responseCode)
    {
        responseCode = HTS.setApprovalForAll(token, operator, approved);
        emit SetApprovalForAllResult(responseCode);
    }
    function erc20ApproveCall(address token, address spender, uint256 amount) external returns (bool result) {
        result = IERC20(token).approve(spender, amount);
        emit Erc20ApproveResult(result);
    }
    function erc721ApproveCall(address token, address to, uint256 tokenId) external {
        IERC721(token).approve(to, tokenId);
    }
    function erc721SetApprovalForAllCall(address token, address operator, bool approved) external {
        IERC721(token).setApprovalForAll(operator, approved);
    }
    function freezeTokenCall(address token, address account) external returns (int64 responseCode) {
        responseCode = HTS.freezeToken(token, account);
        emit FreezeTokenResult(responseCode);
    }
    function unfreezeTokenCall(address token, address account) external returns (int64 responseCode) {
        responseCode = HTS.unfreezeToken(token, account);
        emit UnfreezeTokenResult(responseCode);
    }
    function grantTokenKycCall(address token, address account) external returns (int64 responseCode) {
        responseCode = HTS.grantTokenKyc(token, account);
        emit GrantTokenKycResult(responseCode);
    }
    function revokeTokenKycCall(address token, address account) external returns (int64 responseCode) {
        responseCode = HTS.revokeTokenKyc(token, account);
        emit RevokeTokenKycResult(responseCode);
    }
    function pauseTokenCall(address token) external returns (int64 responseCode) {
        responseCode = HTS.pauseToken(token);
        emit PauseTokenResult(responseCode);
    }
    function unpauseTokenCall(address token) external returns (int64 responseCode) {
        responseCode = HTS.unpauseToken(token);
        emit UnpauseTokenResult(responseCode);
    }
    function wipeTokenAccountCall(address token, address account, uint32 amount) external returns (int64 responseCode) {
        responseCode = HTS.wipeTokenAccount(token, account, amount);
        emit WipeTokenAccountResult(responseCode);
    }
    function wipeTokenAccountNFTCall(address token, address account, int64[] memory serialNumbers)
        external
        returns (int64 responseCode)
    {
        responseCode = HTS.wipeTokenAccountNFT(token, account, serialNumbers);
        emit WipeTokenAccountNFTResult(responseCode);
    }
    function deleteTokenCall(address token) external returns (int64 responseCode) {
        responseCode = HTS.deleteToken(token);
        emit DeleteTokenResult(responseCode);
    }
    function updateTokenInfoCall(address token, IHederaTokenService.HederaToken memory tokenInfo)
        external
        returns (int64 responseCode)
    {
        responseCode = HTS.updateTokenInfo(token, tokenInfo);
        emit UpdateTokenInfoResult(responseCode);
    }
    function updateTokenExpiryInfoCall(address token, IHederaTokenService.Expiry memory expiryInfo)
        external
        returns (int64 responseCode)
    {
        responseCode = HTS.updateTokenExpiryInfo(token, expiryInfo);
        emit UpdateTokenExpiryInfoResult(responseCode);
    }
    function updateTokenKeysCall(address token, IHederaTokenService.TokenKey[] memory keys)
        external
        returns (int64 responseCode)
    {
        responseCode = HTS.updateTokenKeys(token, keys);
        emit UpdateTokenKeysResult(responseCode);
    }
}
