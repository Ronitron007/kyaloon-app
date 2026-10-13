import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Pressable, ScrollView, Text, useWindowDimensions, View, type ScrollViewInstance } from 'react-native'
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Card } from 'heroui-native'
import {
  CriterionHead,
  Meter,
  ProjectedPageView,
  RenderComponent,
  RenderFrame,
  StatusBadge,
  Value,
} from '../../src/components/render'
import { GALLERY, storyGroup, type Story, type StoryBody } from '../../src/lib/render/gallery'
import { STATUS_VISUAL } from '../../src/lib/render/status'

function Body({ body }: { body: StoryBody }) {
  switch (body.kind) {
    case 'components':
      return (
        <View className="gap-6">
          {body.components.map((component, i) => (
            <RenderComponent key={`${component.id}-${i}`} component={component} />
          ))}
        </View>
      )
    case 'heads':
      return (
        <View>
          {body.heads.map(({ universal, meter }, i) => (
            <View key={universal} className={i > 0 ? 'border-t border-border py-4' : 'pb-4'}>
              <CriterionHead universal={universal} index={i + 1} aside={<Meter component={meter} />} />
            </View>
          ))}
        </View>
      )
    case 'values':
      if (body.variant === 'badge') {
        return (
          <View className="gap-3">
            {body.values.map((value) => (
              <View key={value.status} className="flex-row items-center gap-3">
                <StatusBadge status={value.status} />
                <Text className="text-[13px] text-foreground">{value.status}</Text>
                <Text className="text-[11px] text-muted-soft">{STATUS_VISUAL[value.status].word}</Text>
              </View>
            ))}
          </View>
        )
      }
      const variant = body.variant
      return (
        <View className={variant === 'chip' ? 'flex-row flex-wrap gap-2' : 'gap-2'}>
          {body.values.map((value) => (
            <Value key={value.status} value={value} variant={variant} />
          ))}
        </View>
      )
    case 'sentence':
      return (
        <Text className="text-[14px] leading-[22px] text-foreground">
          {body.parts.map((part, i) => (typeof part === 'string' ? part : <Value key={i} value={part} variant="inline" />))}
        </Text>
      )
    case 'page':
      return <ProjectedPageView page={body.page} />
  }
}

const WIDE_FRAME = 672

function FitWide({ children }: { children: ReactNode }) {
  const window = useWindowDimensions()
  const scale = Math.min(1, (window.width - 32) / WIDE_FRAME)
  const [height, setHeight] = useState(0)
  return (
    <View className="overflow-hidden" style={height > 0 ? { height: height * scale } : undefined}>
      <View
        style={{ width: WIDE_FRAME, transform: [{ scale }], transformOrigin: 'top left' }}
        onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      >
        {children}
      </View>
    </View>
  )
}

function StoryCard({ story }: { story: Story }) {
  const wide = story.frame === 'wide'
  const frame = (
    <Card className={`rounded-[20px] border border-border ${wide ? 'p-5' : 'p-4'}`}>
      <RenderFrame>
        <Body body={story.body} />
      </RenderFrame>
    </Card>
  )
  return (
    <View className="gap-2 px-4">
      <View>
        <Text className="text-[16px] font-bold text-foreground">{story.name}</Text>
        <Text className="text-[12px] leading-[16px] text-muted">{story.note}</Text>
      </View>
      {wide ? <FitWide>{frame}</FitWide> : frame}
    </View>
  )
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type Metrics = { top: number; viewport: number; content: number }

function useTour(enabled: boolean, scroll: RefObject<ScrollViewInstance | null>, metrics: RefObject<Metrics>, show: (id: string) => void) {
  useEffect(() => {
    if (!enabled) return
    let stopped = false
    void (async () => {
      await sleep(1500)
      for (const group of GALLERY) {
        if (stopped) return
        show(group.id)
        await sleep(4500)
        const { top, viewport, content } = metrics.current
        const max = Math.max(0, content - viewport)
        for (let y = 0; !stopped; y = Math.min(y + viewport - 80, max)) {
          scroll.current?.scrollTo({ y, animated: false })
          await sleep(500)
          console.log(`render-tour ${JSON.stringify({ group: group.id, y, top, viewport, content, at: Date.now() })}`)
          await sleep(1500)
          if (y >= max) break
        }
        if (stopped) return
      }
      console.log('render-tour done')
    })()
    return () => {
      stopped = true
    }
  }, [enabled, metrics, scroll, show])
}

function RenderGallery() {
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const params = useLocalSearchParams<{ group?: string; tour?: string }>()
  const group = storyGroup(params.group) ?? GALLERY[0]
  const scroll = useRef<ScrollViewInstance>(null)
  const metrics = useRef<Metrics>({ top: 0, viewport: 0, content: 0 })
  const show = useCallback((id: string) => router.setParams({ group: id }), [router])
  useTour(params.tour === '1', scroll, metrics, show)
  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
      <Text className="px-4 pb-2 pt-2 text-[20px] font-bold text-foreground">Render</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="grow-0" contentContainerClassName="gap-2 px-4 pb-3">
        {GALLERY.map((g) => (
          <Pressable
            key={g.id}
            onPress={() => show(g.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: g.id === group.id }}
            className={`rounded-full border px-3 py-1.5 ${g.id === group.id ? 'border-accent bg-accent' : 'border-border bg-surface'}`}
          >
            <Text className={`text-[13px] font-semibold ${g.id === group.id ? 'text-accent-foreground' : 'text-foreground'}`}>{g.title}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView
        key={group.id}
        ref={scroll}
        contentContainerClassName="gap-8 pb-16 pt-2"
        onLayout={(event) => {
          metrics.current = { ...metrics.current, top: event.nativeEvent.layout.y, viewport: event.nativeEvent.layout.height }
        }}
        onContentSizeChange={(_, height) => {
          metrics.current = { ...metrics.current, content: height }
        }}
      >
        {group.stories.map((story) => (
          <StoryCard key={story.name} story={story} />
        ))}
      </ScrollView>
    </View>
  )
}

export default function RenderGalleryRoute() {
  if (!__DEV__) return <Redirect href="/" />
  return <RenderGallery />
}
