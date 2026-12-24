// SPDX-License-Identifier: Apache-2.0
//
// Harness of the EVM gas baseline: pins `gasUsed` and the records of the system contract functions.
// See docs/gas-baseline/gas-baseline.md.
//
//   check(tx, baseline, options)            both checks (ETH: JSON-RPC through ethers; MN: mirror node REST API)
//                                           for a call already sent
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
 *
 * @param {string} data the call data (hex)
 * @returns {number} the intrinsic gas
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

/**
 * The values that differ between two snapshots, one line each: `path: expected -> actual` (`<none>` for a missing one).
 *
 * @param {*} expected the recorded value
 * @param {*} actual the value of this run
 * @param {string} path the path of the values (e.g. `mirror_node.actions[1].gas_used`)
 * @returns {string[]} the lines, empty when the values are equal
 */
function differences(expected, actual, path) {
  const isObject = (v) => v !== null && typeof v === "object";
  if (isObject(expected) && isObject(actual) && Array.isArray(expected) === Array.isArray(actual)) {
    const keys = Array.isArray(expected)
      ? [...Array(Math.max(expected.length, actual.length)).keys()]
      : [...new Set([...Object.keys(expected), ...Object.keys(actual)])];
    return keys.flatMap((k) =>
      differences(expected[k], actual[k], Array.isArray(expected) ? `${path}[${k}]` : `${path}.${k}`),
    );
  }
  if (util.isDeepStrictEqual(expected, actual)) return [];
  const show = (v) => (v === undefined ? "<none>" : JSON.stringify(v));
  return [`${path}: ${show(expected)} -> ${show(actual)}`];
}

/**
 * Records or compares one part (`eth` or `mirror_node`) of the baseline file.
 *
 * @param {string} baseline e.g. `has/is-authorized-raw-ecdsa`
 * @param {string} part `eth` or `mirror_node`
 * @param {object} actual the snapshot of the call under test
 * @returns {string[]} the differences with the baseline (see `differences`), empty when it matches or is recorded
 */
function pin(baseline, part, actual) {
  // normalize (bigint, undefined) the same way for the record and for the comparison
  actual = JSON.parse(JSON.stringify(actual, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
  const actualFile = baselineFile(baseline, ".actual.json");
  if (RECORD) {
    removeActualPart(actualFile, part);
    const json = readJson(baselineFile(baseline));
    json[part] = actual;
    writeJson(baselineFile(baseline), json);
    console.log("Recorded baseline '%s' (%s)", baseline, part);
    return [];
  }
  const expected = readJson(baselineFile(baseline))[part];
  assert.ok(expected !== undefined, `No '${part}' baseline for '${baseline}'. Record it with GAS_BASELINE_RECORD=true`);
  const diffs = differences(expected, actual, part);
  if (diffs.length === 0) {
    removeActualPart(actualFile, part);
    return [];
  }
  const json = readJson(actualFile);
  json[part] = actual;
  writeJson(actualFile, json);
  return diffs;
}

/**
 * Removes a part of the actual snapshot of an earlier failure once it matches (or is recorded), and the file when it
 * has no part left, so that an `.actual.json` only shows what differs now.
 *
 * @param {string} actualFile the `.actual.json` file of the baseline
 * @param {string} part `eth` or `mirror_node`
 */
function removeActualPart(actualFile, part) {
  if (!fs.existsSync(actualFile)) return;
  const json = readJson(actualFile);
  delete json[part];
  if (Object.keys(json).length === 0) fs.rmSync(actualFile);
  else writeJson(actualFile, json);
}

/**
 * Masks the values that change from run to run: addresses (also in arrays). The values the caller names in `masked` are
 * masked by `decodeEvents`.
 *
 * @param {*} value a decoded event value
 * @returns {*} the value, or `<masked>`
 */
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

// The response code of success (HAPI ResponseCodeEnum SUCCESS)
const SUCCESS_CODE = "22";

/**
 * What a call is expected to end with, checked before the snapshot is recorded or compared, so that a baseline never
 * pins a call that failed by mistake (a wrong setup gives a plausible gas too). By default every response code in the
 * events of the calling contract is SUCCESS (22), and the parent and every child transaction succeed.
 *
 * @typedef {object} Expected
 * @property {string} [responseCode] the `responseCode` of the events (default SUCCESS, 22)
 * @property {string} [childResult] the `result` of the child transactions (default SUCCESS)
 */

/**
 * The options of the checks of a call under test.
 *
 * @typedef {object} CheckOptions
 * @property {import("ethers").Contract} [contract] decodes the events (no events are pinned without it)
 * @property {string[]} [masked] the event values that change from run to run (`"EventName.arg"`)
 * @property {object} [extra] pinned as it is (e.g. the tinybars a `ClassicCreatesCall` keeps, from the balance of the
 *   contract before and after the call)
 * @property {Expected} [expected] what the call ends with
 */

/**
 * Asserts the ETH snapshot: the transaction did not revert and the `responseCode` of every event is the expected one.
 *
 * @param {string} baseline e.g. `has/is-authorized-raw-ecdsa`
 * @param {object} snapshot the ETH snapshot
 * @param {Expected} [expected] what the call ends with
 * @param {string} [expected.responseCode] the `responseCode` of the events
 */
function assertExpectedEvents(baseline, snapshot, { responseCode = SUCCESS_CODE } = {}) {
  assert.equal(snapshot.status, 1, `'${baseline}': the transaction reverted`);
  for (const event of snapshot.events ?? []) {
    if (event.args?.responseCode !== undefined) {
      assert.equal(
        event.args.responseCode,
        responseCode,
        `'${baseline}': ${event.name}.responseCode is ${event.args.responseCode}, expected ${responseCode}`,
      );
    }
  }
}

/**
 * Asserts the MN snapshot: the contract result and the parent transaction are SUCCESS, and every child transaction ends
 * with the expected result.
 *
 * @param {string} baseline e.g. `has/is-authorized-raw-ecdsa`
 * @param {object} snapshot the MN snapshot
 * @param {Expected} [expected] what the call ends with
 * @param {string} [expected.childResult] the `result` of the child transactions
 */
function assertExpectedTransactions(baseline, snapshot, { childResult = "SUCCESS" } = {}) {
  assert.equal(snapshot.result.result, "SUCCESS", `'${baseline}': the contract result is ${snapshot.result.result}`);
  for (const t of snapshot.transactions) {
    const expected = t.nonce === 0 ? "SUCCESS" : childResult;
    assert.equal(
      t.result,
      expected,
      `'${baseline}': the result of ${t.name} (nonce ${t.nonce}) is ${t.result}, expected ${expected}`,
    );
  }
}

/**
 * ETH check: only the standard Ethereum JSON-RPC API, through ethers.
 * Returns the differences with the baseline (see `pin`).
 *
 * @param {import("ethers").TransactionResponse} tx the call under test (`await contract.fn(..., GAS_LIMIT_2_000_000)`)
 * @param {string} baseline e.g. `has/is-authorized-raw-ecdsa`
 * @param {CheckOptions} [options] the options of the check
 * @param {import("ethers").Contract} [options.contract] decodes the events
 * @param {string[]} [options.masked] the event values that change from run to run (`"EventName.arg"`)
 * @param {object} [options.extra] pinned as it is
 * @param {Expected} [options.expected] what the call ends with
 */
async function checkEth(tx, baseline, { contract, masked = [], extra, expected } = {}) {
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
  assertExpectedEvents(baseline, snapshot, expected);
  return pin(baseline, "eth", snapshot);
}

function bytesOf(hex) {
  return hex && hex !== "0x" ? ethers.dataLength(hex) : 0;
}

/**
 * The fee goes to the system accounts (and depends on the gas price and the exchange rate), and the payer is charged
 * the same amount. Both are dropped, so that what is left is the movement of value (the hbar sent with the call, the
 * `ClassicCreatesCall` surcharge).
 *
 * @param {object[]} transfers the hbar `transfers` of a mirror node transaction
 * @param {number} payerNum the account number of the payer of the transaction
 * @returns {object[]} the transfers without the fees, accounts masked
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
 * Returns the differences with the baseline (see `pin`).
 *
 * @param {string} hash hash of the Ethereum transaction
 * @param {string} baseline e.g. `has/is-authorized-raw-ecdsa`
 * @param {{data: string}} tx the call under test (`data` gives the intrinsic gas)
 * @param {object} [options] the options of the check
 * @param {Expected} [options.expected] what the call ends with
 */
async function checkMirrorNode(hash, baseline, tx, { expected } = {}) {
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
  assertExpectedTransactions(baseline, snapshot, expected);
  return pin(baseline, "mirror_node", snapshot);
}

/**
 * Both checks of the call under test: ETH (JSON-RPC) and MN (mirror node).
 *
 * @param {import("ethers").TransactionResponse} tx the call under test
 * @param {string} baseline e.g. `has/is-authorized-raw-ecdsa`
 * @param {CheckOptions} [options] the options of the checks
 */
async function check(tx, baseline, options = {}) {
  // both parts are checked before failing, so that the failure shows every difference (a gas change of the call is
  // usually also one of the system contract call, in the MN actions)
  const diffs = [
    ...(await checkEth(tx, baseline, options)),
    ...(await checkMirrorNode(tx.hash, baseline, tx, { expected: options.expected })),
  ];
  if (diffs.length > 0) {
    const actualFile = path.relative(process.cwd(), baselineFile(baseline, ".actual.json"));
    throw new Error(
      `Baseline '${baseline}' changed (expected -> actual), actual snapshot in ${actualFile}:\n  ${diffs.join("\n  ")}`,
    );
  }
}

/**
 * Sends the call under test as a transaction (also a view, so that it runs on the consensus node), with the gas limit
 * of the baselines, then checks it. The events are decoded with the ABI of `contract`.
 *
 * @param {import("ethers").Contract} contract the contract called
 * @param {string} fn the name (or signature) of the function called
 * @param {Array} args the arguments of the call
 * @param {string} baseline e.g. `has/is-authorized-raw-ecdsa`
 * @param {CheckOptions & {value?: bigint}} [options] the options of the checks (`contract` is this contract)
 * @param {bigint} [options.value] the value sent with the call (wei)
 * @returns {Promise<import("ethers").TransactionResponse>} the transaction
 */
async function checkCall(contract, fn, args, baseline, { value, ...options } = {}) {
  const tx = await contract[fn].send(...args, {
    ...GAS_LIMIT_2_000_000,
    ...(value !== undefined && { value }),
  });
  await check(tx, baseline, { contract, ...options });
  return tx;
}

/**
 * Deploys a contract of the baseline (the wrappers need more than 2,000,000 gas: code deposit).
 *
 * @param {string} name the name of the contract
 * @param {import("ethers").Signer} signer the deployer
 * @param {...*} args the arguments of the constructor
 * @returns {Promise<import("ethers").Contract>} the deployed contract
 */
async function deploy(name, signer, ...args) {
  const factory = await ethers.getContractFactory(name, signer);
  const contract = await factory.deploy(...args, GAS_LIMIT_5_000_000);
  await contract.waitForDeployment();
  return contract;
}

module.exports = {
  check,
  checkCall,
  deploy,
  intrinsicGas,
};
