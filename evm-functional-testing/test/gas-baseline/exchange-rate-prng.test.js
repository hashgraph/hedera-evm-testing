// SPDX-License-Identifier: Apache-2.0
const { ethers } = require("hardhat");
const { checkCall, deploy } = require("./utils/gas-baseline");
const { createSender } = require("./utils/sender");

// 1 hbar: the value of the Exchange Rate calls (`gatedAccess` needs at least its toll, 1 cent)
const ONE_HBAR = ethers.parseEther("1");
// the toll of `gatedAccess`, in cents
const TOLL_CENTS = 1;

// The Exchange Rate (0x168) and PRNG (0x169) system contracts, through the example contracts of the package. They do
// not dispatch a transaction, and their price is fixed. The values they return change from run to run (the conversion
// depends on the exchange rate, the seed on the running hash), so the PRNG seed in the event is masked; the Exchange
// Rate calls emit nothing.
describe("Gas baseline: Exchange Rate (0x168) and PRNG (0x169)", () => {
  let sender, exchangeRate, prng;

  before(async () => {
    sender = await createSender();
    exchangeRate = await deploy("ExchangeRateSystemContract", sender, TOLL_CENTS);
    prng = await deploy("PrngSystemContract", sender);
  });

  it("tinybarsToTinycents", async () => {
    await checkCall(exchangeRate, "approxUsdValue", [], "exchange-rate/tinybars-to-tinycents", { value: ONE_HBAR });
  });

  it("tinycentsToTinybars", async () => {
    await checkCall(exchangeRate, "gatedAccess", [], "exchange-rate/tinycents-to-tinybars", { value: ONE_HBAR });
  });

  it("getPseudorandomSeed", async () => {
    await checkCall(prng, "getPseudorandomSeed", [], "prng/get-pseudorandom-seed", {
      masked: ["PseudoRandomSeed.seedBytes"],
    });
  });
});
