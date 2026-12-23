// SPDX-License-Identifier: Apache-2.0
const { ethers } = require("hardhat");
const { GAS_LIMIT_2_000_000, GAS_LIMIT_5_000_000 } = require("../../utils/constants");
const { createSDKClient } = require("../../utils/utils");
const { checkCall, deploy } = require("./utils/gas-baseline");
const { createSender } = require("./utils/sender");
const { HtsFixtures } = require("./utils/hts-fixtures");

const ZERO_ADDRESS = ethers.ZeroAddress;
const SUPPLY_KEY_TYPE = 0x10;

// Functions of the HTS system contract that dispatch a transaction, called through the wrapper contract. The wrapper
// is the key of the tokens (supply, freeze, KYC, pause, wipe, fee schedule, admin), so that its calls are signed by the
// contract. Each function that changes the state its record shows gets a token of its own.
describe("Gas baseline: HTS supply, approvals and token management (0x167)", () => {
  let sender, sdkClient, hts, fixtures, feeCollector;
  let holder; // an account that holds tokens of the tests that wipe, freeze, grant or revoke

  before(async () => {
    sender = await createSender();
    sdkClient = await createSDKClient();
    hts = await deploy("HtsTokenManagementGasBaselineContract", sender);
    fixtures = new HtsFixtures(sender, sdkClient).setContract(await hts.getAddress());
    // the fee collector is an account without an alias: the system contract takes it by its long-zero address
    feeCollector = await fixtures.feeCollector();
    holder = await fixtures.newAccount();
  });

  after(() => sdkClient?.close());

  // The contract itself holds and approves tokens (it is the caller of the system contract)
  const send = async (fn, ...args) => (await hts[fn](...args, GAS_LIMIT_2_000_000)).wait();
  const contractAddress = () => hts.getAddress();
  const associateContract = async (token) => send("associateTokenCall", await contractAddress(), token.address);

  // ---------------------------------------------------------------- supply
  it("mintToken (fungible)", async () => {
    const token = await fixtures.createToken({ keys: ["admin", "supply"] });
    await fixtures.useContractKeys(token, ["supply"]);
    await checkCall(hts, "mintTokenCall", [token.address, 10, []], "hts/token-management/mint-token");
  });

  it("mintToken (NFT)", async () => {
    const token = await fixtures.createToken({
      nft: true,
      keys: ["admin", "supply"],
    });
    await fixtures.useContractKeys(token, ["supply"]);
    await checkCall(
      hts,
      "mintTokenCall",
      [token.address, 0, [ethers.toUtf8Bytes("minted")]],
      "hts/token-management/mint-nft",
    );
  });

  it("burnToken (fungible)", async () => {
    const token = await fixtures.createToken({ keys: ["admin", "supply"] });
    await fixtures.useContractKeys(token, ["supply"]);
    await checkCall(hts, "burnTokenCall", [token.address, 10, []], "hts/token-management/burn-token");
  });

  it("burnToken (NFT)", async () => {
    const token = await fixtures.createToken({
      nft: true,
      keys: ["admin", "supply"],
    });
    await fixtures.mintNfts(token, 1);
    await fixtures.useContractKeys(token, ["supply"]);
    await checkCall(hts, "burnTokenCall", [token.address, 0, [1]], "hts/token-management/burn-nft");
  });

  // ---------------------------------------------------------------- association (of the contract)
  it("associateToken", async () => {
    const token = await fixtures.createToken({ keys: [] });
    await checkCall(
      hts,
      "associateTokenCall",
      [await contractAddress(), token.address],
      "hts/token-management/associate-token",
    );
  });

  it("associateTokens", async () => {
    const tokens = [await fixtures.createToken({ keys: [] }), await fixtures.createToken({ keys: [] })];
    await checkCall(
      hts,
      "associateTokensCall",
      [await contractAddress(), tokens.map((t) => t.address)],
      "hts/token-management/associate-tokens",
    );
  });

  it("dissociateToken", async () => {
    const token = await fixtures.createToken({ keys: [] });
    await associateContract(token);
    await checkCall(
      hts,
      "dissociateTokenCall",
      [await contractAddress(), token.address],
      "hts/token-management/dissociate-token",
    );
  });

  it("dissociateTokens", async () => {
    const tokens = [await fixtures.createToken({ keys: [] }), await fixtures.createToken({ keys: [] })];
    const addresses = tokens.map((t) => t.address);
    await send("associateTokensCall", await contractAddress(), addresses);
    await checkCall(
      hts,
      "dissociateTokensCall",
      [await contractAddress(), addresses],
      "hts/token-management/dissociate-tokens",
    );
  });

  it("HRC-719 associate", async () => {
    const token = await fixtures.createToken({ keys: [] });
    await checkCall(hts, "hrc719AssociateCall", [token.address], "hts/token-management/hrc719-associate");
  });

  it("HRC-719 dissociate", async () => {
    const token = await fixtures.createToken({ keys: [] });
    await associateContract(token);
    await checkCall(hts, "hrc719DissociateCall", [token.address], "hts/token-management/hrc719-dissociate");
  });

  // ---------------------------------------------------------------- approvals (the contract is the owner)
  describe("approvals", () => {
    let ft, nft;

    before(async () => {
      ft = await fixtures.createToken({ keys: [] });
      // the contract owns the serials 1 (approve NFT), 2 (ERC-721 approve) and 3
      nft = await fixtures.createToken({ nft: true, keys: ["supply"] });
      await fixtures.mintNfts(nft, 3);
      await associateContract(ft);
      await associateContract(nft);
      for (const serial of [1, 2, 3]) {
        await fixtures.transferNftToAddress(nft, await contractAddress(), serial);
      }
    });

    it("approve", async () => {
      await checkCall(hts, "approveCall", [ft.address, await fixtures.newAddress(), 5], "hts/token-management/approve");
    });

    it("approveNFT", async () => {
      await checkCall(
        hts,
        "approveNFTCall",
        [nft.address, await fixtures.newAddress(), 1],
        "hts/token-management/approve-nft",
      );
    });

    it("setApprovalForAll", async () => {
      await checkCall(
        hts,
        "setApprovalForAllCall",
        [nft.address, await fixtures.newAddress(), true],
        "hts/token-management/set-approval-for-all",
      );
    });

    it("ERC-20 approve", async () => {
      await checkCall(
        hts,
        "erc20ApproveCall",
        [ft.address, await fixtures.newAddress(), 6],
        "hts/token-management/erc20-approve",
      );
    });

    it("ERC-721 approve", async () => {
      await checkCall(
        hts,
        "erc721ApproveCall",
        [nft.address, await fixtures.newAddress(), 2],
        "hts/token-management/erc721-approve",
      );
    });

    it("ERC-721 setApprovalForAll", async () => {
      await checkCall(
        hts,
        "erc721SetApprovalForAllCall",
        [nft.address, await fixtures.newAddress(), false],
        "hts/token-management/erc721-set-approval-for-all",
      );
    });
  });

  // ---------------------------------------------------------------- token management
  // A token the holder is associated with (and has KYC and tokens of)
  async function tokenWithHolder({ nft = false, keys }) {
    const token = await fixtures.createToken({ nft, keys: ["admin", ...keys] });
    await fixtures.associate(holder, token);
    return token;
  }

  it("wipeTokenAccount", async () => {
    const token = await tokenWithHolder({ keys: ["kyc", "wipe"] });
    await fixtures.grantKyc(holder, token);
    await fixtures.transferFt(token, holder, 100);
    await fixtures.useContractKeys(token, ["wipe"]);
    await checkCall(
      hts,
      "wipeTokenAccountCall",
      [token.address, holder.address, 10],
      "hts/token-management/wipe-token-account",
    );
  });

  it("wipeTokenAccountNFT", async () => {
    const token = await tokenWithHolder({
      nft: true,
      keys: ["kyc", "supply", "wipe"],
    });
    await fixtures.grantKyc(holder, token);
    await fixtures.mintNfts(token, 1);
    await fixtures.transferNft(token, holder, 1);
    await fixtures.useContractKeys(token, ["wipe"]);
    await checkCall(
      hts,
      "wipeTokenAccountNFTCall",
      [token.address, holder.address, [1]],
      "hts/token-management/wipe-token-account-nft",
    );
  });

  it("freezeToken", async () => {
    const token = await tokenWithHolder({ keys: ["freeze"] });
    await fixtures.useContractKeys(token, ["freeze"]);
    await checkCall(hts, "freezeTokenCall", [token.address, holder.address], "hts/token-management/freeze-token");
  });

  it("unfreezeToken", async () => {
    const token = await tokenWithHolder({ keys: ["freeze"] });
    await fixtures.freeze(token, holder);
    await fixtures.useContractKeys(token, ["freeze"]);
    await checkCall(hts, "unfreezeTokenCall", [token.address, holder.address], "hts/token-management/unfreeze-token");
  });

  it("grantTokenKyc", async () => {
    const token = await tokenWithHolder({ keys: ["kyc"] });
    await fixtures.useContractKeys(token, ["kyc"]);
    await checkCall(hts, "grantTokenKycCall", [token.address, holder.address], "hts/token-management/grant-token-kyc");
  });

  it("revokeTokenKyc", async () => {
    const token = await tokenWithHolder({ keys: ["kyc"] });
    await fixtures.grantKyc(holder, token);
    await fixtures.useContractKeys(token, ["kyc"]);
    await checkCall(
      hts,
      "revokeTokenKycCall",
      [token.address, holder.address],
      "hts/token-management/revoke-token-kyc",
    );
  });

  it("pauseToken", async () => {
    const token = await fixtures.createToken({ keys: ["admin", "pause"] });
    await fixtures.useContractKeys(token, ["pause"]);
    await checkCall(hts, "pauseTokenCall", [token.address], "hts/token-management/pause-token");
  });

  it("unpauseToken", async () => {
    const token = await fixtures.createToken({ keys: ["admin", "pause"] });
    await fixtures.useContractKeys(token, ["pause"]);
    // a paused token cannot be updated, so the contract (the pause key) pauses it after the update
    await send("pauseTokenCall", token.address);
    await checkCall(hts, "unpauseTokenCall", [token.address], "hts/token-management/unpause-token");
  });

  it("deleteToken", async () => {
    const token = await fixtures.createToken({ keys: [], contractAdmin: true });
    await checkCall(hts, "deleteTokenCall", [token.address], "hts/token-management/delete-token");
  });

  it("updateTokenInfo", async () => {
    const token = await fixtures.createToken({ keys: [], contractAdmin: true });
    // a zero treasury and expiry, and no keys, leave them unchanged
    const tokenInfo = ["UpdatedName", "UPD", ZERO_ADDRESS, "updated memo", false, 0, false, [], [0, ZERO_ADDRESS, 0]];
    await checkCall(hts, "updateTokenInfoCall", [token.address, tokenInfo], "hts/token-management/update-token-info");
  });

  it("updateTokenExpiryInfo", async () => {
    const token = await fixtures.createToken({ keys: [], contractAdmin: true });
    await checkCall(
      hts,
      "updateTokenExpiryInfoCall",
      [token.address, [HtsFixtures.laterExpirySecond(), ZERO_ADDRESS, 0]],
      "hts/token-management/update-token-expiry-info",
    );
  });

  it("updateTokenKeys", async () => {
    const token = await fixtures.createToken({
      keys: ["supply"],
      contractAdmin: true,
    });
    // the new supply key is the calling contract, so no other signature is needed
    const supplyKey = [SUPPLY_KEY_TYPE, [false, await contractAddress(), "0x", "0x", ZERO_ADDRESS]];
    await checkCall(hts, "updateTokenKeysCall", [token.address, [supplyKey]], "hts/token-management/update-token-keys");
  });

  // custom fees, in the format of the update of the custom fees (the amounts are int64)
  const fixedHbarFee = () => [1, ZERO_ADDRESS, true, false, feeCollector.address];

  it("updateFungibleTokenCustomFees", async () => {
    const token = await fixtures.createToken({
      keys: ["admin", "feeSchedule"],
    });
    await fixtures.useContractKeys(token, ["feeSchedule"]);
    // the collector of a fractional fee has to be associated with the token
    await fixtures.associateSdkAccount(feeCollector, [token]);
    await checkCall(
      hts,
      "updateFungibleTokenCustomFeesCall",
      [token.address, [fixedHbarFee()], [[1, 100, 1, 10, false, feeCollector.address]]],
      "hts/token-management/update-fungible-token-custom-fees",
    );
  });

  it("updateNonFungibleTokenCustomFees", async () => {
    const token = await fixtures.createToken({
      nft: true,
      keys: ["admin", "supply", "feeSchedule"],
    });
    await fixtures.useContractKeys(token, ["feeSchedule"]);
    await checkCall(
      hts,
      "updateNonFungibleTokenCustomFeesCall",
      [token.address, [fixedHbarFee()], [[1, 10, 0, ZERO_ADDRESS, false, feeCollector.address]]],
      "hts/token-management/update-non-fungible-token-custom-fees",
    );
  });
});
