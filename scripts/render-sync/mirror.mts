import { createHash } from 'node:crypto'
import { findComments } from '../comment-lint/rules.mts'
import { stripComments } from '../comment-lint/strip.mts'

export type Transform = 'strip-comments' | 'copy'

export type MirrorFile = { upstream: string; local: string; transform: Transform }

export type LockEntry = MirrorFile & { upstream_sha256: string; local_sha256: string }

export type Lock = { repo: string; ref: string; commit: string; files: LockEntry[] }

export const LOCK_PATH = 'src/lib/render/source.lock.json'

export const UPSTREAM_REPO = 'Ronitron007/RealDose'

export const MIRROR_FILES: MirrorFile[] = [
  {
    upstream: 'packages/shared/src/projection/projected-page-schema.ts',
    local: 'src/lib/render/contract/projected-page-schema.ts',
    transform: 'strip-comments',
  },
  {
    upstream: 'packages/shared/src/projection/universals.ts',
    local: 'src/lib/render/contract/universals.ts',
    transform: 'strip-comments',
  },
  {
    upstream: 'web/mocks/fixtures/eval/a3e84280.json',
    local: 'src/lib/render/fixtures/magnesium.json',
    transform: 'copy',
  },
  {
    upstream: 'web/mocks/fixtures/eval/whey-protein-eval-myprotein-impact-whey-protein-01-kg-unflavoured.json',
    local: 'src/lib/render/fixtures/whey.json',
    transform: 'copy',
  },
  {
    upstream:
      'web/mocks/fixtures/eval/magnesium-eval-carbamide-forte-magnesium-supplement-with-5x-strength-formulated-with-magnesium-.json',
    local: 'src/lib/render/fixtures/legacy.json',
    transform: 'copy',
  },
  {
    upstream: 'web/mocks/fixtures/eval/magnesium-eval-pure-encapsulations-magnesium-glycinate-supplement-180-capsules.json',
    local: 'src/lib/render/fixtures/pure.json',
    transform: 'copy',
  },
]

export const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex')

const RELATIVE_JS_IMPORT = /from '(\.{1,2}\/[^']+)\.js'/g

export async function mirrorSource(source: string, file: MirrorFile): Promise<string> {
  if (file.transform === 'copy') return source
  const stripped = stripComments(source, await findComments('ts', file.local, source))
  return stripped.replace(RELATIVE_JS_IMPORT, "from '$1'")
}
