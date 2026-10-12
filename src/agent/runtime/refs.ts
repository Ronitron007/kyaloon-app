export const DOCUMENT_REF_SPAN = 100_000

export class RefRegistry<T extends object = Element> {
  private base = 0
  private count = 0
  private settled: number | undefined
  private freshAbove: number | undefined
  private readonly refs = new WeakMap<T, number>()
  private readonly elements = new Map<number, WeakRef<T>>()
  private readonly identities = new Map<number, string>()

  constructor(private readonly reserved = 0) {}

  setBase(base: number): void {
    if (this.count === 0) this.base = base
  }

  refFor(el: T): number {
    const known = this.refs.get(el)
    if (known !== undefined) return known
    const ref = this.base + this.reserved + ++this.count
    this.refs.set(el, ref)
    this.elements.set(ref, new WeakRef(el))
    return ref
  }

  element(ref: number): T | undefined {
    return this.elements.get(ref)?.deref()
  }

  see(ref: number, identity: string): void {
    this.identities.set(ref, identity)
  }

  seenAs(ref: number): string | undefined {
    return this.identities.get(ref)
  }

  knownRef(el: T): number | undefined {
    return this.refs.get(el)
  }

  beginObserve(): void {
    this.freshAbove = this.settled
  }

  endObserve(): void {
    this.settled = this.count
  }

  isFresh(ref: number): boolean {
    return this.freshAbove !== undefined && ref - this.base - this.reserved > this.freshAbove
  }
}

export const refs = new RefRegistry()
