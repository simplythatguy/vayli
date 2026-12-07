import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Pasteboard'

/** Reads the system clipboard for "Paste key". */
@iOS({ language: 'swift', implementation: { className: 'HybridPasteboard' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridPasteboard' } })
export declare class Pasteboard extends HybridObject {
  /**
   * The clipboard's text, or undefined. Checks first whether there is text at all (which shows no
   * notice), then reads it exactly once, so one tap shows the system's paste notice at most once.
   */
  static readText(): Promise<string | undefined>
}
