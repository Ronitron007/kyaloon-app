import { Redirect } from 'expo-router'

type LayoutLabModule = typeof import('../../src/layout/lab/LayoutLab')

export default function LayoutLabRoute() {
  if (__DEV__) {
    const lab: LayoutLabModule = require('../../src/layout/lab/LayoutLab')
    const LayoutLab = lab.default
    return <LayoutLab />
  }
  return <Redirect href="/" />
}
