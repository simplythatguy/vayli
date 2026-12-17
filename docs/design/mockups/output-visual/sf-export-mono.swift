// Local copy of ../sf-export.swift that asks for the monochrome rendering (the iphone symbol otherwise draws its screen as a second, translucent layer).
// build.mjs scales each by its point size (icon px / 96) and paints it with the ink colour as a CSS mask.
// Run from docs/design/mockups/: swift sf-export.swift <name> ... (macOS only; the earbud PNGs were exported separately, hierarchical).
import AppKit
for name in CommandLine.arguments.dropFirst() {
  guard let base = NSImage(systemSymbolName: name, accessibilityDescription: nil) else { print("missing \(name)"); exit(1) }
  let img = base.withSymbolConfiguration(NSImage.SymbolConfiguration(pointSize: 96, weight: .regular).applying(NSImage.SymbolConfiguration.preferringMonochrome()))!
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(img.size.width), pixelsHigh: Int(img.size.height), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.saveGraphicsState(); NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
  img.draw(in: NSRect(origin: .zero, size: img.size)); NSGraphicsContext.restoreGraphicsState()
  try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "sf/\(name).png"))
}
