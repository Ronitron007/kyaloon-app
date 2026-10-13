export interface TagDictEntry {
  slug: string
  label: string
  group_name: string
  description: string | null
  display_priority: number
  applies_to_categories: string[]
}

export type TagGroup = { group: string; label: string; entries: TagDictEntry[] }

export type TagTint = 'brand' | 'amber' | 'stone'

const GROUP_TINT: Record<string, TagTint> = {
  safety: 'brand',
  quality_signal: 'brand',
  use_case: 'amber',
}

const GROUP_LABELS: Record<string, string> = {
  safety: 'Safety',
  quality_signal: 'Quality',
  ingredient_form: 'Form',
  use_case: 'Use case',
  diet: 'Diet',
  form: 'Format',
  flavor: 'Flavor',
  packaging: 'Packaging',
  origin: 'Origin',
  value_tier: 'Value',
  target_audience: 'Audience',
}

export function groupLabel(group: string): string {
  return Object.hasOwn(GROUP_LABELS, group) ? GROUP_LABELS[group] : group
}

export function groupTint(group: string): TagTint {
  return Object.hasOwn(GROUP_TINT, group) ? GROUP_TINT[group] : 'stone'
}

export function groupForFullView(tags: string[], dictionary: TagDictEntry[]): TagGroup[] {
  const index = new Map(dictionary.map((d) => [d.slug, d]))
  const groups = new Map<string, TagDictEntry[]>()
  for (const slug of tags) {
    const entry = index.get(slug)
    if (!entry) continue
    const entries = groups.get(entry.group_name) ?? []
    entries.push(entry)
    groups.set(entry.group_name, entries)
  }
  for (const entries of groups.values()) entries.sort((a, b) => b.display_priority - a.display_priority)
  return [...groups.entries()]
    .map(([group, entries]) => ({ group, label: groupLabel(group), entries }))
    .sort((a, b) => b.entries[0].display_priority - a.entries[0].display_priority)
}
