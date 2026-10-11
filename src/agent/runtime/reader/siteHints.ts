import type { Stage } from '../../agent-contracts'

// URL shapes of the two sites that node 12 supports. Node 15 site policies replace this table later.
// Blinkit product pages: seen in the phase A fixtures. The other shapes were not checked on a live site yet.
interface SiteHints {
  hosts: readonly string[]
  rules: ReadonlyArray<readonly [RegExp, Stage]>
}

const SITES: readonly SiteHints[] = [
  {
    hosts: ['blinkit.com'],
    rules: [
      [/^\/prn\/[^/]+\/prid\/\d+/, 'product'],
      [/^\/cn\/[^/]+\/cid\//, 'listing'],
      [/^\/s\/?$/, 'search'],
      [/^\/account(?:\/|$)/, 'account'],
    ],
  },
  {
    hosts: ['zeptonow.com', 'zepto.com'],
    rules: [
      [/^\/pn\/[^/]+\/pvid\//, 'product'],
      [/^\/cn\/.+\/cid\//, 'listing'],
      [/^\/search\/?$/, 'search'],
      [/^\/(?:account|profile)(?:\/|$)/, 'account'],
    ],
  },
]

/** The host is a listed host, with or without www. */
function isSiteHost(host: string, listed: readonly string[]): boolean {
  return listed.some((entry) => host === entry || host === `www.${entry}`)
}

/** The stage that the URL names on a known site. Nothing for another site or another path. */
export function stageHint(url: URL): Stage | undefined {
  const host = url.hostname.toLowerCase()
  const site = SITES.find((candidate) => isSiteHost(host, candidate.hosts))
  return site?.rules.find(([pattern]) => pattern.test(url.pathname))?.[1]
}
