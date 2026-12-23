// SPDX-License-Identifier: Apache-2.0
//
// Setup of the HTS gas baseline tests: tokens, accounts, associations and allowances. The Hedera SDK is used only to
// create the tokens (with keys, which ethers cannot set) and for the operations that need a key of the token. The
// operator of the SDK client is the treasury and holds every key of the tokens.
const { ethers } = require("hardhat");
const {
  AccountAllowanceApproveTransaction,
  AccountCreateTransaction,
  AccountId,
  CustomFixedFee,
  Hbar,
  TokenAirdropTransaction,
  TokenAssociateTransaction,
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
    this.contractAddress = address;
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
    await (
      await this.sender.sendTransaction({
        to: wallet.address,
        value: ethers.parseEther("10"),
      })
    ).wait();
    await (
      await wallet.sendTransaction({
        to: this.sender.address,
        value: 10_000_000_000,
        gasLimit: 100_000,
      })
    ).wait();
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
    // a name that a call returns (`name()`) is fixed, the others have a counter in it
    name,
  } = {}) {
    const n = counter++;
    const tx = new TokenCreateTransaction()
      .setTokenName(name ?? `GasBaseline${nft ? "Nft" : "Ft"}${n}`)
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
    await (
      await this.sender.sendTransaction({
        to: address,
        value: ethers.parseEther("1"),
      })
    ).wait();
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
    await (
      await new TokenMintTransaction().setTokenId(token.tokenId).setMetadata(metadata).execute(this.sdk)
    ).getReceipt(this.sdk);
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

  /**
   * The collector of the custom fees: an account of `newSdkAccount` (no alias, taken by its long-zero address), created
   * once. It is not the treasury, which is exempt from the custom fees of its tokens.
   */
  async feeCollector() {
    this.feeCollectorAccount ??= await this.newSdkAccount();
    return this.feeCollectorAccount;
  }

  /** A custom fee of tinybars that the sender of every transfer pays, to the fee collector. */
  async hbarFee(tinybars = 1) {
    const { accountId } = await this.feeCollector();
    return new CustomFixedFee().setHbarAmount(Hbar.fromTinybars(tinybars)).setFeeCollectorAccountId(accountId);
  }

  /** Associates an account of `newSdkAccount` with the tokens (with the SDK; `associate` is for a wallet). */
  async associateSdkAccount(account, tokens) {
    await (
      await new TokenAssociateTransaction()
        .setAccountId(account.accountId)
        .setTokenIds(tokens.map((t) => t.tokenId))
        .execute(this.sdk)
    ).getReceipt(this.sdk);
  }

  /**
   * A new account without an alias, with the key of the operator, associated with the tokens. It is taken by its
   * long-zero address. `autoAssociations` -1 is unlimited (a token is associated by the transfer).
   */
  async newSdkAccount({ tokens = [], autoAssociations = 0 } = {}) {
    const { accountId } = await (
      await new AccountCreateTransaction()
        .setKeyWithoutAlias(this.key)
        .setInitialBalance(new Hbar(1))
        .setMaxAutomaticTokenAssociations(autoAssociations)
        .execute(this.sdk)
    ).getReceipt(this.sdk);
    const account = { accountId, address: `0x${accountId.toSolidityAddress()}` };
    if (tokens.length) await this.associateSdkAccount(account, tokens);
    return account;
  }

  /**
   * A token that the wrapper contract holds: it associates itself (`associateSetupCall`), and gets 1000 units of a
   * fungible token, or the serials 1..serials of an NFT.
   */
  async contractToken(wrapper, { nft = false, customFees = [], serials = 1, name } = {}) {
    const token = await this.createToken({
      nft,
      keys: nft ? ["supply"] : [],
      customFees,
      name,
    });
    await (await wrapper.associateSetupCall(token.address, GAS_LIMIT_2_000_000)).wait();
    if (nft) {
      await this.mintNfts(token, serials);
      for (let serial = 1; serial <= serials; serial++) await this.transferNftTo(token, this.contractAddress, serial);
    } else {
      await this.transferFtTo(token, this.contractAddress, 1000);
    }
    return token;
  }

  /** hbar to a contract (or an account) by its address */
  async fundHbar(address, hbar) {
    await (
      await new TransferTransaction()
        .addHbarTransfer(this.treasury, new Hbar(-hbar))
        .addHbarTransfer(AccountId.fromEvmAddress(0, 0, address), new Hbar(hbar))
        .execute(this.sdk)
    ).getReceipt(this.sdk);
  }

  /** Fungible tokens from the treasury to a contract or to an account of `newSdkAccount` */
  async transferFtTo(token, target, amount) {
    const to = target.accountId ?? AccountId.fromEvmAddress(0, 0, target);
    await (
      await new TransferTransaction()
        .addTokenTransfer(token.tokenId, this.treasury, -amount)
        .addTokenTransfer(token.tokenId, to, amount)
        .execute(this.sdk)
    ).getReceipt(this.sdk);
  }

  /** An NFT from the treasury to a contract or to an account of `newSdkAccount` */
  async transferNftTo(token, target, serial) {
    const to = target.accountId ?? AccountId.fromEvmAddress(0, 0, target);
    await (
      await new TransferTransaction().addNftTransfer(token.tokenId, serial, this.treasury, to).execute(this.sdk)
    ).getReceipt(this.sdk);
  }

  /**
   * An airdrop of 10 units of the token, or of the serial, to a contract or an account, from the treasury or from an
   * account of `newSdkAccount` (`from`, which holds them; its key is the key of the operator).
   */
  async airdropTo(token, target, { serial, from } = {}) {
    const to = target.accountId ?? AccountId.fromEvmAddress(0, 0, target);
    const sender = from?.accountId ?? this.treasury;
    const tx = new TokenAirdropTransaction();
    if (serial) tx.addNftTransfer(token.tokenId, serial, sender, to);
    else tx.addTokenTransfer(token.tokenId, sender, -10).addTokenTransfer(token.tokenId, to, 10);
    await (await tx.execute(this.sdk)).getReceipt(this.sdk);
  }

  /** The contract can spend the fungible tokens, or all the NFTs, of an account of `newSdkAccount` */
  async approveContract(owner, token, { amount, allSerials = false }) {
    // the spender is the contract by its number (the mirror node has it)
    const spender = await this.accountId(this.contractAddress);
    const tx = new AccountAllowanceApproveTransaction();
    if (allSerials) tx.approveTokenNftAllowanceAllSerials(token.tokenId, owner.accountId, spender);
    else tx.approveTokenAllowance(token.tokenId, owner.accountId, spender, amount);
    await (await tx.execute(this.sdk)).getReceipt(this.sdk);
  }

  erc20(token, wallet) {
    return new ethers.Contract(token.address, ERC20, wallet);
  }

  erc721(token, wallet) {
    return new ethers.Contract(token.address, ERC721, wallet);
  }
}

module.exports = { HtsFixtures };
