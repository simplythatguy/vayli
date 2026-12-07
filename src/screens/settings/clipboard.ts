// Reading the clipboard for "Paste key". NitroUI 0.4.0 has no clipboard API (checked nitro-ui-core and
// nitro-ui-renderer), so the platform module registers a reader here once it has one
// (UIPasteboard.general.string on iOS). Until then "Paste key" focuses the field and the owner pastes
// with the system menu; a pasted key is checked as soon as it lands in the field.

export type ClipboardReader = () => Promise<string | null>

let reader: ClipboardReader | null = null

export function setClipboardReader(read: ClipboardReader): void {
  reader = read
}

export function clipboardReader(): ClipboardReader | null {
  return reader
}
