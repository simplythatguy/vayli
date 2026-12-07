/**
 * A look a motion layer can take. Every field is optional; an omitted field is "at rest":
 * opacity 1, blur 0, no translation, scale 1, fully revealed.
 */
export interface MotionLook {
  /** 0–1. */
  opacity?: number
  /** Gaussian blur radius in points. 0 removes the filter. */
  blur?: number
  translateX?: number
  translateY?: number
  /** Uniform scale around the centre. */
  scale?: number
  /**
   * 0–1: how much of the content a soft-edged mask shows, wiping in the reading direction (left to right).
   * 1 removes the mask.
   */
  reveal?: number
}

/** When and how an animation runs. */
export interface MotionTiming {
  /** Seconds. */
  duration: number
  /** Seconds before it starts. The from-look holds during the delay. */
  delay?: number
  /** Cubic Bézier control points [x1, y1, x2, y2], as in CSS `cubic-bezier()`. */
  curve: number[]
}

/** An entrance a motion view plays once, the first time it is on screen with a size. */
export interface MotionEntrance {
  from: MotionLook
  timing: MotionTiming
}

/** A wave of light that runs across a motion view's direct children, one after another. */
export interface MotionWave {
  /** Seconds for the crest to travel across every child once. */
  period: number
  /** Opacity of a child away from the crest. */
  low: number
}

/** Main-thread frame pacing measured with a display link between start and stop. */
export interface FrameStats {
  frames: number
  durationMs: number
  /** The display's expected frame interval. */
  expectedMs: number
  /** Frames that took longer than 1.5 intervals. */
  hitches: number
  /** Expected frames that never drew. */
  droppedFrames: number
  longestMs: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
}
