// SPDX-License-Identifier: Apache-2.0
pragma solidity >=0.6.0 <0.9.0;
pragma experimental ABIEncoderV2;

import {IHederaTokenService} from "@hiero-ledger/hiero-contracts/token-service/IHederaTokenService.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721.sol";

/// The classic `cryptoTransfer(TokenTransferList[])`: the package interface has only the V2 form, and the classic one has
/// structs without `isApproval`, so it has types of its own.
interface IClassicCryptoTransfer {
    struct AccountAmount {
        address accountID;
        int64 amount;
    }

    struct NftTransfer {
        address senderAccountID;
        address receiverAccountID;
        int64 serialNumber;
    }

    struct TokenTransferList {
        address token;
        AccountAmount[] transfers;
        NftTransfer[] nftTransfers;
    }

    function cryptoTransfer(TokenTransferList[] memory tokenTransfers) external returns (int64 responseCode);
}

/**
 * Based on the HAPI baseline `HtsGasBaselineContract` (hiero-consensus-node, gasbaseline), split by function group so
 * that each contract fits the code size limit. Every function is a pass-through of the call to the HTS system contract,
 * which also emits an event with the response code and the result, because the return data of a transaction is not in
 * its receipt (the ERC views, which are `view`, emit nothing). The bytecode defines the baselines: do not share these
 * contracts with other tests.
 */
contract HtsTransfersGasBaselineContract {
    IHederaTokenService private constant HTS = IHederaTokenService(address(0x167));

    /// Setup only, not a baseline: the contract associates itself with a token it sends
    function associateSetupCall(address token) external {
        HTS.associateToken(address(this), token);
    }

    event CryptoTransferResult(int64 responseCode);
    event CryptoTransferV2Result(int64 responseCode);
    event TransferTokensResult(int64 responseCode);
    event TransferTokenResult(int64 responseCode);
    event TransferNFTsResult(int64 responseCode);
    event TransferNFTResult(int64 responseCode);
    event TransferFromResult(int64 responseCode);
    event TransferFromNFTResult(int64 responseCode);
    event Erc20TransferResult(bool result);
    event Erc20TransferFromResult(bool result);

    function cryptoTransferCall(IClassicCryptoTransfer.TokenTransferList[] memory tokenTransfers)
        external
        returns (int64 responseCode)
    {
        responseCode = IClassicCryptoTransfer(address(HTS)).cryptoTransfer(tokenTransfers);
        emit CryptoTransferResult(responseCode);
    }
    function cryptoTransferV2Call(
        IHederaTokenService.TransferList memory transferList,
        IHederaTokenService.TokenTransferList[] memory tokenTransfers
    ) external returns (int64 responseCode) {
        responseCode = HTS.cryptoTransfer(transferList, tokenTransfers);
        emit CryptoTransferV2Result(responseCode);
    }
    function transferTokensCall(address token, address[] memory accountIds, int64[] memory amounts)
        external
        returns (int64 responseCode)
    {
        responseCode = HTS.transferTokens(token, accountIds, amounts);
        emit TransferTokensResult(responseCode);
    }
    function transferTokenCall(address token, address sender, address recipient, int64 amount)
        external
        returns (int64 responseCode)
    {
        responseCode = HTS.transferToken(token, sender, recipient, amount);
        emit TransferTokenResult(responseCode);
    }
    function transferNFTsCall(
        address token,
        address[] memory senders,
        address[] memory receivers,
        int64[] memory serialNumbers
    ) external returns (int64 responseCode) {
        responseCode = HTS.transferNFTs(token, senders, receivers, serialNumbers);
        emit TransferNFTsResult(responseCode);
    }
    function transferNFTCall(address token, address sender, address recipient, int64 serialNumber)
        external
        returns (int64 responseCode)
    {
        responseCode = HTS.transferNFT(token, sender, recipient, serialNumber);
        emit TransferNFTResult(responseCode);
    }
    function transferFromCall(address token, address from, address to, uint256 amount)
        external
        returns (int64 responseCode)
    {
        responseCode = IHederaTokenService(address(HTS)).transferFrom(token, from, to, amount);
        emit TransferFromResult(responseCode);
    }
    function transferFromNFTCall(address token, address from, address to, uint256 serialNumber)
        external
        returns (int64 responseCode)
    {
        responseCode = IHederaTokenService(address(HTS)).transferFromNFT(token, from, to, serialNumber);
        emit TransferFromNFTResult(responseCode);
    }
    function erc20TransferCall(address token, address to, uint256 amount) external returns (bool result) {
        result = IERC20(token).transfer(to, amount);
        emit Erc20TransferResult(result);
    }
    function erc20TransferFromCall(address token, address from, address to, uint256 amount) external returns (bool result) {
        result = IERC20(token).transferFrom(from, to, amount);
        emit Erc20TransferFromResult(result);
    }
    function erc721TransferFromCall(address token, address from, address to, uint256 tokenId) external {
        IERC721(token).transferFrom(from, to, tokenId);
    }
}
