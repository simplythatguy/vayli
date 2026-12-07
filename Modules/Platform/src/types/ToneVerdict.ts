/**
 * How one syllable's tone was judged.
 *
 * - `match`: the pitch shape fits the expected tone (or does not clearly contradict it).
 * - `mismatch`: the pitch shape clearly shows another tone.
 * - `unclear`: something was heard, but the evidence is too weak to judge either way.
 * - `silent`: nothing usable was heard for this syllable.
 */
export type ToneVerdict = 'match' | 'mismatch' | 'unclear' | 'silent'
