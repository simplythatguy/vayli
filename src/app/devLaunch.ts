// Development only: open the app on a given screen state for screenshots. Set this, reload, screenshot,
// then set it back to undefined. Ignored in release builds.
//
//   { route: 'Live', params: { fixture: 'live-08-route-problem' } }   // any name in screens/live/fixtures.ts
//   { route: 'FirstRun', params: { step: 'checking' } }             // key | checking | rejected | offline | mic | ear
export const DEV_LAUNCH: { readonly route: string; readonly params?: object } | undefined = undefined

// Development only: after launch, walk every screen change once (src/app/tour.ts) for a screen recording. Keep false.
export const DEV_TOUR: boolean = false

// Development only: the surface of menus, sheets and floating controls, to compare looks side by side
// (docs/design/built/glass/README.md). 'material' is the design; 'flat' the earlier solid surface; 'glass' Apple's
// Liquid Glass (iOS 26+).
export const DEV_SURFACE: 'material' | 'flat' | 'glass' = 'material'


// Release recordings only: Live opens this fixture (src/screens/live/fixtures.ts) even in a release build. Keep undefined.
export const RECORD_FIXTURE: string | undefined = undefined

// Release recordings only: Live listens to a recorded clip through the real engine instead of the microphone. The
// value is the loopback helper that hands over the key and the clip (`GEMINI_API_KEY=… CLIP=<clip> bun
// tools/live-probe/harness-server.ts`, 127.0.0.1:9877); the key is held in memory only. Keep undefined.
export const RECORD_REPLAY: string | undefined = undefined

// Release recordings only: open on this route (like `DEV_LAUNCH`, which a release build ignores). Keep undefined.
export const RECORD_LAUNCH: { readonly route: string; readonly params?: object } | undefined = undefined
