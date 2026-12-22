// SPDX-License-Identifier: Apache-2.0
//
// Harness of the EVM gas baseline: pins `gasUsed` and the records of the system contract functions.
// See "EVM baseline. gas used are not changed Plan.md".
//
//   checkEth(tx, baseline, options)         standard JSON-RPC API only (through ethers)
//   checkMirrorNode(hash, baseline, tx)      mirror node REST API
//   check(tx, baseline, options)            both checks for a call already sent
//   checkCall(contract, fn, args, baseline, options)  sends the call under test, then both checks
//   deploy(name, signer, ...args)            deploys a contract of the baseline
//
// `GAS_BASELINE_RECORD=true` writes the snapshots instead of comparing them.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert");
const util = require("node:util");
const { ethers } = require("hardhat");
const { MirrorNode } = require("../../../utils/mirror-node");
const Async = require("../../../utils/async");
const { GAS_LIMIT_2_000_000, GAS_LIMIT_5_000_000 } = require("../../../utils/constants");

const RECORD = process.env.GAS_BASELINE_RECORD === "true";
const BASELINES_DIR = path.join(__dirname, "..", "baselines");
const MASKED = "<masked>";
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
// Hedera system accounts (fee collectors, nodes, staking rewards...): their transfers are fees.
const SYSTEM_ACCOUNT_MAX_NUM = 1000;

/**
 * 21,000 plus 4 gas for each zero byte and 16 gas for each non-zero byte of the call data. Addresses in the call data
 * change from run to run, so the raw `gasUsed` does too; the baseline pins what is above the intrinsic gas.
 * (The EIP-7623 floor does not apply, the execution gas of these calls is far above it.)
 */
function intrinsicGas(data) {
  let gas = 21_000;
  for (const byte of ethers.getBytes(data)) {
    gas += byte === 0 ? 4 : 16;
  }
  return gas;
}

function baselineFile(baseline, suffix = ".json") {
  return path.join(BASELINES_DIR, `${baseline}${suffix}`);
}

function readJson(file) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
}

function writeJson(file, json) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
}

/** Records or compares one part (`eth` or `mn`) of the baseline file. */
function pin(baseline, part, actual) {
  // normalize (bigint, undefined) the same way for the record and for the comparison
  actual = JSON.parse(JSON.stringify(actual, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
  if (RECORD) {
    const json = readJson(baselineFile(baseline));
    json[part] = actual;
    writeJson(baselineFile(baseline), json);
    console.log("Recorded baseline '%s' (%s)", baseline, part);
    return;
  }
  const expected = readJson(baselineFile(baseline))[part];
  assert.ok(expected !== undefined, `No '${part}' baseline for '${baseline}'. Record it with GAS_BASELINE_RECORD=true`);
  try {
    assert.deepStrictEqual(actual, expected);
  } catch (e) {
    const actualFile = baselineFile(baseline, ".actual.json");
    const json = readJson(actualFile);
    json[part] = actual;
    writeJson(actualFile, json);
    throw new Error(`Baseline '${baseline}' (${part}) changed. Actual snapshot: ${actualFile}\n${e.message}`);
  }
}

/** Masks the values that change from run to run: addresses, and the values the caller names in `masked`. */
function maskValue(value) {
  if (typeof value === "string" && ADDRESS.test(value)) return MASKED;
  if (Array.isArray(value)) return value.map(maskValue);
  return value;
}

function decodeEvents(receipt, contract, masked) {
  if (!contract) return undefined;
  return receipt.logs.map((log) => {
    const parsed = contract.interface.parseLog(log);
    if (parsed === null) return { name: "unknown", topics: log.topics.length };
    const args = {};
    parsed.fragment.inputs.forEach((input, i) => {
      const key = `${parsed.name}.${input.name}`;
      args[input.name] = masked.includes(key) ? MASKED : maskValue(parsed.args[i]);
    });
    return { name: parsed.name, args };
  });
}

/**
 * ETH check: only the standard Ethereum JSON-RPC API, through ethers.
 *
 * @param tx the response of the call under test (`await contract.fn(..., GAS_LIMIT_2_000_000)`)
 * @param {string} baseline e.g. `has/is-authorized-raw-ecdsa`
 * @param {{contract?: import("ethers").Contract, masked?: string[]}} options `contract` decodes the events,
 *   `masked` lists the event values that change from run to run (`"EventName.arg"`), `extra` is pinned as it is (e.g.
 *   the tinybars a `ClassicCreatesCall` keeps, from the balance of the contract before and after the call)
 */
async function checkEth(tx, baseline, { contract, masked = [], extra } = {}) {
  const intrinsic = intrinsicGas(tx.data);
  let receipt = await tx.wait();
  // The relay can return a receipt before the mirror node has the whole contract result, with a gasUsed below the
  // intrinsic gas (seen once in a run): read it again until it is complete
  for (let i = 0; receipt.gasUsed < BigInt(intrinsic) && i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    receipt = await ethers.provider.getTransactionReceipt(tx.hash);
  }
  const snapshot = {
    status: receipt.status,
    type: tx.type,
    gasUsedAboveIntrinsic: Number(receipt.gasUsed) - intrinsic,
    logs: receipt.logs.map((log) => ({
      topics: log.topics.length,
      dataBytes: ethers.dataLength(log.data),
    })),
    events: decodeEvents(receipt, contract, masked),
  };
  if (extra !== undefined) snapshot.extra = extra;
  pin(baseline, "eth", snapshot);
}

function bytesOf(hex) {
  return hex && hex !== "0x" ? ethers.dataLength(hex) : 0;
}

/**
 * The fee goes to the system accounts (and depends on the gas price and the exchange rate), and the payer is charged
 * the same amount. Both are dropped, so that what is left is the movement of value (the hbar sent with the call, the
 * `ClassicCreatesCall` surcharge).
 */
function maskTransfers(transfers, payerNum) {
  const all = transfers ?? [];
  const isSystem = (t) => Number(t.account.split(".")[2]) <= SYSTEM_ACCOUNT_MAX_NUM;
  const fee = all.filter(isSystem).reduce((sum, t) => sum + t.amount, 0);
  return all
    .filter((t) => !isSystem(t))
    .map((t) => ({
      account: MASKED,
      amount: Number(t.account.split(".")[2]) === payerNum ? t.amount + fee : t.amount,
      is_approval: t.is_approval,
    }))
    .filter((t) => t.amount !== 0);
}

/**
 * MN check: the mirror node REST API, for the fields only Hedera shows.
 *
 * @param {string} hash hash of the Ethereum transaction
 * @param {string} baseline e.g. `has/is-authorized-raw-ecdsa`
 * @param {{data: string}} tx the call under test (`data` gives the intrinsic gas)
 */
async function checkMirrorNode(hash, baseline, tx) {
  const mn = new MirrorNode();
  const intrinsic = intrinsicGas(tx.data);
  const wait = (name, exec, condition) => Async.waitForCondition(name, exec, condition, 1000, 60);

  const result = await wait(
    `contract result ${hash}`,
    () => mn.getContractResults(hash),
    (r) => r && r.hash !== undefined,
  );
  const actions = await wait(
    `contract actions ${hash}`,
    () => mn.getContractResultActions(hash),
    (r) => r && Array.isArray(r.actions) && r.actions.length > 0,
  );
  const parent = await wait(
    `transaction at ${result.timestamp}`,
    () => mn.getTransactionByTimestamp(result.timestamp),
    (r) => r && r.transactions && r.transactions.length > 0,
  );
  const transactions = await wait(
    `transaction ${parent.transactions[0].transaction_id}`,
    () => mn.getTransaction(parent.transactions[0].transaction_id),
    (r) => r && r.transactions && r.transactions.length > 0,
  );
  if (process.env.GAS_BASELINE_DEBUG) {
    console.log(util.inspect({ result, actions, transactions }, { depth: null }));
  }

  // the sender, a long-zero address (`0x00..03ec` is 0.0.1004), is charged the fee
  const payerNum = parseInt(result.from, 16);

  const snapshot = {
    result: {
      result: result.result,
      status: result.status,
      error_message: result.error_message,
      gas_limit: result.gas_limit,
      gas_used: result.gas_used - intrinsic,
      gas_consumed: result.gas_consumed - intrinsic,
      amount: result.amount,
      call_result_bytes: bytesOf(result.call_result),
      logs: (result.logs ?? []).map((log) => ({
        topics: log.topics.length,
        dataBytes: bytesOf(log.data),
      })),
    },
    actions: actions.actions.map((a) => ({
      call_depth: a.call_depth,
      call_operation_type: a.call_operation_type,
      call_type: a.call_type,
      result_data_type: a.result_data_type,
      // The gas given to the call: the intrinsic gas is added back (it depends on the call data). A nested call gets
      // all but 1/64 of the gas left (rounded down), which differs by 1 with the call data, so it is masked.
      gas: a.call_depth === 0 ? a.gas + intrinsic : MASKED,
      gas_used: a.gas_used,
      value: a.value,
    })),
    transactions: transactions.transactions
      .sort((x, y) => x.nonce - y.nonce)
      .map((t) => ({
        nonce: t.nonce,
        name: t.name,
        result: t.result,
        transfers: maskTransfers(t.transfers, payerNum),
        token_transfers: (t.token_transfers ?? []).map((tt) => ({
          account: MASKED,
          amount: tt.amount,
          token_id: MASKED,
        })),
      })),
  };
  pin(baseline, "mirror_node", snapshot);
}

/**
 * Both checks of the call under test: ETH (JSON-RPC) and MN (mirror node).
 *
 * @param options the options of `checkEth` (`contract`, `masked`, `extra`)
 */
async function check(tx, baseline, options = {}) {
  await checkEth(tx, baseline, options);
  await checkMirrorNode(tx.hash, baseline, tx);
}

/**
 * Sends the call under test as a transaction (also a view, so that it runs on the consensus node), with the gas limit
 * of the baselines, then checks it. The events are decoded with the ABI of `contract`.
 *
 * @param {{value?: bigint, masked?: string[], extra?: object}} options `value` is sent with the call
 * @returns the transaction
 */
async function checkCall(contract, fn, args, baseline, { value, ...options } = {}) {
  const tx = await contract[fn].send(...args, {
    ...GAS_LIMIT_2_000_000,
    ...(value !== undefined && { value }),
  });
  await check(tx, baseline, { contract, ...options });
  return tx;
}

/** Deploys a contract of the baseline (the wrappers need more than 2,000,000 gas: code deposit). */
async function deploy(name, signer, ...args) {
  const factory = await ethers.getContractFactory(name, signer);
  const contract = await factory.deploy(...args, GAS_LIMIT_5_000_000);
  await contract.waitForDeployment();
  return contract;
}

module.exports = {
  check,
  checkCall,
  checkEth,
  checkMirrorNode,
  deploy,
  intrinsicGas,
};
