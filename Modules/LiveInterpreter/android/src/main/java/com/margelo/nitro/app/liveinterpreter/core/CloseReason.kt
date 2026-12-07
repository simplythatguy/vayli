package com.margelo.nitro.app.liveinterpreter.core

/** Why a translation socket closed (measured: bad key 1007 "API key not valid", empty key 1008 "Permission denied"). */
sealed interface CloseReason {
  data object KeyRejected : CloseReason
  data object Network : CloseReason
  data class Server(val detail: String, val retryable: Boolean) : CloseReason

  companion object {
    fun classify(code: Int, reason: String): CloseReason {
      val lower = reason.lowercase()
      if ((code == 1007 || code == 1008) && ("api key" in lower || "permission denied" in lower)) return KeyRejected
      return when (code) {
        0, 1006 -> Network
        1000, 1001, 1011, 1012, 1013, 1014 -> Server("$code $reason", true)
        else -> Server("$code $reason", false)
      }
    }
  }
}
