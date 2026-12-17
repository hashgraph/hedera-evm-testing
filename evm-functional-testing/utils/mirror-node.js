const log = require('node:util').debuglog('hip:mirror-node');

const hre = require('hardhat');

class MirrorNode {
    /** @type {string} */
    #mirrorNodeUrl;

    /**
     * @param {string} mirrorNodeUrl The Mirror Node URL to fetch data from.
     * If not provided, defaults to the `mirrorNodeUrl` property specified in the Hardhat configuration for the current network.
     */
    constructor(mirrorNodeUrl = hre.network.config.mirrorNodeUrl) {
        this.#mirrorNodeUrl = mirrorNodeUrl;
    }

    /**
     * @param {string} idOrAliasOrEvmAddress
     * @returns 
     */
    getAccount(idOrAliasOrEvmAddress) {
        return this.#fetch(`accounts/${idOrAliasOrEvmAddress}?transactions=false`);
    }

    /**
     * @param {string} idOrEvmAddress
     * @returns 
     */
    getContract(idOrEvmAddress) {
        return this.#fetch(`contracts/${idOrEvmAddress}`);
    }

    /**
     * @param {number | string} numberOrHash block number, or block hash (32 or 48 bytes)
     * @returns
     */
    getBlock(numberOrHash) {
        return this.#fetch(`blocks/${numberOrHash}`);
    }

    /**
     * @param {string} idOrEvmAddress
     * @returns
     */
    getToken(idOrEvmAddress) {
        return this.#fetch(`tokens/${idOrEvmAddress}`);
    }

    /**
     *
     * @param {string} transactionIdOrHash
     * @returns
     */
    getContractResults(transactionIdOrHash) {
        return this.#fetch(`contracts/results/${transactionIdOrHash}`);
    }

    /**
     * @param {string} transactionIdOrHash
     * @returns the contract actions (`/contracts/results/{id}/actions`), including the system contract calls
     */
    getContractResultActions(transactionIdOrHash) {
        return this.#fetch(`contracts/results/${transactionIdOrHash}/actions`);
    }

    /**
     * @param {string} transactionId e.g. `0.0.2-1700000000-123456789`. Returns the parent and its child transactions.
     * @returns
     */
    getTransaction(transactionId) {
        return this.#fetch(`transactions/${transactionId}`);
    }

    /**
     * Lists the most recent contract results, newest first. Unlike
     * `getContractResults(hash)`, the listing also includes results of failed
     * EthereumTransactions (e.g. INVALID_SIGNATURE), for which the by-hash
     * endpoint returns "Not found".
     *
     * @param {number=} limit
     * @returns
     */
    getLatestContractResults(limit = 25) {
        return this.#fetch(`contracts/results?limit=${limit}&order=desc`);
    }

    /**
     * 
     * @param {string} timestamp 
     * @returns 
     */
    getTransactionsByTimestamp(timestamp) {
        return this.#fetch(`transactions?timestamp=${timestamp}`);
    }

    /**
     * 
     * @param {string} timestamp 
     * @returns 
     */
    getTransactionByTimestamp(timestamp) {
        return this.#fetch(`transactions?timestamp=${timestamp}&limit=1`);
    }

    /**
     * Retrieves contract logs from the network.
     * 
     * @param {Object=} options Optional parameters for filtering logs.
     * @param {string=} options.index
     * @param {number=} options.limit
     * @param {('asc' | 'desc')=} options.order
     * @param {string=} options.timestamp
     * @param {string=} options.topic0
     * @param {string=} options.topic1
     * @param {string=} options.topic2
     * @param {string=} options.topic3
     * @param {string=} options.transactionHash
     * @returns A promise that resolves to an array of ContractLog or null.
     */
    getContractLogs(options) {
        const params = new URLSearchParams();
        if (options?.index) params.append('index', options.index);
        if (options?.limit) params.append('limit', options.limit.toString());
        if (options?.order) params.append('order', options.order);
        if (options?.timestamp) params.append('timestamp', options.timestamp);
        if (options?.topic0) params.append('topic0', options.topic0);
        if (options?.topic1) params.append('topic1', options.topic1);
        if (options?.topic2) params.append('topic2', options.topic2);
        if (options?.topic3) params.append('topic3', options.topic3);
        if (options?.transactionHash) params.append('transaction.hash', options.transactionHash);

        let url = `/api/v1/`;
        const queryString = params.toString();
        if (queryString) {
            url += `?${queryString}`;
        }

        return this.#fetch(`contracts/results/logs${queryString ? `?${queryString}` : ''}`);
    }

    /**
     * @param {string} scheduleId 
     * @returns 
     */
    getScheduleInfo(scheduleId) {
        return this.#fetch(`schedules/${scheduleId}`);
    }

    /**
     * 
     * @param {string} endpoint 
     */
    async #fetch(endpoint) {
        log('Fetching Mirror Node data from endpoint `%s`', endpoint);
        const resp = await fetch(`${this.#mirrorNodeUrl}/api/v1/${endpoint}`);
        const data = await resp.json();
        return data;
    }
}

module.exports = { MirrorNode };