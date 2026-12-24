// SPDX-License-Identifier: Apache-2.0
const { ethers } = require("hardhat");
const { proto } = require("@hiero-ledger/proto");
const { GAS_LIMIT_2_000_000 } = require("../../utils/constants");
const { MirrorNode } = require("../../utils/mirror-node");
const { check, checkCall, deploy } = require("./utils/gas-baseline");
const { createSender } = require("./utils/sender");

// The facade (proxy) of an account: the system contract functions at the address of the account.
const IHRC632 = [
  "function hbarAllowance(address spender) returns (int64 responseCode, int256 amount)",
  "function hbarApprove(address spender, int256 amount) returns (int64 responseCode)",
];
const IHRC904 = [
  "function setUnlimitedAutomaticAssociations(bool enableAutoAssociations) returns (int64 responseCode)",
];
const APPROVED_AMOUNT = 1_000_000;

describe("Gas baseline: HAS (0x16a)", () => {
  let sender, hrc632, senderAccount;

  before(async () => {
    sender = await createSender();
    hrc632 = await deploy("HRC632GasBaselineContract", sender);
    // account id of the sender, as a long-zero address
    const { account } = await new MirrorNode().getAccount(sender.address);
    senderAccount = ethers.zeroPadValue(ethers.toBeHex(Number(account.split(".")[2])), 20);
  });

  // A new account for each test, so that the allowance of a test is not shared with other tests or other runs.
  async function newSpender() {
    const { address } = ethers.Wallet.createRandom();
    await (
      await sender.sendTransaction({
        to: address,
        value: ethers.parseEther("1"),
      })
    ).wait();
    return address;
  }

  const senderFacade = (abi) => new ethers.Contract(sender.address, abi, sender);

  it("isAuthorizedRaw", async () => {
    const messageHash = ethers.keccak256(ethers.toUtf8Bytes("submit"));
    const signature = sender.signingKey.sign(messageHash).serialized;
    await checkCall(
      hrc632,
      "isAuthorizedRawCall",
      [sender.address, messageHash, signature],
      "has/is-authorized-raw-ecdsa",
    );
  });

  it("isAuthorized", async () => {
    const message = ethers.toUtf8Bytes("submit");
    const { r, s } = sender.signingKey.sign(ethers.keccak256(message));
    const signatureMap = proto.SignatureMap.encode({
      sigPair: [
        {
          pubKeyPrefix: ethers.getBytes(sender.signingKey.compressedPublicKey),
          ECDSASecp256k1: ethers.getBytes(ethers.concat([r, s])),
        },
      ],
    }).finish();
    await checkCall(hrc632, "isAuthorizedCall", [sender.address, message, signatureMap], "has/is-authorized-ecdsa");
  });

  it("hbarAllowance", async () => {
    const spender = await newSpender();
    await (await senderFacade(IHRC632).hbarApprove(spender, APPROVED_AMOUNT, GAS_LIMIT_2_000_000)).wait();
    await checkCall(hrc632, "hbarAllowanceCall", [sender.address, spender], "has/hbar-allowance");
  });

  it("hbarApprove", async () => {
    const spender = await newSpender();
    // the contract is the owner of the hbars it approves
    await (
      await sender.sendTransaction({
        to: hrc632.target,
        value: ethers.parseEther("1"),
      })
    ).wait();
    await checkCall(hrc632, "hbarApproveCall", [hrc632.target, spender, APPROVED_AMOUNT], "has/hbar-approve");
  });

  it("hbarAllowance through the account address", async () => {
    const spender = await newSpender();
    await (await senderFacade(IHRC632).hbarApprove(spender, APPROVED_AMOUNT, GAS_LIMIT_2_000_000)).wait();
    const tx = await senderFacade(IHRC632).hbarAllowance(spender, GAS_LIMIT_2_000_000);
    await check(tx, "has/hbar-allowance-proxy");
  });

  it("hbarApprove through the account address", async () => {
    const spender = await newSpender();
    const tx = await senderFacade(IHRC632).hbarApprove(spender, APPROVED_AMOUNT, GAS_LIMIT_2_000_000);
    await check(tx, "has/hbar-approve-proxy");
  });

  it("getEvmAddressAlias", async () => {
    await checkCall(hrc632, "getEvmAddressAliasCall", [senderAccount], "has/get-evm-address-alias");
  });

  it("getHederaAccountNumAlias", async () => {
    await checkCall(hrc632, "getHederaAccountNumAliasCall", [sender.address], "has/get-hedera-account-num-alias");
  });

  it("isValidAlias", async () => {
    await checkCall(hrc632, "isValidAliasCall", [sender.address], "has/is-valid-alias");
  });

  it("setUnlimitedAutomaticAssociations", async () => {
    // always a change from disabled to unlimited, whatever an earlier run left on the sender
    const facade = senderFacade(IHRC904);
    await (await facade.setUnlimitedAutomaticAssociations(false, GAS_LIMIT_2_000_000)).wait();
    const tx = await facade.setUnlimitedAutomaticAssociations(true, GAS_LIMIT_2_000_000);
    await check(tx, "has/set-unlimited-automatic-associations");
  });
});
