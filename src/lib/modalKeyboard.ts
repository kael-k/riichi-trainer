import { createContext, useLayoutEffect, type RefObject } from 'react'

/** A settings sheet can open a second help sheet through a body portal. Keep the original
 *  popover behavior elsewhere, but join the keyboard stack here. */
export const SettingsModalContext = createContext(false)

export function hasOpenModal(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null
}

const keyboardStack: HTMLElement[] = []
const inertLayers = new WeakMap<HTMLElement, number>()
let savedOverflow = ''
const TABBABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]'

/** Inert each sibling branch on the way up to the body, without inerting the portal itself.
 *  Only undo attributes added by this layer (including when a help popup closes). */
function makeOutsideInert(dialog: HTMLElement): () => void {
  const changed: HTMLElement[] = []
  for (let node: HTMLElement | null = dialog; node?.parentElement; node = node.parentElement) {
    if (node === document.body) break
    for (const sibling of node.parentElement.children) {
      if (sibling === node || !(sibling instanceof HTMLElement)) continue
      const layers = inertLayers.get(sibling) ?? 0
      if (layers === 0 && sibling.inert) continue
      sibling.inert = true
      inertLayers.set(sibling, layers + 1)
      changed.push(sibling)
    }
  }
  return () => {
    for (const node of changed) {
      const layers = inertLayers.get(node)! - 1
      if (layers > 0) inertLayers.set(node, layers)
      else {
        inertLayers.delete(node)
        node.inert = false
      }
    }
  }
}

export function useModalKeyboard({
  open,
  panel,
  trigger,
  initial,
  onClose,
}: {
  open: boolean
  panel: RefObject<HTMLElement | null>
  trigger: RefObject<HTMLButtonElement | null>
  initial: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  useLayoutEffect(() => {
    const dialog = panel.current
    if (!open || !dialog) return
    const opener = trigger.current
    const undoInert = makeOutsideInert(dialog)
    if (keyboardStack.length === 0) {
      savedOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    keyboardStack.push(dialog)
    const isTop = () => keyboardStack.at(-1) === dialog
    const focusFirst = () => (initial.current ?? dialog).focus({ preventScroll: true })

    const onKey = (event: KeyboardEvent) => {
      if (!isTop() || event.defaultPrevented) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        return
      }
      if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return
      const targets = [...dialog.querySelectorAll<HTMLElement>(TABBABLE)].filter(
        (el) =>
          el.tabIndex >= 0 &&
          !el.matches(':disabled') &&
          !el.closest('[inert]') &&
          el.getClientRects().length > 0 &&
          getComputedStyle(el).visibility === 'visible',
      )
      const focused = targets.findIndex((el) => el === document.activeElement)
      const next = event.shiftKey
        ? focused <= 0
          ? targets.at(-1)
          : targets[focused - 1]
        : (targets[focused + 1] ?? targets[0])
      event.preventDefault()
      if (next) next.focus()
      else focusFirst()
    }

    const onFocus = (event: FocusEvent) => {
      if (isTop() && event.target instanceof Node && !dialog.contains(event.target)) focusFirst()
    }

    document.addEventListener('keydown', onKey, true)
    document.addEventListener('focusin', onFocus)
    focusFirst()
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('focusin', onFocus)
      keyboardStack.splice(keyboardStack.indexOf(dialog), 1)
      undoInert()
      if (keyboardStack.length === 0) document.body.style.overflow = savedOverflow
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [open, panel, trigger, initial, onClose])
}
