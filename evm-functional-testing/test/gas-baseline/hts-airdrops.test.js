// SPDX-License-Identifier: Apache-2.0
const hre = require("hardhat");
const { ethers } = hre;
const { ContractCreateFlow } = require("@hiero-ledger/sdk");
const { GAS_LIMIT_2_000_000 } = require("../../utils/constants");
const { createSDKClient } = require("../../utils/utils");
const { checkEth, checkMirrorNode } = require("./utils/gas-baseline");
const { createSender } = require("./utils/sender");
const { HtsFixtures } = require("./utils/hts-fixtures");

// The airdrops of the HTS system contract (0x167), the HRC-904 functions (at the address of the token) and
// `redirectForToken`, all through the wrapper contract, which sends, cancels, claims and rejects. Each test has a token
// of its own (rejecting a fungible token rejects the whole balance) and a receiver of its own, which has no free
// automatic associations, so that an airdrop to it stays pending.
describe("Gas baseline: HTS airdrops, HRC-904 and redirectForToken", () => {
  let sender, sdkClient, hts, fixtures, contractAddress, operatorAddress;

  before(async () => {
    sender = await createSender();
    sdkClient = await createSDKClient();
    // The contract has no automatic associations (an ethers deployment has unlimited ones), so an airdrop to it, to be
    // claimed, stays pending: it is created with the SDK
    const artifact = await hre.artifacts.readArtifact("HtsAirdropsGasBaselineContract");
    const { contractId } = await (
      await new ContractCreateFlow()
        .setBytecode(artifact.bytecode.slice(2))
        .setGas(5_000_000)
        .setMaxAutomaticTokenAssociations(0)
        .execute(sdkClient)
    ).getReceipt(sdkClient);
    contractAddress = `0x${contractId.toSolidityAddress()}`;
    hts = new ethers.Contract(contractAddress, artifact.abi, sender);
    fixtures = new HtsFixtures(sender, sdkClient).setContract(contractAddress);
    // the operator has an alias: the system contract takes the account (the sender of a pending airdrop) by it
    operatorAddress = (await ethers.getSigners())[0].address;
    // the contract pays the fee of the airdrops it sends
    await fixtures.fundHbar(contractAddress, 50);
  });

  after(() => sdkClient?.close());

  // The call under test is sent by the sender. The baseline is checked twice for the same call: ETH (JSON-RPC) and MN
  // (mirror node).
  async function check(fn, args, baseline) {
    const tx = await hts[fn](...args, GAS_LIMIT_2_000_000);
    await checkEth(tx, baseline, { contract: hts });
    await checkMirrorNode(tx.hash, baseline, tx);
  }

  const send = async (fn, ...args) => (await hts[fn](...args, GAS_LIMIT_2_000_000)).wait();

  // A token that the contract holds (and is associated with): fungible, or NFT with the serial 1
  async function contractToken({ nft = false, name } = {}) {
    const token = await fixtures.createToken({ nft, keys: nft ? ["supply"] : [], name });
    await send("associateSetupCall", token.address);
    if (nft) {
      await fixtures.mintNfts(token, 1);
      await fixtures.transferNftTo(token, contractAddress, 1);
    } else {
      await fixtures.transferFtTo(token, contractAddress, 1000);
    }
    return token;
  }

  // The receiver is not associated with the token and has no free auto-associations: the airdrop stays pending
  const receiver = () => fixtures.newSdkAccount();

  // TokenTransferList of the airdrop from the contract: 5 units of the fungible token, or the serial 1
  const airdropFt = (token, to) => [[token.address, [[contractAddress, -5, false], [to, 5, false]], []]];
  const airdropNft = (token, to) => [[token.address, [], [[contractAddress, to, 1, false]]]];
  // PendingAirdrop: sender, receiver, token, serial (0 for a fungible token)
  const pending = (from, to, token, serial = 0) => [from, to, token.address, serial];

  // ---------------------------------------------------------------- airdropTokens
  it("airdropTokens (fungible)", async () => {
    const token = await contractToken();
    const to = await receiver();
    await check("airdropTokensCall", [airdropFt(token, to.address)], "hts/airdrops/airdrop-token");
  });

  it("airdropTokens (NFT)", async () => {
    const token = await contractToken({ nft: true });
    const to = await receiver();
    await check("airdropTokensCall", [airdropNft(token, to.address)], "hts/airdrops/airdrop-nft");
  });

  it("airdropTokens (receiver with free auto-associations)", async () => {
    const token = await contractToken();
    const to = await fixtures.newSdkAccount({ autoAssociations: -1 });
    await check("airdropTokensCall", [airdropFt(token, to.address)], "hts/airdrops/airdrop-token-auto-association");
  });

  // ---------------------------------------------------------------- cancel (an airdrop that the contract sent)
  it("cancelAirdrops", async () => {
    const token = await contractToken();
    const to = await receiver();
    await send("airdropTokensCall", airdropFt(token, to.address));
    await check("cancelAirdropsCall", [[pending(contractAddress, to.address, token)]], "hts/airdrops/cancel-airdrops");
  });

  it("HRC-904 cancelAirdropFT", async () => {
    const token = await contractToken();
    const to = await receiver();
    await send("airdropTokensCall", airdropFt(token, to.address));
    await check("cancelAirdropFTCall", [token.address, to.address], "hts/airdrops/cancel-airdrop-ft");
  });

  it("HRC-904 cancelAirdropNFT", async () => {
    const token = await contractToken({ nft: true });
    const to = await receiver();
    await send("airdropTokensCall", airdropNft(token, to.address));
    await check("cancelAirdropNFTCall", [token.address, to.address, 1], "hts/airdrops/cancel-airdrop-nft");
  });

  // ---------------------------------------------------------------- claim (an airdrop to the contract, from the operator)
  // The contract has no automatic associations and is not associated with the token, so the airdrop stays pending
  async function airdroppedToContract({ nft = false } = {}) {
    const token = await fixtures.createToken({ nft, keys: nft ? ["supply"] : [] });
    if (nft) {
      await fixtures.mintNfts(token, 1);
      await fixtures.airdropTo(token, contractAddress, { serial: 1 });
    } else {
      await fixtures.airdropTo(token, contractAddress);
    }
    return token;
  }

  it("claimAirdrops", async () => {
    const token = await airdroppedToContract();
    await check(
      "claimAirdropsCall",
      [[pending(operatorAddress, contractAddress, token)]],
      "hts/airdrops/claim-airdrops",
    );
  });

  it("HRC-904 claimAirdropFT", async () => {
    const token = await airdroppedToContract();
    await check("claimAirdropFTCall", [token.address, operatorAddress], "hts/airdrops/claim-airdrop-ft");
  });

  it("HRC-904 claimAirdropNFT", async () => {
    const token = await airdroppedToContract({ nft: true });
    await check("claimAirdropNFTCall", [token.address, operatorAddress, 1], "hts/airdrops/claim-airdrop-nft");
  });

  // ---------------------------------------------------------------- reject (the contract rejects what it holds)
  it("rejectTokens", async () => {
    const ft = await contractToken();
    const nft = await contractToken({ nft: true });
    await check(
      "rejectTokensCall",
      [contractAddress, [ft.address], [[nft.address, 1]]],
      "hts/airdrops/reject-tokens",
    );
  });

  it("HRC-904 rejectTokenFT", async () => {
    const token = await contractToken();
    await check("rejectTokenFTCall", [token.address], "hts/airdrops/reject-token-ft");
  });

  it("HRC-904 rejectTokenNFTs", async () => {
    const token = await contractToken({ nft: true });
    await check("rejectTokenNFTsCall", [token.address, [1]], "hts/airdrops/reject-token-nfts");
  });

  // ---------------------------------------------------------------- redirectForToken
  it("redirectForToken (name)", async () => {
    const token = await contractToken({ name: "GasBaselineToken" });
    const data = new ethers.Interface(["function name() view returns (string)"]).encodeFunctionData("name");
    await check("redirectForTokenCall", [token.address, data], "hts/airdrops/redirect-for-token-name");
  });

  it("redirectForToken (approve)", async () => {
    const token = await contractToken();
    const data = new ethers.Interface(["function approve(address,uint256) returns (bool)"]).encodeFunctionData(
      "approve",
      [await fixtures.newAddress(), 5],
    );
    await check("redirectForTokenCall", [token.address, data], "hts/airdrops/redirect-for-token-approve");
  });
});
