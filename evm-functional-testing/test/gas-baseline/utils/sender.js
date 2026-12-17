// SPDX-License-Identifier: Apache-2.0
const hre = require("hardhat");
const { ethers } = hre;

// One sender for every call under test, so the sender is the same in every run. Its key is `gasBaselineSenderKey` of
// the network config (hardhat.config.js).
const MIN_BALANCE = ethers.parseEther("500");
const FUNDING = ethers.parseEther("1000");

/** Creates the sender (an ECDSA account, funded by the operator through a plain hbar transfer). */
async function createSender() {
  const key = hre.network.config.gasBaselineSenderKey;
  if (!key) {
    throw new Error(`Network '${hre.network.name}' has no gasBaselineSenderKey`);
  }
  const sender = new ethers.Wallet(key, ethers.provider);
  if ((await ethers.provider.getBalance(sender.address)) < MIN_BALANCE) {
    const [operator] = await ethers.getSigners();
    const funding = await operator.sendTransaction({
      to: sender.address,
      value: FUNDING,
    });
    await funding.wait();
  }
  console.log("Gas baseline sender:", sender.address);
  return sender;
}

module.exports = { createSender };
