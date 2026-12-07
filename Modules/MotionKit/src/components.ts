import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { MotionBackdrop } from './MotionBackdrop.nitro'
import { MotionReveal } from './MotionReveal.nitro'
import { MotionText, type MotionTextWeight } from './MotionText.nitro'
import type { MotionEntrance } from './MotionTypes'
import { MotionView } from './MotionView.nitro'

/** Props of the `MotionText` host: the text, how much is stable, and its type. */
export interface MotionTextProps extends SharedViewProps {
  text: string
  stableLength: number
  flow: boolean
  fontSize: number
  fontWeight: MotionTextWeight
  lineHeight: number
  color: number
  quietFrom?: number
  quietColor?: number
}

/** Props of the `MotionBackdrop` host: the shared view props and the colour it dims toward (the page). */
export interface MotionBackdropProps extends SharedViewProps {
  dimColor?: number
}

/** Props of the `MotionView` host: the shared view props and the entrance it plays once on screen. */
export interface MotionViewProps extends SharedViewProps {
  entrance?: MotionEntrance
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    MotionView: { view: MotionView; props: MotionViewProps }
    MotionBackdrop: { view: MotionBackdrop; props: MotionBackdropProps }
    MotionReveal: { view: MotionReveal; props: SharedViewProps }
    MotionText: { view: MotionText; props: MotionTextProps }
  }
}

/** A container that carries Ting's optical effects on its own layer. */
export const MotionViewHost = registerView('MotionView', () => new MotionView(), {
  ...viewPropsSetters,
  entrance: (view, entrance) => {
    view.entrance = entrance
  },
})

/** Defocuses and dims what is drawn behind it. */
export const MotionBackdropHost = registerView('MotionBackdrop', () => new MotionBackdrop(), {
  ...viewPropsSetters,
  dimColor: (view, value) => {
    view.dimColor = value ?? 0x000000ff
  },
})

/** A row of text boxes shown behind one flowing front (docs/MOTION.md, "How text arrives"). */
export const MotionRevealHost = registerView('MotionReveal', () => new MotionReveal(), {
  ...viewPropsSetters,
})

/** A line of English laid out natively and shown behind one flowing front (docs/MOTION.md, "How text arrives"). */
export const MotionTextHost = registerView('MotionText', () => new MotionText(), {
  ...viewPropsSetters,
  text: (view, value) => {
    view.text = value
  },
  stableLength: (view, value) => {
    view.stableLength = value
  },
  flow: (view, value) => {
    view.flow = value
  },
  fontSize: (view, value) => {
    view.fontSize = value
  },
  fontWeight: (view, value) => {
    view.fontWeight = value
  },
  lineHeight: (view, value) => {
    view.lineHeight = value
  },
  color: (view, value) => {
    view.color = value
  },
  quietFrom: (view, value) => {
    view.quietFrom = value ?? Number.MAX_VALUE
  },
  quietColor: (view, value) => {
    view.quietColor = value ?? 0xffffffff
  },
})
