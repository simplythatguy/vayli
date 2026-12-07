// Speaker display names. Roommates are "Speaker 1", "Speaker 2"… (the engine's stable ids "S1", "S2") until
// the owner renames them; the names live in settings.

/** The default name of a speaker id: "S2" → "Speaker 2". Other ids show as they are. */
export function defaultSpeakerName(id: string): string {
  const number = /^S(\d+)$/.exec(id)?.[1]
  return number === undefined ? id : `Speaker ${number}`
}

/** The speaker names after a rename: an empty name, or the default name again, removes the custom one. */
export function renamedSpeakers(names: Readonly<Record<string, string>>, id: string, name: string): Record<string, string> {
  const next = { ...names }
  if (name === '' || name === defaultSpeakerName(id)) delete next[id]
  else next[id] = name
  return next
}
