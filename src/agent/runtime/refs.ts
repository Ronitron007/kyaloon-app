class RefRegistry {
  private base = 0
  private baseSet = false
  private count = 0
  private settled: number | undefined
  private freshAbove: number | undefined
  private readonly refs = new WeakMap<Element, number>()
  private readonly elements = new Map<number, WeakRef<Element>>()
  private readonly identities = new Map<number, string>()

  setBase(base: number): void {
    if (this.baseSet) return
    this.base = base
    this.baseSet = true
  }

  refFor(el: Element): number {
    const known = this.refs.get(el)
    if (known !== undefined) return known
    const ref = this.base + ++this.count
    this.refs.set(el, ref)
    this.elements.set(ref, new WeakRef(el))
    return ref
  }

  element(ref: number): Element | undefined {
    return this.elements.get(ref)?.deref()
  }

  see(ref: number, identity: string): void {
    this.identities.set(ref, identity)
  }

  seenAs(ref: number): string | undefined {
    return this.identities.get(ref)
  }

  knownRef(el: Element): number | undefined {
    return this.refs.get(el)
  }

  beginObserve(): void {
    this.freshAbove = this.settled
  }

  endObserve(): void {
    this.settled = this.count
  }

  isFresh(ref: number): boolean {
    return this.freshAbove !== undefined && ref - this.base > this.freshAbove
  }
}

export const refs = new RefRegistry()
