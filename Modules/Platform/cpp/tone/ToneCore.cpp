// Tone practice analysis. See include/ToneCore.h for the interface and docs/platform.md,
// "Tone practice", for the method and its limits.
//
// 1. Pitch: YIN's cumulative mean normalised difference per 10 ms frame (de Cheveigné & Kawahara
//    2002), every dip turned into a pitch candidate with the probability pYIN gives it under a Beta
//    prior over YIN thresholds (Mauch & Dixon 2014), then a Viterbi path through the candidates and
//    an unvoiced state. Octave slips that survive are folded back towards the attempt's median.
// 2. Syllables: speech is found from the level and voicing; the expected number of syllables is
//    forced onto it by dynamic programming that prefers boundaries at level dips, unvoiced
//    consonants and pitch breaks, with a duration prior (neutral tones are short).
// 3. Tones: each syllable's voiced pitch, in semitones against the speaker's own centre and range,
//    is fitted against templates of the four tones (shape with a free scale, plus height), giving a
//    probability per tone. The verdict leans towards the learner: a syllable is wrong only when
//    another tone is clearly more likely and the evidence is good; weak evidence is "unclear".

#include "include/ToneCore.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <limits>
#include <vector>

namespace {

constexpr int kRate = TT_SAMPLE_RATE;
constexpr int kHop = TT_HOP_SAMPLES;
constexpr int kWindow = 480;                 // YIN integration window, 30 ms
constexpr float kMinHz = 60.0f;
constexpr float kMaxHz = 500.0f;
constexpr int kTauMin = static_cast<int>(kRate / kMaxHz); // 32
constexpr int kTauMax = static_cast<int>(kRate / kMinHz) + 1; // 267
constexpr int kFrameSpan = kWindow + kTauMax + 2;
constexpr int kMaxCandidates = 5;
constexpr int kTemplatePoints = 10;
constexpr float kFrameMs = 1000.0f * kHop / kRate;

struct Candidate {
  float hz;
  float prob;
};

struct Frame {
  float db = -120.0f;
  float bestDip = 1.0f; // lowest normalised difference: 0 = perfectly periodic
  float voicedProb = 0.0f;
  int count = 0;
  Candidate candidates[kMaxCandidates];
};

struct Biquad {
  float b0, b1, b2, a1, a2;
  float z1 = 0, z2 = 0;
  float run(float x) {
    float y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    return y;
  }
};

Biquad lowPass(float cutoff) {
  const float w = 2.0f * static_cast<float>(M_PI) * cutoff / kRate;
  const float alpha = std::sin(w) / (2.0f * 0.7071f);
  const float cosw = std::cos(w);
  const float a0 = 1.0f + alpha;
  Biquad q{};
  q.b0 = (1.0f - cosw) / 2.0f / a0;
  q.b1 = (1.0f - cosw) / a0;
  q.b2 = q.b0;
  q.a1 = -2.0f * cosw / a0;
  q.a2 = (1.0f - alpha) / a0;
  return q;
}

/// Cumulative probability that a YIN threshold drawn from Beta(2, 6) is at or below x, tabulated at
/// 0.01. pYIN uses priors with means 0.1–0.2; speech whose pitch moves fast inside the window (a
/// falling fourth tone) and synthetic or breathy voices leave dips of 0.3–0.5, so the prior here is
/// wider (mean 0.25). It only ranks a frame's dips; voicing is judged separately.
struct ThresholdPrior {
  float cdf[101];
  ThresholdPrior() {
    const double a = 2.0, b = 6.0;
    double pdf[100], sum = 0;
    for (int i = 0; i < 100; i++) {
      const double x = (i + 0.5) / 100.0;
      pdf[i] = std::pow(x, a - 1) * std::pow(1 - x, b - 1);
      sum += pdf[i];
    }
    cdf[0] = 0;
    double acc = 0;
    for (int i = 0; i < 100; i++) {
      acc += pdf[i] / sum;
      cdf[i + 1] = static_cast<float>(acc);
    }
  }
  float at(float x) const {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const float p = x * 100.0f;
    const int i = static_cast<int>(p);
    return cdf[i] + (cdf[i + 1] - cdf[i]) * (p - i);
  }
};

const ThresholdPrior &prior() {
  static const ThresholdPrior instance;
  return instance;
}

float semitones(float hz) { return 12.0f * std::log2(hz / 100.0f); }

float clampf(float x, float lo, float hi) { return std::min(hi, std::max(lo, x)); }

float percentile(std::vector<float> values, float q) {
  if (values.empty()) return 0;
  std::sort(values.begin(), values.end());
  const float pos = q * (values.size() - 1);
  const size_t i = static_cast<size_t>(pos);
  if (i + 1 >= values.size()) return values.back();
  return values[i] + (values[i + 1] - values[i]) * (pos - i);
}

} // namespace

struct TTTracker {
  std::vector<float> pitchSignal; // low-passed, for YIN
  std::vector<float> levelSignal; // DC removed, for level
  std::vector<Frame> frames;
  Biquad lp1 = lowPass(1000.0f);
  Biquad lp2 = lowPass(1000.0f);
  float dcIn = 0, dcOut = 0;
  float diff[kTauMax + 2];
  float cmnd[kTauMax + 2];

  void reset() {
    pitchSignal.clear();
    levelSignal.clear();
    frames.clear();
    lp1 = lowPass(1000.0f);
    lp2 = lowPass(1000.0f);
    dcIn = dcOut = 0;
  }

  void push(const float *samples, int count) {
    for (int i = 0; i < count; i++) {
      const float x = samples[i];
      const float hp = x - dcIn + 0.995f * dcOut; // DC blocker
      dcIn = x;
      dcOut = hp;
      levelSignal.push_back(hp);
      pitchSignal.push_back(lp2.run(lp1.run(hp)));
    }
    while (static_cast<int>(frames.size()) * kHop + kFrameSpan <= static_cast<int>(pitchSignal.size())) {
      frames.push_back(analyseFrame(static_cast<int>(frames.size()) * kHop));
    }
  }

  Frame analyseFrame(int start) {
    Frame f;
    // Level over 25 ms at the frame's centre.
    const int centre = start + kFrameSpan / 2;
    double energy = 0;
    for (int i = centre - 200; i < centre + 200; i++) energy += levelSignal[i] * levelSignal[i];
    f.db = static_cast<float>(10.0 * std::log10(energy / 400.0 + 1e-12));
    if (f.db < -70.0f) return f;

    const float *x = pitchSignal.data() + start;
    diff[0] = 0;
    for (int tau = 1; tau <= kTauMax; tau++) {
      float sum = 0;
      for (int j = 0; j < kWindow; j++) {
        const float d = x[j] - x[j + tau];
        sum += d * d;
      }
      diff[tau] = sum;
    }
    cmnd[0] = 1;
    float running = 0;
    for (int tau = 1; tau <= kTauMax; tau++) {
      running += diff[tau];
      cmnd[tau] = running > 0 ? diff[tau] * tau / running : 1.0f;
    }

    // Every dip is a candidate. A threshold picks the first dip below it, so a dip's probability is
    // the prior mass of thresholds between its own value and the lowest value of any earlier dip.
    const ThresholdPrior &p = prior();
    float earlierMin = 1.0f;
    Candidate found[32];
    int n = 0;
    for (int tau = kTauMin; tau < kTauMax && n < 32; tau++) {
      if (!(cmnd[tau] < cmnd[tau - 1] && cmnd[tau] <= cmnd[tau + 1])) continue;
      const float a = cmnd[tau - 1], b = cmnd[tau], c = cmnd[tau + 1];
      const float denom = a - 2 * b + c;
      const float shift = std::fabs(denom) > 1e-9f ? clampf(0.5f * (a - c) / denom, -0.5f, 0.5f) : 0.0f;
      const float value = b - 0.25f * (a - c) * shift;
      f.bestDip = std::min(f.bestDip, value);
      if (value < earlierMin) {
        const float prob = p.at(earlierMin) - p.at(value);
        if (prob > 1e-4f) found[n++] = {static_cast<float>(kRate) / (tau + shift), prob};
        earlierMin = value;
      }
    }
    std::sort(found, found + n, [](const Candidate &l, const Candidate &r) { return l.prob > r.prob; });
    f.count = std::min(n, kMaxCandidates);
    float mass = 0;
    for (int i = 0; i < f.count; i++) mass += found[i].prob;
    // Voicing from how periodic the best dip is; the candidates share it by their prior mass.
    f.voicedProb = f.count > 0 ? 1.0f / (1.0f + std::exp((f.bestDip - 0.55f) / 0.08f)) : 0.0f;
    for (int i = 0; i < f.count; i++) {
      f.candidates[i] = found[i];
      f.candidates[i].prob = f.voicedProb * found[i].prob / mass;
    }
    return f;
  }
};

namespace {

/// Everything the syllable split and the classifier need, derived from the frames.
struct Track {
  int frames = 0;
  std::vector<float> hz;      // Viterbi path, 0 = unvoiced
  std::vector<float> st;      // cleaned semitones (re 100 Hz), NaN = unvoiced
  std::vector<float> level;   // smoothed dB
  std::vector<float> voicedProb;
  std::vector<char> speech;
  float floorDb = -90, peakDb = -90, speechDb = -60;
  int spanStart = 0, spanEnd = 0; // speech span, end exclusive
  bool heard = false;
  std::vector<int> peaks;     // syllable-like level peaks inside speech
};

bool voiced(const Track &t, int i) { return !std::isnan(t.st[i]); }

/// Viterbi through each frame's candidates and an unvoiced state.
std::vector<float> viterbi(const std::vector<Frame> &frames) {
  const int n = static_cast<int>(frames.size());
  std::vector<float> path(n, 0.0f);
  if (n == 0) return path;
  constexpr int S = kMaxCandidates + 1;
  constexpr float kSigma = 1.2f;   // semitones per 10 ms
  constexpr float kSwitch = -4.6f; // log 0.01: voiced <-> unvoiced
  constexpr float kStay = -0.01f;
  std::vector<float> score(static_cast<size_t>(n) * S, -1e30f);
  std::vector<int> back(static_cast<size_t>(n) * S, -1);
  auto emit = [](const Frame &f, int s) -> float {
    if (s == f.count) return std::log(std::max(1.0f - f.voicedProb, 1e-3f));
    return std::log(std::max(f.candidates[s].prob, 1e-6f));
  };
  for (int s = 0; s <= frames[0].count; s++) score[s] = emit(frames[0], s);
  for (int t = 1; t < n; t++) {
    const Frame &prev = frames[t - 1], &cur = frames[t];
    for (int s = 0; s <= cur.count; s++) {
      const bool curVoiced = s < cur.count;
      float best = -1e30f;
      int arg = -1;
      for (int r = 0; r <= prev.count; r++) {
        const float base = score[static_cast<size_t>(t - 1) * S + r];
        if (base <= -1e29f) continue;
        const bool prevVoiced = r < prev.count;
        float trans;
        if (curVoiced && prevVoiced) {
          const float d = std::min(std::fabs(semitones(cur.candidates[s].hz) - semitones(prev.candidates[r].hz)), 15.0f);
          trans = kStay - d * d / (2 * kSigma * kSigma);
        } else if (curVoiced != prevVoiced) {
          trans = kSwitch;
        } else {
          trans = kStay;
        }
        if (base + trans > best) {
          best = base + trans;
          arg = r;
        }
      }
      score[static_cast<size_t>(t) * S + s] = best + emit(cur, s);
      back[static_cast<size_t>(t) * S + s] = arg;
    }
  }
  int s = 0;
  float best = -1e30f;
  for (int r = 0; r <= frames[n - 1].count; r++) {
    if (score[static_cast<size_t>(n - 1) * S + r] > best) {
      best = score[static_cast<size_t>(n - 1) * S + r];
      s = r;
    }
  }
  for (int t = n - 1; t >= 0; t--) {
    path[t] = s < frames[t].count ? frames[t].candidates[s].hz : 0.0f;
    if (t > 0) s = back[static_cast<size_t>(t) * S + s];
    if (s < 0) s = frames[t > 0 ? t - 1 : 0].count;
  }
  return path;
}

template <typename F>
void forEachRun(const std::vector<float> &st, F &&visit) {
  const int n = static_cast<int>(st.size());
  int i = 0;
  while (i < n) {
    if (std::isnan(st[i])) {
      i++;
      continue;
    }
    int j = i;
    while (j < n && !std::isnan(st[j])) j++;
    visit(i, j);
    i = j;
  }
}

/// Removes blips, folds octave slips towards the attempt's median and smooths the pitch.
void cleanPitch(Track &t) {
  const float nan = std::numeric_limits<float>::quiet_NaN();
  t.st.assign(t.frames, nan);
  for (int i = 0; i < t.frames; i++) {
    if (t.hz[i] > 0 && t.level[i] > t.speechDb - 12.0f) t.st[i] = semitones(t.hz[i]);
  }
  forEachRun(t.st, [&](int a, int b) {
    if (b - a < 4) for (int i = a; i < b; i++) t.st[i] = nan;
  });
  std::vector<float> all;
  for (float v : t.st) if (!std::isnan(v)) all.push_back(v);
  if (all.empty()) return;
  const float median = percentile(all, 0.5f);
  forEachRun(t.st, [&](int a, int b) {
    std::vector<float> run(t.st.begin() + a, t.st.begin() + b);
    const float m = percentile(run, 0.5f);
    float shift = 0;
    if (m - median > 8.5f && std::fabs(m - 12 - median) < std::fabs(m - median)) shift = -12;
    if (median - m > 8.5f && std::fabs(m + 12 - median) < std::fabs(m - median)) shift = 12;
    for (int i = a; i < b; i++) t.st[i] += shift;
  });
  // Single-frame slips inside a run.
  std::vector<float> fixed = t.st;
  forEachRun(t.st, [&](int a, int b) {
    for (int i = a; i < b; i++) {
      std::vector<float> local;
      for (int k = std::max(a, i - 3); k < std::min(b, i + 4); k++) local.push_back(t.st[k]);
      const float m = percentile(local, 0.5f);
      float v = t.st[i];
      if (std::fabs(v - m) > 8.5f) v += (v > m ? -12.0f : 12.0f);
      fixed[i] = std::fabs(v - m) > 4.0f ? m : v;
    }
  });
  // Median of 5, then mean of 3, inside each run.
  t.st = fixed;
  forEachRun(fixed, [&](int a, int b) {
    for (int i = a; i < b; i++) {
      std::vector<float> local;
      for (int k = std::max(a, i - 2); k < std::min(b, i + 3); k++) local.push_back(fixed[k]);
      t.st[i] = percentile(local, 0.5f);
    }
    std::vector<float> med(t.st.begin() + a, t.st.begin() + b);
    for (int i = a; i < b; i++) {
      float sum = 0;
      int n = 0;
      for (int k = std::max(a, i - 1); k < std::min(b, i + 2); k++) {
        sum += med[k - a];
        n++;
      }
      t.st[i] = sum / n;
    }
  });
}

/// Level-peak syllable nuclei inside speech, by topographic prominence.
std::vector<int> findPeaks(const Track &t) {
  std::vector<int> peaks;
  for (int i = t.spanStart; i < t.spanEnd; i++) {
    if (!t.speech[i] || !voiced(t, i)) continue;
    bool isMax = true;
    for (int k = std::max(t.spanStart, i - 6); k < std::min(t.spanEnd, i + 7) && isMax; k++) {
      if (t.level[k] > t.level[i] || (t.level[k] == t.level[i] && k < i)) isMax = false;
    }
    if (!isMax) continue;
    float leftMin = t.level[i], rightMin = t.level[i];
    for (int k = i - 1; k >= t.spanStart && t.level[k] <= t.level[i]; k--) leftMin = std::min(leftMin, t.level[k]);
    for (int k = i + 1; k < t.spanEnd && t.level[k] <= t.level[i]; k++) rightMin = std::min(rightMin, t.level[k]);
    // A run of unvoiced frames between two voiced stretches separates syllables even without a dip.
    const float prominence = t.level[i] - std::max(leftMin, rightMin);
    if (prominence >= 3.0f || peaks.empty()) {
      if (!peaks.empty() && i - peaks.back() < 10) {
        if (t.level[i] > t.level[peaks.back()]) peaks.back() = i;
        continue;
      }
      peaks.push_back(i);
    }
  }
  return peaks;
}

Track prepare(const TTTracker &tracker) {
  Track t;
  t.frames = static_cast<int>(tracker.frames.size());
  if (t.frames == 0) return t;
  t.hz = viterbi(tracker.frames);
  t.level.resize(t.frames);
  t.voicedProb.resize(t.frames);
  for (int i = 0; i < t.frames; i++) {
    float sum = 0;
    int n = 0;
    for (int k = std::max(0, i - 2); k < std::min(t.frames, i + 3); k++) {
      sum += tracker.frames[k].db;
      n++;
    }
    t.level[i] = sum / n;
    t.voicedProb[i] = tracker.frames[i].voicedProb;
  }
  t.peakDb = *std::max_element(t.level.begin(), t.level.end());
  t.floorDb = std::min(percentile(t.level, 0.1f), t.peakDb - 30.0f);
  t.speechDb = std::max({t.floorDb + 9.0f, t.peakDb - 40.0f, -62.0f});
  cleanPitch(t);
  t.speech.assign(t.frames, 0);
  for (int i = 0; i < t.frames; i++) {
    t.speech[i] = t.level[i] > t.speechDb || (voiced(t, i) && t.level[i] > t.speechDb - 6.0f);
  }
  // Speech regions with real voicing; the span runs from the first to the last.
  int first = -1, last = -1;
  int i = 0;
  while (i < t.frames) {
    if (!t.speech[i]) {
      i++;
      continue;
    }
    int j = i, voicedCount = 0;
    while (j < t.frames && t.speech[j]) voicedCount += voiced(t, j++) ? 1 : 0;
    if (voicedCount >= 4) {
      if (first < 0) first = i;
      last = j;
    }
    i = j;
  }
  if (first < 0) return t;
  t.heard = true;
  t.spanStart = first;
  t.spanEnd = last;
  t.peaks = findPeaks(t);
  return t;
}

/// Forces `count` syllables onto the span [start, end) by dynamic programming. Returns count + 1
/// boundaries.
std::vector<int> split(const Track &t, int start, int end, const int *tones, int count) {
  std::vector<int> bounds{start};
  if (count <= 1 || end - start < count) {
    for (int k = 1; k < count; k++) bounds.push_back(start + (end - start) * k / count);
    bounds.push_back(end);
    return bounds;
  }
  const int n = end - start;
  // Effective length: silence inside the span counts a little, so a hesitation does not stretch a syllable.
  std::vector<float> eff(n + 1, 0), voice(n + 1, 0);
  for (int i = 0; i < n; i++) {
    eff[i + 1] = eff[i] + (t.speech[start + i] ? 1.0f : 0.2f);
    voice[i + 1] = voice[i] + (voiced(t, start + i) ? 1.0f : 0.0f);
  }
  // How good a boundary is just before frame i (lower is better).
  std::vector<float> cost(n + 1, 0);
  for (int i = 1; i < n; i++) {
    const int f = start + i;
    float leftMax = -200, rightMax = -200;
    for (int k = std::max(start, f - 15); k <= f; k++) leftMax = std::max(leftMax, t.level[k]);
    for (int k = f; k < std::min(end, f + 16); k++) rightMax = std::max(rightMax, t.level[k]);
    const float depth = std::min(leftMax, rightMax) - t.level[f];
    float c = -std::min(depth, 24.0f) / 6.0f;
    if (!voiced(t, f)) c -= 1.0f;
    if (!t.speech[f]) c -= 0.5f;
    if (voiced(t, f) && voiced(t, f - 1) && std::fabs(t.st[f] - t.st[f - 1]) > 2.0f) c -= 0.7f;
    cost[i] = c;
  }
  std::vector<float> weight(count);
  float total = 0;
  for (int k = 0; k < count; k++) {
    weight[k] = (tones[k] == 5 ? 0.55f : 1.0f) * (k == count - 1 ? 1.2f : 1.0f);
    total += weight[k];
  }
  const float inf = std::numeric_limits<float>::infinity();
  std::vector<float> best(static_cast<size_t>(count + 1) * (n + 1), inf);
  std::vector<int> from(static_cast<size_t>(count + 1) * (n + 1), -1);
  best[0] = 0;
  for (int k = 1; k <= count; k++) {
    const float expected = std::max(eff[n] * weight[k - 1] / total, 3.0f);
    const int lo = k, hi = n - (count - k);
    for (int e = lo; e <= hi; e++) {
      if (k == count && e != n) continue;
      for (int s = k - 1; s < e; s++) {
        const float prev = best[static_cast<size_t>(k - 1) * (n + 1) + s];
        if (prev == inf) continue;
        const float len = std::max(eff[e] - eff[s], 1.0f);
        const float r = std::log(len / expected);
        float c = prev + 2.0f * r * r + (voice[e] - voice[s] < 4 ? 8.0f : 0.0f);
        if (e < n) c += cost[e];
        const size_t at = static_cast<size_t>(k) * (n + 1) + e;
        if (c < best[at]) {
          best[at] = c;
          from[at] = s;
        }
      }
    }
  }
  std::vector<int> rev{n};
  int e = n;
  for (int k = count; k > 0; k--) {
    e = from[static_cast<size_t>(k) * (n + 1) + e];
    rev.push_back(std::max(e, 0));
  }
  bounds.clear();
  for (auto it = rev.rbegin(); it != rev.rend(); ++it) bounds.push_back(start + *it);
  return bounds;
}

/// Tone templates over a syllable's voiced part, in units of half the speaker's range around their
/// centre (+1 top, -1 bottom). Several shapes per tone cover citation and connected speech.
struct Template {
  int tone;
  float y[kTemplatePoints];
  bool connectedOnly = false; // a reduced shape that only occurs before another syllable
};

const Template kTemplates[] = {
    {1, {0.70f, 0.70f, 0.70f, 0.70f, 0.70f, 0.70f, 0.70f, 0.70f, 0.70f, 0.70f}},
    {2, {0.00f, -0.10f, -0.18f, -0.20f, -0.15f, -0.02f, 0.15f, 0.35f, 0.55f, 0.70f}}, // dip, then a long rise
    {2, {-0.30f, -0.30f, -0.30f, -0.28f, -0.22f, -0.10f, 0.05f, 0.20f, 0.35f, 0.50f}}, // level, then rise
    {2, {-0.25f, -0.22f, -0.15f, -0.07f, 0.02f, 0.10f, 0.18f, 0.26f, 0.33f, 0.40f}, true}, // mid rise (connected)
    {2, {0.00f, 0.00f, 0.01f, 0.02f, 0.04f, 0.06f, 0.09f, 0.12f, 0.16f, 0.20f}, true},     // mid, rising late: the rise runs into the next syllable
    {3, {-0.35f, -0.55f, -0.72f, -0.85f, -0.92f, -0.95f, -0.90f, -0.75f, -0.50f, -0.25f}}, // full dip, turning late
    {3, {-0.35f, -0.50f, -0.62f, -0.72f, -0.80f, -0.85f, -0.88f, -0.90f, -0.90f, -0.90f}}, // half third: low fall
    {3, {-0.70f, -0.72f, -0.74f, -0.76f, -0.78f, -0.80f, -0.80f, -0.80f, -0.80f, -0.80f}}, // low level
    {4, {0.85f, 0.85f, 0.75f, 0.55f, 0.30f, 0.05f, -0.20f, -0.45f, -0.65f, -0.80f}}, // full fall
    {4, {0.70f, 0.68f, 0.60f, 0.48f, 0.35f, 0.22f, 0.10f, 0.00f, -0.08f, -0.15f}, true}, // partial fall (connected)
};

constexpr float kPointWeight[kTemplatePoints] = {0.4f, 0.7f, 1, 1, 1, 1, 1, 1, 0.9f, 0.7f};
constexpr float kShapeSigma = 0.16f;
constexpr float kHeightSigma = 0.45f;
constexpr float kAccept = 0.10f;  // the expected tone is plausible: never mark it wrong
constexpr float kReject = 0.65f;  // another tone must be this likely to call the syllable wrong
constexpr float kMinReliability = 0.70f; // thresholds chosen with tools/tone-probe/sweep.ts: false alarms first
constexpr float kTemperature = 1.5f; // widens the posteriors: template costs are not calibrated likelihoods
constexpr float kFullVoicedMs = 200.0f; // voiced length that counts as full evidence

/// Point weights for a syllable: after another syllable the start of the pitch is still the previous
/// tone's ending (carryover), so it counts for less.
void pointWeights(bool afterSyllable, float *w) {
  for (int k = 0; k < kTemplatePoints; k++) w[k] = kPointWeight[k];
  if (afterSyllable) {
    w[0] *= 0.25f;
    w[1] *= 0.35f;
    w[2] *= 0.6f;
  }
}

float templateCost(const float *y, const Template &tp, float heightWeight, const float *weight) {
  float wsum = 0, my = 0, mt = 0;
  for (int k = 0; k < kTemplatePoints; k++) {
    wsum += weight[k];
    my += weight[k] * y[k];
    mt += weight[k] * tp.y[k];
  }
  my /= wsum;
  mt /= wsum;
  float cross = 0, power = 0;
  for (int k = 0; k < kTemplatePoints; k++) {
    cross += weight[k] * (y[k] - my) * (tp.y[k] - mt);
    power += weight[k] * (tp.y[k] - mt) * (tp.y[k] - mt);
  }
  const float scale = power > 1e-4f ? clampf(cross / power, 0.35f, 1.8f) : 1.0f;
  float sse = 0;
  for (int k = 0; k < kTemplatePoints; k++) {
    const float d = (y[k] - my) - scale * (tp.y[k] - mt);
    sse += weight[k] * d * d;
  }
  sse /= wsum;
  const float lnScale = std::log(scale);
  // Height counts quadratically near the template and only linearly beyond, so one badly placed
  // voice centre cannot make any tone certain.
  const float h = std::fabs(my - mt) / kHeightSigma;
  const float height = h < 1.5f ? h * h : 3.0f * h - 2.25f;
  return sse / (kShapeSigma * kShapeSigma) + heightWeight * height + 3.0f * lnScale * lnScale;
}

/// Linear interpolation of (x, v) samples (x ascending, 0–1) at `points` even positions.
void resample(const std::vector<float> &x, const std::vector<float> &v, int points, float *out) {
  size_t j = 0;
  for (int k = 0; k < points; k++) {
    const float at = points == 1 ? 0 : static_cast<float>(k) / (points - 1);
    while (j + 1 < x.size() && x[j + 1] < at) j++;
    if (j + 1 >= x.size()) {
      out[k] = v.back();
    } else {
      const float span = x[j + 1] - x[j];
      const float w = span > 0 ? clampf((at - x[j]) / span, 0, 1) : 0;
      out[k] = v[j] + (v[j + 1] - v[j]) * w;
    }
  }
}

struct Context {
  float center;      // semitones re 100 Hz
  float range;       // semitones, bottom to top
  float heightWeight; // how much absolute height can be trusted (0–1)
  float reliability; // attempt-level factor (syllable count agreement)
  float attemptPeakDb;
  float medianVoicedMs;
  int count;
};

struct SyllableFeatures {
  bool heard = false;
  float y[kTemplatePoints];
  float display[TT_CONTOUR_POINTS];
  float voicedMs = 0, peakDb = -120, periodicity = 0;
  bool creak = false;
};

SyllableFeatures features(const Track &t, int start, int end, const Context &ctx) {
  SyllableFeatures out;
  float peak = -200;
  for (int i = start; i < end; i++) peak = std::max(peak, t.level[i]);
  out.peakDb = peak;
  std::vector<int> keep;
  for (int i = start; i < end; i++) {
    if (voiced(t, i) && t.level[i] > peak - 20.0f) keep.push_back(i);
  }
  // Drop the edge frame of each run: onsets and offsets are pulled by the consonants.
  std::vector<int> trimmed;
  for (size_t k = 0; k < keep.size(); k++) {
    const bool runStart = k == 0 || keep[k - 1] != keep[k] - 1;
    const bool runEnd = k + 1 == keep.size() || keep[k + 1] != keep[k] + 1;
    size_t a = k, b = k;
    while (a > 0 && keep[a - 1] == keep[a] - 1) a--;
    while (b + 1 < keep.size() && keep[b + 1] == keep[b] + 1) b++;
    if (b - a + 1 > 6 && (runStart || runEnd)) continue;
    trimmed.push_back(keep[k]);
  }
  out.voicedMs = keep.size() * kFrameMs;
  if (trimmed.size() < 4) return out;
  out.heard = true;
  const int first = trimmed.front(), last = trimmed.back();
  std::vector<float> x, v;
  float periodic = 0;
  for (int i : trimmed) {
    x.push_back(last > first ? static_cast<float>(i - first) / (last - first) : 0.0f);
    v.push_back(clampf((t.st[i] - ctx.center) / (ctx.range / 2), -1.8f, 1.8f));
    periodic += t.voicedProb[i];
  }
  out.periodicity = periodic / trimmed.size();
  // A voicing break low in the voice inside the vowel is typical of a creaky third tone.
  for (size_t k = 1; k < trimmed.size(); k++) {
    if (trimmed[k] - trimmed[k - 1] >= 3 && v[k - 1] < -0.2f) out.creak = true;
  }
  resample(x, v, kTemplatePoints, out.y);
  float display[TT_CONTOUR_POINTS];
  resample(x, v, TT_CONTOUR_POINTS, display);
  for (int k = 0; k < TT_CONTOUR_POINTS; k++) out.display[k] = clampf((display[k] + 1) / 2, 0, 1);
  return out;
}

void classify(const SyllableFeatures &f, int expected, int index, const Context &ctx, TTSyllable &s) {
  s.expected = expected;
  s.voicedMs = f.voicedMs;
  if (!f.heard) {
    s.verdict = TT_VERDICT_SILENT;
    return;
  }
  s.contourCount = TT_CONTOUR_POINTS;
  std::memcpy(s.contour, f.display, sizeof(f.display));
  float cost[6];
  for (int k = 0; k < 6; k++) cost[k] = std::numeric_limits<float>::infinity();
  float weight[kTemplatePoints];
  pointWeights(index > 0, weight);
  const bool final = index == ctx.count - 1;
  for (const Template &tp : kTemplates) {
    if (tp.connectedOnly && final) continue;
    cost[tp.tone] = std::min(cost[tp.tone], templateCost(f.y, tp, ctx.heightWeight, weight));
  }
  if (f.creak) cost[3] -= 1.0f;
  // Neutral: much shorter and weaker than the syllables around it.
  if (ctx.count >= 2 && index > 0 && f.voicedMs < 0.55f * ctx.medianVoicedMs && f.peakDb < ctx.attemptPeakDb - 5.0f) {
    cost[5] = std::min({cost[1], cost[2], cost[3], cost[4]});
  }
  float lo = std::numeric_limits<float>::infinity();
  for (int k = 1; k <= 5; k++) lo = std::min(lo, cost[k]);
  float sum = 0;
  for (int k = 1; k <= 5; k++) {
    s.posterior[k] = std::isinf(cost[k]) ? 0 : std::exp(-(cost[k] - lo) / (2 * kTemperature));
    sum += s.posterior[k];
  }
  int best = 1;
  for (int k = 1; k <= 5; k++) {
    s.posterior[k] /= sum;
    if (s.posterior[k] > s.posterior[best]) best = k;
  }
  s.best = best;
  const float reliability = s.reliability = clampf(f.voicedMs / kFullVoicedMs, 0, 1) * clampf((f.periodicity - 0.2f) / 0.4f, 0.3f, 1) * ctx.reliability;
  if (expected == 5) {
    s.verdict = TT_VERDICT_MATCH;
    s.detected = 5;
    s.confidence = reliability;
  } else if (s.posterior[expected] >= kAccept) {
    s.verdict = TT_VERDICT_MATCH;
    s.detected = expected;
    s.confidence = reliability * s.posterior[expected];
  } else if (best != 5 && s.posterior[best] >= kReject && reliability >= kMinReliability) {
    s.verdict = TT_VERDICT_MISMATCH;
    s.detected = best;
    s.confidence = reliability * s.posterior[best];
  } else {
    s.verdict = TT_VERDICT_UNCLEAR;
    s.detected = 0;
    s.confidence = reliability * (1 - s.posterior[best]);
  }
}

void voicedStats(const Track &t, int start, int end, std::vector<float> &out) {
  for (int i = start; i < end; i++) if (voiced(t, i)) out.push_back(t.st[i]);
}

int analyseRange(const Track &t, int start, int end, const int *tones, int count, const TTSpeaker *speaker, TTAttempt *out,
                 int heardPeaks) {
  std::vector<float> stValues;
  voicedStats(t, start, end, stValues);
  const float voicedSeconds = stValues.size() * kFrameMs / 1000.0f;
  const float attemptMedian = percentile(stValues, 0.5f);
  out->medianHz = stValues.empty() ? 0 : 100.0f * std::pow(2.0f, attemptMedian / 12.0f);
  const TTSpeaker known = speaker != nullptr ? *speaker : tt_speaker_default();

  Context ctx{};
  ctx.count = count;
  const float priorWeight = std::min(known.voicedSeconds, 20.0f);
  const float attemptWeight = voicedSeconds * (count >= 2 ? 1.0f : 0.3f);
  ctx.center = priorWeight + attemptWeight > 0
                   ? (known.centerSemitones * priorWeight + attemptMedian * attemptWeight) / (priorWeight + attemptWeight)
                   : attemptMedian;
  ctx.range = known.voicedSeconds > 0 ? known.rangeSemitones : 11.0f;
  ctx.heightWeight = std::max(std::min(1.0f, known.voicedSeconds / 3.0f), count >= 2 ? 0.55f : 0.0f);
  // An attempt far from the learned voice (a cold, another person, a pitch-tracking slip) is judged on
  // its own: shape counts, absolute height hardly.
  const bool offProfile = known.voicedSeconds >= 1.0f && std::fabs(attemptMedian - known.centerSemitones) > 6.0f;
  if (offProfile) {
    ctx.center = attemptMedian;
    ctx.heightWeight = count >= 2 ? 0.3f : 0.0f;
  }
  const int diff = heardPeaks - count;
  // When the syllables heard do not match the phrase one for one, which sound belongs to which syllable
  // is a guess: then nothing is called wrong (reliability below kMinReliability), only right or unclear.
  ctx.reliability = diff == 0 ? 1.0f : 0.65f;
  ctx.attemptPeakDb = -200;
  for (int i = start; i < end; i++) ctx.attemptPeakDb = std::max(ctx.attemptPeakDb, t.level[i]);

  const std::vector<int> bounds = split(t, start, end, tones, count);
  std::vector<SyllableFeatures> feats(count);
  std::vector<float> durations;
  for (int k = 0; k < count; k++) {
    feats[k] = features(t, bounds[k], bounds[k + 1], ctx);
    if (feats[k].heard) durations.push_back(feats[k].voicedMs);
  }
  ctx.medianVoicedMs = percentile(durations, 0.5f);
  float score = 0;
  for (int k = 0; k < count; k++) {
    TTSyllable &s = out->syllables[k];
    s = TTSyllable{};
    classify(feats[k], tones[k], k, ctx, s);
    s.startMs = bounds[k] * kFrameMs;
    s.endMs = bounds[k + 1] * kFrameMs;
    if (s.verdict == TT_VERDICT_SILENT) continue;
    score += tones[k] == 5 ? s.confidence : s.posterior[tones[k]] * ctx.reliability;
  }
  out->count = count;
  out->score = count > 0 ? score / count : 0;

  // The speaker estimate after this attempt.
  TTSpeaker next = known;
  if (voicedSeconds >= 0.15f && !offProfile) {
    const float w = std::min(known.voicedSeconds, 20.0f);
    next.centerSemitones = known.voicedSeconds > 0 ? (known.centerSemitones * w + attemptMedian * voicedSeconds) / (w + voicedSeconds)
                                                   : attemptMedian;
    if (count >= 2 && voicedSeconds >= 0.4f) {
      const float spread = clampf((percentile(stValues, 0.9f) - percentile(stValues, 0.1f)) * 1.3f, 7.0f, 16.0f);
      next.rangeSemitones = known.voicedSeconds > 0 ? (known.rangeSemitones * w + spread * voicedSeconds) / (w + voicedSeconds) : spread;
    }
    next.voicedSeconds = std::min(known.voicedSeconds + voicedSeconds, 60.0f);
  }
  out->speakerAfter = next;
  return 0;
}

bool countFarOff(int heard, int expected) {
  const int diff = std::abs(heard - expected);
  if (expected <= 2) return diff >= 2;
  return diff >= (expected + 1) / 2;
}

} // namespace

extern "C" {

TTTracker *tt_tracker_create(void) { return new TTTracker(); }

void tt_tracker_destroy(TTTracker *tracker) { delete tracker; }

void tt_tracker_reset(TTTracker *tracker) { tracker->reset(); }

void tt_tracker_push(TTTracker *tracker, const float *samples, int count) {
  if (samples != nullptr && count > 0) tracker->push(samples, count);
}

int tt_tracker_frame_count(const TTTracker *tracker) { return static_cast<int>(tracker->frames.size()); }

int tt_tracker_frame(const TTTracker *tracker, int index, float *hz, float *db, float *periodicity) {
  if (index < 0 || index >= static_cast<int>(tracker->frames.size())) return -1;
  const Frame &f = tracker->frames[index];
  if (hz != nullptr) *hz = f.count > 0 ? f.candidates[0].hz : 0;
  if (db != nullptr) *db = f.db;
  if (periodicity != nullptr) *periodicity = 1 - f.bestDip;
  return 0;
}

TTSpeaker tt_speaker_default(void) { return TTSpeaker{0, 11, 0}; }

void tt_tracker_activity(TTTracker *tracker, int expectedCount, TTActivity *out) {
  *out = TTActivity{};
  const int n = static_cast<int>(tracker->frames.size());
  out->elapsedMs = n * kFrameMs;
  if (n == 0) return;
  out->levelDb = tracker->frames[n - 1].db;
  std::vector<float> levels(n);
  float peak = -200;
  for (int i = 0; i < n; i++) {
    levels[i] = tracker->frames[i].db;
    peak = std::max(peak, levels[i]);
  }
  const float floorDb = std::min(percentile(levels, 0.1f), peak - 30.0f);
  const float threshold = std::max({floorDb + 10.0f, peak - 35.0f, -62.0f});
  int voicedFrames = 0, lastSpeech = -1;
  for (int i = 0; i < n; i++) {
    const Frame &f = tracker->frames[i];
    if (f.db > threshold) lastSpeech = i;
    if (f.db > threshold && f.voicedProb > 0.5f) voicedFrames++;
  }
  out->voicedMs = voicedFrames * kFrameMs;
  out->speechStarted = voicedFrames >= 12 ? 1 : 0;
  out->trailingSilenceMs = lastSpeech < 0 ? out->elapsedMs : (n - 1 - lastSpeech) * kFrameMs;
  if (out->speechStarted) {
    const Track t = prepare(*tracker);
    int closed = 0;
    for (int p : t.peaks) {
      float after = t.level[p];
      for (int i = p + 1; i < t.frames; i++) after = std::min(after, t.level[i]);
      if (t.frames - p >= 12 && after <= t.level[p] - 6.0f) closed++;
    }
    out->nucleiClosed = std::min(closed, std::max(expectedCount, 0) + 3);
  }
}

float tt_trailing_silence_limit_ms(const TTActivity *activity, int expectedCount) {
  // Mid-phrase a learner may pause to think; once every syllable is out, stop soon.
  return activity->nucleiClosed >= expectedCount ? 650.0f : 1400.0f;
}

int tt_analyze(TTTracker *tracker, const int *tones, int count, const TTSpeaker *speaker, TTAttempt *out) {
  *out = TTAttempt{};
  if (count < 0 || count > TT_MAX_SYLLABLES) return -1;
  const TTSpeaker known = speaker != nullptr ? *speaker : tt_speaker_default();
  out->speakerAfter = known;
  out->count = count;
  for (int k = 0; k < count; k++) out->syllables[k].expected = tones[k];
  const Track t = prepare(*tracker);
  if (!t.heard || count == 0) {
    out->nothingHeard = 1;
    return 0;
  }
  out->speechStartMs = t.spanStart * kFrameMs;
  out->speechEndMs = t.spanEnd * kFrameMs;
  out->nucleiHeard = static_cast<int>(t.peaks.size());
  if (countFarOff(out->nucleiHeard, count)) {
    // Far more or fewer syllables than the phrase has: which sound belongs to which syllable cannot
    // be known, so nothing is judged. The contours still show what was said.
    analyseRange(t, t.spanStart, t.spanEnd, tones, count, &known, out, out->nucleiHeard);
    out->countMismatch = 1;
    out->score = 0;
    for (int k = 0; k < count; k++) {
      TTSyllable &s = out->syllables[k];
      if (s.verdict != TT_VERDICT_SILENT) s.verdict = TT_VERDICT_UNCLEAR;
      s.detected = 0;
      s.confidence = 0;
    }
    return 0;
  }
  return analyseRange(t, t.spanStart, t.spanEnd, tones, count, &known, out, out->nucleiHeard);
}

int tt_partial(TTTracker *tracker, const int *tones, int count, const TTSpeaker *speaker, TTAttempt *out) {
  *out = TTAttempt{};
  if (count <= 0 || count > TT_MAX_SYLLABLES) return -1;
  const Track t = prepare(*tracker);
  if (!t.heard) return 0;
  // Syllables whose level peak is behind a dip of 6 dB and at least 120 ms old are finished.
  int closed = 0, end = t.spanStart;
  for (int p : t.peaks) {
    if (closed >= count) break;
    int dip = -1;
    for (int i = p + 1; i < std::min(t.frames, p + 40); i++) {
      if (t.level[i] <= t.level[p] - 6.0f && (dip < 0 || t.level[i] < t.level[dip])) dip = i;
      if (dip >= 0 && t.level[i] > t.level[dip] + 3.0f) break;
    }
    if (dip < 0 || t.frames - p < 12) break;
    closed++;
    end = dip;
  }
  if (closed == 0) return 0;
  return analyseRange(t, t.spanStart, end, tones, closed, speaker, out, closed);
}

int tt_tracker_pitch(TTTracker *tracker, float *hz, int capacity) {
  const Track t = prepare(*tracker);
  const int n = std::min(capacity, t.frames);
  for (int i = 0; i < n; i++) hz[i] = voiced(t, i) ? 100.0f * std::pow(2.0f, t.st[i] / 12.0f) : 0.0f;
  return t.frames;
}

const TTSyllable *tt_attempt_syllable(const TTAttempt *attempt, int index) {
  if (index < 0 || index >= attempt->count) return nullptr;
  return &attempt->syllables[index];
}

float tt_syllable_contour(const TTSyllable *syllable, int index) {
  if (index < 0 || index >= syllable->contourCount) return 0;
  return syllable->contour[index];
}

float tt_syllable_posterior(const TTSyllable *syllable, int tone) {
  if (tone < 1 || tone > 5) return 0;
  return syllable->posterior[tone];
}

} // extern "C"
