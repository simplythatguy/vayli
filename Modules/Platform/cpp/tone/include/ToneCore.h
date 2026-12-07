// Tone practice analysis: pitch tracking, syllable split and tone classification of one spoken
// attempt. Plain C interface over a C++ implementation, shared by the iOS recorder (Swift), the
// Android build, and the desktop probe (tools/tone-probe), so all three run the same code.
//
// Input is 16 kHz mono float audio. Method and limits: docs/platform.md, "Tone practice".

#ifndef TING_TONE_CORE_H
#define TING_TONE_CORE_H

#ifdef __cplusplus
extern "C" {
#endif

enum {
  TT_SAMPLE_RATE = 16000,
  TT_HOP_SAMPLES = 160, // one analysis frame every 10 ms
  TT_MAX_SYLLABLES = 24,
  TT_CONTOUR_POINTS = 12,
};

/// The speaker's own pitch range, in semitones relative to 100 Hz. Learned across attempts, so a low
/// or a high voice is judged against itself.
typedef struct {
  float centerSemitones; // median voiced pitch
  float rangeSemitones;  // span of the tone space (lowest to highest), 7–16
  float voicedSeconds;   // how much speech the estimate rests on; 0 = nothing known yet
} TTSpeaker;

typedef enum {
  TT_VERDICT_SILENT = 0,   // nothing usable heard for this syllable
  TT_VERDICT_MATCH = 1,    // the pitch shape fits the expected tone
  TT_VERDICT_MISMATCH = 2, // the pitch shape clearly shows another tone
  TT_VERDICT_UNCLEAR = 3,  // heard, but the evidence is too weak to judge
} TTVerdict;

typedef struct {
  int expected;      // 1–4, 5 neutral
  int best;          // the classifier's best tone (1–5), 0 when nothing was heard
  int detected;      // the decision the app shows: expected on a match, best on a mismatch, 0 otherwise
  TTVerdict verdict;
  float confidence;  // 0–1
  float reliability; // 0–1: how good the evidence is (voicing length, periodicity, syllable count)
  float posterior[6]; // index 1–5: probability of each tone
  int contourCount;  // 0 or TT_CONTOUR_POINTS
  float contour[TT_CONTOUR_POINTS]; // pitch height over the syllable, 0 = speaker's lowest, 1 = highest
  float startMs, endMs, voicedMs;
} TTSyllable;

typedef struct {
  int count; // syllables in `syllables`
  TTSyllable syllables[TT_MAX_SYLLABLES];
  float score;          // mean probability of the expected tones, 0–1 (tone shape only)
  int nucleiHeard;      // syllable-like peaks heard
  int countMismatch;    // 1 when far more or fewer syllables were heard than expected
  int nothingHeard;     // 1 when no voiced speech was found
  float speechStartMs, speechEndMs;
  float medianHz;       // median voiced pitch of the attempt
  TTSpeaker speakerAfter; // the speaker estimate updated with this attempt (store it for the next)
} TTAttempt;

typedef struct {
  int speechStarted;       // 1 once at least 120 ms of voiced speech has been heard
  float voicedMs;          // voiced speech so far
  float trailingSilenceMs; // since the last speech frame (0 while speaking)
  float elapsedMs;
  int nucleiClosed;        // syllables heard and finished so far
  float levelDb;           // the latest frame's level, dBFS
} TTActivity;

typedef struct TTTracker TTTracker;

TTTracker *tt_tracker_create(void);
void tt_tracker_destroy(TTTracker *tracker);
void tt_tracker_reset(TTTracker *tracker);
/// Appends audio and analyses every frame that is complete. Cheap enough to call from a capture
/// queue every 10–100 ms (about 1 ms of work per 100 ms of audio).
void tt_tracker_push(TTTracker *tracker, const float *samples, int count);
int tt_tracker_frame_count(const TTTracker *tracker);
/// Frame `index`: pitch in Hz (0 = unvoiced, before smoothing), level in dBFS, periodicity 0–1.
int tt_tracker_frame(const TTTracker *tracker, int index, float *hz, float *db, float *periodicity);

/// Speech activity so far, for stopping on trailing silence.
void tt_tracker_activity(TTTracker *tracker, int expectedCount, TTActivity *out);
/// Seconds of trailing silence after which an attempt should stop on its own.
float tt_trailing_silence_limit_ms(const TTActivity *activity, int expectedCount);

TTSpeaker tt_speaker_default(void);

/// Analyses everything heard against `expectedTones` (spoken tones, after tone changes).
/// `speaker` may be NULL (nothing known). Returns 0 on success.
int tt_analyze(TTTracker *tracker, const int *expectedTones, int count, const TTSpeaker *speaker, TTAttempt *out);
/// The syllables heard and finished so far (out->count of them, in order), for drawing while recording.
int tt_partial(TTTracker *tracker, const int *expectedTones, int count, const TTSpeaker *speaker, TTAttempt *out);

/// The cleaned pitch track (after the Viterbi path, octave folding and smoothing), in Hz per frame,
/// 0 where unvoiced. Writes at most `capacity` frames; returns the frame count. For tools.
int tt_tracker_pitch(TTTracker *tracker, float *hz, int capacity);

/// Accessors for languages that import fixed C arrays awkwardly (Swift).
const TTSyllable *tt_attempt_syllable(const TTAttempt *attempt, int index);
float tt_syllable_contour(const TTSyllable *syllable, int index);
float tt_syllable_posterior(const TTSyllable *syllable, int tone);

#ifdef __cplusplus
}
#endif

#endif
