// Plays household conversations into a learning core, for the calm-transcript tests.
import type { LearningCore } from '../index'
import type { ConversationTurn } from './fixtures/household-conversations'
import type { TestClock } from './helpers'

export const TURN_GAP_MS = 20_000

/** Logs a conversation turn by turn (20 s apart) and returns the spotlights of its roommate turns, in order. */
export function play(core: LearningCore, clock: TestClock, turns: readonly ConversationTurn[], prefix: string): { picks: (string | null)[]; roommateTurns: number } {
  const picks: (string | null)[] = []
  turns.forEach((turn, i) => {
    const id = `${prefix}-${i}`
    if (turn.speaker === 'roommate') {
      const utterance = core.finalizeUtterance({ id, time: clock.now, speaker: 'S1', language: 'zh', text: turn.text, translation: turn.translation })
      picks.push(utterance?.spotlight?.word ?? null)
    } else {
      core.finalizeUtterance({ id, time: clock.now, speaker: 'owner', language: 'en', text: turn.text, translation: turn.translation })
    }
    clock.advance(TURN_GAP_MS)
  })
  return { picks, roommateTurns: picks.length }
}
