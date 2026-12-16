// What the copy calls the device: "iPhone" on iOS, "phone" on Android. installPlatform (src/platform/install.ts)
// sets it once at startup; until then, and in unit tests, it is the iPhone. Read it when the text is built, never
// into a module-level constant, which would be fixed before startup sets it.

let iphone = true

export function setDeviceIsIPhone(value: boolean): void {
  iphone = value
}

export const device = {
  /** After "this": "this iPhone", "this phone". */
  get name(): string {
    return iphone ? 'iPhone' : 'phone'
  },
  /** At the start of a label: "iPhone, taking turns", "Phone, taking turns". */
  get title(): string {
    return iphone ? 'iPhone' : 'Phone'
  },
  /** After "from": "from iPhone", "from the phone". */
  get source(): string {
    return iphone ? 'iPhone' : 'the phone'
  },
}
