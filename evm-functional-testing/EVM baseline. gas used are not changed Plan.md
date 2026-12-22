# Plan: EVM baseline function tests (issue 2)

Issue: https://github.com/hiero-ledger/hiero-consensus-node/issues/28748

ADR: System Contracts Gas Estimation Before Execution, Feature Slicing, SC team, issue 2: "EVM baseline: gas used are
not changed". Before any production change, pin the exact `gasUsed` and the record contents of every system contract
function (HAS/HSS/HTS/Exchange Rate/PRNG) with sufficient gas, including the `ClassicCreatesCall` tinybar surcharge.

The HAPI baseline (issue 1, #28340, `hiero-consensus-node`, `com.hedera.services.bdd.suites.contract.gasbaseline`)
already pins the consensus node records, including the insufficient-gas ones. This suite pins what an Ethereum client
sees through the standard JSON-RPC API, and what the mirror node shows for the same call.

## Ground rules

- Function tests only, no negative or attack tests.
- Each test sends a normal Ethereum transaction through the relay, with Hardhat/ethers, that reaches the target system
  contract.
- **Sufficient gas only.** The insufficient-gas outcome is pinned by the HAPI baseline (issue 1).
- The baseline is recorded on unchanged consensus node code (the `CONSENSUS_NODE_VERSION` of
  `.github/network-versions.env`, or a local build of `main` before issue 3).

## Decisions

- **Execution is plain Ethereum.** The call under test is a normal transaction sent with Hardhat/ethers through the
  relay (an `EthereumTransaction` on the consensus node). No Hedera SDK and no Hedera-specific calls in the execution.
- **The Hedera SDK is allowed for setup only:** for example an account with an ED25519 key, or the creation and
  signatures of a schedule. Setup that can be done with ethers is done with ethers.
- **Calls go through a contract or a facade (proxy) address, as in the HAPI baseline:**
  - a calling contract that calls the system contract address (`0x167`, `0x16a`, `0x16b`, `0x168`, `0x169`)
  - the token address (ERC-20, ERC-721, HRC-719, HRC-904)
  - the account address (IHRC632, IHRC904)
  - the schedule address (IHRC755)
  - Direct calls from an EOA to a system contract address are not covered, the same as in the HAPI baseline.
- **Views are sent as transactions.** A `view` function called with ethers becomes an `eth_call`. The mirror node
  simulates that call itself, so it never reaches the consensus node and has no receipt or `gasUsed`. Views are sent with
  `wrapper.fn.send(...)`, so they run on the consensus node like any other call.
- **One test per function, with two checks of the same call** (see "What is pinned"):
  - **ETH check:** only the standard Ethereum JSON-RPC API, through ethers.
  - **MN check:** the mirror node REST API, for the fields only Hedera shows (the system contract action gas, the child
    transactions).
  - One transaction and one setup for both checks, so they can't disagree because of different state.

  ```js
  it("mintToken", async () => {
    const tx = await wrapper.mintToken(token, 1, [], GAS_LIMIT_2_000_000);
    await checkEth(tx, "hts/mint-token");          // standard JSON-RPC
    await checkMirrorNode(tx.hash, "hts/mint-token"); // mirror node REST
  });
  ```
- **One case per function:** a gas limit of 2,000,000 (`GAS_LIMIT_2_000_000` in `utils/constants.js`).
  - The default `contracts.maxRefundPercentOfGasLimit` is 100, and `local/*.properties` don't override it, so
    `gasUsed` is the real gas, not 80% of the limit.
- **Calling contracts: copy the HAPI wrapper contracts** (`HtsGasBaselineContract`, and the HAS/HSS contracts of the
  coverage table) into `contracts/gas-baseline/`, so the function list matches the HAPI coverage one to one.
  - **Events:** each non-view function of the copied contracts emits an event with the response code and the result of
    the system contract, because the return data of a transaction isn't in its receipt.
  - Hardhat compiles them with the repository settings (solc 0.8.30, optimizer 500 runs, `cancun`), so the gas differs
    from the HAPI baseline. That's expected: each suite has its own baseline.
  - The bytecode defines the baselines, so these contracts aren't shared with other tests. A change of the compiler
    settings in `hardhat.config.js` means re-recording.
- **Setup per group, isolated tests.** Each `describe` (one per area of the coverage table) creates its contracts,
  tokens and accounts in `before`, as the HAPI test classes do. Within a group, a function that changes state its record
  shows (the supply, freeze, KYC, pause, a pending airdrop) gets a token or a serial of its own, so the order of the
  tests doesn't matter and one failure doesn't hide the others.
- **One sender.** All calls under test are sent from one ECDSA account (funded by an hbar transfer from the operator), so the sender is the same in every run. The key is `gasBaselineSenderKey` of the `solo` network in `hardhat.config.js`. Each test that needs a spender creates its own, so the tests don't share an allowance.

## What is pinned, per function

### ETH check

Only the standard Ethereum JSON-RPC API, through ethers:

| Source | Fields |
|---|---|
| `eth_getTransactionReceipt` | `status`, `gasUsed − intrinsic gas` (see below), `type`, the number of `logs` and the sizes of their topics and data |
| Events of the calling contract | The response code and the result the system contract returned |
| `eth_getBalance` of the calling contract before and after the call | For `ClassicCreatesCall`: the value kept by the network (the tinybar surcharge), apart from the gas, which the sender pays |

- **`gasUsed − intrinsic gas`.** The intrinsic gas is 21,000 plus 4 gas for each zero byte and 16 gas for each non-zero
  byte of the call data. Token and account addresses in the call data change from run to run, so the raw `gasUsed`
  does too. The harness computes the intrinsic gas from the transaction `data` and pins the rest, which is the gas of
  the calling contract and the system contract. (The EIP-7623 call-data floor doesn't apply: the execution gas of
  these calls is far above it.)
- **Masked:** block numbers and hashes, transaction hashes, addresses, and the returned values that change from run to
  run (Exchange Rate conversions, PRNG bytes, addresses derived from keys).
- **Fees and gas that vary are normalised**, so a rerun on the same or a new network gives the same snapshot:
  - Fees are not pinned. The sender is charged the fee, so the transfers to the system accounts (0.0.1000 and below)
    are dropped, and the same fee is added back to the sender's transfer. What is left is the value moved by the call.
  - The action `gas` of the top call is the gas limit minus the intrinsic gas, so the intrinsic gas is added back. The `gas` of a nested call is masked: it is all but 1/64 of the gas left, which differs by 1 with the call data. Its `gas_used` is pinned.
  - Addresses (contract, accounts, spenders) in events are masked, and every account or token id is masked.
- **Setup that makes the call repeatable.** The call under test sees the same state on every run. A test that changes
  state (an allowance, the automatic associations) starts from a new account (a new spender), or first sets the opposite
  value (`setUnlimitedAutomaticAssociations(false)` before `true`), because the sender lives as long as the network.
- **Not visible:** the gas of the system contract call alone and the child records (the MN check covers them). A change of the system contract gas still shows in `gasUsed − intrinsic gas`.

### MN check

Read from the mirror node after the call (wait with `Async.waitForCondition` until the result is there):

| Source | Fields |
|---|---|
| `GET /contracts/results/{hash}` | `result`, `status`, `error_message`, `gas_limit`, `gas_used`, `gas_consumed`, `amount`, the size of `call_result`, the number of `logs` and the sizes of their topics and data |
| `GET /contracts/results/{hash}/actions` | Per action: `call_depth`, `call_operation_type`, `call_type`, `result_data_type`, `gas`, `gas_used`, `value`. The action to the system contract address pins its own `gas_used` directly. |
| `GET /transactions/{transactionId}` | The parent and child transactions (`nonce` > 0): `name`, `result`, `transfers` amounts. For `ClassicCreatesCall` this shows the tinybar surcharge as a separate hbar transfer, apart from the gas. |

- **Masked:** timestamps, hashes, transaction ids, entity ids and EVM addresses, fees (they depend on the gas price and
  the exchange rate), and the returned values that change from run to run.
- **Kept:** every gas value (`gas_used`, `gas_consumed`, the action `gas_used`), statuses, and the shape of the records.
  `gas_used` includes the intrinsic gas, so it is pinned minus the intrinsic gas, as in the ETH check. The action
  `gas_used` of the system contract is always kept as it is.

## q1,

- `test/gas-baseline/utils/gas-baseline.js` with two functions:
  - `checkEth(tx, baseline)`: uses only `ethers` (`provider.getTransactionReceipt`, `provider.getBalance`, the events
    of the receipt).
  - `checkMirrorNode(hash, baseline)`: uses `utils/mirror-node.js`, extended with `getContractResultActions(hash)` and
    `getTransaction(transactionId)`.
- One baseline file per function, `test/gas-baseline/baselines/<area>/<function>.json`, with an `eth` part and a `mirror_node`
  part, so a function has one snapshot to re-record.
- `GAS_BASELINE_RECORD=true` writes the snapshot instead of comparing, as in the HAPI baseline.
- On a mismatch it writes the actual snapshot next to the baseline (ignored by git) and fails with a diff.

## Coverage

The same functions as the HAPI baseline (#28340). Baseline names are the HAPI ones. "SDK setup" marks the functions
whose setup needs the Hedera SDK.

### HAS (`0x16a`)

| Baseline | Function | Called through |
|---|---|---|
| `has/is-authorized-raw-ecdsa` | `isAuthorizedRaw` | `HRC632Contract.isAuthorizedRawCall` (the sender signs with ethers) |
| `has/is-authorized-ecdsa` | `isAuthorized` | `HRC632Contract.isAuthorizedCall` |
| `has/hbar-allowance` | `hbarAllowance(owner,spender)` | `HRC632Contract.hbarAllowanceCall` |
| `has/hbar-approve` | `hbarApprove(owner,spender,amount)` | `HRC632Contract.hbarApproveCall` |
| `has/hbar-allowance-proxy` | `hbarAllowance(spender)` | the account address (IHRC632), sent by the account |
| `has/hbar-approve-proxy` | `hbarApprove(spender,amount)` | the account address (IHRC632), sent by the account |
| `has/get-evm-address-alias` | `getEvmAddressAlias` | `HRC632Contract.getEvmAddressAliasCall` |
| `has/get-hedera-account-num-alias` | `getHederaAccountNumAlias` | `HRC632Contract.getHederaAccountNumAliasCall` |
| `has/is-valid-alias` | `isValidAlias` | `HRC632Contract.isValidAliasCall` |
| `has/set-unlimited-automatic-associations` | `setUnlimitedAutomaticAssociations` | the account address (IHRC904), sent by the account |

### HSS (`0x16b`)

The flags `contracts.systemContract.scheduleService.scheduleCall.enabled` and `scheduleNative.enabled` are `true` by
default, and `local/application.properties` doesn't change them.

| Baseline | Function | Called through |
|---|---|---|
| `hss/schedule-call` | `scheduleCall` | `HIP1215Contract.scheduleCallExample` |
| `hss/schedule-call-with-payer` | `scheduleCallWithPayer` | `HIP1215Contract.scheduleCallWithPayerExample` |
| `hss/execute-call-on-payer-signature` | `executeCallOnPayerSignature` | `HIP1215Contract.executeCallOnPayerSignatureExample` |
| `hss/delete-schedule` | `deleteSchedule(address)` | `HIP1215Contract` |
| `hss/delete-schedule-proxy` | `deleteSchedule()` | `HIP1215Contract`, through the schedule address |
| `hss/has-schedule-capacity` | `hasScheduleCapacity` | `HIP1215Contract.hasScheduleCapacityExample` |
| `hss/authorize-schedule` | `authorizeSchedule` | `HRC755Contract.authorizeScheduleCall` |
| `hss/sign-schedule` | `signSchedule(address,bytes)` | `HRC755Contract.signScheduleCall` (the payer, an ECDSA account, signs the schedule message with ethers) |
| `hss/sign-schedule-proxy` | `signSchedule()` | the schedule address (IHRC755), sent by the account whose signature the schedule needs (SDK setup: the schedule) |
| `hss/schedule-native` | `scheduleNative` | `HIP756Contract.scheduleCreateFT` |
| `hss/get-scheduled-fungible-token-info` | `getScheduledCreateFungibleTokenInfo` | `GetScheduleInfo.getFungibleCreateTokenInfo` |
| `hss/get-scheduled-non-fungible-token-info` | `getScheduledCreateNonFungibleTokenInfo` | `GetScheduleInfo.getNonFungibleCreateTokenInfo` |

Setup notes (found while recording):

- A payer of a schedule is a funded ECDSA account that has sent one transaction. The first transfer to a new address
  creates a hollow account (no key yet), which the schedule functions don't accept.
- The treasury and the auto renew account of a scheduled token create are SDK accounts (ED25519 key, no alias): the
  token create doesn't accept the long-zero address of an account that has an alias, and every schedule gets accounts
  of its own (an identical schedule is rejected).
- `getScheduledCreate*TokenInfo` throws on the consensus node when the scheduled token create has no expiry, which is the
  case of `HIP756Contract.scheduleCreateFT/NFT`. Their setup uses `scheduleCreateFTWithExpiry/NFTWithExpiry` (added to the
  copy, not a function of the baseline). `scheduleNative` itself is pinned with the unchanged `scheduleCreateFT`.
- Copied contracts whose name is also used by another test (`HIP1215Contract`) are loaded by their full path.

### HTS (`0x167`), all through the `HtsGasBaselineContract` wrappers unless the token address is named

HTS setup notes: the HAPI `HtsGasBaselineContract` is 31 KB, over the 24 KB code size limit, so it is split by group
into `HtsViewsGasBaselineContract`, `HtsTokenManagementGasBaselineContract`, `HtsTransfersGasBaselineContract`,
`HtsCreateGasBaselineContract` and `HtsAirdropsGasBaselineContract` (`contracts/gas-baseline/hts/`), with an event for
every non-view function. Every interface comes from the dependencies, so the suite tests what users compile against:
`IHederaTokenService` (the types are `int64`/`int32`, and `cryptoTransfer` is the V2 form), HRC-719 and HRC-904 from
`@hiero-ledger/hiero-contracts`, and ERC-20 and ERC-721 from OpenZeppelin. The one exception is the classic
`cryptoTransfer(TokenTransferList[])`, which the package does not have: `IClassicCryptoTransfer`, a one-function
interface inside `HtsTransfersGasBaselineContract`, keeps that selector pinned (row `hts/transfers/crypto-transfer`).
Tokens are created with the SDK, with the operator as treasury and holder of every key
(`utils/hts-fixtures.js`). Deploying a wrapper needs a 5,000,000 gas limit (code deposit).

Transfers setup notes: the wrapper contract is the sender of the tokens and the spender of the allowances. It associates
itself with each token through the setup-only `associateSetupCall`, and holds 10 hbar for the custom fees and the V2
transfers of hbar. Every test has tokens of its own and a receiver of its own: an SDK account (no alias, the key of
the operator) already associated with the token, or with unlimited auto-associations for the `auto-association` rows, or
a new random address for the `lazy-creation` rows. The owners of the `transfer-from` rows are SDK accounts that
approve the contract (taken by its number, from the mirror node). The classic `cryptoTransfer` has its own structs
without `isApproval` (`IClassicCryptoTransfer`), so the classic selector is the one that is pinned.

Create setup notes: the wrapper contract is the treasury, the supply key and the auto renew account of the new token (no
expiry second), and each call sends 30 hbar (0 for `insufficient-value`). The ETH check pins `extra.keptTinybars`: the
value sent minus the change of the balance of the contract (`eth_getBalance` before and after), which is the surcharge
the network keeps (about 1 hbar, 2 hbar with custom fees; 0 when the dispatch is preempted). The surcharge goes to a
system account, so the MN check does not show it separately: it shows the rest of the value as the hbar transfer from
the sender to the contract. `create-fungible-token-insufficient-value` ends with `INSUFFICIENT_TX_FEE`, as the row intends.
`create-fungible-token-key-selects-no-key` is not preempted on `v0.80.0-rc.1`: the key is ignored and the token is
created (SUCCESS). Since hiero-consensus-node#28187 (on `main`, not in `v0.80.0-rc.1`) it fails with
`INVALID_KEY_ENCODING`, which the row intends: when the consensus node is bumped past it, expect
`{ responseCode: "38", childResult: "INVALID_KEY_ENCODING" }` and re-record.

Airdrops setup notes: the wrapper contract sends, cancels, claims and rejects, and holds 50 hbar for the fee of the airdrops it
sends. A contract deployed by ethers has unlimited automatic associations, so an airdrop to it is delivered at once and
there is nothing to claim: this wrapper is created with the SDK (`ContractCreateFlow`, 0 automatic associations). Each test has
a token of its own (rejecting a fungible token rejects the whole balance) and a receiver of its own (an SDK account without
free auto-associations, so that the airdrop stays pending). The airdrops that the contract claims are sent by the
operator before the contract is associated with the token, and the contract is the sender of the ones it cancels. The token of
`redirect-for-token-name` has a fixed name, because the result of `name()` is in the event.

Token management setup notes: the wrapper contract is the key of the tokens (supply, freeze, KYC, pause, wipe, fee schedule),
so its calls are signed by the contract. A key can only be changed to the contract if the token already has it, so
a token is created with the operator's key, set up (mint, grant KYC, freeze...), then `useContractKeys` switches the
key. A token that the contract updates or deletes has a threshold admin key (the operator or the contract). The custom
fee collector is the operator by its alias address (an account with an alias is not taken by its long-zero address).
The contract itself is the owner of what it approves and the account it associates.

**Views** (sent as transactions):

| Baseline | Function |
|---|---|
| `hts/views/is-token` | `isToken` |
| `hts/views/get-token-type` | `getTokenType` |
| `hts/views/get-token-info` | `getTokenInfo` |
| `hts/views/get-fungible-token-info` | `getFungibleTokenInfo` |
| `hts/views/get-non-fungible-token-info` | `getNonFungibleTokenInfo` |
| `hts/views/get-token-custom-fees` | `getTokenCustomFees` |
| `hts/views/get-token-default-freeze-status` | `getTokenDefaultFreezeStatus` |
| `hts/views/get-token-default-kyc-status` | `getTokenDefaultKycStatus` |
| `hts/views/get-token-expiry-info` | `getTokenExpiryInfo` |
| `hts/views/get-token-key` | `getTokenKey` |
| `hts/views/is-frozen` | `isFrozen` |
| `hts/views/is-kyc` | `isKyc` |
| `hts/views/allowance` | `allowance(token,owner,spender)` |
| `hts/views/get-approved` | `getApproved(token,serial)` |
| `hts/views/is-approved-for-all` | `isApprovedForAll(token,owner,operator)` |
| `hts/views/erc20-name` | ERC-20 `name` (token address) |
| `hts/views/erc20-symbol` | ERC-20 `symbol` (token address) |
| `hts/views/erc20-decimals` | ERC-20 `decimals` (token address) |
| `hts/views/erc20-total-supply` | ERC-20 `totalSupply` (token address) |
| `hts/views/erc20-balance-of` | ERC-20 `balanceOf` (token address) |
| `hts/views/erc20-allowance` | ERC-20 `allowance` (token address) |
| `hts/views/erc721-owner-of` | ERC-721 `ownerOf` (token address) |
| `hts/views/erc721-token-uri` | ERC-721 `tokenURI` (token address) |
| `hts/views/erc721-get-approved` | ERC-721 `getApproved` (token address) |
| `hts/views/erc721-is-approved-for-all` | ERC-721 `isApprovedForAll` (token address) |
| `hts/views/hrc719-is-associated` | HRC-719 `isAssociated` (token address) |

**Supply, approvals and token management (`hts/token-management/`, the `hts/dispatch/` of the HAPI baseline):**

| Baseline | Function |
|---|---|
| `hts/token-management/mint-token` | `mintToken` (fungible) |
| `hts/token-management/mint-nft` | `mintToken` (NFT) |
| `hts/token-management/burn-token` | `burnToken` (fungible) |
| `hts/token-management/burn-nft` | `burnToken` (NFT) |
| `hts/token-management/associate-token` | `associateToken` |
| `hts/token-management/associate-tokens` | `associateTokens` |
| `hts/token-management/dissociate-token` | `dissociateToken` |
| `hts/token-management/dissociate-tokens` | `dissociateTokens` |
| `hts/token-management/hrc719-associate` | HRC-719 `associate` (token address) |
| `hts/token-management/hrc719-dissociate` | HRC-719 `dissociate` (token address) |
| `hts/token-management/approve` | `approve` |
| `hts/token-management/approve-nft` | `approveNFT` |
| `hts/token-management/set-approval-for-all` | `setApprovalForAll` |
| `hts/token-management/erc20-approve` | ERC-20 `approve` (token address) |
| `hts/token-management/erc721-approve` | ERC-721 `approve` (token address) |
| `hts/token-management/erc721-set-approval-for-all` | ERC-721 `setApprovalForAll` (token address) |
| `hts/token-management/wipe-token-account` | `wipeTokenAccount` |
| `hts/token-management/wipe-token-account-nft` | `wipeTokenAccountNFT` |
| `hts/token-management/freeze-token` | `freezeToken` |
| `hts/token-management/unfreeze-token` | `unfreezeToken` |
| `hts/token-management/grant-token-kyc` | `grantTokenKyc` |
| `hts/token-management/revoke-token-kyc` | `revokeTokenKyc` |
| `hts/token-management/pause-token` | `pauseToken` |
| `hts/token-management/unpause-token` | `unpauseToken` |
| `hts/token-management/delete-token` | `deleteToken` |
| `hts/token-management/update-token-info` | `updateTokenInfo` |
| `hts/token-management/update-token-expiry-info` | `updateTokenExpiryInfo` |
| `hts/token-management/update-token-keys` | `updateTokenKeys` |
| `hts/token-management/update-fungible-token-custom-fees` | `updateFungibleTokenCustomFees` |
| `hts/token-management/update-non-fungible-token-custom-fees` | `updateNonFungibleTokenCustomFees` |

**Transfers:**

| Baseline | Function |
|---|---|
| `hts/transfers/crypto-transfer` | `cryptoTransfer` (V1) |
| `hts/transfers/crypto-transfer-v2` | `cryptoTransfer` (V2, with hbar) |
| `hts/transfers/crypto-transfer-v2-lazy-creation` | `cryptoTransfer` (V2, hbar to a new address) |
| `hts/transfers/transfer-tokens` | `transferTokens` |
| `hts/transfers/transfer-token` | `transferToken` |
| `hts/transfers/transfer-token-auto-association` | `transferToken` (receiver with free auto-associations) |
| `hts/transfers/transfer-token-custom-fees` | `transferToken` (fixed hbar fee) |
| `hts/transfers/transfer-token-lazy-creation` | `transferToken` (to a new address) |
| `hts/transfers/transfer-nfts` | `transferNFTs` |
| `hts/transfers/transfer-nft` | `transferNFT` |
| `hts/transfers/transfer-nft-custom-fees` | `transferNFT` (fixed hbar fee) |
| `hts/transfers/transfer-from` | `transferFrom` |
| `hts/transfers/transfer-from-nft` | `transferFromNFT` |
| `hts/transfers/erc20-transfer` | ERC-20 `transfer` (token address) |
| `hts/transfers/erc20-transfer-auto-association` | ERC-20 `transfer` (receiver with free auto-associations) |
| `hts/transfers/erc20-transfer-from` | ERC-20 `transferFrom` (token address) |
| `hts/transfers/erc721-transfer-from` | ERC-721 `transferFrom` (token address) |
| `hts/transfers/erc721-transfer-from-auto-association` | ERC-721 `transferFrom` (receiver with free auto-associations) |

**Create** (`0x167` V1 selectors, payable; pins the surcharge):

| Baseline | Function |
|---|---|
| `hts/create/create-fungible-token` | `createFungibleToken` |
| `hts/create/create-fungible-token-with-custom-fees` | `createFungibleTokenWithCustomFees` |
| `hts/create/create-non-fungible-token` | `createNonFungibleToken` |
| `hts/create/create-non-fungible-token-with-custom-fees` | `createNonFungibleTokenWithCustomFees` |
| `hts/create/create-fungible-token-insufficient-value` | `createFungibleToken` with too little value (preempted dispatch) |
| `hts/create/create-fungible-token-key-selects-no-key` | `createFungibleToken` with a key that selects no key (SUCCESS on `v0.80.0-rc.1`, preempted since #28187) |

**Airdrops and redirect:**

| Baseline | Function |
|---|---|
| `hts/airdrops/airdrop-token` | `airdropTokens` (fungible) |
| `hts/airdrops/airdrop-nft` | `airdropTokens` (NFT) |
| `hts/airdrops/airdrop-token-auto-association` | `airdropTokens` (receiver with free auto-associations) |
| `hts/airdrops/cancel-airdrops` | `cancelAirdrops` |
| `hts/airdrops/claim-airdrops` | `claimAirdrops` |
| `hts/airdrops/reject-tokens` | `rejectTokens` |
| `hts/airdrops/cancel-airdrop-ft` | HRC-904 `cancelAirdropFT` (token address) |
| `hts/airdrops/cancel-airdrop-nft` | HRC-904 `cancelAirdropNFT` (token address) |
| `hts/airdrops/claim-airdrop-ft` | HRC-904 `claimAirdropFT` (token address) |
| `hts/airdrops/claim-airdrop-nft` | HRC-904 `claimAirdropNFT` (token address) |
| `hts/airdrops/reject-token-ft` | HRC-904 `rejectTokenFT` (token address) |
| `hts/airdrops/reject-token-nfts` | HRC-904 `rejectTokenNFTs` (token address) |
| `hts/airdrops/redirect-for-token-name` | `redirectForToken` (call data of `name()`) |
| `hts/airdrops/redirect-for-token-approve` | `redirectForToken` (call data of `approve`) |

### Exchange Rate (`0x168`) and PRNG (`0x169`)

| Baseline | Function | Called through |
|---|---|---|
| `exchange-rate/tinybars-to-tinycents` | `tinybarsToTinycents` | `ExchangeRateSystemContract.approxUsdValue` (package, sends 1 hbar) |
| `exchange-rate/tinycents-to-tinybars` | `tinycentsToTinybars` | `ExchangeRateSystemContract.gatedAccess` (package, toll 1 cent, sends 1 hbar) |
| `prng/get-pseudorandom-seed` | `getPseudorandomSeed` | `PrngSystemContract.getPseudorandomSeed` (package, emits the seed, masked) |

### Facades named by the issue

The issue lists the IHRC906 account facade and the IHRC1215 schedule facade. The HAPI baseline has no separate
functions for them, so they map to rows above, and no new baselines are added:

- IHRC906 (`hbarAllowance(spender)`, `hbarApprove(spender,amount)`) is `has/hbar-allowance-proxy` and
  `has/hbar-approve-proxy`.
- IHRC1215 (`deleteSchedule()` on the schedule address) is `hss/delete-schedule-proxy`.

## Not covered

- The insufficient-gas cases (pinned by the HAPI baseline).
- The `0x16c` variants and the V2/V3 selectors (a separate backlog issue).
- CLPR (`0x16e`) and the verifier contracts (`0x16f`, `0x170`, `0x171`, `0x173`).
- PRNG and Exchange Rate called with a value (rejected before the system contract runs).

## Resolved questions

1. **`eth_estimateGas`: not pinned.** It runs the mirror node's own copy of the execution code, not the consensus
   node's, so it doesn't show a change on the consensus node.
2. **`gas_consumed` is pinned too**, as the issue asks, next to `gas_used`. The mirror node computes it, so a
   difference can come from the mirror node, not only from the consensus node.
3. **CI: added at the end.** Once all functions are recorded, the suite is added to `evm-functional-testing.yaml`.
4. **No `debug_traceTransaction`.** The gas of the system contract alone is pinned by the MN check (the action
   `gas_used`), so the relay debug API isn't enabled.

## Order of work

1. Harness, the sender, and HAS (start with `isAuthorizedRaw`).
2. HSS.
3. HTS: views, token management, transfers, create, airdrops and redirect.
4. Exchange Rate and PRNG.

For each area: copy the calling contracts (with events), write the `describe` with its setup, record the baselines on
unchanged code (`./test.sh solo start`, then
`GAS_BASELINE_RECORD=true npx hardhat test --network solo test/gas-baseline/...`), and tick the rows off.

## Definition of done

- Every row of the coverage tables has a test and a recorded baseline (`eth` and `mirror_node` parts).
- The baselines are recorded on unchanged consensus node code.
- The final run of the whole suite is done by the issue owner.
- The suite runs in CI (`evm-functional-testing.yaml`).

## TODO

- **Consensus node version of CI.** Done: `.github/network-versions.env` has consensus node `v0.80.0-rc.1` (the
  stable version), mirror node `0.169.1`, relay `0.83.2` (Block Node and Solo unchanged), and all the baselines are
  recorded on it. The baselines are the same as on `main` (`0.81.0-SNAPSHOT`) except
  `create-fungible-token-key-selects-no-key` (see the create setup notes). The mirror node `grpc` needs more memory than
  the chart default on 0.169.1 (`local/mn-values.yaml`). To do: check the Block Node pairing of the hash migration run.
- **Expected response code per test.** Done: the harness asserts, before it records or compares, that the transaction
  did not revert, that every `responseCode` in the events is SUCCESS (22) and that every child transaction is SUCCESS;
  a test of a call that fails on purpose passes `expected: { responseCode, childResult }` (the preempted creation with too little value).
- **Pin the bytecode of the contracts.** A change of a wrapper contract (also its setup-only functions), of the compiler
  settings or of a dependency changes the gas of the pinned functions. Pin the keccak of the runtime bytecode of each
  contract (`baselines/contracts.json`), so that such a change fails with "contract X changed, re-record" instead of
  many gas differences.
- **A separate fee collector and airdrop sender** (decided: do it). The custom fees of `hts/token-management` and
  `hts/transfers` are collected by the operator, and the airdrops that `hts/airdrops` claims are sent by the operator,
  which works only because the operator has an ECDSA alias (passed by its alias address). Use SDK accounts without
  an alias (passed by their long-zero address) instead, then re-record the 7 baselines: the 2 custom fee updates, the
  2 transfers with fees and the 3 claims.
