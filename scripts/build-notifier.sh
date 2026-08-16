#!/usr/bin/env bash
# Compiles native/BeckonNotifier/main.swift into a proper .app bundle
# (native/Beckon.app) with its own bundle identity, and ad-hoc signs it so
# macOS treats it as a real app for TCC/notification purposes — the whole
# point being a stable sender identity ("beckon") instead of whatever
# osascript/terminal-notifier get attributed to. See
# docs/known-issues/notification-sender-identity.md for why.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="$ROOT_DIR/native/Beckon.app"
BUNDLE_ID="com.beckon.notifier"

rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"

echo "Compiling native/BeckonNotifier/main.swift..."
swiftc "$ROOT_DIR/native/BeckonNotifier/main.swift" -o "$APP_DIR/Contents/MacOS/beckon-notifier"

cp "$ROOT_DIR/native/Resources/AppIcon.icns" "$APP_DIR/Contents/Resources/AppIcon.icns"

cat > "$APP_DIR/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleIdentifier</key>
    <string>${BUNDLE_ID}</string>
    <key>CFBundleName</key>
    <string>beckon</string>
    <key>CFBundleDisplayName</key>
    <string>beckon</string>
    <key>CFBundleExecutable</key>
    <string>beckon-notifier</string>
    <key>CFBundleIconFile</key>
    <string>AppIcon</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>0.1.0</string>
    <key>LSUIElement</key>
    <true/>
</dict>
</plist>
EOF

echo "Ad-hoc signing..."
codesign --force --deep --sign - "$APP_DIR"

# `-f` alone left stale Info.plist keys (e.g. a missing CFBundleIconFile
# from an earlier build) in Launch Services' cached record for this bundle
# id — confirmed live. Full unregister-then-register picks up changes
# reliably; `-f` alone did not.
LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Versions/A/Frameworks/LaunchServices.framework/Versions/A/Support/lsregister"
echo "Registering with Launch Services..."
"$LSREGISTER" -u "$APP_DIR" >/dev/null 2>&1 || true
"$LSREGISTER" -f "$APP_DIR"

echo "Built: $APP_DIR"
