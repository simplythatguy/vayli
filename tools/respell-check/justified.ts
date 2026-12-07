/**
 * Respellings whose espeak-ng reading is off but which are kept, each with the
 * reason. check.ts fails on an off syllable that is not covered here, and on a
 * listed syllable that now reads cleanly.
 */
export const EXCEPTIONS: Readonly<Record<string, string>> = {
  zheng:
    'espeak reads "uhng" as "oong"; a person reads "juh" + "ng". The plain choices are worse: "jung" is read "yoong" (Carl Jung), "jeng" gives the wrong vowel.',
  ce: 'espeak applies its "tsunami" rule and reads "tsu-" as "tsoo". "tsuh" is "ts" + the "uh" of every other e syllable (duh, guh, kuh).',
  ci: 'Same "tsunami" rule as ce. The buzzing vowel after c has no English letter; "uh" is the nearest vowel a reader will say.',
  cen: 'Same "tsunami" rule: espeak says "tsoon"; "-un" is the same ending as bun, fun, run, sun.',
  ceng: 'Same "tsunami" rule: espeak says "tsoong"; "-ung" is the same ending as lung, hung, sung.',
  rua: 'espeak weakens the unstressed final "ah" of "roo-wah" to "uh". rua (挼) is the rarest syllable in the table.',
}

/**
 * Onsets espeak cannot pronounce and spells out letter by letter. The part from
 * the w on is read separately and must still be right.
 */
export const CLUSTERS: Readonly<Record<string, string>> = {
  shw: 'English has this onset (schwa, Schwartz, Schwab): one syllable.',
  chw: 'ch + w like the tw of "twin" and the sw of "swim": the affricate flows into w with no vowel between. The w is what tells 春 chūn from 陈 chén.',
  jw: 'j + w, read like "dw" in "dwell". Writing "joo-" instead makes 追 zhuī three letters longer and reads as two beats.',
  hw: 'Older English "wh" is this sound (which = hwich); the h is written so 会 huì is not read as 为 wèi.',
  tsw: 'ts + w, read like "tw" in "twin" with an s. Needed for 错 cuò (不错) and 村 cūn.',
}

/** Why several syllables share one spelling. check.ts fails on a shared spelling with no reason. */
export const SHARED_REASONS: Readonly<Record<string, string>> = {
  oh: '哦 o (said "oh") and 欧 ou are the same sound to an English ear.',
  un: '嗯 n is a hum; "un" is how English writes it, the same as en.',
  ung: '嗯 ng is a hum; "ung" is the same as eng.',
  hung: '哼 hng is a hum; "hung" is the same as heng.',
  zuh: 'The buzzing vowel of zi has no English letter; "uh" is the nearest, the same as ze.',
  tsuh: 'The buzzing vowel of ci has no English letter; "uh" is the nearest, the same as ce.',
  suh: 'The buzzing vowel of si has no English letter; "uh" is the nearest, the same as se.',
}
