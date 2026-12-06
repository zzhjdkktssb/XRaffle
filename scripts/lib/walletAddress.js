/**
 * Read a wallet address from a CLI flag or an environment variable.
 * Scripts must not embed a personal or deployer address. See .env.example.
 */
function walletAddress({ envName, flag, required = false }) {
  const index = process.argv.indexOf(flag);
  const fromArg = index >= 0 ? process.argv[index + 1] : undefined;
  const value = (fromArg || process.env[envName] || "").trim();
  if (!value) {
    if (!required) return "";
    throw new Error(
      `Set ${envName} or pass ${flag} 0x... (see .env.example). Do not commit the address.`
    );
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(value)) {
    throw new Error(`${envName} / ${flag} must be a 0x-prefixed 20-byte address.`);
  }
  return value;
}

module.exports = { walletAddress };
