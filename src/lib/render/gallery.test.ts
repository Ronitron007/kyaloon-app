import { describe, expect, it } from 'vitest'
import { ProjectedComponentSchema } from './contract/projected-page-schema'
import { FIXTURES } from './fixtures'
import { GALLERY, storyGroup } from './gallery'
import { canRender, RENDERABLE_KINDS } from './kinds'
import { groupForFullView, groupLabel, groupTint } from './tags'

describe('the fixtures', () => {
  it('parse through the contract, six criteria each', () => {
    expect(Object.entries(FIXTURES).map(([name, f]) => [name, f.meta.product_name.slice(0, 30), f.page.criteria.length])).toEqual([
      ['magnesium', 'Magnesium Complex 824mg (Citra', 6],
      ['whey', 'MYPROTEIN Impact Whey Protein ', 6],
      ['legacy', 'Carbamide Forte Magnesium Supp', 6],
      ['pure', 'Pure Encapsulations Magnesium ', 6],
    ])
  })
})

describe('the gallery', () => {
  it('ports every story of the web Render section, grouped as Storybook sorts them', () => {
    expect(GALLERY.map((g) => [g.title, g.stories.map((s) => s.name)])).toEqual([
      ['Bands', ['Magnesium Over', 'Whey Within', 'No Pin', 'Log Axis', 'Refused']],
      ['Beadset', ['Fixed', 'Enumerated', 'Enumerated Empty', 'Absences', 'Uncolored', 'Whole Page Wide', 'Refused']],
      ['Chain', ['Reconciles', 'Falls Short', 'Refused']],
      ['Claimcheck', ['Magnesium', 'Whey', 'No Claims', 'Refused']],
      ['Cost', ['With Numbers', 'Larger Pack', 'Header Only', 'Refused']],
      ['Gate', ['Failed', 'Passed', 'Warned', 'Unchecked']],
      ['Meter', ['From Fixture', 'Six Criteria', 'Across The Scale', 'Not Assessed', 'Refused']],
      ['Notes', ['Three Voices', 'Finding And Context', 'Finding Only', 'Whole Page Wide', 'Refused']],
      ['Page', ['Magnesium Phone', 'Magnesium Wide', 'Whey Phone']],
      ['Repeat', ['Three Salts', 'Three Salts Wide', 'One Salt', 'Vitamins', 'With Hidden', 'Empty', 'Three Chains', 'Mixed Kinds', 'Mixed Kinds Wide']],
      ['Split', ['Whey Scoop', 'Proprietary Blend', 'No Whole', 'Eight Parts']],
      ['Value', ['Badges', 'Row Statement', 'Inline', 'Chips']],
    ])
  })

  it('draws each component story with the kind its group names', () => {
    const groupsWithKind = GALLERY.filter((g) => !['page', 'value'].includes(g.id))
    for (const group of groupsWithKind) {
      for (const story of group.stories) {
        if (story.body.kind === 'components') {
          expect(new Set(story.body.components.map((c) => c.kind)), `${group.title}/${story.name}`).toEqual(new Set([group.id]))
        }
      }
    }
  })

  it('keeps the wide frame for the wide stories only', () => {
    const wide = GALLERY.flatMap((g) => g.stories.filter((s) => s.frame === 'wide').map((s) => `${g.title}/${s.name}`))
    expect(wide).toEqual([
      'Beadset/Whole Page Wide', 'Notes/Whole Page Wide', 'Page/Magnesium Wide', 'Repeat/Three Salts Wide', 'Repeat/Mixed Kinds Wide',
    ])
  })

  it('finds a group by id, and nothing for an unknown id', () => {
    expect(storyGroup('bands')?.title).toBe('Bands')
    expect(storyGroup('nope')).toBeNull()
    expect(storyGroup(undefined)).toBeNull()
  })

  it('carries the edge cases the web stories carry', () => {
    const byName = (group: string, name: string) => storyGroup(group)?.stories.find((s) => s.name === name)?.body
    expect(byName('bands', 'No Pin')).toMatchObject({ kind: 'components', components: [{ pin: null, refusal: 'no readable amount on record for this product' }] })
    expect(byName('gate', 'Unchecked')).toMatchObject({ kind: 'components', components: [{ outcome: null }] })
    expect(byName('beadset', 'Uncolored')).toMatchObject({ kind: 'components', components: [{ status_authored: false }] })
    expect(byName('repeat', 'With Hidden')).toMatchObject({ kind: 'components', components: [{ hidden: 2 }] })
    expect(byName('meter', 'Not Assessed')).toMatchObject({ kind: 'components', components: [{ assessed: false, level: null }] })
  })
})

describe('tags', () => {
  const dictionary = [
    { slug: 'vegan', label: 'Vegan', group_name: 'diet', description: null, display_priority: 65, applies_to_categories: [] },
    { slug: 'keto', label: 'Keto', group_name: 'diet', description: null, display_priority: 70, applies_to_categories: [] },
    { slug: 'sleep', label: 'For sleep', group_name: 'use_case', description: null, display_priority: 80, applies_to_categories: [] },
  ]

  it('groups by dictionary group, highest priority first inside and across groups', () => {
    expect(groupForFullView(['vegan', 'keto', 'sleep', 'nope'], dictionary).map((g) => [g.label, g.entries.map((e) => e.slug)])).toEqual([
      ['Use case', ['sleep']],
      ['Diet', ['keto', 'vegan']],
    ])
  })

  it('names and tints a group, falling back to the raw name and stone', () => {
    expect([groupLabel('form'), groupLabel('mystery'), groupLabel('constructor')]).toEqual(['Format', 'mystery', 'constructor'])
    expect([groupTint('safety'), groupTint('use_case'), groupTint('diet')]).toEqual(['brand', 'amber', 'stone'])
  })
})

describe('the renderable kinds', () => {
  it('lists every component kind of the contract, and nothing else', () => {
    expect([...RENDERABLE_KINDS].sort()).toEqual(ProjectedComponentSchema.options.map((o) => o.shape.kind.value).sort())
    expect([canRender('gate'), canRender('hologram'), canRender('constructor')]).toEqual([true, false, false])
  })
})
