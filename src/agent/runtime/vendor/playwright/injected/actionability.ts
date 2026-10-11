/*! Copyright (c) Microsoft Corporation. Licensed under the Apache License, Version 2.0. Modified by Kyaloon. */
/**
 * Copyright (c) Microsoft Corporation.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// Functions ported from packages/injected/src/injectedScript.ts (InjectedScript methods) at v1.64.0.
// README.md, "Ported functions", lists each change.

import { enclosingShadowRootOrDocument, getElementComputedStyle, isElementVisible, parentElementOrShadowHost } from './domUtils';
import { getAriaDisabled, getReadonly } from './roleUtils';

export type RetargetBehavior = 'none' | 'follow-label' | 'no-follow-label' | 'button-link';

function isContentEditable(element: Element): boolean {
  return element instanceof HTMLElement && element.isContentEditable;
}

export function retarget(node: Node, behavior: RetargetBehavior): Element | null {
  let element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
  if (!element)
    return null;
  if (behavior === 'none')
    return element;
  if (!element.matches('input, textarea, select') && !isContentEditable(element)) {
    if (behavior === 'button-link')
      element = element.closest('button, [role=button], a, [role=link]') || element;
    else
      element = element.closest('button, [role=button], [role=checkbox], [role=radio]') || element;
  }
  if (behavior === 'follow-label') {
    if (!element.matches('a, input, textarea, button, select, [role=link], [role=button], [role=checkbox], [role=radio]') &&
      !isContentEditable(element)) {
      // Go up to the label that might be connected to the input/textarea.
      const enclosingLabel: HTMLLabelElement | null = element.closest('label');
      if (enclosingLabel && enclosingLabel.control)
        element = enclosingLabel.control;
    }
  }
  return element;
}

export type ElementState = 'visible' | 'enabled' | 'editable';
export type ElementStateReceived = 'visible' | 'hidden' | 'enabled' | 'disabled' | 'editable' | 'readOnly' | 'notEditable' | 'error:notconnected';
export type ElementStateQueryResult = { matches: boolean, received: ElementStateReceived };

export function elementState(node: Node, state: ElementState): ElementStateQueryResult {
  const element = retarget(node, state === 'visible' ? 'none' : 'follow-label');
  if (!element || !element.isConnected)
    return { matches: false, received: 'error:notconnected' };

  if (state === 'visible') {
    const visible = isElementVisible(element);
    return { matches: visible, received: visible ? 'visible' : 'hidden' };
  }

  if (state === 'enabled') {
    const disabled = getAriaDisabled(element);
    return { matches: !disabled, received: disabled ? 'disabled' : 'enabled' };
  }

  const disabled = getAriaDisabled(element);
  const readonly = getReadonly(element);
  if (readonly === 'error')
    return { matches: false, received: 'notEditable' };
  return {
    matches: !disabled && !readonly,
    received: disabled ? 'disabled' : readonly ? 'readOnly' : 'editable'
  };
}

export async function checkElementIsStable(node: Node, stableFrameCount: number, nextFrame: () => Promise<void>): Promise<'error:notconnected' | boolean> {
  let lastRect: { x: number, y: number, width: number, height: number } | undefined;
  let stableFrameCounter = 0;
  for (;;) {
    await nextFrame();
    const element = retarget(node, 'no-follow-label');
    if (!element || !element.isConnected)
      return 'error:notconnected';
    const clientRect = element.getBoundingClientRect();
    const rect = { x: clientRect.top, y: clientRect.left, width: clientRect.width, height: clientRect.height };
    if (lastRect) {
      const samePosition = rect.x === lastRect.x && rect.y === lastRect.y && rect.width === lastRect.width && rect.height === lastRect.height;
      if (!samePosition)
        return false;
      if (++stableFrameCounter >= stableFrameCount)
        return true;
    }
    lastRect = rect;
  }
}

/** `done`, or the hit element and its parents up to the root: the cover of the target. */
export type HitTargetResult = 'done' | { hitParents: Element[] };

export function expectHitTarget(hitPoint: { x: number, y: number }, targetElement: Element): HitTargetResult {
  const roots: (Document | ShadowRoot)[] = [];

  // Get all component roots leading to the target element.
  // Go from the bottom to the top to make it work with closed shadow roots.
  let parentElement: Element | undefined = targetElement;
  while (parentElement) {
    const root = enclosingShadowRootOrDocument(parentElement);
    if (!root)
      break;
    roots.push(root);
    if (root.nodeType === 9 /* Node.DOCUMENT_NODE */)
      break;
    parentElement = (root as ShadowRoot).host;
  }

  // Hit target in each component root should point to the next component root.
  // Hit target in the last component root should point to the target or its descendant.
  let hitElement: Element | undefined;
  for (let index = roots.length - 1; index >= 0; index--) {
    const root = roots[index];
    // All browsers have different behavior around elementFromPoint and elementsFromPoint.
    // https://github.com/w3c/csswg-drafts/issues/556
    // http://crbug.com/1188919
    const elements: Element[] = root.elementsFromPoint(hitPoint.x, hitPoint.y);
    const singleElement = root.elementFromPoint(hitPoint.x, hitPoint.y);
    if (singleElement && elements[0] && parentElementOrShadowHost(singleElement) === elements[0]) {
      const style = getElementComputedStyle(singleElement);
      if (style?.display === 'contents') {
        // Workaround a case where elementsFromPoint misses the inner-most element with display:contents.
        // https://bugs.chromium.org/p/chromium/issues/detail?id=1342092
        elements.unshift(singleElement);
      }
    }
    // Workaround webkit bug: elementsFromPoint() puts the outermost shadow host first (seen with <input>).
    // elementFromPoint() is correct. Drop elements[0] when elements[1] matches it and elements[0]
    // is the host of this or any enclosing root. Using `roots` makes it work for closed shadow roots.
    if (elements[0] && elements[1] === singleElement && roots.slice(index).some(r => (r as ShadowRoot).host === elements[0]))
      elements.shift();
    const innerElement = elements[0] as Element | undefined;
    if (!innerElement)
      break;
    hitElement = innerElement;
    if (index && innerElement !== (roots[index - 1] as ShadowRoot).host)
      break;
  }

  // Check whether hit target is the target or its descendant.
  const hitParents: Element[] = [];
  while (hitElement && hitElement !== targetElement) {
    hitParents.push(hitElement);
    // Prefer the composed tree over the light-dom tree, as browser performs hit testing on the composed tree.
    // Note that we will still eventually climb to the light-dom parent, as any element distributed to a slot is a direct child of the shadow host that contains the slot.
    hitElement = hitElement.assignedSlot ?? parentElementOrShadowHost(hitElement);
  }
  if (hitElement === targetElement)
    return 'done';
  return { hitParents };
}

export function selectText(node: Node): 'error:notconnected' | 'done' {
  const element = retarget(node, 'follow-label');
  if (!element)
    return 'error:notconnected';
  if (element instanceof HTMLInputElement) {
    element.select();
    element.focus();
    return 'done';
  }
  if (element instanceof HTMLTextAreaElement) {
    element.selectionStart = 0;
    element.selectionEnd = element.value.length;
    element.focus();
    return 'done';
  }
  if (element instanceof HTMLElement || element instanceof SVGElement)
    element.focus();
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  const selection = element.ownerDocument.defaultView?.getSelection();
  if (selection) {
    selection.removeAllRanges();
    selection.addRange(range);
  }
  return 'done';
}
