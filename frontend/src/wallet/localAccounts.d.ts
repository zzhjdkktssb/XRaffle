export type HardhatDemoAccount = {
  name: string
  address: `0x${string}`
  privateKey: `0x${string}`
}

export function getHardhatDemoAccounts(
  enableFlag: string | undefined,
  chainId: number | string,
  devMode: boolean,
): HardhatDemoAccount[]
