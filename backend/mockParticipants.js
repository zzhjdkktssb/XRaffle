const { MockXApiClient } = require("./xClient");

/**
 * Local Hardhat demo participants. No X API bearer token is used.
 * `accountIndex` refers to the well-known local node signer index (getSigners()),
 * never to a key written here. Addresses are the public Hardhat / Anvil defaults.
 */
const DEMO_POST_ID = "demo-post";

const DEMO_USERS = [
  {
    id: "alice",
    username: "alice",
    verified: true,
    verified_type: "blue",
    subscription_type: "Premium",
    accountIndex: 1,
    address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
  },
  {
    id: "bob",
    username: "bob",
    verified: true,
    verified_type: "blue",
    subscription_type: "Premium",
    accountIndex: 2,
    address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
  },
  {
    id: "cara",
    username: "cara",
    verified: true,
    verified_type: "business",
    subscription_type: "None",
    accountIndex: 3,
    address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
  },
  {
    id: "dave",
    username: "dave",
    verified: true,
    verified_type: "blue",
    subscription_type: "Premium",
  },
];

function toApiUser(user) {
  const { accountIndex, address, ...rest } = user;
  return rest;
}

function getDemoApiUsers() {
  return DEMO_USERS.map(toApiUser);
}

function getDemoBindableUsers() {
  return DEMO_USERS.filter((user) => Number.isInteger(user.accountIndex));
}

const DEMO_PREMIUM_TYPES = new Set(["Basic", "Premium", "PremiumPlus"]);

function getDemoAuthenticatedUser(user) {
  return {
    id: String(user.id),
    username: user.username,
    subscription_type: user.subscription_type || "None",
    verified: user.verified,
    verified_type: user.verified_type,
  };
}

/**
 * Addresses that would be eligible after a mock GET /2/users/me bind.
 * Eligibility uses subscription_type from that user-context fixture, not verified / verified_type.
 */
function getDemoEligibleAddresses() {
  return DEMO_USERS.filter(
    (user) => Number.isInteger(user.accountIndex) && DEMO_PREMIUM_TYPES.has(user.subscription_type)
  ).map((user) => user.address);
}

function createDemoXClient(postId = DEMO_POST_ID) {
  const users = getDemoApiUsers();
  return new MockXApiClient({
    [postId]: users,
    [`${postId}:retweeted_by`]: users,
  });
}

module.exports = {
  DEMO_POST_ID,
  DEMO_USERS,
  getDemoApiUsers,
  getDemoBindableUsers,
  getDemoEligibleAddresses,
  getDemoAuthenticatedUser,
  createDemoXClient,
};
