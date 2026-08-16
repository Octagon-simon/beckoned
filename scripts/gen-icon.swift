// One-off icon generator: renders a simple bell glyph on a colored rounded
// square at 1024x1024, for scripts/build-notifier.sh to downscale into a
// proper .iconset -> .icns via sips/iconutil. Not shipped — build-time only.
import AppKit

let size: CGFloat = 1024
let image = NSImage(size: NSSize(width: size, height: size))
image.lockFocus()

// Background: rounded square, indigo.
let bgRect = NSRect(x: 0, y: 0, width: size, height: size)
let bgPath = NSBezierPath(roundedRect: bgRect, xRadius: size * 0.22, yRadius: size * 0.22)
NSColor(calibratedRed: 0.29, green: 0.24, blue: 0.65, alpha: 1.0).setFill()
bgPath.fill()

// Glyph: SF Symbol bell.fill, tinted white. Rendered into its own isolated
// (transparent-background) image first, so .sourceAtop only sees the
// glyph's own alpha shape — doing this directly against the purple
// background instead just fills the whole opaque rect white (tried first,
// wrong: the background's own alpha is 1 everywhere too).
if let symbol = NSImage(systemSymbolName: "bell.fill", accessibilityDescription: nil) {
    let config = NSImage.SymbolConfiguration(pointSize: size * 0.5, weight: .medium)
    let glyph = symbol.withSymbolConfiguration(config) ?? symbol
    let glyphSize = glyph.size

    let whiteGlyph = NSImage(size: glyphSize)
    whiteGlyph.lockFocus()
    glyph.draw(at: .zero, from: .zero, operation: .sourceOver, fraction: 1.0)
    NSColor.white.setFill()
    NSRect(origin: .zero, size: glyphSize).fill(using: .sourceAtop)
    whiteGlyph.unlockFocus()

    let origin = NSPoint(x: (size - glyphSize.width) / 2, y: (size - glyphSize.height) / 2)
    whiteGlyph.draw(at: origin, from: .zero, operation: .sourceOver, fraction: 1.0)
}

image.unlockFocus()

guard let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
    let png = rep.representation(using: .png, properties: [:])
else {
    FileHandle.standardError.write("gen-icon: failed to render PNG\n".data(using: .utf8)!)
    exit(1)
}
let outPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon-1024.png"
try! png.write(to: URL(fileURLWithPath: outPath))
