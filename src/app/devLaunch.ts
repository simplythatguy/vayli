// Development only: open the app on a given screen state for screenshots. Set this, reload, screenshot,
// then set it back to undefined. Ignored in release builds.
//
//   { route: 'Live', params: { fixture: 'live-08-route-problem' } }   // any name in screens/live/fixtures.ts
//   { route: 'FirstRun', params: { step: 'checking' } }             // key | checking | rejected | offline | mic | ear
export const DEV_LAUNCH: { readonly route: string; readonly params?: object } | undefined = undefined

// Development only: the surface of menus, sheets and floating controls, to compare looks side by side
// (docs/design/built/glass/README.md). 'material' is the design; 'flat' the earlier solid surface; 'glass' Apple's
// Liquid Glass (iOS 26+).
export const DEV_SURFACE: 'material' | 'flat' | 'glass' = 'material'

// The between-chunk step (docs/MOTION.md, "How text arrives"): 'glide', 'soft' or 'focus'. See src/ui/motion/chunkAdvance.ts.
export const STEP_STYLE: 'glide' | 'soft' | 'focus' = 'glide'

// Release recordings only: Live opens this fixture (src/screens/live/fixtures.ts) even in a release build. Keep undefined.
export const RECORD_FIXTURE: string | undefined = undefined
