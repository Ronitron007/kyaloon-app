export const DOCUMENT_REF_SPAN = 100_000

export class RefRegistry {
  private base: number | undefined
  private count = 0
  private readonly refs = new WeakMap<Element, number>()
  private readonly elements = new Map<number, WeakRef<Element>>()
  private observes = 0
  private seenUpTo = 0
  private freshAbove = Number.POSITIVE_INFINITY

  setBase(base: number): void {
    if (this.base !== undefined) return
    if (!Number.isSafeInteger(base) || base < 0 || base % DOCUMENT_REF_SPAN !== 0) {
      throw new RangeError(`the ref base ${base} is not a multiple of ${DOCUMENT_REF_SPAN}`)
    }
    this.base = base
  }

  refFor(element: Element): number {
    const known = this.refs.get(element)
    if (known !== undefined) return known
    if (this.base === undefined) throw new Error('the document has no ref base')
    if (this.count >= DOCUMENT_REF_SPAN - 1) throw new RangeError('the document has no free ref')
    this.count += 1
    const ref = this.base + this.count
    this.refs.set(element, ref)
    this.elements.set(ref, new WeakRef(element))
    return ref
  }

  element(ref: number): Element | undefined {
    return this.elements.get(ref)?.deref()
  }

  beginObserve(): void {
    this.observes += 1
    this.freshAbove = this.observes === 1 ? Number.POSITIVE_INFINITY : (this.base ?? 0) + this.seenUpTo
  }

  endObserve(): void {
    this.seenUpTo = this.count
  }

  isFresh(ref: number): boolean {
    return this.elements.has(ref) && ref > this.freshAbove
  }
}

export const documentRefs = new RefRegistry()
