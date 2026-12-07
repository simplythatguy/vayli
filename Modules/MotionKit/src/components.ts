import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { MotionBackdrop } from './MotionBackdrop.nitro'
import type { MotionEntrance } from './MotionTypes'
import { MotionView } from './MotionView.nitro'

/** Props of the `MotionView` host: the shared view props and the entrance it plays once on screen. */
export interface MotionViewProps extends SharedViewProps {
  entrance?: MotionEntrance
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    MotionView: { view: MotionView; props: MotionViewProps }
    MotionBackdrop: { view: MotionBackdrop; props: SharedViewProps }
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
})
