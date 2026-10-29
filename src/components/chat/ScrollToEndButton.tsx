import { Button } from 'heroui-native'
import Svg, { Path } from 'react-native-svg'
import { useCSSVariable } from 'uniwind'
import { cssColor } from '../../lib/css-color'
import { GlassSurface } from '../glass/GlassSurface'

const CHEVRON_DOWN = 'M4.455 8.205a1.125 1.125 0 0 1 1.59 0L12 14.16l5.955-5.955a1.125 1.125 0 1 1 1.59 1.59l-6.75 6.75a1.125 1.125 0 0 1-1.59 0l-6.75-6.75a1.125 1.125 0 0 1 0-1.59'

export function ScrollToEndButton({ onPress }: { onPress: () => void }) {
  const color = cssColor(useCSSVariable(['--color-foreground'])[0])
  return (
    <GlassSurface radius={20} interactive>
      <Button
        variant="ghost"
        size="sm"
        isIconOnly
        accessibilityLabel="Scroll to bottom"
        onPress={onPress}
      >
        {color ? (
          <Svg width={16} height={16} viewBox="0 0 24 24" fill={color}>
            <Path fillRule="evenodd" d={CHEVRON_DOWN} clipRule="evenodd" />
          </Svg>
        ) : null}
      </Button>
    </GlassSurface>
  )
}
