// A long-press menu on a row (Phrases: Delete; Search recents: Remove), anchored above the row that was
// pressed, end-aligned (DESIGN-SYSTEM 13.9). The screen's full-screen container passes its ref so the
// menu's corner can be placed in that container's coordinates.

import { useCallback, useRef, useState, type ReactElement, type RefObject } from 'react'
import type { ViewRef } from 'nitro-ui-renderer'
import { space } from '../../../theme/tokens'
import { Menu, type MenuItem } from '../../../ui'

export interface RowMenu<K> {
  /** Opens the menu above the row whose view is `row`, for `key`. */
  open(key: K, row: ViewRef | null): void
  readonly element: ReactElement
}

export function useRowMenu<K>(container: RefObject<ViewRef | null>, items: readonly MenuItem[], onChoose: (choice: string, key: K) => void): RowMenu<K> {
  const [state, setState] = useState<{ key: K; bottom: number } | null>(null)
  const last = useRef<{ key: K; bottom: number } | null>(null)
  if (state !== null) last.current = state

  const open = useCallback(
    (key: K, row: ViewRef | null) => {
      const box = container.current?.getFrameInWindow()
      const frame = row?.getFrameInWindow()
      if (box === undefined || frame === undefined) return
      setState({ key, bottom: Math.max(space.s8, box.y + box.height - frame.y + space.s8) })
    },
    [container],
  )
  const close = useCallback(() => setState(null), [])
  const choose = useCallback(
    (choice: string) => {
      const current = last.current
      setState(null)
      if (current !== null) onChoose(choice, current.key)
    },
    [onChoose],
  )
  const element = (
    <Menu visible={state !== null} items={items} onChoose={choose} onClose={close} right={space.margin} bottom={last.current?.bottom ?? 0} />
  )
  return { open, element }
}
