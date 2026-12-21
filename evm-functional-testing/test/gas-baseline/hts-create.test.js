// SPDX-License-Identifier: Apache-2.0
const { ethers } = require("hardhat");
const { GAS_LIMIT_2_000_000, GAS_LIMIT_5_000_000 } = require("../../utils/constants");
const { checkEth, checkMirrorNode } = require("./utils/gas-baseline");
const { createSender } = require("./utils/sender");

const ZERO_ADDRESS = ethers.ZeroAddress;
const SUPPLY_KEY_TYPE = 0x10;
// 1 tinybar is 10^10 wei in the JSON-RPC API
const WEI_PER_TINYBAR = 10n ** 10n;
// the value of the calls that create (the network keeps what the creation costs: the `ClassicCreatesCall` surcharge)
const ENOUGH_VALUE = ethers.parseEther("30");

// The token creation of the HTS system contract (0x167), through the wrapper contract, which is the treasury, the
// supply key and the auto renew account of the tokens. These calls are payable: the network keeps a tinybar surcharge
// from the value, which the ETH check pins from the balance of the contract before and after the call, and the MN check
// shows as a separate hbar transfer. The two last tests are preempted: the creation is not dispatched.
describe("Gas baseline: HTS token creation (0x167)", () => {
  let sender, hts, contractAddress;

  before(async () => {
    sender = await createSender();
    const factory = await ethers.getContractFactory("HtsCreateGasBaselineContract", sender);
    hts = await factory.deploy(GAS_LIMIT_5_000_000);
    await hts.waitForDeployment();
    contractAddress = await hts.getAddress();
  });

  // The call under test is sent by the sender. The baseline is checked twice for the same call: ETH (JSON-RPC) and MN
  // (mirror node).
  async function check(fn, args, value, baseline) {
    const before = await ethers.provider.getBalance(contractAddress);
    const tx = await hts[fn](...args, { ...GAS_LIMIT_2_000_000, value });
    const receipt = await tx.wait();
    const after = await ethers.provider.getBalance(contractAddress, receipt.blockNumber);
    // what the network keeps of the value, in tinybars
    const keptTinybars = (value - (after - before)) / WEI_PER_TINYBAR;
    await checkEth(tx, baseline, { contract: hts, masked: eventTokenAddresses, extra: { keptTinybars } });
    await checkMirrorNode(tx.hash, baseline, tx);
  }
  // the address of the new token changes from run to run
  const eventTokenAddresses = [
    "CreateFungibleTokenResult.tokenAddress",
    "CreateFungibleTokenWithCustomFeesResult.tokenAddress",
    "CreateNonFungibleTokenResult.tokenAddress",
    "CreateNonFungibleTokenWithCustomFeesResult.tokenAddress",
  ];

  // HederaToken: the contract owns the token and pays its auto-renewal (no expiry second)
  const supplyKey = () => [SUPPLY_KEY_TYPE, [false, contractAddress, "0x", "0x", ZERO_ADDRESS]];
  const token = (name, symbol, ...keys) => [
    name,
    symbol,
    contractAddress,
    "created by the gas baseline",
    false,
    0,
    false,
    keys,
    [0, contractAddress, 8_000_000],
  ];
  // FixedFee, FractionalFee and RoyaltyFee (the contract collects)
  const fixedFee = () => [1, ZERO_ADDRESS, true, false, contractAddress];
  const fractionalFee = () => [1, 100, 1, 10, false, contractAddress];
  const royaltyFee = () => [1, 10, 0, ZERO_ADDRESS, false, contractAddress];

  it("createFungibleToken", async () => {
    await check(
      "createFungibleTokenCall",
      [token("FungibleOne", "FUN1"), 1000, 2],
      ENOUGH_VALUE,
      "hts/create/create-fungible-token",
    );
  });

  it("createFungibleTokenWithCustomFees", async () => {
    await check(
      "createFungibleTokenWithCustomFeesCall",
      [token("FungibleFees", "FUN2"), 1000, 2, [fixedFee()], [fractionalFee()]],
      ENOUGH_VALUE,
      "hts/create/create-fungible-token-with-custom-fees",
    );
  });

  it("createNonFungibleToken", async () => {
    await check(
      "createNonFungibleTokenCall",
      [token("NonFungibleOne", "NFT1", supplyKey())],
      ENOUGH_VALUE,
      "hts/create/create-non-fungible-token",
    );
  });

  it("createNonFungibleTokenWithCustomFees", async () => {
    await check(
      "createNonFungibleTokenWithCustomFeesCall",
      [token("NonFungibleFees", "NFT2", supplyKey()), [fixedFee()], [royaltyFee()]],
      ENOUGH_VALUE,
      "hts/create/create-non-fungible-token-with-custom-fees",
    );
  });

  // a preempted dispatch: the creation is not dispatched, and its record is made without the dispatch
  it("createFungibleToken (insufficient value)", async () => {
    await check(
      "createFungibleTokenCall",
      [token("FungibleNoValue", "FUN3"), 1000, 2],
      0n,
      "hts/create/create-fungible-token-insufficient-value",
    );
  });

  it("createFungibleToken (a key that selects no key)", async () => {
    await check(
      "createFungibleTokenCall",
      [token("FungibleNoKey", "FUN4", [0, supplyKey()[1]]), 1000, 2],
      ENOUGH_VALUE,
      "hts/create/create-fungible-token-key-selects-no-key",
    );
  });
});
