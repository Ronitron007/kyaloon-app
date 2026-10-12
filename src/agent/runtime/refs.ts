export const DOCUMENT_REF_SPAN = 10_000_000
const MAX_REF_BASE = 213 * DOCUMENT_REF_SPAN

export class RefRegistry<T extends object = Element> {
  private base: number | undefined
  private readonly refs = new WeakMap<T, number>()
  private readonly elements = new Map<number, WeakRef<T>>()
  private readonly firstSeen = new WeakMap<T, number>()
  private observes = 0
  private finished = 0

  constructor(private used = 0) {}

  setBase(base: number): void {
    if (this.base !== undefined) return
    if (!Number.isSafeInteger(base) || base < 0 || base > MAX_REF_BASE || base % DOCUMENT_REF_SPAN !== 0) {
      throw new RangeError(`the ref base ${base} is not a multiple of ${DOCUMENT_REF_SPAN} from 0 to ${MAX_REF_BASE}`)
    }
    this.base = base
  }

  see(element: T): void {
    if (!this.firstSeen.has(element)) this.firstSeen.set(element, this.finished)
  }

  refFor(element: T): number | undefined {
    const known = this.refs.get(element)
    if (known !== undefined) return known
    if (this.base === undefined) throw new Error('the document has no ref base')
    if (this.used >= DOCUMENT_REF_SPAN - 1) return undefined
    this.see(element)
    this.used += 1
    const ref = this.base + this.used
    this.refs.set(element, ref)
    this.elements.set(ref, new WeakRef(element))
    return ref
  }

  /** The ref that the element already has. Unlike `refFor`, it never gives a new number. */
  existingRef(element: T): number | undefined {
    return this.refs.get(element)
  }

  /** True when this document gave the number, also when its element is gone now. */
  knows(ref: number): boolean {
    return this.elements.has(ref)
  }

  element(ref: number): T | undefined {
    return this.elements.get(ref)?.deref()
  }

  beginObserve(): void {
    this.observes += 1
  }

  endObserve(): void {
    this.finished = this.observes
  }

  isFresh(ref: number): boolean {
    const element = this.element(ref)
    return element !== undefined && this.observes > 1 && this.firstSeen.get(element) === this.finished
  }
}

export const documentRefs = new RefRegistry()
