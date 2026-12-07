import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/SecretStore'

/**
 * Small secrets (the Gemini key). iOS: Keychain generic passwords, readable after the first unlock,
 * this device only (never in backups or on another phone). Android: AES-GCM with a key that never
 * leaves the Android Keystore; the ciphertext sits in private shared preferences.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridSecretStore' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSecretStore' } })
export declare class SecretStore extends HybridObject {
  static get(key: string): string | undefined
  /** Throws when the system refuses the write. */
  static set(key: string, value: string): void
  static remove(key: string): void
}
