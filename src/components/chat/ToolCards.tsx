import { useEffect, useState, type ReactNode } from 'react'
import { Image, Linking, Pressable, Text, View } from 'react-native'
import { Button, Card, Input, Skeleton, TextField } from 'heroui-native'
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
import { fetchProductSheet } from '../../lib/catalog-api'
import { QUICK_STORE_HINT, productTapOf, type QuickStore } from './product-tap'

export interface ProductTapContext {
  readonly store: QuickStore | null
  readonly canAsk: boolean
  readonly onSend: (text: string) => void
}

const OPEN_LINK: ProductTapContext = { store: null, canAsk: false, onSend: () => {} }

function Shell({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Card className="mt-2">
      {title ? (
        <Card.Header>
          <Card.Title>{title}</Card.Title>
        </Card.Header>
      ) : null}
      <Card.Body className="gap-2">{children}</Card.Body>
    </Card>
  )
}

function ProductBody({ product, verdict, tap }: { product: ChatProductContext; verdict?: string; tap: ProductTapContext }) {
  const price = tap.store === null ? product.primary_buy_link?.price_inr : null
  const facts = [
    product.final_score != null ? `Score ${product.final_score}` : null,
    product.safety_status,
    price != null ? `₹${price}` : null,
  ].filter(Boolean).join(' · ')
  return (
    <Pressable
      onPress={() => {
        const action = productTapOf(product, tap.store, tap.canAsk)
        if (action.kind === 'buy') tap.onSend(action.message)
        else if (action.kind === 'open') void Linking.openURL(action.url)
      }}
      accessibilityRole="button"
      accessibilityHint={tap.store === null ? undefined : QUICK_STORE_HINT[tap.store]}
      className="flex-row gap-3"
    >
      {product.image_url ? (
        <Image source={{ uri: product.image_url }} className="w-16 h-16 rounded-lg bg-background" />
      ) : (
        <View className="w-16 h-16 rounded-lg bg-background" />
      )}
      <View className="flex-1 gap-0.5">
        <Text className="text-xs text-field-placeholder">{product.brand}</Text>
        <Text className="text-[15px] font-semibold text-foreground">{product.product_name}</Text>
        <Text className="text-xs text-muted">{facts}</Text>
        {verdict ? <Text className="text-[13px] text-muted">{verdict}</Text> : null}
        {tap.store === null ? null : <Text className="text-[13px] font-semibold text-accent">{QUICK_STORE_HINT[tap.store]}</Text>}
      </View>
    </Pressable>
  )
}

function RemoteProduct({ id, verdict, tap }: { id: string; verdict?: string; tap: ProductTapContext }) {
  const [product, setProduct] = useState<ChatProductContext | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    setProduct(null)
    void fetchProductSheet(id, controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (result.ok) setProduct(result.data)
      else setFailed(true)
    })
    return () => controller.abort()
  }, [id])
  if (failed) return <Text className="text-field-placeholder">Couldn't load this product.</Text>
  if (!product) return <Skeleton className="h-[72px] rounded-lg" />
  return <ProductBody product={product} verdict={verdict} tap={tap} />
}

export function ProductRenderCard({ content, tap = OPEN_LINK }: { content: ProductRenderContent; tap?: ProductTapContext }) {
  const products = content.products ?? []
  const skeleton = content.streaming || products.length === 0
  return (
    <Shell title={content.heading}>
      {skeleton ? [0, 1, 2].map(i => <Skeleton key={i} className="h-[72px] rounded-lg" />) : products.map(product => (
        <RemoteProduct key={product.id} id={product.id} verdict={product.verdict} tap={tap} />
      ))}
      {!skeleton && content.note ? <Text className="italic text-muted">{content.note}</Text> : null}
    </Shell>
  )
}

export function ProductRecommendationsCard({ content, tap = OPEN_LINK }: { content: ProductRecommendationsContent; tap?: ProductTapContext }) {
  return (
    <Shell title={content.heading}>
      {content.reasoning ? <Text className="text-muted">{content.reasoning}</Text> : null}
      {(content.products ?? []).map(product => (
        <RemoteProduct key={product.id} id={product.id} verdict={product.verdict} tap={tap} />
      ))}
    </Shell>
  )
}

export function ProductDetailCard({ content, tap = OPEN_LINK }: { content: ProductDetailInlineContent; tap?: ProductTapContext }) {
  return (
    <Shell title="Product detail">
      <RemoteProduct id={content.id} verdict={content.answer_context} tap={tap} />
      {(content.highlights ?? []).map(highlight => (
        <Text key={highlight.label} className="text-muted">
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
        <View key={product.id} className="gap-0.5">
          <Text className="font-semibold text-foreground">{product.product_name}</Text>
          <Text className="text-muted">{product.brand}{product.final_score != null ? ` · ${product.final_score}` : ''}</Text>
        </View>
      ))}
      {verdict ? <Text className="text-foreground">{verdict}</Text> : null}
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
    <View className="gap-1">
      <Text className="font-bold text-foreground">{title}</Text>
      <Text className="text-muted">{parsed.body}</Text>
      {parsed.notes.map(note => (
        <Text key={note.num} className="text-xs text-field-placeholder">[{note.num}] {note.text}</Text>
      ))}
    </View>
  )
}

export function SupplementSuggestionsCard({ content }: { content: SupplementSuggestionsContent }) {
  const entries = Object.entries(content.supplements ?? {})
  return (
    <Shell title="Suggested for you">
      {content.ailments?.length ? <Text className="text-field-placeholder">{content.ailments.join(', ')}</Text> : null}
      {entries.map(([slug, explanation]) => (
        <SupplementBlock key={slug} slug={slug} explanation={explanation} />
      ))}
    </Shell>
  )
}

const STATUS_CLASS: Record<SafetyVerdictContent['status'], string> = {
  pass: 'text-accent',
  caution: 'text-warning',
  avoid: 'text-danger',
}

export function SafetyVerdictCard({ content }: { content: SafetyVerdictContent }) {
  return (
    <Shell title={`${content.supplement} · ${content.status}`}>
      <Text className={`${STATUS_CLASS[content.status] ?? 'text-foreground'} font-bold`}>{content.drug_or_condition}</Text>
      <Text className="text-muted">{content.summary}</Text>
      <Text className="text-field-placeholder">Evidence: {content.evidence_level}</Text>
      {content.recommendation ? <Text className="text-foreground">{content.recommendation}</Text> : null}
    </Shell>
  )
}

export function ConversationStartersCard({ content, onPick }: { content: ConversationStartersContent; onPick: (chip: string) => void }) {
  if (!content.chips?.length) return null
  return (
    <View className="flex-row flex-wrap gap-2 mt-2">
      {content.chips.map(chip => (
        <Button key={chip} variant="outline" size="sm" onPress={() => onPick(chip)}>
          <Button.Label>{chip}</Button.Label>
        </Button>
      ))}
    </View>
  )
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Button variant={selected ? 'primary' : 'secondary'} size="sm" onPress={onPress}>
      <Button.Label>{label}</Button.Label>
    </Button>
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
          <Text key={question.question_text} className="text-muted">
            {question.question_text}: {(content.submitted?.[index]?.selected ?? []).join(', ') || 'Skipped'}
          </Text>
        ))}
      </Shell>
    )
  }
  return (
    <Shell title={content.title}>
      {content.questions.map((question, index) => (
        <View key={question.question_text} className="gap-1.5">
          <Text className="font-semibold text-foreground">{question.question_text}</Text>
          <View className="flex-row flex-wrap gap-1.5">
            {question.options.map(option => {
              const selected = (picked[index] ?? []).includes(option)
              return (
                <Choice
                  key={option}
                  label={option}
                  selected={selected}
                  onPress={() => {
                    setPicked(prev => {
                      const current = prev[index] ?? []
                      const next = question.multi_select
                        ? (selected ? current.filter(item => item !== option) : [...current, option])
                        : [option]
                      return { ...prev, [index]: next }
                    })
                  }}
                />
              )
            })}
          </View>
        </View>
      ))}
      {onSubmit ? (
        <View className="flex-row gap-2">
          <Button
            variant="outline"
            className="flex-1"
            onPress={() => onSubmit(content.questions.map(question => ({
              question_text: question.question_text,
              selected: [],
            })))}
          >
            <Button.Label>Skip</Button.Label>
          </Button>
          <Button
            className="flex-1"
            onPress={() => onSubmit(content.questions.map((question, index) => ({
              question_text: question.question_text,
              selected: picked[index] ?? [],
            })))}
          >
            <Button.Label>Submit</Button.Label>
          </Button>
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
    <View className="flex-row flex-wrap gap-1.5">
      {options.map(option => (
        <Choice key={option} label={option.replace('_', ' ')} selected={value === option} onPress={() => onChange(option)} />
      ))}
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
      <TextField>
        <Input value={name} onChangeText={setName} placeholder="Name" />
      </TextField>
      <TextField>
        <Input value={age} onChangeText={setAge} placeholder="Age" keyboardType="number-pad" />
      </TextField>
      <Text className="text-muted">Gender</Text>
      <ChoiceRow options={GENDERS} value={gender} onChange={value => setGender(value as Gender)} />
      <Text className="text-muted">Activity</Text>
      <ChoiceRow options={ACTIVITIES} value={activity} onChange={value => setActivity(value as ActivityLevel)} />
      <Text className="text-muted">Goals</Text>
      <View className="flex-row flex-wrap gap-1.5">
        {PROFILE_GOALS.map(goal => {
          const selected = goals.includes(goal)
          return (
            <Choice
              key={goal}
              label={goal}
              selected={selected}
              onPress={() => setGoals(current => selected ? current.filter(item => item !== goal) : [...current, goal])}
            />
          )
        })}
      </View>
      <TextField>
        <Input value={medications} onChangeText={setMedications} placeholder="Medications (optional)" />
      </TextField>
      <TextField>
        <Input value={conditions} onChangeText={setConditions} placeholder="Conditions (optional)" />
      </TextField>
      {error ? <Text className="text-danger">{error}</Text> : null}
      <Button onPress={save}>
        <Button.Label>Save</Button.Label>
      </Button>
    </Shell>
  )
}
