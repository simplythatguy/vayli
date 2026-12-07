// Colour arithmetic on NitroUI packed 0xRRGGBBAA numbers. Pure: no native imports.

/** Source-over composite of `layer` on top of `base`. Both are 0xRRGGBBAA. */
export function composite(base: number, layer: number): number {
  const la = (layer & 0xff) / 255
  const ba = (base & 0xff) / 255
  const outA = la + ba * (1 - la)
  if (outA === 0) return 0
  const channel = (shift: number) => {
    const lc = (layer >>> shift) & 0xff
    const bc = (base >>> shift) & 0xff
    return Math.round((lc * la + bc * ba * (1 - la)) / outA)
  }
  return ((channel(24) << 24) | (channel(16) << 16) | (channel(8) << 8) | Math.round(outA * 255)) >>> 0
}

/** The same colour with its alpha replaced (alpha 0–1). */
export function withAlpha(color: number, alpha: number): number {
  return ((color & 0xffffff00) | Math.round(Math.min(1, Math.max(0, alpha)) * 255)) >>> 0
}

export const transparent = 0x00000000
