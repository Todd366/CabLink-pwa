require("dotenv").config();

const ethers = new Proxy({}, { get: (_t, k) => require("ethers").ethers[k] });
const abi = require("./thb_abi.json");

async function executeTransfer(data) {
    if (!process.env.PRIVATE_KEY || process.env.PRIVATE_KEY.includes("your_")) {
        return {
            status: "SIMULATION",
            reason: "Treasury wallet not configured",
            recipient: data.wallet,
            amount: data.amount
        };
    }

    const rpcUrl = process.env.RPC_URL;
    const contractAddress = process.env.CONTRACT_ADDRESS;
    let expectedChainId;
    try { expectedChainId = BigInt(process.env.THB_CHAIN_ID || "97"); }
    catch (error) { return { status: "FAILED", reason: "Configured THB chain identifier is invalid" }; }

    if (!rpcUrl || !contractAddress || !ethers.isAddress(contractAddress)) {
        return { status: "FAILED", reason: "Blockchain RPC or contract configuration is invalid" };
    }
    if (!ethers.isAddress(data.wallet)) {
        return { status: "FAILED", reason: "Recipient wallet address is invalid" };
    }

    let tx;
    try {
        const provider = new ethers.JsonRpcProvider(rpcUrl);
        const network = await provider.getNetwork();
        if (network.chainId !== expectedChainId) {
            return { status: "FAILED", reason: "Configured RPC network does not match the approved THB chain" };
        }

        const code = await provider.getCode(contractAddress);
        if (!code || code === "0x") {
            return { status: "FAILED", reason: "No contract is deployed at the configured THB address" };
        }

        const wallet = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
        const contract = new ethers.Contract(contractAddress, abi, wallet);
        const decimals = await contract.decimals();
        const parsedAmount = ethers.parseUnits(String(data.amount), decimals);

        tx = await contract.transfer(data.wallet, parsedAmount);
        try {
            const receipt = await tx.wait(1);
            if (!receipt || receipt.status !== 1) {
                return { status: "FAILED", hash: tx.hash, reason: "Transaction reverted on-chain" };
            }
            return { status: "CONFIRMED", hash: tx.hash, blockNumber: receipt.blockNumber };
        } catch (confirmationError) {
            // Once broadcast, a timeout does not prove failure. Preserve the
            // hash and let the transaction monitor reconcile the final state.
            return {
                status: "PENDING",
                hash: tx.hash,
                reason: "Transaction submitted; confirmation is still being checked"
            };
        }
    } catch (error) {
        return {
            status: tx ? "PENDING" : "FAILED",
            hash: tx ? tx.hash : undefined,
            reason: tx
                ? "Transaction submitted; confirmation is still being checked"
                : "Blockchain service could not submit the transaction"
        };
    }
}

module.exports = { executeTransfer };
