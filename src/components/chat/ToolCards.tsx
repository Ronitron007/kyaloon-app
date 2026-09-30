import { useEffect, useState, type ReactNode } from 'react'
import { Image, Linking, Pressable, Text, TextInput, View } from 'react-native'
import type {
  ActivityLevel,
  ChatProductContext,
  ComparisonProduct,
  ConversationStartersContent,
  Gender,
  MCQAnswer,
  MultipleChoiceQuestionsContent,
  ProductDetailInlineContent,
  ProductRecommendationsContent,
  ProductRenderContent,
  SafetyVerdictContent,
  SupplementSuggestionsContent,
  UserProfile,
  UserProfileFormContent,
} from '../../lib/chat-types'
import { apiBase } from '../../lib/api-base'
import { fetchProductContext } from '../../lib/profile-api'
import { colors } from './theme'

function Shell({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View style={{ marginTop: 8, padding: 14, borderRadius: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, gap: 8 }}>
      {title ? <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>{title}</Text> : null}
      {children}
    </View>
  )
}

function ProductBody({ product, verdict }: { product: ChatProductContext; verdict?: string }) {
  const price = product.primary_buy_link?.price_inr
  return (
    <Pressable
      onPress={() => {
        const url = product.primary_buy_link?.url
        if (url) void Linking.openURL(url)
      }}
      style={{ flexDirection: 'row', gap: 12 }}
    >
      {product.image_url ? (
        <Image source={{ uri: product.image_url }} style={{ width: 64, height: 64, borderRadius: 8, backgroundColor: colors.cream }} />
      ) : (
        <View style={{ width: 64, height: 64, borderRadius: 8, backgroundColor: colors.cream }} />
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 12, color: colors.faint }}>{product.brand}</Text>
        <Text style={{ fontSize: 15, fontWeight: '600', color: colors.ink }}>{product.product_name}</Text>
        <Text style={{ fontSize: 12, color: colors.muted }}>
          {[product.final_score != null ? `Score ${product.final_score}` : null, product.safety_status, price != null ? `₹${price}` : null].filter(Boolean).join(' · ')}
        </Text>
        {verdict ? <Text style={{ fontSize: 13, color: colors.muted }}>{verdict}</Text> : null}
      </View>
    </Pressable>
  )
}

function RemoteProduct({ id, verdict }: { id: string; verdict?: string }) {
  const [product, setProduct] = useState<ChatProductContext | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    setFailed(false)
    setProduct(null)
    fetchProductContext(id).then(next => {
      if (cancelled) return
      if (!next) setFailed(true)
      else setProduct(next)
    }).catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [id])
  if (failed) return <Text style={{ color: colors.faint }}>Couldn't load this product.</Text>
  if (!product) return <View style={{ height: 72, borderRadius: 8, backgroundColor: colors.cream }} />
  return <ProductBody product={product} verdict={verdict} />
}

export function ProductRenderCard({ content }: { content: ProductRenderContent }) {
  const products = content.products ?? []
  const skeleton = content.streaming || products.length === 0
  return (
    <Shell title={content.heading}>
      {skeleton ? [0, 1, 2].map(i => <View key={i} style={{ height: 72, borderRadius: 8, backgroundColor: colors.cream }} />) : products.map(product => (
        <RemoteProduct key={product.id} id={product.id} verdict={product.verdict} />
      ))}
      {!skeleton && content.note ? <Text style={{ fontStyle: 'italic', color: colors.muted }}>{content.note}</Text> : null}
    </Shell>
  )
}

export function ProductRecommendationsCard({ content }: { content: ProductRecommendationsContent }) {
  return (
    <Shell title={content.heading}>
      {content.reasoning ? <Text style={{ color: colors.muted }}>{content.reasoning}</Text> : null}
      {(content.products ?? []).map(product => (
        <RemoteProduct key={product.id} id={product.id} verdict={product.verdict} />
      ))}
    </Shell>
  )
}

export function ProductDetailCard({ content }: { content: ProductDetailInlineContent }) {
  return (
    <Shell title="Product detail">
      <RemoteProduct id={content.id} verdict={content.answer_context} />
      {(content.highlights ?? []).map(highlight => (
        <Text key={highlight.label} style={{ color: colors.muted }}>
          {highlight.label}: {highlight.value ?? (highlight.score != null ? `${highlight.score}/${highlight.max ?? 5}` : '')} {highlight.note}
        </Text>
      ))}
    </Shell>
  )
}

export function ProductComparisonCard({ products, verdict }: { products: ComparisonProduct[]; verdict?: string }) {
  return (
    <Shell title="Comparison">
      {products.map(product => (
        <View key={product.id} style={{ gap: 2 }}>
          <Text style={{ fontWeight: '600', color: colors.ink }}>{product.product_name}</Text>
          <Text style={{ color: colors.muted }}>{product.brand}{product.final_score != null ? ` · ${product.final_score}` : ''}</Text>
        </View>
      ))}
      {verdict ? <Text style={{ color: colors.ink }}>{verdict}</Text> : null}
    </Shell>
  )
}

function footnotes(raw: string): { body: string; notes: Array<{ num: string; text: string }> } {
  const matches = Array.from(raw.matchAll(/(?:^|\n)\s*\[(\d+)\]\s*([^\n]+)/g))
  if (matches.length === 0) return { body: raw.trim(), notes: [] }
  const first = matches[0].index ?? raw.length
  return {
    body: raw.slice(0, first).trim(),
    notes: matches.map(match => ({ num: match[1], text: match[2].trim() })),
  }
}

function SupplementBlock({ slug, explanation }: { slug: string; explanation: string }) {
  const [title, setTitle] = useState(slug)
  useEffect(() => {
    let cancelled = false
    fetch(`${apiBase()}/category/${encodeURIComponent(slug)}`)
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        const name = data?.category?.name
        if (!cancelled && typeof name === 'string' && name.length > 0) setTitle(name)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [slug])
  const parsed = footnotes(explanation)
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontWeight: '700', color: colors.ink }}>{title}</Text>
      <Text style={{ color: colors.muted }}>{parsed.body}</Text>
      {parsed.notes.map(note => (
        <Text key={note.num} style={{ fontSize: 12, color: colors.faint }}>[{note.num}] {note.text}</Text>
      ))}
    </View>
  )
}

export function SupplementSuggestionsCard({ content }: { content: SupplementSuggestionsContent }) {
  const entries = Object.entries(content.supplements ?? {})
  return (
    <Shell title="Suggested for you">
      {content.ailments?.length ? <Text style={{ color: colors.faint }}>{content.ailments.join(', ')}</Text> : null}
      {entries.map(([slug, explanation]) => (
        <SupplementBlock key={slug} slug={slug} explanation={explanation} />
      ))}
    </Shell>
  )
}

const STATUS_COLOR = { pass: colors.brand, caution: colors.caution, avoid: colors.danger }

export function SafetyVerdictCard({ content }: { content: SafetyVerdictContent }) {
  return (
    <Shell title={`${content.supplement} · ${content.status}`}>
      <Text style={{ color: STATUS_COLOR[content.status] ?? colors.ink, fontWeight: '700' }}>{content.drug_or_condition}</Text>
      <Text style={{ color: colors.muted }}>{content.summary}</Text>
      <Text style={{ color: colors.faint }}>Evidence: {content.evidence_level}</Text>
      {content.recommendation ? <Text style={{ color: colors.ink }}>{content.recommendation}</Text> : null}
    </Shell>
  )
}

export function ConversationStartersCard({ content, onPick }: { content: ConversationStartersContent; onPick: (chip: string) => void }) {
  if (!content.chips?.length) return null
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
      {content.chips.map(chip => (
        <Pressable key={chip} onPress={() => onPick(chip)} style={{ borderRadius: 999, borderWidth: 1, borderColor: colors.brand, paddingHorizontal: 12, paddingVertical: 8 }}>
          <Text style={{ color: colors.brand, fontWeight: '600' }}>{chip}</Text>
        </Pressable>
      ))}
    </View>
  )
}

export function MultipleChoiceCard({
  content,
  onSubmit,
}: {
  content: MultipleChoiceQuestionsContent
  onSubmit?: (answers: MCQAnswer[]) => void
}) {
  const [picked, setPicked] = useState<Record<number, string[]>>({})
  if (content.submitted) {
    return (
      <Shell title={content.title}>
        {content.questions.map((question, index) => (
          <Text key={question.question_text} style={{ color: colors.muted }}>
            {question.question_text}: {(content.submitted?.[index]?.selected ?? []).join(', ') || 'Skipped'}
          </Text>
        ))}
      </Shell>
    )
  }
  return (
    <Shell title={content.title}>
      {content.questions.map((question, index) => (
        <View key={question.question_text} style={{ gap: 6 }}>
          <Text style={{ fontWeight: '600', color: colors.ink }}>{question.question_text}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {question.options.map(option => {
              const selected = (picked[index] ?? []).includes(option)
              return (
                <Pressable
                  key={option}
                  onPress={() => {
                    setPicked(prev => {
                      const current = prev[index] ?? []
                      const next = question.multi_select
                        ? (selected ? current.filter(item => item !== option) : [...current, option])
                        : [option]
                      return { ...prev, [index]: next }
                    })
                  }}
                  style={{
                    borderRadius: 999,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    backgroundColor: selected ? colors.brand : colors.cream,
                  }}
                >
                  <Text style={{ color: selected ? '#fff' : colors.ink }}>{option}</Text>
                </Pressable>
              )
            })}
          </View>
        </View>
      ))}
      {onSubmit ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={() => onSubmit(content.questions.map(question => ({
              question_text: question.question_text,
              selected: [],
            })))}
            style={{ flex: 1, borderRadius: 10, paddingVertical: 10, alignItems: 'center', borderWidth: 1, borderColor: colors.line }}
          >
            <Text style={{ color: colors.muted, fontWeight: '700' }}>Skip</Text>
          </Pressable>
          <Pressable
            onPress={() => onSubmit(content.questions.map((question, index) => ({
              question_text: question.question_text,
              selected: picked[index] ?? [],
            })))}
            style={{ flex: 1, backgroundColor: colors.brand, borderRadius: 10, paddingVertical: 10, alignItems: 'center' }}
          >
            <Text style={{ color: '#fff', fontWeight: '700' }}>Submit</Text>
          </Pressable>
        </View>
      ) : null}
    </Shell>
  )
}

const PROFILE_GOALS = [
  'Better Sleep',
  'More Energy',
  'Build Muscle',
  'Immunity',
  'Joint Health',
  'Weight Management',
  'Focus',
  'Digestion',
  'Stress & Anxiety',
  'Recovery',
]
const GENDERS: Gender[] = ['male', 'female', 'other']
const ACTIVITIES: ActivityLevel[] = ['sedentary', 'light', 'moderate', 'very_active']

function ChoiceRow({
  options,
  value,
  onChange,
}: {
  options: string[]
  value: string | null
  onChange: (value: string) => void
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {options.map(option => {
        const selected = value === option
        return (
          <Pressable key={option} onPress={() => onChange(option)} style={{ borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: selected ? colors.brand : colors.cream }}>
            <Text style={{ color: selected ? '#fff' : colors.ink }}>{option.replace('_', ' ')}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export function ProfileFormCard({
  content,
  onSubmit,
}: {
  content: UserProfileFormContent
  onSubmit: (profile: UserProfile) => void
}) {
  const prefill = content.prefill
  const [name, setName] = useState(prefill?.name ?? '')
  const [age, setAge] = useState(prefill?.age ? String(prefill.age) : '')
  const [gender, setGender] = useState<Gender | null>(prefill?.gender ?? null)
  const [goals, setGoals] = useState<string[]>(prefill?.goals ?? [])
  const [activity, setActivity] = useState<ActivityLevel | null>(prefill?.activity_level ?? null)
  const [medications, setMedications] = useState(prefill?.medications ?? '')
  const [conditions, setConditions] = useState(prefill?.medical_conditions ?? '')
  const [error, setError] = useState<string | null>(null)

  const save = () => {
    const trimmed = name.trim()
    const years = Number(age)
    if (!trimmed) { setError('Name is required.'); return }
    if (!Number.isInteger(years) || years < 13 || years > 120) { setError('Age must be from 13 to 120.'); return }
    if (!gender) { setError('Choose a gender.'); return }
    if (goals.length < 1) { setError('Pick at least one goal.'); return }
    if (!activity) { setError('Choose an activity level.'); return }
    setError(null)
    onSubmit({
      name: trimmed,
      age: years,
      gender,
      goals,
      activity_level: activity,
      ...(medications.trim() ? { medications: medications.trim() } : {}),
      ...(conditions.trim() ? { medical_conditions: conditions.trim() } : {}),
    })
  }

  return (
    <Shell title="Your profile">
      <TextInput value={name} onChangeText={setName} placeholder="Name" style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 8, padding: 8, color: colors.ink }} />
      <TextInput value={age} onChangeText={setAge} placeholder="Age" keyboardType="number-pad" style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 8, padding: 8, color: colors.ink }} />
      <Text style={{ color: colors.muted }}>Gender</Text>
      <ChoiceRow options={GENDERS} value={gender} onChange={value => setGender(value as Gender)} />
      <Text style={{ color: colors.muted }}>Activity</Text>
      <ChoiceRow options={ACTIVITIES} value={activity} onChange={value => setActivity(value as ActivityLevel)} />
      <Text style={{ color: colors.muted }}>Goals</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {PROFILE_GOALS.map(goal => {
          const selected = goals.includes(goal)
          return (
            <Pressable
              key={goal}
              onPress={() => setGoals(current => selected ? current.filter(item => item !== goal) : [...current, goal])}
              style={{ borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: selected ? colors.brand : colors.cream }}
            >
              <Text style={{ color: selected ? '#fff' : colors.ink }}>{goal}</Text>
            </Pressable>
          )
        })}
      </View>
      <TextInput value={medications} onChangeText={setMedications} placeholder="Medications (optional)" style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 8, padding: 8, color: colors.ink }} />
      <TextInput value={conditions} onChangeText={setConditions} placeholder="Conditions (optional)" style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 8, padding: 8, color: colors.ink }} />
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      <Pressable onPress={save} style={{ backgroundColor: colors.brand, borderRadius: 10, paddingVertical: 10, alignItems: 'center' }}>
        <Text style={{ color: '#fff', fontWeight: '700' }}>Save</Text>
      </Pressable>
    </Shell>
  )
}
