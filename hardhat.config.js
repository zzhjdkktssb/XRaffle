require("@nomicfoundation/hardhat-ethers");
require("@nomicfoundation/hardhat-chai-matchers");
require("@nomicfoundation/hardhat-verify");
require("dotenv").config();

/**
 * Base Sepolia (chainId 84532) is preconfigured for a later testnet deploy.
 * XLottery uses Chainlink VRF v2.5 (VRFConsumerBaseV2Plus). Official Base Sepolia
 * coordinator/keyHash defaults live in scripts/deploy.js.
 * Do not put a private key in this file. Copy .env.example to .env and set
 * PRIVATE_KEY there. Accounts are only attached when PRIVATE_KEY is present.
 *
 * Official public RPC: https://sepolia.base.org
 * Network details: https://docs.base.org/get-started/connect-to-base
 */
function accountsFromEnv() {
  const key = process.env.PRIVATE_KEY;
  if (!key || key === "your_private_key_here") {
    return [];
  }
  const hex = key.startsWith("0x") ? key.slice(2) : key;
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error("PRIVATE_KEY must be a 32-byte hex string");
  }
  return [`0x${hex}`];
}

const accounts = accountsFromEnv();

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.20",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      evmVersion: "paris",
    },
  },
  networks: {
    hardhat: {
      chainId: 31337,
    },
    // Local `hardhat node`. Do not attach PRIVATE_KEY from .env (that may be a testnet key).
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337,
    },
    // Ethereum Sepolia
    sepolia: {
      url: process.env.SEPOLIA_RPC || "https://rpc.sepolia.org",
      accounts,
      chainId: 11155111,
    },
    // Base Sepolia — recommended testnet for this project
    baseSepolia: {
      url: process.env.BASE_SEPOLIA_RPC || "https://sepolia.base.org",
      accounts,
      chainId: 84532,
    },
    // Polygon Amoy
    polygonAmoy: {
      url: process.env.POLYGON_AMOY_RPC || "https://rpc-amoy.polygon.technology",
      accounts,
      chainId: 80002,
    },
    // Arbitrum Sepolia
    arbitrumSepolia: {
      url: process.env.ARBITRUM_SEPOLIA_RPC || "https://sepolia-rollup.arbitrum.io/rpc",
      accounts,
      chainId: 421614,
    },
  },
  // Sourcify is keyless. Etherscan/Basescan stay disabled unless a real API key is set.
  sourcify: {
    enabled: true,
    apiUrl: "https://sourcify.dev/server",
    browserUrl: "https://repo.sourcify.dev",
  },
  etherscan: {
    // A single Etherscan API v2 key (not a per-network object) enables v2.
    enabled: true,
    apiKey: process.env.ETHERSCAN_API_KEY || "",
  },
};
