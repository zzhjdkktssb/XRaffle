export type DemoChecks = {
  repost: boolean
  like: boolean
  follow: boolean
  reply: boolean
  premium: boolean
}

export type DemoProfile = {
  handle: string
  checks: DemoChecks
}

const EMPTY: DemoProfile = {
  handle: "",
  checks: { repost: false, like: false, follow: false, reply: false, premium: false },
}

function key(address: string) {
  return `xraffle.demo-profile.${address.toLowerCase()}`
}

export function readDemoProfile(address: string | undefined): DemoProfile {
  if (!address) return EMPTY
  try {
    const raw = localStorage.getItem(key(address))
    if (!raw) return EMPTY
    const parsed = JSON.parse(raw) as Partial<DemoProfile>
    return {
      handle: typeof parsed.handle === "string" ? parsed.handle : "",
      checks: { ...EMPTY.checks, ...parsed.checks },
    }
  } catch {
    return EMPTY
  }
}

export function writeDemoProfile(address: string, profile: DemoProfile) {
  localStorage.setItem(key(address), JSON.stringify(profile))
}
