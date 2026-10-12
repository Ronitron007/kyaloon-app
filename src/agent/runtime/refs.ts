export const DOCUMENT_REF_SPAN = 100_000

export class RefRegistry<T extends object = Element> {
  private base = 0
  private used = 0
  private observes = 0
  private finished = 0
  private readonly refs = new WeakMap<T, number>()
  private readonly elements = new Map<number, WeakRef<T>>()
  private readonly identities = new Map<number, string>()
  private readonly firstNoticed = new WeakMap<T, number>()

  constructor(private readonly reserved = 0) {}

  setBase(base: number): void {
    if (this.used === 0) this.base = base
  }

  nextRef(): number | undefined {
    const offset = this.reserved + this.used + 1
    return offset < DOCUMENT_REF_SPAN ? this.base + offset : undefined
  }

  refFor(el: T): number | undefined {
    const known = this.refs.get(el)
    if (known !== undefined) return known
    const ref = this.nextRef()
    if (ref === undefined) return undefined
    this.notice(el)
    this.used += 1
    this.refs.set(el, ref)
    this.elements.set(ref, new WeakRef(el))
    return ref
  }

  element(ref: number): T | undefined {
    return this.elements.get(ref)?.deref()
  }

  /** True when this document gave the ref, even when its element is gone. */
  knows(ref: number): boolean {
    return this.elements.has(ref)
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

  notice(el: T): void {
    if (!this.firstNoticed.has(el)) this.firstNoticed.set(el, this.finished)
  }

  beginObserve(): void {
    this.observes += 1
  }

  endObserve(): void {
    this.finished = this.observes
  }

  isFresh(el: T): boolean {
    return this.observes > 1 && this.firstNoticed.get(el) === this.finished
  }
}

export const refs = new RefRegistry()
