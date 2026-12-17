import com.margelo.nitro.app.liveinterpreter.core.AudioPlaces
import com.margelo.nitro.app.liveinterpreter.core.AudioPlaces.Place
import com.margelo.nitro.app.liveinterpreter.core.ModeResolver

// The Android places rule against the same cases as the Swift core (tests/swift/main.swift, "AudioPlaces").
fun main() {
  var failures = 0
  fun check(ok: Boolean, what: String) { if (!ok) { failures += 1; println("FAIL: $what") } }
  val places = Place.values().toList()
  val concrete = listOf(Place.LEFT_EAR, Place.RIGHT_EAR, Place.BOTH_EARS, Place.PHONE, Place.NONE)
  fun ok(a: Place, b: Place, input: AudioPlaces.Input = AudioPlaces.Input.PHONE) = AudioPlaces.isSupported(AudioPlaces.Choice(a, b, input))
  val expected = mutableSetOf("AUTO AUTO", "LEFT_EAR RIGHT_EAR", "RIGHT_EAR LEFT_EAR", "BOTH_EARS BOTH_EARS", "PHONE PHONE")
  for (ear in listOf(Place.LEFT_EAR, Place.RIGHT_EAR, Place.BOTH_EARS)) { expected += "$ear PHONE"; expected += "PHONE $ear" }
  for (place in concrete) { expected += "NONE $place"; expected += "$place NONE" }
  val supported = places.flatMap { a -> places.filter { b -> ok(a, b) }.map { b -> "$a $b" } }.toSet()
  check(supported == expected, "phone microphone pairs: extra ${supported - expected}, missing ${expected - supported}")
  val airpods = places.flatMap { a -> places.filter { b -> ok(a, b, AudioPlaces.Input.AIRPODS) }.map { b -> "$a $b" } }.toSet()
  check(airpods == setOf("BOTH_EARS BOTH_EARS", "BOTH_EARS NONE", "NONE BOTH_EARS", "NONE NONE"), "AirPods microphone pairs: $airpods")
  fun resolve(a: Place, b: Place, input: AudioPlaces.Input = AudioPlaces.Input.PHONE, earbuds: Boolean = true, mic: Boolean = false) =
    AudioPlaces.resolve(AudioPlaces.Choice(a, b, input), earbuds, mic)
  check(resolve(Place.AUTO, Place.AUTO) == AudioPlaces.Outcome.AUTOMATIC, "automatic")
  check(resolve(Place.LEFT_EAR, Place.BOTH_EARS).mode == null, "unsupported plays automatically")
  check(resolve(Place.BOTH_EARS, Place.PHONE).mode == ModeResolver.Mode.EARS_AND_SPEAKER, "ears and phone")
  check(resolve(Place.PHONE, Place.LEFT_EAR).ownerOnPhone, "the swap")
  check(resolve(Place.LEFT_EAR, Place.RIGHT_EAR).mode == ModeResolver.Mode.SPLIT_EARS && resolve(Place.LEFT_EAR, Place.RIGHT_EAR).ownerLeft, "left and right")
  check(!resolve(Place.RIGHT_EAR, Place.LEFT_EAR).ownerLeft, "right and left")
  check(resolve(Place.PHONE, Place.PHONE).mode == ModeResolver.Mode.SPEAKER_TURNS, "both on the phone")
  check(resolve(Place.NONE, Place.PHONE).mode == ModeResolver.Mode.SPEAKER_TURNS && resolve(Place.PHONE, Place.NONE).mode == ModeResolver.Mode.SPEAKER_TURNS, "one on the phone")
  check(resolve(Place.NONE, Place.LEFT_EAR).mode == ModeResolver.Mode.SPLIT_EARS && !resolve(Place.NONE, Place.LEFT_EAR).ownerLeft, "Chinese alone left")
  check(resolve(Place.BOTH_EARS, Place.NONE).mode == ModeResolver.Mode.BOTH_EARS && resolve(Place.NONE, Place.NONE).mode == ModeResolver.Mode.BOTH_EARS, "both ears or silence")
  check(resolve(Place.LEFT_EAR, Place.PHONE, earbuds = false).mode == null, "ears need earbuds")
  val android = resolve(Place.BOTH_EARS, Place.NONE, AudioPlaces.Input.AIRPODS)
  check(android.mode == ModeResolver.Mode.BOTH_EARS && android.input == AudioPlaces.Input.PHONE && android.note.contains("phone listens"), "Android: the AirPods microphone maps to the phone's")
  check(AudioPlaces.earGains(Place.LEFT_EAR, 1f, true).contentEquals(floatArrayOf(1f, 0f)) && AudioPlaces.earGains(Place.RIGHT_EAR, 1f, false).contentEquals(floatArrayOf(1f, 1f)), "ear gains")
  println("AudioPlaces: ${if (failures == 0) "all checks pass" else "$failures failed"}")
  if (failures > 0) kotlin.system.exitProcess(1)
}
