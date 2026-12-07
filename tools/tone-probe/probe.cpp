// Desktop harness for the tone core (Modules/Platform/cpp/tone): runs the exact code the iOS
// recorder runs on 16 kHz WAV files and prints one JSON line per file.
//
//   tone-probe analyze <file.wav> <tones, e.g. 2,3> [--speaker centre,range,seconds]
//   tone-probe batch <manifest.tsv> [--cold]
//   tone-probe pitch <file.wav>            the cleaned pitch track, one frame per line
//
// A manifest line is `id <TAB> wav <TAB> tones <TAB> speaker key [<TAB> nolearn]`. Within one
// speaker key the speaker estimate carries from line to line, as it does across attempts in the
// app (`nolearn`: use it but leave it unchanged); `--cold` starts every file with nothing known.
// Files are fed in 10 ms pieces, as the microphone delivers them, and the line reports when the
// attempt would have stopped on trailing silence.

#include "ToneCore.h"

#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <map>
#include <sstream>
#include <string>
#include <vector>

namespace {

bool readWav(const std::string &path, std::vector<float> &out, std::string &error) {
  std::ifstream in(path, std::ios::binary);
  if (!in) {
    error = "cannot open";
    return false;
  }
  std::vector<char> bytes((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
  if (bytes.size() < 12 || std::memcmp(bytes.data(), "RIFF", 4) != 0 || std::memcmp(bytes.data() + 8, "WAVE", 4) != 0) {
    error = "not a WAV file";
    return false;
  }
  uint16_t format = 0, channels = 0, bits = 0;
  uint32_t rate = 0;
  size_t pos = 12;
  while (pos + 8 <= bytes.size()) {
    uint32_t size;
    std::memcpy(&size, bytes.data() + pos + 4, 4);
    const char *id = bytes.data() + pos;
    const char *body = bytes.data() + pos + 8;
    if (std::memcmp(id, "fmt ", 4) == 0) {
      std::memcpy(&format, body, 2);
      std::memcpy(&channels, body + 2, 2);
      std::memcpy(&rate, body + 4, 4);
      std::memcpy(&bits, body + 14, 2);
      if (format == 0xFFFE && size >= 26) std::memcpy(&format, body + 24, 2);
    } else if (std::memcmp(id, "data", 4) == 0) {
      if (rate != TT_SAMPLE_RATE) {
        error = "needs 16 kHz (convert with afconvert -f WAVE -d LEI16@16000 -c 1)";
        return false;
      }
      const size_t available = std::min<size_t>(size, bytes.size() - pos - 8);
      const size_t frameBytes = channels * (bits / 8);
      if (frameBytes == 0) break;
      const size_t frames = available / frameBytes;
      out.resize(frames);
      for (size_t i = 0; i < frames; i++) {
        float sum = 0;
        for (int c = 0; c < channels; c++) {
          const char *p = body + i * frameBytes + c * (bits / 8);
          if (format == 1 && bits == 16) {
            int16_t v;
            std::memcpy(&v, p, 2);
            sum += v / 32768.0f;
          } else if (format == 3 && bits == 32) {
            float v;
            std::memcpy(&v, p, 4);
            sum += v;
          } else {
            error = "needs 16-bit PCM or 32-bit float";
            return false;
          }
        }
        out[i] = sum / channels;
      }
      return true;
    }
    pos += 8 + size + (size & 1);
  }
  error = "no audio data";
  return false;
}

std::vector<int> parseTones(const std::string &text) {
  std::vector<int> tones;
  std::stringstream in(text);
  std::string item;
  while (std::getline(in, item, ',')) {
    if (!item.empty()) tones.push_back(std::stoi(item));
  }
  return tones;
}

const char *verdictName(TTVerdict v) {
  switch (v) {
  case TT_VERDICT_MATCH: return "match";
  case TT_VERDICT_MISMATCH: return "mismatch";
  case TT_VERDICT_UNCLEAR: return "unclear";
  default: return "silent";
  }
}

void printAttempt(const std::string &id, const TTAttempt &a, double analyseMs, double autoStopMs, int traces, double audioMs) {
  std::printf("{\"id\":\"%s\",\"audioMs\":%.0f,\"analyseMs\":%.3f,\"autoStopMs\":%.0f,\"traces\":%d,\"score\":%.3f,\"nuclei\":%d,"
              "\"countMismatch\":%d,\"nothingHeard\":%d,\"speechStartMs\":%.0f,\"speechEndMs\":%.0f,\"medianHz\":%.1f,"
              "\"speaker\":[%.2f,%.2f,%.1f],\"syllables\":[",
              id.c_str(), audioMs, analyseMs, autoStopMs, traces, a.score, a.nucleiHeard, a.countMismatch, a.nothingHeard,
              a.speechStartMs, a.speechEndMs, a.medianHz, a.speakerAfter.centerSemitones, a.speakerAfter.rangeSemitones,
              a.speakerAfter.voicedSeconds);
  for (int k = 0; k < a.count; k++) {
    const TTSyllable &s = a.syllables[k];
    std::printf("%s{\"expected\":%d,\"best\":%d,\"detected\":%d,\"verdict\":\"%s\",\"confidence\":%.3f,\"rel\":%.3f,\"p\":[%.3f,%.3f,%.3f,%.3f,%.3f],"
                "\"startMs\":%.0f,\"endMs\":%.0f,\"voicedMs\":%.0f,\"contour\":[",
                k ? "," : "", s.expected, s.best, s.detected, verdictName(s.verdict), s.confidence, s.reliability, s.posterior[1], s.posterior[2],
                s.posterior[3], s.posterior[4], s.posterior[5], s.startMs, s.endMs, s.voicedMs);
    for (int i = 0; i < s.contourCount; i++) std::printf("%s%.2f", i ? "," : "", s.contour[i]);
    std::printf("]}");
  }
  std::printf("]}\n");
}

/// Feeds the file as a microphone would, then analyses: the same calls the iOS recorder makes.
bool run(const std::string &id, const std::string &path, const std::vector<int> &tones, TTSpeaker &speaker, bool learn = true) {
  std::vector<float> audio;
  std::string error;
  if (!readWav(path, audio, error)) {
    std::printf("{\"id\":\"%s\",\"error\":\"%s\"}\n", id.c_str(), error.c_str());
    return false;
  }
  // A real attempt starts with a little room noise before the voice and ends in silence.
  std::vector<float> padded(TT_SAMPLE_RATE / 4, 0.0f);
  padded.insert(padded.end(), audio.begin(), audio.end());
  padded.insert(padded.end(), TT_SAMPLE_RATE * 2, 0.0f);
  uint32_t seed = 12345;
  for (float &v : padded) {
    seed = seed * 1664525u + 1013904223u;
    v += (static_cast<float>(seed >> 8) / 16777216.0f - 0.5f) * 0.0006f; // about -70 dBFS of noise
  }
  TTTracker *tracker = tt_tracker_create();
  double autoStopMs = -1;
  int traces = 0;
  const int chunk = TT_SAMPLE_RATE / 100;
  size_t pushed = 0;
  int sinceCheck = 0;
  while (pushed < padded.size()) {
    const int n = static_cast<int>(std::min<size_t>(chunk, padded.size() - pushed));
    tt_tracker_push(tracker, padded.data() + pushed, n);
    pushed += n;
    if (++sinceCheck >= 10) { // the recorder checks every 100 ms
      sinceCheck = 0;
      TTActivity activity;
      tt_tracker_activity(tracker, static_cast<int>(tones.size()), &activity);
      TTAttempt partial;
      tt_partial(tracker, tones.data(), static_cast<int>(tones.size()), &speaker, &partial);
      traces = std::max(traces, partial.count);
      if (activity.speechStarted && activity.trailingSilenceMs >= tt_trailing_silence_limit_ms(&activity, static_cast<int>(tones.size()))) {
        autoStopMs = activity.elapsedMs;
        break;
      }
    }
  }
  TTAttempt attempt;
  const auto t0 = std::chrono::steady_clock::now();
  tt_analyze(tracker, tones.data(), static_cast<int>(tones.size()), &speaker, &attempt);
  const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
  tt_tracker_destroy(tracker);
  printAttempt(id, attempt, ms, autoStopMs, traces, audio.size() * 1000.0 / TT_SAMPLE_RATE);
  if (learn && !attempt.nothingHeard && !attempt.countMismatch) speaker = attempt.speakerAfter;
  return true;
}

} // namespace

int main(int argc, char **argv) {
  if (argc < 3) {
    std::fprintf(stderr, "usage: tone-probe analyze <wav> <tones> [--speaker c,r,s] | batch <manifest> [--cold]\n");
    return 2;
  }
  const std::string mode = argv[1];
  if (mode == "pitch") { // tone-probe pitch <wav>: frame index and cleaned pitch (Hz, 0 = unvoiced)
    std::vector<float> audio;
    std::string error;
    if (!readWav(argv[2], audio, error)) return 1;
    TTTracker *tracker = tt_tracker_create();
    tt_tracker_push(tracker, audio.data(), static_cast<int>(audio.size()));
    std::vector<float> hz(tt_tracker_frame_count(tracker));
    tt_tracker_pitch(tracker, hz.data(), static_cast<int>(hz.size()));
    for (size_t i = 0; i < hz.size(); i++) std::printf("%zu %.1f\n", i, hz[i]);
    tt_tracker_destroy(tracker);
    return 0;
  }
  if (mode == "analyze") {
    if (argc < 4) return 2;
    TTSpeaker speaker = tt_speaker_default();
    for (int i = 4; i + 1 < argc; i++) {
      if (std::strcmp(argv[i], "--speaker") == 0) std::sscanf(argv[i + 1], "%f,%f,%f", &speaker.centerSemitones, &speaker.rangeSemitones, &speaker.voicedSeconds);
    }
    return run(argv[2], argv[2], parseTones(argv[3]), speaker) ? 0 : 1;
  }
  if (mode == "batch") {
    const bool cold = argc > 3 && std::strcmp(argv[3], "--cold") == 0;
    std::ifstream in(argv[2]);
    std::map<std::string, TTSpeaker> speakers;
    std::string line;
    while (std::getline(in, line)) {
      if (line.empty() || line[0] == '#') continue;
      std::stringstream fields(line);
      std::string id, path, tones, key, flag;
      std::getline(fields, id, '\t');
      std::getline(fields, path, '\t');
      std::getline(fields, tones, '\t');
      std::getline(fields, key, '\t');
      std::getline(fields, flag, '\t');
      TTSpeaker fresh = tt_speaker_default();
      TTSpeaker &speaker = cold ? fresh : (speakers.count(key) ? speakers[key] : (speakers[key] = tt_speaker_default()));
      run(id, path, parseTones(tones), speaker, flag != "nolearn");
      std::fflush(stdout);
    }
    return 0;
  }
  return 2;
}
