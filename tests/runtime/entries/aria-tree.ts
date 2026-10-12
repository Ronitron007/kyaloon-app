import { readAriaTree, type AriaNodeJSON } from '../../../src/agent/runtime/reader/aria'
import { RefRegistry } from '../../../src/agent/runtime/refs'

export type FieldNode = { tag: string; role: string; text: string | undefined; children: number | undefined }
export type AriaRead = { strings: string[]; fields: FieldNode[] }

// Every string of the aria tree (names, texts and string children), and the node of each input or text area.
function read(): AriaRead {
  const tree = readAriaTree(document.body, new RefRegistry())
  const strings: string[] = []
  const fields: FieldNode[] = []
  const visit = (node: AriaNodeJSON | string): void => {
    if (typeof node === 'string') {
      strings.push(node)
      return
    }
    if (node.name !== undefined) strings.push(node.name)
    if (node.text !== undefined) strings.push(node.text)
    const element = tree.elementOf(node)
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      fields.push({ tag: element.localName, role: node.role, text: node.text, children: node.children?.length })
    }
    node.children?.forEach(visit)
  }
  tree.nodes.forEach(visit)
  return { strings, fields }
}

declare global {
  var __kyAria: { read(): AriaRead }
}

globalThis.__kyAria = { read }
