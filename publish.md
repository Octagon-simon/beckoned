# Publishing beckoned

Two separate questions hide inside "how do we publish this": how do people
*get* it, and does the platform trust the binary once they have it. This
doc covers both, per platform, plus what changes when Linux/Windows support
gets added.

## macOS (current)

### Do you need an Apple Developer account?

**Not for the current distribution model.** Today's install path is
`npm install -g beckoned` (or `git clone` + `scripts/setup.sh` from source),
both of which compile `Beckoned.app` locally via `scripts/build-notifier.sh`
(run automatically from npm's `postinstall`, or explicitly from
`setup.sh`) and ad-hoc sign it (`codesign --force --deep --sign -`) on the
user's own machine. Gatekeeper's "unidentified developer" block is
triggered by the `com.apple.quarantine` extended attribute, which macOS
only attaches to files that arrived via a browser, Mail, AirDrop, etc. — not
to a binary compiled locally by `swiftc`, nor (in practice) to a file that
arrived via `npm install`'s own HTTP fetch. So ad-hoc signing is sufficient
— no cert, no $99/yr, no notarization — as long as "install" means "compile
it on this machine," which is true for both current install paths.

**You'd need one only if you start shipping a prebuilt binary** — a DMG,
zip, or `.pkg` on a GitHub Release or website that someone downloads and
double-clicks without compiling it themselves. That download *does* carry
the quarantine flag, and an ad-hoc-signed (or unsigned) app with that flag
gets Gatekeeper's "Apple could not verify this app is free of malware"
block. To ship that experience cleanly:

1. Enroll in the [Apple Developer Program](https://developer.apple.com/programs/) — $99/yr.
2. Generate a **Developer ID Application** certificate (Xcode or the
   developer portal), and sign with that identity instead of `-`:
   `codesign --force --deep --sign "Developer ID Application: Your Name (TEAMID)" "$APP_DIR"`.
3. **Notarize**: submit the signed app to Apple via `xcrun notarytool submit`
   (needs an app-specific password or API key), wait for the automated scan,
   then `xcrun stapler staple "$APP_DIR"` so Gatekeeper can verify offline
   without phoning Apple on every launch.
4. Only then does a downloaded `Beckoned.app` open with zero warnings.

Until there's demand for a no-build-required download, skip all of this —
it's real ongoing cost (renewal, a CI secret for the notarization
credential) for a problem the current install path doesn't have.

Note this only applies to the compiled Swift piece
(`native/BeckonedNotifier` → `Beckoned.app`). The Node/TypeScript CLI
(`beckoned-daemon`, `beckoned-hook`, `beckoned-config`) is plain JS run through
`node` — Gatekeeper has no opinion on it, signed or not, whether installed
via `git clone` or `npm install -g`.

### Publishing to npm

Separate from all of the above — an `npm publish` needs only an npm
account + token, no relation to Apple's toolchain. Implemented:

- `package.json`'s `files` field explicitly lists what ships in the
  tarball (`dist`, `native/BeckonedNotifier` source, `native/Resources`,
  `launchd`, the shell scripts) — needed because `dist/` and the compiled
  `Beckoned.app` are gitignored, and npm otherwise falls back to git's
  ignore rules when deciding what to publish. `prepublishOnly` runs the
  TypeScript build so `dist/` is always fresh at publish time; the *native*
  binary is deliberately **not** shipped precompiled — `postinstall`
  compiles it locally on each installer's machine instead (same reasoning
  as above: sidesteps the notarization question entirely, and produces a
  binary matched to the installer's actual CPU architecture).
- `postinstall` (`scripts/postinstall.js`) only builds — it never touches
  launchd or `~/.claude/settings.json`. Those are explicit, user-run via
  `beckoned-setup` (`scripts/setup.sh`), since a package-install hook is the
  wrong place for system-wide side effects (it can run non-interactively,
  under sudo, in CI, etc.).
- `beckoned-setup` copies the built `dist/` + `Beckoned.app` into a fixed
  `~/.beckoned/opt`, and points every launchd plist *and* the hook command
  printed for `~/.claude/settings.json` at that copy — not at wherever npm
  put the package. This matters because a global npm package's directory
  lives under whichever Node version installed it (e.g. under nvm,
  `~/.nvm/versions/node/v20.x/lib/node_modules/beckoned`); switching Node
  versions moves or deletes that directory, which would otherwise silently
  break every already-registered plist and hook. Re-running `beckoned-setup`
  after a Node switch (or a `beckoned` upgrade) refreshes the copy.

## Linux (planned)

No Gatekeeper-equivalent for a CLI tool or a background daemon — an
unsigned binary, script, or `.deb`/`.rpm` just runs. The only place signing
shows up is *if* it's distributed through a package repo (a PPA, a custom
apt repo) that wants GPG-signed packages for repo trust — that signs the
package/repo metadata, not the executable, and is unrelated to Apple/
Microsoft-style code signing.

What actually changes porting there:

- **Notifications**: swap the native Swift agent for `notify-send` (part of
  `libnotify-bin`) or talk to `org.freedesktop.Notifications` over D-Bus
  directly for more control (custom icon, actions, click callback) — the
  spec is the de facto standard across GNOME/KDE/most DEs.
- **Click-to-reuse-window**: the `<cli> -r <cwd>` trick (same VS-Code-fork
  convention `ancestorApp.ts` already detects) is OS-agnostic — that part
  ports as-is. What needs a Linux-specific answer is *generic* click
  handling when there's no CLI to reuse (raising a specific window by
  title): doable on X11 via `wmctrl`/`xdotool`, but **Wayland compositors
  deliberately don't let one app raise another's window** for security —
  there's no universal fix, only compositor-specific workarounds (e.g. XDG
  Activation tokens where supported). Worth flagging as a known limitation
  rather than silently failing.
- **Sender identity**: a `.desktop` file + matching icon gives D-Bus
  notifications a proper name/icon, playing the same role
  `Beckoned.app`'s `Info.plist` does on macOS — no code signing involved.

## Windows (planned)

Windows doesn't hard-block unsigned executables the way Gatekeeper does,
but **SmartScreen** will show a "Windows protected your PC" warning on a
freshly downloaded, unsigned, low-reputation `.exe` — softer than
Gatekeeper (a click-through, not a full block) but still a bad first
impression for a public download. As on macOS, this only matters if
shipping a prebuilt binary; a source/npm install path sidesteps it
entirely.

If it does matter later:

- **Toast notifications**: Windows' native notification system
  (`Windows.UI.Notifications` / Windows App SDK) needs an **AppUserModelID**
  registered — via a Start Menu shortcut carrying that AUMID, or a full
  MSIX package — for a notification to show beckoned's own name/icon instead
  of being attributed to whatever generic host process sent it (the same
  class of "attributed to Script Editor" problem `docs/known-issues/
  notification-sender-identity.md` documents for macOS). A quick
  `BurntToast`-style PowerShell-invoked toast is the fastest thing to
  prototype with, but inherits that generic-sender problem; a small native
  helper (C#/C++, akin to `native/BeckonedNotifier`) is the real fix.
- **Code signing** (only for prebuilt-binary distribution): an OV
  certificate (~$100–400/yr) from a CA (DigiCert, SSL.com, etc.), applied
  via `signtool sign`. Reputation builds up over time with an OV cert
  (warnings fade as more people run it clean); an EV cert costs more but
  gets instant SmartScreen trust. Either requires a hardware token or
  cloud HSM for the private key — can't just be a file checked into CI
  the way notarization credentials can.
- **Click-to-reuse-window**: same `<cli> -r <cwd>` mechanism — VS Code
  forks ship a `.cmd`/`.exe` CLI on Windows too, so `ancestorApp.ts`'s
  detection logic should port with a Windows-shaped bin-dir convention
  swapped in, not a rewrite.

## Recommended order

1. **Stay on source-install for macOS** — it already works, costs nothing,
   and the notarization tax only pays for itself once there's demand for a
   zero-build download.
2. **Linux next** (`notify-send` adapter) — cheapest port, no signing
   question at all, and D-Bus notification actions may end up being a
   *better* click-to-focus story than macOS's CLI-reuse workaround.
3. **Windows after** — the toast/AUMID work and testing surface (no dev
   machine in the loop currently) makes it the most expensive of the three;
   worth doing once Linux has validated the adapter pattern generalizes
   cleanly outside `ancestorApp.ts`'s current macOS-only process-walk.
4. Revisit Apple/Microsoft signing only when someone who isn't comfortable
   running `git clone && ./scripts/setup.sh` actually asks for it.
