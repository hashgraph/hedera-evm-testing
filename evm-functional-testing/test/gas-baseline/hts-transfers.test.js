// SPDX-License-Identifier: Apache-2.0
const { ethers } = require("hardhat");
const { GAS_LIMIT_2_000_000, GAS_LIMIT_5_000_000 } = require("../../utils/constants");
const { createSDKClient } = require("../../utils/utils");
const { checkEth, checkMirrorNode } = require("./utils/gas-baseline");
const { createSender } = require("./utils/sender");
const { HtsFixtures } = require("./utils/hts-fixtures");

// The transfers of the HTS system contract (0x167) and the ERC-20 and ERC-721 transfers (at the address of the token),
// all through the wrapper contract, which is the sender of the tokens or the spender of the allowance of an account.
// Each test has tokens of its own, and a receiver of its own (so that an association or an auto-association is part of
// the call only when the test says so).
describe("Gas baseline: HTS transfers (0x167 and the token address)", () => {
  let sender, sdkClient, hts, fixtures, contractAddress;

  before(async () => {
    sender = await createSender();
    sdkClient = await createSDKClient();
    const factory = await ethers.getContractFactory("HtsTransfersGasBaselineContract", sender);
    hts = await factory.deploy(GAS_LIMIT_5_000_000);
    await hts.waitForDeployment();
    contractAddress = await hts.getAddress();
    fixtures = new HtsFixtures(sender, sdkClient).setContract(contractAddress);
    // the hbar of the custom fees and of the V2 transfers of hbar
    await fixtures.fundHbar(contractAddress, 10);
  });

  after(() => sdkClient?.close());

  // The call under test is sent by the sender. The baseline is checked twice for the same call: ETH (JSON-RPC) and MN
  // (mirror node).
  async function check(fn, args, baseline) {
    const tx = await hts[fn](...args, GAS_LIMIT_2_000_000);
    await checkEth(tx, baseline, { contract: hts });
    await checkMirrorNode(tx.hash, baseline, tx);
  }

  // A token that the contract holds (and is associated with): fungible, or NFT with the serials 1..serials
  async function contractToken({ nft = false, customFees = [], serials = 1 } = {}) {
    const token = await fixtures.createToken({ nft, keys: nft ? ["supply"] : [], customFees });
    await (await hts.associateSetupCall(token.address, GAS_LIMIT_2_000_000)).wait();
    if (nft) {
      await fixtures.mintNfts(token, serials);
      for (let serial = 1; serial <= serials; serial++) await fixtures.transferNftTo(token, contractAddress, serial);
    } else {
      await fixtures.transferFtTo(token, contractAddress, 1000);
    }
    return token;
  }

  const receiverOf = (token) => fixtures.newSdkAccount({ tokens: [token] });
  const autoReceiver = () => fixtures.newSdkAccount({ autoAssociations: -1 });

  // The V1 (classic) lists have no `isApproval`, the V2 lists have it
  const ftList = (token, from, to, amount) => [[token.address, [[from, -amount], [to, amount]], []]];
  const ftListV2 = (token, from, to, amount) => [[token.address, [[from, -amount, false], [to, amount, false]], []]];

  // ---------------------------------------------------------------- cryptoTransfer
  it("cryptoTransfer (V1)", async () => {
    const token = await contractToken();
    const receiver = await receiverOf(token);
    await check("cryptoTransferCall", [ftList(token, contractAddress, receiver.address, 5)], "hts/transfers/crypto-transfer");
  });

  it("cryptoTransfer (V2, with hbar)", async () => {
    const token = await contractToken();
    const receiver = await receiverOf(token);
    await check(
      "cryptoTransferV2Call",
      [[[[contractAddress, -1, false], [receiver.address, 1, false]]], ftListV2(token, contractAddress, receiver.address, 5)],
      "hts/transfers/crypto-transfer-v2",
    );
  });

  it("cryptoTransfer (V2, hbar to a new address)", async () => {
    const newAddress = ethers.Wallet.createRandom().address;
    await check(
      "cryptoTransferV2Call",
      [[[[contractAddress, -1, false], [newAddress, 1, false]]], []],
      "hts/transfers/crypto-transfer-v2-lazy-creation",
    );
  });

  // ---------------------------------------------------------------- fungible
  it("transferTokens", async () => {
    const token = await contractToken();
    const receiver = await receiverOf(token);
    await check(
      "transferTokensCall",
      [token.address, [contractAddress, receiver.address], [-5, 5]],
      "hts/transfers/transfer-tokens",
    );
  });

  it("transferToken", async () => {
    const token = await contractToken();
    const receiver = await receiverOf(token);
    await check("transferTokenCall", [token.address, contractAddress, receiver.address, 5], "hts/transfers/transfer-token");
  });

  it("transferToken (receiver with free auto-associations)", async () => {
    const token = await contractToken();
    const receiver = await autoReceiver();
    await check(
      "transferTokenCall",
      [token.address, contractAddress, receiver.address, 5],
      "hts/transfers/transfer-token-auto-association",
    );
  });

  it("transferToken (fixed hbar fee)", async () => {
    const token = await contractToken({ customFees: [fixtures.hbarFee()] });
    const receiver = await receiverOf(token);
    await check(
      "transferTokenCall",
      [token.address, contractAddress, receiver.address, 5],
      "hts/transfers/transfer-token-custom-fees",
    );
  });

  it("transferToken (to a new address)", async () => {
    const token = await contractToken();
    const newAddress = ethers.Wallet.createRandom().address;
    await check(
      "transferTokenCall",
      [token.address, contractAddress, newAddress, 5],
      "hts/transfers/transfer-token-lazy-creation",
    );
  });

  // ---------------------------------------------------------------- NFT
  it("transferNFTs", async () => {
    const token = await contractToken({ nft: true });
    const receiver = await receiverOf(token);
    await check(
      "transferNFTsCall",
      [token.address, [contractAddress], [receiver.address], [1]],
      "hts/transfers/transfer-nfts",
    );
  });

  it("transferNFT", async () => {
    const token = await contractToken({ nft: true });
    const receiver = await receiverOf(token);
    await check("transferNFTCall", [token.address, contractAddress, receiver.address, 1], "hts/transfers/transfer-nft");
  });

  it("transferNFT (fixed hbar fee)", async () => {
    const token = await contractToken({ nft: true, customFees: [fixtures.hbarFee()] });
    const receiver = await receiverOf(token);
    await check(
      "transferNFTCall",
      [token.address, contractAddress, receiver.address, 1],
      "hts/transfers/transfer-nft-custom-fees",
    );
  });

  // ---------------------------------------------------------------- allowances (the contract is the spender)
  // An account that holds the tokens and has approved the contract
  async function ownerOf(token, { nft = false } = {}) {
    const owner = await fixtures.newSdkAccount({ tokens: [token] });
    if (nft) {
      await fixtures.mintNfts(token, 1);
      await fixtures.transferNftTo(token, owner, 1);
      await fixtures.approveContract(owner, token, { allSerials: true });
    } else {
      await fixtures.transferFtTo(token, owner, 1000);
      await fixtures.approveContract(owner, token, { amount: 1000 });
    }
    return owner;
  }

  it("transferFrom", async () => {
    const token = await fixtures.createToken({ keys: [] });
    const owner = await ownerOf(token);
    const receiver = await receiverOf(token);
    await check("transferFromCall", [token.address, owner.address, receiver.address, 5], "hts/transfers/transfer-from");
  });

  it("transferFromNFT", async () => {
    const token = await fixtures.createToken({ nft: true, keys: ["supply"] });
    const owner = await ownerOf(token, { nft: true });
    const receiver = await receiverOf(token);
    await check(
      "transferFromNFTCall",
      [token.address, owner.address, receiver.address, 1],
      "hts/transfers/transfer-from-nft",
    );
  });

  // ---------------------------------------------------------------- ERC-20 and ERC-721 (at the token address)
  it("ERC-20 transfer", async () => {
    const token = await contractToken();
    const receiver = await receiverOf(token);
    await check("erc20TransferCall", [token.address, receiver.address, 5], "hts/transfers/erc20-transfer");
  });

  it("ERC-20 transfer (receiver with free auto-associations)", async () => {
    const token = await contractToken();
    const receiver = await autoReceiver();
    await check(
      "erc20TransferCall",
      [token.address, receiver.address, 5],
      "hts/transfers/erc20-transfer-auto-association",
    );
  });

  it("ERC-20 transferFrom", async () => {
    const token = await fixtures.createToken({ keys: [] });
    const owner = await ownerOf(token);
    const receiver = await receiverOf(token);
    await check(
      "erc20TransferFromCall",
      [token.address, owner.address, receiver.address, 5],
      "hts/transfers/erc20-transfer-from",
    );
  });

  it("ERC-721 transferFrom", async () => {
    const token = await contractToken({ nft: true });
    const receiver = await receiverOf(token);
    await check(
      "erc721TransferFromCall",
      [token.address, contractAddress, receiver.address, 1],
      "hts/transfers/erc721-transfer-from",
    );
  });

  it("ERC-721 transferFrom (receiver with free auto-associations)", async () => {
    const token = await contractToken({ nft: true });
    const receiver = await autoReceiver();
    await check(
      "erc721TransferFromCall",
      [token.address, contractAddress, receiver.address, 1],
      "hts/transfers/erc721-transfer-from-auto-association",
    );
  });
});
