// What `app-platform` exports under Bun (unit tests): Bun cannot load the native runtime, so each
// class is an inert stand-in with the same shape. The app's bundler never selects this file; it takes
// the package's default export. Selected by the "bun" export condition in package.json.

import type { HapticKind } from './types/HapticKind'
import type { MicrophoneAccess } from './types/MicrophoneAccess'
import type { ToneAttempt } from './types/ToneAttempt'
import type { ToneRecordOptions } from './types/ToneRecordOptions'
import type { ToneStopReason } from './types/ToneStopReason'
import type { ToneSyllable } from './types/ToneSyllable'
import type { ToneTrace } from './types/ToneTrace'
import type { ToneVerdict } from './types/ToneVerdict'
import type { LifecycleEvent } from './types/LifecycleEvent'
import type { PlatformSubscription } from './types/PlatformSubscription'
import type { PlaybackEnd } from './types/PlaybackEnd'
import type { PlaybackProgress } from './types/PlaybackProgress'
import type { PlaybackStart } from './types/PlaybackStart'
import type { SessionUse } from './types/SessionUse'
import type { SpeechLanguage } from './types/SpeechLanguage'
import type { VoiceInfo } from './types/VoiceInfo'

export type { HapticKind, MicrophoneAccess, ToneAttempt, ToneRecordOptions, ToneStopReason, ToneSyllable, ToneTrace, ToneVerdict, LifecycleEvent, PlatformSubscription, PlaybackEnd, PlaybackProgress, PlaybackStart, SessionUse, SpeechLanguage, VoiceInfo }

const none: PlatformSubscription = { remove: () => {} }

export class SoundPlayer {
  playFile(_path: string, _rate: number, _session: SessionUse): PlaybackStart {
    return { id: 0, durationMs: 0, estimated: false }
  }
  speak(_text: string, _language: SpeechLanguage, _rate: number, _session: SessionUse): PlaybackStart {
    return { id: 0, durationMs: 0, estimated: true }
  }
  stop(): void {}
  getProgress(): PlaybackProgress {
    return { id: 0, positionMs: 0, durationMs: 0 }
  }
  voiceFor(_language: SpeechLanguage): VoiceInfo | undefined {
    return undefined
  }
  recordOutput(_path?: string): void {}
  addOnFinishedListener(_listener: (event: PlaybackEnd) => void): PlatformSubscription {
    return none
  }
  addOnProgressListener(_listener: (event: PlaybackProgress) => void): PlatformSubscription {
    return none
  }
}

export class AppFiles {
  static cachedClipPath(_key: string): string | undefined {
    return undefined
  }
  static writeCachedClip(key: string, _bytes: ArrayBuffer): Promise<string> {
    return Promise.resolve(`/cache/${key}`)
  }
  static removeCachedClip(_key: string): Promise<boolean> {
    return Promise.resolve(false)
  }
  static cachedClipsSize(): Promise<number> {
    return Promise.resolve(0)
  }
  static clearCachedClips(): Promise<void> {
    return Promise.resolve()
  }
  static sizeOfFiles(_paths: string[]): Promise<number> {
    return Promise.resolve(0)
  }
  static removeFiles(_paths: string[]): Promise<number> {
    return Promise.resolve(0)
  }
  static recordedClipsSize(): Promise<number> {
    return Promise.resolve(0)
  }
}

export class SecretStore {
  static get(_key: string): string | undefined {
    return undefined
  }
  static set(_key: string, _value: string): void {}
  static remove(_key: string): void {}
}

export class Pasteboard {
  static readText(): Promise<string | undefined> {
    return Promise.resolve(undefined)
  }
}

export class VoiceData {
  static canInstall(): boolean {
    return false
  }
  static install(): boolean {
    return false
  }
}

export class HapticFeedback {
  static play(_kind: HapticKind): void {}
}

export class AppEvents {
  readonly isActive = true
  addOnLifecycleListener(_listener: (event: LifecycleEvent) => void): PlatformSubscription {
    return none
  }
  getTextScale(): number {
    return 1
  }
  addOnTextScaleListener(_listener: (scale: number) => void): PlatformSubscription {
    return none
  }
}

export class TonePractice {
  readonly microphoneAccess: MicrophoneAccess = 'undetermined'
  requestMicrophoneAccess(): Promise<boolean> {
    return Promise.resolve(false)
  }
  start(_tones: number[], _options: ToneRecordOptions): Promise<void> {
    return Promise.reject(new Error('No native tone practice under Bun'))
  }
  finish(): Promise<ToneAttempt> {
    return Promise.reject(new Error('No native tone practice under Bun'))
  }
  cancel(): void {}
  analyzeFile(_path: string, _tones: number[]): Promise<ToneAttempt> {
    return Promise.reject(new Error('No native tone practice under Bun'))
  }
  resetSpeaker(): void {}
  addOnTraceListener(_listener: (trace: ToneTrace) => void): PlatformSubscription {
    return none
  }
  addOnStopListener(_listener: (reason: ToneStopReason) => void): PlatformSubscription {
    return none
  }
}
