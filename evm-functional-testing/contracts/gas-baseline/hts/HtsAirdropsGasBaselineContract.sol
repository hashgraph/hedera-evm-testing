// SPDX-License-Identifier: Apache-2.0
pragma solidity >=0.6.0 <0.9.0;
pragma experimental ABIEncoderV2;

import {IHederaTokenService} from "@hiero-ledger/hiero-contracts/token-service/IHederaTokenService.sol";
import "@hiero-ledger/hiero-contracts/token-service/IHRC904TokenFacade.sol";

/**
 * Based on the HAPI baseline `HtsGasBaselineContract` (hiero-consensus-node, gasbaseline), split by function group so
 * that each contract fits the code size limit. Every function is a pass-through of the call to the HTS system contract,
 * which also emits an event with the response code and the result, because the return data of a transaction is not in
 * its receipt (the ERC views, which are `view`, emit nothing). The bytecode defines the baselines: do not share these
 * contracts with other tests.
 */
contract HtsAirdropsGasBaselineContract {
    IHederaTokenService private constant HTS = IHederaTokenService(address(0x167));

    /// Setup only, not a baseline: the contract associates itself with a token it holds
    function associateSetupCall(address token) external {
        HTS.associateToken(address(this), token);
    }

    event AirdropTokensResult(int64 responseCode);
    event CancelAirdropsResult(int64 responseCode);
    event ClaimAirdropsResult(int64 responseCode);
    event RejectTokensResult(int64 responseCode);
    event CancelAirdropFTResult(int64 responseCode);
    event CancelAirdropNFTResult(int64 responseCode);
    event ClaimAirdropFTResult(int64 responseCode);
    event ClaimAirdropNFTResult(int64 responseCode);
    event RejectTokenFTResult(int64 responseCode);
    event RejectTokenNFTsResult(int64 responseCode);
    event RedirectForTokenResult(bytes result);

    function airdropTokensCall(IHederaTokenService.TokenTransferList[] memory tokenTransfers)
        external
        returns (int64 responseCode)
    {
        responseCode = IHederaTokenService(address(HTS)).airdropTokens(tokenTransfers);
        emit AirdropTokensResult(responseCode);
    }
    function cancelAirdropsCall(IHederaTokenService.PendingAirdrop[] memory pendingAirdrops)
        external
        returns (int64 responseCode)
    {
        responseCode = IHederaTokenService(address(HTS)).cancelAirdrops(pendingAirdrops);
        emit CancelAirdropsResult(responseCode);
    }
    function claimAirdropsCall(IHederaTokenService.PendingAirdrop[] memory pendingAirdrops)
        external
        returns (int64 responseCode)
    {
        responseCode = IHederaTokenService(address(HTS)).claimAirdrops(pendingAirdrops);
        emit ClaimAirdropsResult(responseCode);
    }
    function rejectTokensCall(address rejectingAddress, address[] memory ftTokens, IHederaTokenService.NftID[] memory nftIds)
        external
        returns (int64 responseCode)
    {
        responseCode = IHederaTokenService(address(HTS)).rejectTokens(rejectingAddress, ftTokens, nftIds);
        emit RejectTokensResult(responseCode);
    }
    function cancelAirdropFTCall(address token, address receiver) external returns (int64 responseCode) {
        responseCode = IHRC904TokenFacade(token).cancelAirdropFT(receiver);
        emit CancelAirdropFTResult(responseCode);
    }
    function cancelAirdropNFTCall(address token, address receiver, int64 serial)
        external
        returns (int64 responseCode)
    {
        responseCode = IHRC904TokenFacade(token).cancelAirdropNFT(receiver, serial);
        emit CancelAirdropNFTResult(responseCode);
    }
    function claimAirdropFTCall(address token, address sender) external returns (int64 responseCode) {
        responseCode = IHRC904TokenFacade(token).claimAirdropFT(sender);
        emit ClaimAirdropFTResult(responseCode);
    }
    function claimAirdropNFTCall(address token, address sender, int64 serial) external returns (int64 responseCode) {
        responseCode = IHRC904TokenFacade(token).claimAirdropNFT(sender, serial);
        emit ClaimAirdropNFTResult(responseCode);
    }
    function rejectTokenFTCall(address token) external returns (int64 responseCode) {
        responseCode = IHRC904TokenFacade(token).rejectTokenFT();
        emit RejectTokenFTResult(responseCode);
    }
    function rejectTokenNFTsCall(address token, int64[] memory serials) external returns (int64 responseCode) {
        responseCode = IHRC904TokenFacade(token).rejectTokenNFTs(serials);
        emit RejectTokenNFTsResult(responseCode);
    }
    function redirectForTokenCall(address token, bytes memory data) external returns (bytes memory) {
        (bool success, bytes memory result) =
            address(HTS).call(abi.encodeWithSelector(IHederaTokenService.redirectForToken.selector, token, data));
        require(success);
        emit RedirectForTokenResult(result);
        return result;
    }
}
