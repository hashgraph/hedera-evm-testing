// SPDX-License-Identifier: Apache-2.0
const hre = require("hardhat");
const { ethers } = hre;
const { ContractCreateFlow } = require("@hiero-ledger/sdk");
const { GAS_LIMIT_2_000_000 } = require("../../utils/constants");
const { createSDKClient } = require("../../utils/utils");
const { checkCall } = require("./utils/gas-baseline");
const { createSender } = require("./utils/sender");
const { HtsFixtures } = require("./utils/hts-fixtures");

// The airdrops of the HTS system contract (0x167), the HRC-904 functions (at the address of the token) and
// `redirectForToken`, all through the wrapper contract, which sends, cancels, claims and rejects. Each test has a token
// of its own (rejecting a fungible token rejects the whole balance) and a receiver of its own, which has no free
// automatic associations, so that an airdrop to it stays pending.
describe("Gas baseline: HTS airdrops, HRC-904 and redirectForToken", () => {
  let sender, sdkClient, hts, fixtures, contractAddress, airdropSender;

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
    // the sender of the airdrops the contract claims: an account without an alias, taken by its long-zero address
    airdropSender = await fixtures.newSdkAccount();
    // the contract pays the fee of the airdrops it sends
    await fixtures.fundHbar(contractAddress, 50);
  });

  after(() => sdkClient?.close());

  const send = async (fn, ...args) => (await hts[fn](...args, GAS_LIMIT_2_000_000)).wait();

  // The receiver is not associated with the token and has no free auto-associations: the airdrop stays pending
  const receiver = () => fixtures.newSdkAccount();

  // TokenTransferList of the airdrop from the contract: 5 units of the fungible token, or the serial 1
  const airdropFt = (token, to) => [
    [
      token.address,
      [
        [contractAddress, -5, false],
        [to, 5, false],
      ],
      [],
    ],
  ];
  const airdropNft = (token, to) => [[token.address, [], [[contractAddress, to, 1, false]]]];
  // PendingAirdrop: sender, receiver, token, serial (0 for a fungible token)
  const pending = (from, to, token, serial = 0) => [from, to, token.address, serial];

  // ---------------------------------------------------------------- airdropTokens
  it("airdropTokens (fungible)", async () => {
    const token = await fixtures.contractToken(hts);
    const to = await receiver();
    await checkCall(hts, "airdropTokensCall", [airdropFt(token, to.address)], "hts/airdrops/airdrop-token");
  });

  it("airdropTokens (NFT)", async () => {
    const token = await fixtures.contractToken(hts, { nft: true });
    const to = await receiver();
    await checkCall(hts, "airdropTokensCall", [airdropNft(token, to.address)], "hts/airdrops/airdrop-nft");
  });

  it("airdropTokens (receiver with free auto-associations)", async () => {
    const token = await fixtures.contractToken(hts);
    const to = await fixtures.newSdkAccount({ autoAssociations: -1 });
    await checkCall(
      hts,
      "airdropTokensCall",
      [airdropFt(token, to.address)],
      "hts/airdrops/airdrop-token-auto-association",
    );
  });

  // ---------------------------------------------------------------- cancel (an airdrop that the contract sent)
  it("cancelAirdrops", async () => {
    const token = await fixtures.contractToken(hts);
    const to = await receiver();
    await send("airdropTokensCall", airdropFt(token, to.address));
    await checkCall(
      hts,
      "cancelAirdropsCall",
      [[pending(contractAddress, to.address, token)]],
      "hts/airdrops/cancel-airdrops",
    );
  });

  it("HRC-904 cancelAirdropFT", async () => {
    const token = await fixtures.contractToken(hts);
    const to = await receiver();
    await send("airdropTokensCall", airdropFt(token, to.address));
    await checkCall(hts, "cancelAirdropFTCall", [token.address, to.address], "hts/airdrops/cancel-airdrop-ft");
  });

  it("HRC-904 cancelAirdropNFT", async () => {
    const token = await fixtures.contractToken(hts, { nft: true });
    const to = await receiver();
    await send("airdropTokensCall", airdropNft(token, to.address));
    await checkCall(hts, "cancelAirdropNFTCall", [token.address, to.address, 1], "hts/airdrops/cancel-airdrop-nft");
  });

  // ---------------------------------------------------------------- claim (an airdrop to the contract, from airdropSender)
  // The contract has no automatic associations and is not associated with the token, so the airdrop stays pending. The
  // treasury gives the tokens to airdropSender, which airdrops them.
  async function airdroppedToContract({ nft = false } = {}) {
    const token = await fixtures.createToken({
      nft,
      keys: nft ? ["supply"] : [],
    });
    await fixtures.associateSdkAccount(airdropSender, [token]);
    if (nft) {
      await fixtures.mintNfts(token, 1);
      await fixtures.transferNftTo(token, airdropSender, 1);
      await fixtures.airdropTo(token, contractAddress, { serial: 1, from: airdropSender });
    } else {
      await fixtures.transferFtTo(token, airdropSender, 10);
      await fixtures.airdropTo(token, contractAddress, { from: airdropSender });
    }
    return token;
  }

  it("claimAirdrops", async () => {
    const token = await airdroppedToContract();
    await checkCall(
      hts,
      "claimAirdropsCall",
      [[pending(airdropSender.address, contractAddress, token)]],
      "hts/airdrops/claim-airdrops",
    );
  });

  it("HRC-904 claimAirdropFT", async () => {
    const token = await airdroppedToContract();
    await checkCall(hts, "claimAirdropFTCall", [token.address, airdropSender.address], "hts/airdrops/claim-airdrop-ft");
  });

  it("HRC-904 claimAirdropNFT", async () => {
    const token = await airdroppedToContract({ nft: true });
    await checkCall(
      hts,
      "claimAirdropNFTCall",
      [token.address, airdropSender.address, 1],
      "hts/airdrops/claim-airdrop-nft",
    );
  });

  // ---------------------------------------------------------------- reject (the contract rejects what it holds)
  it("rejectTokens", async () => {
    const ft = await fixtures.contractToken(hts);
    const nft = await fixtures.contractToken(hts, { nft: true });
    await checkCall(
      hts,
      "rejectTokensCall",
      [contractAddress, [ft.address], [[nft.address, 1]]],
      "hts/airdrops/reject-tokens",
    );
  });

  it("HRC-904 rejectTokenFT", async () => {
    const token = await fixtures.contractToken(hts);
    await checkCall(hts, "rejectTokenFTCall", [token.address], "hts/airdrops/reject-token-ft");
  });

  it("HRC-904 rejectTokenNFTs", async () => {
    const token = await fixtures.contractToken(hts, { nft: true });
    await checkCall(hts, "rejectTokenNFTsCall", [token.address, [1]], "hts/airdrops/reject-token-nfts");
  });

  // ---------------------------------------------------------------- redirectForToken
  it("redirectForToken (name)", async () => {
    const token = await fixtures.contractToken(hts, {
      name: "GasBaselineToken",
    });
    const data = new ethers.Interface(["function name() view returns (string)"]).encodeFunctionData("name");
    await checkCall(hts, "redirectForTokenCall", [token.address, data], "hts/airdrops/redirect-for-token-name");
  });

  it("redirectForToken (approve)", async () => {
    const token = await fixtures.contractToken(hts);
    const data = new ethers.Interface(["function approve(address,uint256) returns (bool)"]).encodeFunctionData(
      "approve",
      [await fixtures.newAddress(), 5],
    );
    await checkCall(hts, "redirectForTokenCall", [token.address, data], "hts/airdrops/redirect-for-token-approve");
  });
});
