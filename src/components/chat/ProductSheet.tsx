import { useEffect, useState } from 'react'
import { Image, Text, View } from 'react-native'
import { BottomSheet, Button, Chip, Spinner } from 'heroui-native'
import { fetchProductSheet } from '../../lib/catalog-api'
import type { ChatProductContext } from '../../lib/chat-types'
import { PRODUCT_LOAD_FAILED, PRODUCT_MISSING, TRY_AGAIN } from '../../lib/mentions/rules'
import { scoreOutOf, scoreTone, type ScoreTone } from '../../lib/score-scale'

// Text colors for a score on a light surface. Full class names, so Tailwind finds them.
const SCORE_INK: Record<ScoreTone, string> = {
  green: 'text-score-green-ink',
  gold: 'text-score-gold-ink',
  orange: 'text-score-orange-ink',
  red: 'text-score-red-ink',
}

type SheetState =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'failed' }
  | { status: 'ready'; product: ChatProductContext }

/** The product sheet (spec 04b R16). No buy button and no web link. */
export function ProductSheet({ productId, onClose }: { productId: string | null; onClose: () => void }) {
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ key: string; state: SheetState } | null>(null)
  const key = productId ? `${productId}:${attempt}` : null

  useEffect(() => {
    if (!productId || !key) return
    const controller = new AbortController()
    void fetchProductSheet(productId, controller.signal).then(result => {
      if (controller.signal.aborted) return
      if (result.ok) setLoaded({ key, state: { status: 'ready', product: result.data } })
      else setLoaded({ key, state: result.status === 404 ? { status: 'missing' } : { status: 'failed' } })
    })
    return () => controller.abort()
  }, [productId, key])

  // While the sheet closes, productId is null. Keep the last content, so the sheet does not go blank.
  const state: SheetState = loaded && (key === null || loaded.key === key) ? loaded.state : { status: 'loading' }

  return (
    <BottomSheet isOpen={productId !== null} onOpenChange={open => { if (!open) onClose() }}>
      <BottomSheet.Portal>
        <BottomSheet.Overlay />
        <BottomSheet.Content>
          {state.status === 'loading' ? (
            <View className="p-6 items-center">
              <Spinner />
            </View>
          ) : null}
          {state.status === 'missing' ? <Text className="p-6 text-muted">{PRODUCT_MISSING}</Text> : null}
          {state.status === 'failed' ? (
            <View className="p-6 gap-3">
              <Text className="text-muted">{PRODUCT_LOAD_FAILED}</Text>
              <Button variant="outline" onPress={() => setAttempt(count => count + 1)}>
                <Button.Label>{TRY_AGAIN}</Button.Label>
              </Button>
            </View>
          ) : null}
          {state.status === 'ready' ? <ProductDetails product={state.product} /> : null}
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  )
}

function ProductDetails({ product }: { product: ChatProductContext }) {
  const price = product.primary_buy_link?.price_inr
  const badges = [product.safety_status, product.quality_verification_status].filter((value): value is string => Boolean(value))
  return (
    <View className="p-5 gap-3">
      <View className="flex-row gap-4">
        {product.image_url ? <Image source={{ uri: product.image_url }} className="w-20 h-20 rounded-lg bg-background" /> : null}
        <View className="flex-1 gap-1">
          <Text className="text-xs text-field-placeholder">{product.brand}</Text>
          <BottomSheet.Title>{product.product_name}</BottomSheet.Title>
          {price != null ? <Text className="text-foreground">₹{price}</Text> : null}
        </View>
      </View>
      {product.final_score != null ? (
        <Text className={`text-xl font-bold ${SCORE_INK[scoreTone(product.final_score, product.rubric_version)]}`}>
          {scoreOutOf(product.final_score, product.rubric_version)}
        </Text>
      ) : null}
      {badges.length > 0 ? (
        <View className="flex-row flex-wrap gap-2">
          {badges.map(badge => (
            <Chip key={badge} variant="soft" size="sm">
              <Chip.Label>{badge}</Chip.Label>
            </Chip>
          ))}
        </View>
      ) : null}
    </View>
  )
}
