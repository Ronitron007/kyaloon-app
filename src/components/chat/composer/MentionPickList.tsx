import { Image, ScrollView, Text, View } from 'react-native'
import { ListGroup, Spinner } from 'heroui-native'
import type { MentionData } from '../../../lib/chat-types'
import { NO_MATCHING_PRODUCTS } from '../../../lib/mentions/rules'
import type { MentionSearchState } from '../../../lib/mentions/search'
import { scoreOutOf } from '../../../lib/score-scale'

export function MentionPickList({ state, onPick }: { state: MentionSearchState; onPick: (item: MentionData) => void }) {
  if (state.status === 'idle') return null
  if (state.status === 'loading') {
    return (
      <View className="max-h-60 border-t border-border bg-surface p-4 items-center">
        <Spinner size="sm" />
      </View>
    )
  }
  if (state.status === 'error') {
    return (
      <View className="max-h-60 border-t border-border bg-surface p-4">
        <Text className="text-muted">Couldn't search products. Try again.</Text>
      </View>
    )
  }
  if (state.result.products.length === 0 && state.result.categories.length === 0) {
    return (
      <View className="max-h-60 border-t border-border bg-surface p-4">
        <Text className="text-muted">{NO_MATCHING_PRODUCTS}</Text>
      </View>
    )
  }
  const { products, categories } = state.result
  return (
    <View className="max-h-60 border-t border-border bg-surface">
      <ScrollView keyboardShouldPersistTaps="always">
        <ListGroup>
          {products.map(product => (
            <ListGroup.Item key={product.id} onPress={() => onPick({ id: product.id, type: 'product', label: product.name })}>
              <ListGroup.ItemPrefix>
                {product.imageUrl ? (
                  <Image source={{ uri: product.imageUrl }} className="w-9 h-9 rounded-md bg-background" />
                ) : (
                  <View className="w-9 h-9 rounded-md bg-background" />
                )}
              </ListGroup.ItemPrefix>
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle>{product.name}</ListGroup.ItemTitle>
                <ListGroup.ItemDescription>
                  {[product.brand, product.score != null ? scoreOutOf(product.score, product.rubricVersion) : null].filter(Boolean).join(' · ')}
                </ListGroup.ItemDescription>
              </ListGroup.ItemContent>
            </ListGroup.Item>
          ))}
          {categories.map(category => (
            <ListGroup.Item key={category.slug} onPress={() => onPick({ id: category.slug, type: 'category', label: category.name })}>
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle>{category.name}</ListGroup.ItemTitle>
                <ListGroup.ItemDescription>Category</ListGroup.ItemDescription>
              </ListGroup.ItemContent>
            </ListGroup.Item>
          ))}
        </ListGroup>
      </ScrollView>
    </View>
  )
}
