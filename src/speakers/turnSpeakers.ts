// Keeps each turn's speaker in step with decisions that arrive after the turn opened. A turn's side is decided when it
// opens; until its first chunk is on screen a sure decision may still correct it (`reside`). Once shown, nothing moves:
// only its speaker label may appear, change (out, then in) or go away, in the line the turn gap already reserves.
import type { SpeakerChange, SpeakerDecision, SpeakerInfo } from 'app-speakerid'
import { MATCH_SURE, OWNER_KNOWN, attributeTurn, ownerState, speakerLabel, type Side, type SpokenLanguage, type TurnAttribution } from './attribution'

export interface TurnSpeaker {
  turnId: string
  /** Decided when the turn opens; corrected by `reside` only until the turn is shown. */
  side: Side
  basis: TurnAttribution['basis']
  /** The voice the turn is attributed to now (may arrive or change after the turn opened). */
  speakerId?: string
  /** What the turn's speaker line shows now; undefined: nothing. */
  label?: string
  /** The label is a name someone gave the voice ("Lin"), not a number ("Speaker 2"). */
  named?: boolean
  /**
   * While no voice is sure: the voice the module heard (provisional, or below `MATCH_SURE`), for "This is me" only.
   * Never shown as an identity.
   */
  unsureId?: string
}

/** A change to apply to a turn already on screen: only its label, never its side or position. */
export interface LabelUpdate {
  turnId: string
  label?: string
}

export class TurnSpeakers {
  private readonly decisions = new Map<string, SpeakerDecision>()
  private readonly turns = new Map<string, TurnSpeaker & { utteranceIds: string[] }>()
  private speakers: SpeakerInfo[] = []

  setSpeakers(speakers: SpeakerInfo[]): LabelUpdate[] {
    this.speakers = speakers
    return this.relabelAll()
  }

  /** A decision for an utterance. A final decision replaces an early one; an early one never replaces a final one. */
  addDecision(decision: SpeakerDecision): LabelUpdate[] {
    if (decision.utteranceId === undefined) return []
    const previous = this.decisions.get(decision.utteranceId)
    if (previous?.isFinal && !decision.isFinal) return []
    this.decisions.set(decision.utteranceId, decision)
    if (this.decisions.size > 500) this.decisions.delete(this.decisions.keys().next().value!)
    const updates: LabelUpdate[] = []
    for (const turn of this.turns.values()) {
      if (turn.utteranceIds.includes(decision.utteranceId)) updates.push(...this.relabel(turn))
    }
    return updates
  }

  /** The turn's first chunk is being laid out: decide its side now, with whatever is known. */
  openTurn(turnId: string, utteranceId: string, spoken: SpokenLanguage): TurnSpeaker {
    const attribution = attributeTurn(this.decisions.get(utteranceId), spoken, ownerState(this.speakers))
    const turn = { turnId, side: attribution.side, basis: attribution.basis, utteranceIds: [utteranceId] }
    this.turns.set(turnId, turn)
    this.relabel(turn)
    return this.view(turn)
  }

  /** Another utterance joined the turn (no 1.5 s gap). */
  extendTurn(turnId: string, utteranceId: string): LabelUpdate[] {
    const turn = this.turns.get(turnId)
    if (turn === undefined || turn.utteranceIds.includes(utteranceId)) return []
    turn.utteranceIds.push(utteranceId)
    return this.relabel(turn)
  }

  /**
   * The side the voice decides now: a sure, confirmed voice and a surely known owner (the same rule as when a turn
   * opens). Undefined while either is unsure.
   */
  voiceSide(turnId: string): Side | undefined {
    const turn = this.turns.get(turnId)
    if (turn?.speakerId === undefined) return undefined
    const owner = ownerState(this.speakers)
    if (owner.ownerId === undefined || owner.ownerConfidence < OWNER_KNOWN) return undefined
    return turn.speakerId === owner.ownerId ? 'owner' : 'roommate'
  }

  /** A turn not shown yet takes the side its voice now decides. Returns the new side when it changed. */
  reside(turnId: string): Side | undefined {
    const turn = this.turns.get(turnId)
    const side = this.voiceSide(turnId)
    if (turn === undefined || side === undefined || (side === turn.side && turn.basis === 'speaker')) return undefined
    const changed = side !== turn.side
    turn.side = side
    turn.basis = 'speaker'
    return changed ? side : undefined
  }

  closeTurn(turnId: string): void {
    this.turns.delete(turnId)
  }

  turn(turnId: string): TurnSpeaker | undefined {
    const turn = this.turns.get(turnId)
    return turn && this.view(turn)
  }

  /** Merge, forget, rename, confirm, owner changes: remap ids, then relabel. */
  applyChange(change: SpeakerChange): LabelUpdate[] {
    if (change.kind === 'merged' && change.speakerId !== undefined && change.intoId !== undefined) {
      for (const [id, d] of this.decisions) {
        if (d.speakerId === change.speakerId) this.decisions.set(id, { ...d, speakerId: change.intoId })
      }
    }
    if (change.kind === 'forgotten' && change.speakerId !== undefined) {
      for (const [id, d] of this.decisions) {
        if (d.speakerId === change.speakerId) this.decisions.set(id, { ...d, speakerId: undefined, status: 'unknown' })
      }
    }
    return this.relabelAll()
  }

  private relabelAll(): LabelUpdate[] {
    return [...this.turns.values()].flatMap((turn) => this.relabel(turn))
  }

  /** The turn's speaker: the sure, confirmed voice with the most speech among its utterances. */
  private relabel(turn: TurnSpeaker & { utteranceIds: string[] }): LabelUpdate[] {
    let best: SpeakerDecision | undefined
    let heard: SpeakerDecision | undefined
    for (const id of turn.utteranceIds) {
      const d = this.decisions.get(id)
      if (d?.speakerId === undefined) continue
      if (heard === undefined || d.speechSeconds > heard.speechSeconds) heard = d
      if (d.status !== 'confirmed' || d.confidence < MATCH_SURE) continue
      if (best === undefined || d.speechSeconds > best.speechSeconds) best = d
    }
    const speakerId = best?.speakerId
    const unsureId = speakerId === undefined ? heard?.speakerId : undefined
    const speaker = this.speakers.find((s) => s.id === speakerId)
    const label = speakerLabel(speaker)
    const named = label !== undefined && speaker?.name !== undefined
    const changed = turn.speakerId !== speakerId || turn.label !== label || turn.unsureId !== unsureId || turn.named !== named
    turn.speakerId = speakerId
    turn.label = label
    turn.named = named
    turn.unsureId = unsureId
    return changed ? [{ turnId: turn.turnId, label }] : []
  }

  private view(turn: TurnSpeaker): TurnSpeaker {
    return { turnId: turn.turnId, side: turn.side, basis: turn.basis, speakerId: turn.speakerId, label: turn.label, ...(turn.named === true ? { named: true } : {}), ...(turn.unsureId === undefined ? {} : { unsureId: turn.unsureId }) }
  }
}
