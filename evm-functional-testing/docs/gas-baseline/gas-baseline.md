# Gas baseline of the system contracts

## Overview

These tests pin the gas used and the records of every function of the system contracts (HAS `0x16a`, HSS `0x16b`,
HTS `0x167`, Exchange Rate `0x168`, PRNG `0x169`), so that a change of the consensus node that changes what a user pays
or sees fails a test ([hiero-consensus-node#28748](https://github.com/hiero-ledger/hiero-consensus-node/issues/28748)).
They are the EVM side of the HAPI gas baseline of the consensus node (`suites/contract/gasbaseline`), with the same 119
baselines.

Each function is called once, with enough gas (2,000,000), as a transaction of one fixed sender, and is checked twice:

- **ETH check**: the standard Ethereum JSON-RPC API only (through ethers): receipt status and type, `gasUsed` above
  the intrinsic gas, the shape of the logs, and the decoded events of the calling contract (the response code and the
  result of the system contract).
- **MN check**: the mirror node REST API: the contract result, the actions (the gas used by the system contract call
  itself), and the parent and child transactions with their results and transfers.

## Run Tests

The tests need a local network with a mirror node (see [Run Solo](../../README.md#run-solo)).

```sh
# compare with the baselines
npx hardhat test test/gas-baseline/*.test.js --network solo

# one area
npx hardhat test test/gas-baseline/hts-transfers.test.js --network solo
```

| Variable                     | Effect                                                                        |
|------------------------------|-------------------------------------------------------------------------------|
| `GAS_BASELINE_RECORD=true`   | Writes the baselines instead of comparing them                                |
| `GAS_BASELINE_DEBUG=true`    | Prints the raw mirror node data of each call                                  |

## Baselines

The baselines are in `test/gas-baseline/baselines/<area>/<function>.json`, one file per function, with an `eth` and a
`mirror_node` part. When a test fails, its message lists every value that differs, in both parts, with its path
(e.g. `mirror_node.actions[1].gas_used: 29468 -> 29368`, expected -> actual), so the CI log shows the whole change. The
actual snapshot is also written next to the baseline as `<function>.actual.json` (git ignored, removed when the
baseline matches again).

| Area                 | Test                           | Baselines                                    |
|----------------------|--------------------------------|----------------------------------------------|
| HAS                  | `has.test.js`                  | `has/` (10)                                  |
| HSS                  | `hss.test.js`                  | `hss/` (12)                                  |
| HTS views            | `hts-views.test.js`            | `hts/views/` (26)                            |
| HTS token management | `hts-token-management.test.js` | `hts/token-management/` (30)                 |
| HTS transfers        | `hts-transfers.test.js`        | `hts/transfers/` (18)                        |
| HTS token creation   | `hts-create.test.js`           | `hts/create/` (6)                            |
| HTS airdrops         | `hts-airdrops.test.js`         | `hts/airdrops/` (14)                         |
| Exchange Rate, PRNG  | `exchange-rate-prng.test.js`   | `exchange-rate/` (2), `prng/` (1)            |

`hts/token-management/` is `hts/dispatch/` in the HAPI baseline.

### What is masked

The values that change from run to run are not pinned, so that a rerun on the same or a new network gives the same
snapshot:

- `gasUsed` is pinned minus the intrinsic gas (it depends on the addresses in the call data).
- Addresses, entity ids, timestamps and hashes.
- Fees: the transfers to the system accounts (0.0.1000 and below) are dropped and the fee is given back to the sender,
  so that what is left is the value the call moves.
- The `gas` of a nested action (all but 1/64 of the gas left, which differs by 1 with the call data).
- The returned values that change: token info, expiry and keys (their size is pinned), the PRNG seed, the address of a
  new token.

Not masked: the hbar a token creation keeps (`extra.keptTinybars` of `hts/create`) is in tinybars, so it depends on the
exchange rate of the network. The baselines are recorded on a local Solo network (fixed exchange rate); another
network gives other values for these 4 baselines.

### When a baseline changes

A failing baseline means that the gas or a record of a function changed. If the change is intended (a new version of
the consensus node, a change of the gas schedule), re-record the area and review the diff of the JSON files:

```sh
GAS_BASELINE_RECORD=true npx hardhat test test/gas-baseline/hts-transfers.test.js --network solo
git diff test/gas-baseline/baselines
```

The baselines are recorded against the consensus node version of `.github/network-versions.env`: when that version is
bumped, re-record them all. Changing a wrapper contract (`contracts/gas-baseline`; any function, also a setup-only one,
because the function dispatch changes), the compiler or optimizer settings in `hardhat.config.js` or the dependency
versions can change the gas too: re-record the areas whose wrapper or settings changed.

## Setup

- **One sender**: all calls under test are sent by one ECDSA account (`gasBaselineSenderKey` of the `solo` network in
  `hardhat.config.js`), funded by the operator.
- **Wrapper contracts** (`contracts/gas-baseline`): based on the HAPI baseline contracts, each function emits an event
  with the response code and the result, because the return data of a transaction is not in its receipt. The interfaces
  come from `@hiero-ledger/hiero-contracts` and OpenZeppelin, except the classic `cryptoTransfer(TokenTransferList[])`,
  which the package does not have. The HTS wrapper is split by area (code size limit). Functions named `...Setup...` or
  `...WithExpiry` are setup only, not baselines.
- **Isolated tests**: each test creates its own tokens, accounts, spenders and receivers (with the Hedera SDK where a
  key is needed), so that the order of the tests does not matter and the state of an earlier run does not change the
  call.
