import type { Stage } from '../../agent-contracts'
import { matchesHost } from './frames'

type Site = { host: string; paths: ReadonlyArray<readonly [RegExp, Stage]> }

const SITES: readonly Site[] = [
  {
    host: 'blinkit.com',
    paths: [
      [/^\/prn\//, 'product'],
      [/^\/cn\//, 'listing'],
      [/^\/s\/?$/, 'search'],
      [/^\/account(?:\/|$)/, 'account'],
    ],
  },
  {
    host: 'zeptonow.com',
    paths: [
      [/^\/pn\//, 'product'],
      [/^\/cn\//, 'listing'],
      [/^\/search\/?$/, 'search'],
      [/^\/account(?:\/|$)/, 'account'],
    ],
  },
]

export function siteHint(url: URL): Stage | undefined {
  const site = SITES.find(({ host }) => matchesHost(url.hostname, [host]))
  return site?.paths.find(([path]) => path.test(url.pathname))?.[1]
}
