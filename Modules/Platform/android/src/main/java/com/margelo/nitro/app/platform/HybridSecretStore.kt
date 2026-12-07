package com.margelo.nitro.app.platform

import android.content.Context
import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import com.margelo.nitro.renderer.AndroidHost

/** Ciphertext from `SecretCipher` in private shared preferences, excluded from backup by name. */
@Keep
@DoNotStrip
class HybridSecretStore : HybridSecretStoreSpec() {
  companion object : HybridSecretStoreSpec.Companion {
    private val prefs
      get() = AndroidHost.context.applicationContext.getSharedPreferences("ting-secrets", Context.MODE_PRIVATE)

    override fun get(key: String): String? {
      val stored = prefs.getString(key, null) ?: return null
      return SecretCipher.decrypt(stored)
    }

    override fun set(key: String, value: String) {
      check(prefs.edit().putString(key, SecretCipher.encrypt(value)).commit()) { "Could not save $key" }
    }

    override fun remove(key: String) {
      prefs.edit().remove(key).commit()
    }
  }
}
