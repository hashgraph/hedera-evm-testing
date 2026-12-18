// SPDX-License-Identifier: Apache-2.0
const { ethers } = require("hardhat");
const { GAS_LIMIT_2_000_000, GAS_LIMIT_5_000_000 } = require("../../utils/constants");
const { createSDKClient } = require("../../utils/utils");
const { checkEth, checkMirrorNode } = require("./utils/gas-baseline");
const { createSender } = require("./utils/sender");
const { HtsFixtures } = require("./utils/hts-fixtures");

describe("Gas baseline: HTS views (0x167)", () => {
  let sender, sdkClient, hts, fixtures;
  let ft, nft, spender, operator;

  before(async () => {
    sender = await createSender();
    sdkClient = await createSDKClient();
    fixtures = new HtsFixtures(sender, sdkClient);
    const factory = await ethers.getContractFactory("HtsViewsGasBaselineContract", sender);
    hts = await factory.deploy(GAS_LIMIT_5_000_000);
    await hts.waitForDeployment();
    // the sender owns 10 of the fungible token and the NFT with the serial 1, and approves the spender and the operator
    spender = await fixtures.newAccount();
    operator = await fixtures.newAccount();
    ft = await fixtures.createToken();
    nft = await fixtures.createToken({ nft: true });
    await fixtures.associate(sender, ft);
    await fixtures.associate(sender, nft);
    await fixtures.grantKyc(sender, ft);
    await fixtures.grantKyc(sender, nft);
    await fixtures.mintNfts(nft, 1);
    await fixtures.transferFt(ft, sender, 10);
    await fixtures.transferNft(nft, sender, 1);
    await (await fixtures.erc20(ft, sender).approve(spender.address, 5, GAS_LIMIT_2_000_000)).wait();
    await (await fixtures.erc721(nft, sender).approve(spender.address, 1, GAS_LIMIT_2_000_000)).wait();
    await (await fixtures.erc721(nft, sender).setApprovalForAll(operator.address, true, GAS_LIMIT_2_000_000)).wait();
  });

  after(() => sdkClient?.close());

  // The call under test is sent by the sender. The baseline is checked twice for the same call: ETH (JSON-RPC) and MN
  // (mirror node). A view is sent as a transaction (`send`), so that it runs on the consensus node.
  async function check(fn, args, baseline, options) {
    const tx = await hts[fn].send(...args, GAS_LIMIT_2_000_000);
    await checkEth(tx, baseline, { contract: hts, ...options });
    await checkMirrorNode(tx.hash, baseline, tx);
  }

  // Token info, expiry and keys change from run to run (times, keys): the size of the event pins their shape.
  const classic = [
    ["is-token", "isTokenCall", () => [ft.address]],
    ["get-token-type", "getTokenTypeCall", () => [ft.address]],
    ["get-token-info", "getTokenInfoCall", () => [ft.address], ["GetTokenInfoResult.tokenInfo"]],
    ["get-fungible-token-info", "getFungibleTokenInfoCall", () => [ft.address], ["GetFungibleTokenInfoResult.fungibleTokenInfo"]],
    ["get-non-fungible-token-info", "getNonFungibleTokenInfoCall", () => [nft.address, 1], ["GetNonFungibleTokenInfoResult.nonFungibleTokenInfo"]],
    ["get-token-custom-fees", "getTokenCustomFeesCall", () => [ft.address]],
    ["get-token-default-freeze-status", "getTokenDefaultFreezeStatusCall", () => [ft.address]],
    ["get-token-default-kyc-status", "getTokenDefaultKycStatusCall", () => [ft.address]],
    ["get-token-expiry-info", "getTokenExpiryInfoCall", () => [ft.address], ["GetTokenExpiryInfoResult.expiry"]],
    ["get-token-key", "getTokenKeyCall", () => [ft.address, 1], ["GetTokenKeyResult.key"]],
    ["is-frozen", "isFrozenCall", () => [ft.address, sender.address]],
    ["is-kyc", "isKycCall", () => [ft.address, sender.address]],
    ["allowance", "allowanceCall", () => [ft.address, sender.address, spender.address]],
    ["get-approved", "getApprovedCall", () => [nft.address, 1]],
    ["is-approved-for-all", "isApprovedForAllCall", () => [nft.address, sender.address, operator.address]],
  ];
  const redirected = [
    ["erc20-name", "erc20NameCall", () => [ft.address]],
    ["erc20-symbol", "erc20SymbolCall", () => [ft.address]],
    ["erc20-decimals", "erc20DecimalsCall", () => [ft.address]],
    ["erc20-total-supply", "erc20TotalSupplyCall", () => [ft.address]],
    ["erc20-balance-of", "erc20BalanceOfCall", () => [ft.address, sender.address]],
    ["erc20-allowance", "erc20AllowanceCall", () => [ft.address, sender.address, spender.address]],
    ["erc721-owner-of", "erc721OwnerOfCall", () => [nft.address, 1]],
    ["erc721-token-uri", "erc721TokenUriCall", () => [nft.address, 1]],
    ["erc721-get-approved", "erc721GetApprovedCall", () => [nft.address, 1]],
    ["erc721-is-approved-for-all", "erc721IsApprovedForAllCall", () => [nft.address, sender.address, operator.address]],
    ["hrc719-is-associated", "hrc719IsAssociatedCall", () => [ft.address]],
  ];

  for (const [baseline, fn, args, masked] of [...classic, ...redirected]) {
    it(fn.replace(/Call$/, ""), async () => {
      await check(fn, args(), `hts/views/${baseline}`, { masked });
    });
  }
});
