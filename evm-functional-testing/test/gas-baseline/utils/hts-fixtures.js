// SPDX-License-Identifier: Apache-2.0
//
// Setup of the HTS gas baseline tests: tokens, accounts, associations and allowances. The Hedera SDK is used only to
// create the tokens (with keys, which ethers cannot set) and for the operations that need a key of the token. The
// operator of the SDK client is the treasury and holds every key of the tokens.
const { ethers } = require("hardhat");
const {
  AccountId,
  ContractId,
  KeyList,
  Timestamp,
  TokenCreateTransaction,
  TokenFreezeTransaction,
  TokenGrantKycTransaction,
  TokenMintTransaction,
  TokenType,
  TokenUpdateTransaction,
  TransferTransaction,
} = require("@hiero-ledger/sdk");
const { MirrorNode } = require("../../../utils/mirror-node");
const { GAS_LIMIT_2_000_000 } = require("../../../utils/constants");

const HRC719 = ["function associate() returns (int64)"];
const ERC20 = ["function approve(address spender, uint256 amount) returns (bool)"];
const ERC721 = [
  "function approve(address to, uint256 tokenId)",
  "function setApprovalForAll(address operator, bool approved)",
];

const KEY_SETTERS = {
  admin: "setAdminKey",
  kyc: "setKycKey",
  freeze: "setFreezeKey",
  supply: "setSupplyKey",
  wipe: "setWipeKey",
  pause: "setPauseKey",
  feeSchedule: "setFeeScheduleKey",
};
const DAY_MS = 24 * 60 * 60 * 1000;
// the expiry of every token, so that a later expiry can be set
const EXPIRY_DAYS = 80;
const LATER_EXPIRY_DAYS = 85;

let counter = 0;

class HtsFixtures {
  constructor(sender, sdkClient) {
    this.sender = sender;
    this.sdk = sdkClient;
    this.treasury = sdkClient.operatorAccountId;
    this.key = sdkClient.operatorPublicKey;
    this.mirrorNode = new MirrorNode();
  }

  /** The contract that is the key of the tokens (a wrapper contract): a call of it is signed by the contract. */
  setContract(address) {
    this.contractId = ContractId.fromEvmAddress(0, 0, address);
    return this;
  }

  /** The expiry, in seconds, of the tokens, and a later one. */
  static expirySecond() {
    return Math.floor((Date.now() + EXPIRY_DAYS * DAY_MS) / 1000);
  }

  static laterExpirySecond() {
    return Math.floor((Date.now() + LATER_EXPIRY_DAYS * DAY_MS) / 1000);
  }

  /** The address of a token, as the system contracts take it. */
  static addressOf(tokenId) {
    return `0x${tokenId.toSolidityAddress()}`;
  }

  /** A new funded account, with its key: it can send a transaction (so it is not hollow). */
  async newAccount() {
    const wallet = ethers.Wallet.createRandom(ethers.provider);
    await (await this.sender.sendTransaction({ to: wallet.address, value: ethers.parseEther("10") })).wait();
    await (await wallet.sendTransaction({ to: this.sender.address, value: 10_000_000_000, gasLimit: 100_000 })).wait();
    return wallet;
  }

  async accountId(address) {
    const { account } = await this.mirrorNode.getAccount(address);
    return AccountId.fromString(account);
  }

  /**
   * A token whose treasury is the operator, with all the keys of the operator.
   * @param {{nft?: boolean, keys?: string[], freezeDefault?: boolean, kycDefault?: boolean, customFees?: object[]}} o
   * `keys` lists the keys to set: admin, kyc, freeze, supply, wipe, pause, feeSchedule
   */
  async createToken({
    nft = false,
    keys = ["admin", "kyc", "freeze", "supply", "wipe", "pause", "feeSchedule"],
    // the admin key of a token has to sign when it is set, which a contract key cannot do, so a contract that can
    // update or delete the token is a threshold key that either the operator or the contract can sign
    contractAdmin = false,
    freezeDefault = false,
    customFees = [],
  } = {}) {
    const n = counter++;
    const tx = new TokenCreateTransaction()
      .setTokenName(`GasBaseline${nft ? "Nft" : "Ft"}${n}`)
      .setTokenSymbol(nft ? "GBN" : "GBF")
      .setTreasuryAccountId(this.treasury)
      .setTokenType(nft ? TokenType.NonFungibleUnique : TokenType.FungibleCommon)
      .setInitialSupply(nft ? 0 : 1_000_000)
      .setFreezeDefault(freezeDefault)
      .setExpirationTime(Timestamp.fromDate(new Date(HtsFixtures.expirySecond() * 1000)));
    if (!nft) tx.setDecimals(2);
    for (const key of keys) tx[KEY_SETTERS[key]](this.key);
    if (contractAdmin) tx.setAdminKey(new KeyList([this.key, this.contractId], 1));
    if (customFees.length) tx.setCustomFees(customFees);
    const { tokenId } = await (await tx.execute(this.sdk)).getReceipt(this.sdk);
    return { tokenId, address: HtsFixtures.addressOf(tokenId) };
  }

  /**
   * The keys become the contract, after the setup that needs the key of the operator (grant KYC, freeze, mint...). The
   * admin key (the operator) signs.
   */
  async useContractKeys(token, keys) {
    const tx = new TokenUpdateTransaction().setTokenId(token.tokenId);
    for (const key of keys) tx[KEY_SETTERS[key]](this.contractId);
    await (await tx.execute(this.sdk)).getReceipt(this.sdk);
  }

  async freeze(token, account) {
    const accountId = await this.accountId(account.address);
    await (
      await new TokenFreezeTransaction().setAccountId(accountId).setTokenId(token.tokenId).execute(this.sdk)
    ).getReceipt(this.sdk);
  }

  /** A new account (hollow, as it only receives hbar), for a spender, a receiver... */
  async newAddress() {
    const { address } = ethers.Wallet.createRandom();
    await (await this.sender.sendTransaction({ to: address, value: ethers.parseEther("1") })).wait();
    return address;
  }

  /** The account associates itself with the token (HRC-719, sent by the account). */
  async associate(wallet, token) {
    await (await new ethers.Contract(token.address, HRC719, wallet).associate(GAS_LIMIT_2_000_000)).wait();
  }

  async grantKyc(account, token) {
    const accountId = await this.accountId(account.address);
    await (
      await new TokenGrantKycTransaction().setAccountId(accountId).setTokenId(token.tokenId).execute(this.sdk)
    ).getReceipt(this.sdk);
  }

  /** Mints NFTs (the serials 1, 2, ... of a new token) */
  async mintNfts(token, count) {
    const metadata = Array.from({ length: count }, (_, i) => Buffer.from(`serial-${i + 1}`));
    await (await new TokenMintTransaction().setTokenId(token.tokenId).setMetadata(metadata).execute(this.sdk)).getReceipt(
      this.sdk,
    );
  }

  async transferFt(token, account, amount) {
    const accountId = await this.accountId(account.address);
    await (
      await new TransferTransaction()
        .addTokenTransfer(token.tokenId, this.treasury, -amount)
        .addTokenTransfer(token.tokenId, accountId, amount)
        .execute(this.sdk)
    ).getReceipt(this.sdk);
  }

  async transferNft(token, account, serial) {
    const accountId = await this.accountId(account.address);
    await (
      await new TransferTransaction().addNftTransfer(token.tokenId, serial, this.treasury, accountId).execute(this.sdk)
    ).getReceipt(this.sdk);
  }

  /** A transfer of an NFT to a contract (which has to be associated with the token). */
  async transferNftToAddress(token, address, serial) {
    const accountId = AccountId.fromEvmAddress(0, 0, address);
    await (
      await new TransferTransaction().addNftTransfer(token.tokenId, serial, this.treasury, accountId).execute(this.sdk)
    ).getReceipt(this.sdk);
  }

  erc20(token, wallet) {
    return new ethers.Contract(token.address, ERC20, wallet);
  }

  erc721(token, wallet) {
    return new ethers.Contract(token.address, ERC721, wallet);
  }
}

module.exports = { HtsFixtures };
