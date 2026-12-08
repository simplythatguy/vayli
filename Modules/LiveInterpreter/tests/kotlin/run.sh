#!/bin/sh
# Compiles the Android engine's LineForm, HeldAudio, the rotation rules, the floor tracker and the voice guard with the JVM Kotlin compiler from the Gradle cache and checks them:
# LineForm and the floor tracker's run decisions against the learning core's fixtures, the others against their checks
# (the utterance tracker on the recorded late translation of run 1 and the constructed conversations). Needs JAVA_HOME (openjdk 17) and a Gradle cache with Kotlin 2.2.0.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
root="$here/../../../.."
cache="$HOME/.gradle/caches/modules-2/files-2.1"
jar() { find "$cache/$1" -name "$2" ! -name '*sources*' | head -1; }
java="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}/bin/java"
stdlib="$(jar org.jetbrains.kotlin/kotlin-stdlib/2.2.0 'kotlin-stdlib-2.2.0.jar')"
cp="$(jar org.jetbrains.kotlin/kotlin-compiler-embeddable/2.2.0 '*.jar'):$stdlib:$(jar org.jetbrains.kotlin/kotlin-script-runtime/2.2.0 '*.jar'):$(jar org.jetbrains.kotlin/kotlin-reflect/2.0.21 '*.jar'):$(jar org.jetbrains.kotlin/kotlin-daemon-embeddable/2.2.0 '*.jar'):$(jar org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm/1.10.2 '*.jar'):$(jar org.jetbrains/annotations/23.0.0 '*.jar')"
out="${TMPDIR:-/tmp}/liveinterpreter-kotlin"
mkdir -p "$out"
"$java" -cp "$cp" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -cp "$stdlib" -d "$out" \
  "$here/../../android/src/main/java/com/margelo/nitro/app/liveinterpreter/core/LineForm.kt" "$here/LineFormCheck.kt" 2>&1 | grep -v '^warning' || true
"$java" -cp "$out:$stdlib" LineFormCheckKt "$root/src/core/__tests__/fixtures/line-form.json"
"$java" -cp "$cp" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -cp "$stdlib" -d "$out" \
  "$here/../../android/src/main/java/com/margelo/nitro/app/liveinterpreter/core/HeldAudio.kt" "$here/stubs/LiveProtocolStub.kt" "$here/HeldAudioCheck.kt" 2>&1 | grep -v '^warning' || true
"$java" -cp "$out:$stdlib" HeldAudioCheckKt
"$java" -cp "$cp" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -cp "$stdlib" -d "$out" \
  $(for name in RotationRepeat RotationPlan ServerEvent ScriptRuns ScriptFamily LanguageFamily AudioLevel; do printf '%s ' "$here/../../android/src/main/java/com/margelo/nitro/app/liveinterpreter/core/$name.kt"; done) \
  "$here/stubs/LiveProtocolStub.kt" "$here/RotationCheck.kt" 2>&1 | grep -v '^warning' || true
"$java" -cp "$out:$stdlib" RotationCheckKt
"$java" -cp "$cp" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -cp "$stdlib" -d "$out" \
  $(for name in FloorTracker LineForm ScriptRuns; do printf '%s ' "$here/../../android/src/main/java/com/margelo/nitro/app/liveinterpreter/core/$name.kt"; done) \
  "$here/FloorVoiceCheck.kt" "$here/RunDecisionCheck.kt" 2>&1 | grep -v '^warning' || true
"$java" -cp "$out:$stdlib" FloorVoiceCheckKt
"$java" -cp "$out:$stdlib" RunDecisionCheckKt "$here/../fixtures/run-decisions.jsonl"
"$java" -cp "$cp" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -cp "$stdlib" -d "$out" \
  $(for name in VoiceGuard FloorTracker LineForm ScriptRuns ScriptFamily RepeatFilter LanguageFamily; do printf '%s ' "$here/../../android/src/main/java/com/margelo/nitro/app/liveinterpreter/core/$name.kt"; done) \
  "$here/stubs/LiveProtocolStub.kt" "$here/VoiceGuardCheck.kt" 2>&1 | grep -v '^warning' || true
"$java" -cp "$out:$stdlib" VoiceGuardCheckKt
"$java" -cp "$cp" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -cp "$stdlib" -d "$out" \
  $(for name in UtteranceTracker Utterance SpokenLanguage LanguageFamily ScriptRuns TranscriptCleaner TranscriptUpdate TimingRecord; do printf '%s ' "$here/../../android/src/main/java/com/margelo/nitro/app/liveinterpreter/core/$name.kt"; done) \
  "$here/TrackerLateCheck.kt" 2>&1 | grep -v '^warning' || true
"$java" -cp "$out:$stdlib" TrackerLateCheckKt "$here/../fixtures/conversations.tsv"
"$java" -cp "$cp" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -cp "$stdlib" -d "$out" \
  $(for name in TalkOver CaptureGate EchoText WavCodec AudioLevel; do printf '%s ' "$here/../../android/src/main/java/com/margelo/nitro/app/liveinterpreter/core/$name.kt"; done) \
  "$here/stubs/LiveProtocolRatesStub.kt" "$here/TalkOverCheck.kt" 2>&1 | grep -v '^warning' || true
"$java" -cp "$out:$stdlib" TalkOverCheckKt "$root/tools/live-probe/clips"
