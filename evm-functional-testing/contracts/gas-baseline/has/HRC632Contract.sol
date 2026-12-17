// SPDX-License-Identifier: Apache-2.0
pragma solidity >=0.6.0 <0.9.0;
pragma experimental ABIEncoderV2;

import "./HederaAccountService.sol";
import "./IHederaAccountService.sol";
import "./HederaResponseCodes.sol";

/// Copy of the HAPI baseline `HRC632Contract` (hiero-consensus-node, gasbaseline). Each function emits an event with
/// the response code and the result of the system contract, because the return data of a transaction is not in its
/// receipt. The bytecode defines the baselines: do not share this contract with other tests.
contract HRC632Contract is HederaAccountService {
    event HbarAllowanceResult(int64 responseCode, int256 amount);
    event HbarApproveResult(int64 responseCode);
    event EvmAddressAliasResult(int64 responseCode, address evmAddressAlias);
    event HederaAccountNumAliasResult(int64 responseCode, address accountNumAlias);
    event IsValidAliasResult(bool response);
    event IsAuthorizedRawResult(bool result);
    event IsAuthorizedResult(int64 responseCode, bool result);

    receive() external payable {}

    function hbarAllowanceCall(address owner, address spender) external returns (int64 responseCode, int256 amount)
    {
        (responseCode, amount) = HederaAccountService.hbarAllowance(owner, spender);
        emit HbarAllowanceResult(responseCode, amount);
        require(responseCode == HederaResponseCodes.SUCCESS, "Hbar allowance failed");
    }

    function hbarApproveCall(address owner, address spender, int256 amount) external returns (int64 responseCode)
    {
        responseCode = HederaAccountService.hbarApprove(owner, spender, amount);
        emit HbarApproveResult(responseCode);
        require(responseCode == HederaResponseCodes.SUCCESS, "Hbar approve failed");
    }

    function getEvmAddressAliasCall(address accountNumAlias) external
        returns (int64 responseCode, address evmAddressAlias) {
        (responseCode, evmAddressAlias) = HederaAccountService.getEvmAddressAlias(accountNumAlias);
        emit EvmAddressAliasResult(responseCode, evmAddressAlias);
        require(responseCode == HederaResponseCodes.SUCCESS, "getEvmAddressAlias failed");
    }

    function getHederaAccountNumAliasCall(address evmAddressAlias) external
        returns (int64 responseCode, address accountNumAlias) {
        (responseCode, accountNumAlias) = HederaAccountService.getHederaAccountNumAlias(evmAddressAlias);
        emit HederaAccountNumAliasResult(responseCode, accountNumAlias);
        require(responseCode == HederaResponseCodes.SUCCESS, "getHederaAccountNumAlias failed");
    }

    function isValidAliasCall(address addr) external returns (bool response) {
        (response) = HederaAccountService.isValidAlias(addr);
        emit IsValidAliasResult(response);
    }

    function isAuthorizedRawCall(address account, bytes memory messageHash, bytes memory signature) external
        returns (bool result) {
        result = HederaAccountService.isAuthorizedRaw(account, messageHash, signature);
        emit IsAuthorizedRawResult(result);
    }

    function isAuthorizedCall(address account, bytes memory message, bytes memory signature) external
    returns (bool result) {
        int64 responseCode;
        (responseCode, result) = HederaAccountService.isAuthorized(account, message, signature);
        emit IsAuthorizedResult(responseCode, result);
        require(responseCode == HederaResponseCodes.SUCCESS, "isAuthorized failed");
    }
}
