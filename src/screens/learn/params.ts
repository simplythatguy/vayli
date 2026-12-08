// Route parameters for Learn's screens. `fixture` is a development-only way to force a state for
// screenshots (fixtures.ts); release builds ignore it.

export type LearnFixture = 'queue' | 'empty' | 'emptyNothingToPractise'
export type SessionFixture =
  | 'listen'
  | 'listenRevealed'
  | 'speak'
  | 'speakRecording'
  | 'speakResult'
  | 'speakResultUnclear'
  | 'speakResultCount'
  | 'speakResultWeak'
  | 'speakResultFailed'
  | 'speakSelfGrade'
  | 'done'

export type LearnRouteParams = { readonly fixture?: LearnFixture } | undefined

export type ReviewSessionParams =
  | {
      /** `review`: today's due cards. `practice`: speaking only, from recent phrases, ungraded. */
      readonly mode?: 'review' | 'practice'
      readonly fixture?: SessionFixture
    }
  | undefined
