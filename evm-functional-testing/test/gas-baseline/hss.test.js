// SPDX-License-Identifier: Apache-2.0
const { ethers } = require("hardhat");
const { proto } = require("@hiero-ledger/proto");
const {
  AccountCreateTransaction,
  AccountId,
  Hbar,
  HbarUnit,
  PrivateKey,
  ScheduleCreateTransaction,
  TransferTransaction,
} = require("@hiero-ledger/sdk");
const { GAS_LIMIT_2_000_000 } = require("../../utils/constants");
const { createSDKClient } = require("../../utils/utils");
const { MirrorNode } = require("../../utils/mirror-node");
const { checkEth, checkMirrorNode } = require("./utils/gas-baseline");
const { createSender } = require("./utils/sender");

// the facade (proxy) of a schedule: the system contract functions at the address of the schedule
const IHRC755 = ["function signSchedule() returns (int64 responseCode)"];

describe("Gas baseline: HSS (0x16b)", () => {
  let sender, sdkClient;
  let hip1215, hrc755, hip756, getScheduleInfo;
  let payer;
  // Expiry shifts (seconds from now) are unique, so that no two schedules are identical (across tests and runs)
  let expiryShift = 300 + Math.floor(Math.random() * 1_000_000);
  const nextExpiryShift = () => expiryShift++;

  async function deploy(name) {
    const factory = await ethers.getContractFactory(name, sender);
    const contract = await factory.deploy(GAS_LIMIT_2_000_000);
    await contract.waitForDeployment();
    return contract;
  }

  // A new funded ECDSA account (with its key, to sign what a schedule needs). `address` is its long-zero address,
  // the form the schedule system contract functions take for an account.
  async function newAccount() {
    const wallet = ethers.Wallet.createRandom();
    await (await sender.sendTransaction({ to: wallet.address, value: ethers.parseEther("1") })).wait();
    // the transfer creates a hollow account (no key yet): its first transaction completes it, so that it can be a payer,
    // a treasury or an auto renew account
    await (
      await wallet.connect(ethers.provider).sendTransaction({ to: sender.address, value: 10_000_000_000, gasLimit: 100_000 })
    ).wait();
    const { account } = await new MirrorNode().getAccount(wallet.address);
    wallet.longZero = ethers.zeroPadValue(ethers.toBeHex(Number(account.split(".")[2])), 20);
    return wallet;
  }

  before(async () => {
    sender = await createSender();
    sdkClient = await createSDKClient();
    hip1215 = await deploy("contracts/gas-baseline/hss/HIP1215Contract.sol:HIP1215Contract");
    hrc755 = await deploy("HRC755Contract");
    hip756 = await deploy("HIP756Contract");
    getScheduleInfo = await deploy("GetScheduleInfo");
    payer = await newAccount();
  });

  after(() => sdkClient?.close());

  // The call under test is sent by the sender. The baseline is checked twice for the same call: ETH (JSON-RPC) and MN
  // (mirror node).
  async function check(tx, contract, baseline, options) {
    await checkEth(tx, baseline, { contract, ...options });
    await checkMirrorNode(tx.hash, baseline, tx);
  }

  /** The address of the schedule a `ScheduleCreated` event reports. */
  async function scheduleOf(tx, contract) {
    const receipt = await tx.wait();
    for (const log of receipt.logs) {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === "ScheduleCreated") return parsed.args.scheduleAddress;
    }
    throw new Error("No ScheduleCreated event");
  }

  const createSchedule = async () =>
    scheduleOf(await hip1215.scheduleCallExample(nextExpiryShift(), GAS_LIMIT_2_000_000), hip1215);

  // The message a schedule signature signs: shard, realm and number of the schedule, 8 bytes each.
  function scheduleMessage(scheduleAddress) {
    const [shard, realm, num] = AccountId.fromEvmAddress(0, 0, scheduleAddress).toString().split(".");
    return ethers.solidityPacked(["uint64", "uint64", "uint64"], [shard, realm, num]);
  }

  function signatureMap(wallet, scheduleAddress) {
    const { r, s } = wallet.signingKey.sign(ethers.keccak256(scheduleMessage(scheduleAddress)));
    return proto.SignatureMap.encode({
      sigPair: [
        {
          pubKeyPrefix: ethers.getBytes(wallet.signingKey.compressedPublicKey),
          ECDSASecp256k1: ethers.getBytes(ethers.concat([r, s])),
        },
      ],
    }).finish();
  }

  it("hasScheduleCapacity", async () => {
    // a view: sent as a transaction, so that it runs on the consensus node
    const tx = await hip1215.hasScheduleCapacityExample.send(120, GAS_LIMIT_2_000_000);
    await check(tx, hip1215, "hss/has-schedule-capacity");
  });

  it("scheduleCall", async () => {
    const tx = await hip1215.scheduleCallExample(nextExpiryShift(), GAS_LIMIT_2_000_000);
    await check(tx, hip1215, "hss/schedule-call");
  });

  it("scheduleCallWithPayer", async () => {
    const tx = await hip1215.scheduleCallWithPayerExample(payer.address, nextExpiryShift(), GAS_LIMIT_2_000_000);
    await check(tx, hip1215, "hss/schedule-call-with-payer");
  });

  it("executeCallOnPayerSignature", async () => {
    const tx = await hip1215.executeCallOnPayerSignatureExample(payer.address, nextExpiryShift(), GAS_LIMIT_2_000_000);
    await check(tx, hip1215, "hss/execute-call-on-payer-signature");
  });

  it("deleteSchedule", async () => {
    const schedule = await createSchedule();
    const tx = await hip1215.deleteScheduleExample(schedule, GAS_LIMIT_2_000_000);
    await check(tx, hip1215, "hss/delete-schedule");
  });

  it("deleteSchedule through the schedule address", async () => {
    const schedule = await createSchedule();
    const tx = await hip1215.deleteScheduleProxyExample(schedule, GAS_LIMIT_2_000_000);
    await check(tx, hip1215, "hss/delete-schedule-proxy");
  });

  it("authorizeSchedule", async () => {
    const schedule = await createSchedule();
    const tx = await hrc755.authorizeScheduleCall(schedule, GAS_LIMIT_2_000_000);
    await check(tx, hrc755, "hss/authorize-schedule");
  });

  it("signSchedule", async () => {
    // a schedule that needs the signature of the payer
    const schedule = await scheduleOf(
      await hip1215.scheduleCallWithPayerExample(payer.address, nextExpiryShift(), GAS_LIMIT_2_000_000),
      hip1215,
    );
    const tx = await hrc755.signScheduleCall(schedule, signatureMap(payer, schedule), GAS_LIMIT_2_000_000);
    await check(tx, hrc755, "hss/sign-schedule");
  });

  it("signSchedule through the schedule address", async () => {
    // SDK setup: a schedule that needs the signature of the sender, which the sender signs by calling its address
    const { account } = await new MirrorNode().getAccount(sender.address);
    const receiver = AccountId.fromString(sdkClient.operatorAccountId.toString());
    // a different amount in every run, so that the schedule is not identical to one of an earlier run
    const tinybars = 1 + Math.floor(Math.random() * 1_000_000);
    const { scheduleId } = await (
      await new ScheduleCreateTransaction()
        .setScheduledTransaction(
          new TransferTransaction()
            .addHbarTransfer(AccountId.fromString(account), Hbar.from(-tinybars, HbarUnit.Tinybar))
            .addHbarTransfer(receiver, Hbar.from(tinybars, HbarUnit.Tinybar)),
        )
        .execute(sdkClient)
    ).getReceipt(sdkClient);
    const facade = new ethers.Contract(`0x${scheduleId.toSolidityAddress()}`, IHRC755, sender);
    const tx = await facade.signSchedule(GAS_LIMIT_2_000_000);
    await check(tx, null, "hss/sign-schedule-proxy");
  });

  // SDK setup: an account with an ED25519 key and no alias, as the treasury and the auto renew account of a scheduled
  // token create (the token create does not accept the long-zero address of an account that has an alias).
  async function newSdkAccount() {
    const receipt = await (
      await new AccountCreateTransaction()
        .setKeyWithoutAlias(PrivateKey.generateED25519().publicKey)
        .setInitialBalance(Hbar.fromTinybars(1000))
        .execute(sdkClient)
    ).getReceipt(sdkClient);
    return `0x${receipt.accountId.toSolidityAddress()}`;
  }

  // Schedules of a token create. A schedule is identical to another one with the same treasury and auto renew account,
  // so every schedule gets accounts of its own.
  async function scheduleTokenCreate(fn) {
    return hip756[fn](await newSdkAccount(), await newSdkAccount(), GAS_LIMIT_2_000_000);
  }

  it("scheduleNative", async () => {
    const tx = await scheduleTokenCreate("scheduleCreateFT");
    await check(tx, hip756, "hss/schedule-native");
  });

  it("getScheduledCreateFungibleTokenInfo", async () => {
    // setup: a schedule with an expiry (see `HIP756Contract.scheduleCreateFTWithExpiry`)
    const schedule = await scheduleOf(await scheduleTokenCreate("scheduleCreateFTWithExpiry"), hip756);
    const tx = await getScheduleInfo.getFungibleCreateTokenInfo(schedule, GAS_LIMIT_2_000_000);
    // the token info is pinned by the size of the event
    await check(tx, getScheduleInfo, "hss/get-scheduled-fungible-token-info", {
      masked: ["FungibleTokenInfoResult.fungibleTokenInfo"],
    });
  });

  it("getScheduledCreateNonFungibleTokenInfo", async () => {
    const schedule = await scheduleOf(await scheduleTokenCreate("scheduleCreateNFTWithExpiry"), hip756);
    const tx = await getScheduleInfo.getNonFungibleCreateTokenInfo(schedule, GAS_LIMIT_2_000_000);
    await check(tx, getScheduleInfo, "hss/get-scheduled-non-fungible-token-info", {
      masked: ["NonFungibleTokenInfoResult.nonFungibleTokenInfo"],
    });
  });
});
