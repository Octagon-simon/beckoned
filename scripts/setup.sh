#!/usr/bin/env bash
# Activates beckoned: builds anything missing, then copies the built runtime
# into a stable location (~/.beckoned/opt) *independent of wherever this
# package happens to live on disk* — every launchd plist and the Claude
# Code hook command in ~/.claude/settings.json point at that copy, never at
# this script's own location.
#
# This matters specifically for `npm install -g beckoned`: a global npm
# package's directory lives under whatever Node version installed it (e.g.
# ~/.nvm/versions/node/v20.x/lib/node_modules/beckoned), and switching Node
# versions via nvm moves — or removes — that directory out from under
# anything that pointed straight at it. Copying into a fixed ~/.beckoned/opt
# means an nvm switch, an npm upgrade, or even deleting the original clone
# doesn't take the running daemon/notifier/hook down with it.
#
# Safe to re-run any time (e.g. after upgrading beckoned) — it fully replaces
# the previous copy and restarts both launchd agents.
set -euo pipefail

# `beckoned-setup` (a global npm install) is a symlink into the versioned
# node_modules tree — `${BASH_SOURCE[0]}` doesn't follow it on its own, so
# resolving ROOT_DIR straight from it lands one directory above the actual
# package (npm's own bin/ dir) instead of inside it. Confirmed live: that
# silently pointed `npm install` at `~/.nvm/versions/node/vX/`, which has no
# package.json, and it failed with an ENOENT that gave no hint why. Resolve
# the symlink first so this works the same whether invoked as the global
# command or directly as `./scripts/setup.sh` from a source checkout.
SOURCE="${BASH_SOURCE[0]}"
if [ -h "$SOURCE" ]; then
  LINK_DIR="$(cd "$(dirname "$SOURCE")" && pwd)"
  TARGET="$(readlink "$SOURCE")"
  case "$TARGET" in
    /*) SOURCE="$TARGET" ;;
    *) SOURCE="$LINK_DIR/$TARGET" ;;
  esac
fi
ROOT_DIR="$(cd "$(dirname "$SOURCE")/.." && pwd)"
NODE_PATH="$(command -v node)"
BECKONED_DIR="$HOME/.beckoned"
OPT_DIR="$BECKONED_DIR/opt"
UID_NUM="$(id -u)"

DAEMON_LABEL="ai.beckoned.daemon"
DAEMON_PLIST_DEST="$HOME/Library/LaunchAgents/${DAEMON_LABEL}.plist"
DAEMON_LOG="$BECKONED_DIR/daemon.log"

AGENT_LABEL="com.beckoned.notifier-agent"
AGENT_PLIST_DEST="$HOME/Library/LaunchAgents/${AGENT_LABEL}.plist"
AGENT_LOG="$BECKONED_DIR/notifier-agent.log"

if [ -z "$NODE_PATH" ]; then
  echo "error: node not found on PATH. Install Node 20+ first." >&2
  exit 1
fi

# The npm package ships dist/ prebuilt; this only fires for a from-source
# (git clone) checkout where it's still gitignored and absent.
if [ ! -d "$ROOT_DIR/dist" ]; then
  if [ ! -d "$ROOT_DIR/node_modules" ]; then
    echo "Installing dependencies..."
    (cd "$ROOT_DIR" && npm install --no-fund --no-audit)
  fi
  echo "Building Node daemon..."
  (cd "$ROOT_DIR" && npm run build)
fi

if [ ! -x "$ROOT_DIR/native/Beckoned.app/Contents/MacOS/beckoned-notifier" ]; then
  if ! command -v swiftc >/dev/null 2>&1; then
    echo "error: swiftc not found. Install Xcode Command Line Tools (xcode-select --install)." >&2
    exit 1
  fi
  echo "Building native notifier..."
  "$ROOT_DIR/scripts/build-notifier.sh"
fi

echo "Installing runtime into $OPT_DIR..."
rm -rf "$OPT_DIR"
mkdir -p "$OPT_DIR/native"
cp -R "$ROOT_DIR/dist" "$OPT_DIR/dist"
cp -R "$ROOT_DIR/native/Beckoned.app" "$OPT_DIR/native/Beckoned.app"

NOTIFIER_BIN="$OPT_DIR/native/Beckoned.app/Contents/MacOS/beckoned-notifier"
DAEMON_JS="$OPT_DIR/dist/bin/beckoned-daemon.js"
HOOK_JS="$OPT_DIR/dist/bin/beckoned-hook.js"
CONFIG_JS="$OPT_DIR/dist/bin/beckoned-config.js"

mkdir -p "$BECKONED_DIR" "$HOME/Library/LaunchAgents"

echo "Writing launchd agent → $DAEMON_PLIST_DEST"
sed \
  -e "s#__NODE_PATH__#${NODE_PATH}#g" \
  -e "s#__DIST_DAEMON_PATH__#${DAEMON_JS}#g" \
  -e "s#__LOG_PATH__#${DAEMON_LOG}#g" \
  "$ROOT_DIR/launchd/${DAEMON_LABEL}.plist" > "$DAEMON_PLIST_DEST"
launchctl bootout "gui/${UID_NUM}" "$DAEMON_PLIST_DEST" >/dev/null 2>&1 || true
launchctl bootstrap "gui/${UID_NUM}" "$DAEMON_PLIST_DEST"
launchctl enable "gui/${UID_NUM}/${DAEMON_LABEL}"

echo "Writing launchd agent → $AGENT_PLIST_DEST"
sed \
  -e "s#__NOTIFIER_BIN__#${NOTIFIER_BIN}#g" \
  -e "s#__LOG_PATH__#${AGENT_LOG}#g" \
  "$ROOT_DIR/launchd/${AGENT_LABEL}.plist" > "$AGENT_PLIST_DEST"
launchctl bootout "gui/${UID_NUM}" "$AGENT_PLIST_DEST" >/dev/null 2>&1 || true
launchctl bootstrap "gui/${UID_NUM}" "$AGENT_PLIST_DEST"
launchctl enable "gui/${UID_NUM}/${AGENT_LABEL}"

NTFY_TOPIC="$("$NODE_PATH" "$CONFIG_JS")"

echo
echo "beckoned installed and running:"
echo "  - Node daemon      (logs: $DAEMON_LOG)"
echo "  - notifier agent   (logs: $AGENT_LOG)"
echo
echo "First run: macOS should prompt 'beckoned Would Like to Send You"
echo "Notifications'. Allow it, or notifications will silently not appear."
echo
echo "Mobile push (optional): install the ntfy app (iOS/Android, ntfy.sh/app),"
echo "subscribe to this topic, and every notification also reaches your phone,"
echo "even if you're not near this machine:"
echo
echo "    ${NTFY_TOPIC}"
echo
echo "This topic is your only 'auth' on the public ntfy.sh server, so treat it"
echo "like a shared secret. It's stored in ~/.beckoned/config.json; re-run"
echo "'beckoned-config' any time to see it again, or run your own ntfy server"
echo "and set ntfyServer in that file."
echo
echo "Now add this to the \"hooks\" object in ~/.claude/settings.json"
echo "(create the file if it doesn't exist) so every Claude Code session"
echo "on this machine reports in:"
echo
cat <<EOF
{
  "hooks": {
    "Notification": [
      {
        "matcher": "permission_prompt|idle_prompt|agent_needs_input|agent_completed",
        "hooks": [
          {
            "type": "command",
            "command": "${NODE_PATH} ${HOOK_JS}"
          }
        ]
      }
    ]
  }
}
EOF
echo
echo "Note: that hook command bakes in today's node path (${NODE_PATH})."
echo "If you switch Node versions later (nvm, etc.), re-run beckoned-setup,"
echo "since launchd resolves its own PATH too narrowly to find a version-managed"
echo "node on its own, so this has to be refreshed by hand, not automatically."
echo
echo "Antigravity's agent panel (optional): this is different from a Claude"
echo "Code session running inside an Antigravity terminal, which already works"
echo "from the setup above. This is for Antigravity's own built-in agent."
echo "It only supports hooks per project, not one setting for the whole"
echo "machine, so run this once inside each project you want covered:"
echo
echo "    beckoned-antigravity-init"
echo
echo "Safe to run again later. It only touches its own entry in that"
echo "project's .agents/hooks.json file, and add .agents/ to that project's"
echo ".gitignore since the file it writes has your machine's paths in it."
echo
echo "Gemini CLI (optional): unlike Antigravity, this only needs to be set up"
echo "once for your whole machine:"
echo
echo "    beckoned-gemini-init"
echo
echo "Gemini CLI still won't run hooks in a project it doesn't trust, though."
echo "If notifications don't show up somewhere, open a session in that"
echo "project and check whether it's been trusted yet."
echo
echo "Eigent (optional): Eigent doesn't have a way to notify an outside"
echo "program on its own, so this only works if you're running a patched"
echo "build of Eigent with beckoned's notify hook added (see EXTENDING.md)."
echo "If you are, set this before starting Eigent's backend:"
echo
echo "    export EIGENT_NOTIFY_COMMAND=\"${NODE_PATH} ${OPT_DIR}/dist/bin/beckoned-eigent-hook.js\""
