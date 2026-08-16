#!/usr/bin/env bash
# Builds beckon, installs the daemon as a launchd user agent (starts on
# login, restarts if it dies), and prints the Claude Code hook snippet to
# add to ~/.claude/settings.json.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_PATH="$(command -v node)"
LABEL="ai.beckon.daemon"
PLIST_DEST="$HOME/Library/LaunchAgents/${LABEL}.plist"
BECKON_DIR="$HOME/.beckon"
LOG_PATH="$BECKON_DIR/daemon.log"

if [ -z "$NODE_PATH" ]; then
  echo "error: node not found on PATH — install Node 20+ first." >&2
  exit 1
fi

if ! command -v terminal-notifier >/dev/null 2>&1; then
  echo "note: terminal-notifier not found — notifications will fall back to"
  echo "      osascript, which macOS attributes to Script Editor (clicking one"
  echo "      opens a Finder window at this script's folder, not useful)."
  echo "      Recommended: brew install terminal-notifier"
  echo
fi

echo "Building..."
cd "$ROOT_DIR"
npm install --no-fund --no-audit
npm run build

mkdir -p "$BECKON_DIR" "$HOME/Library/LaunchAgents"

echo "Writing launchd agent → $PLIST_DEST"
sed \
  -e "s#__NODE_PATH__#${NODE_PATH}#g" \
  -e "s#__DIST_DAEMON_PATH__#${ROOT_DIR}/dist/bin/beckon-daemon.js#g" \
  -e "s#__LOG_PATH__#${LOG_PATH}#g" \
  "$ROOT_DIR/launchd/${LABEL}.plist" > "$PLIST_DEST"

UID_NUM="$(id -u)"
launchctl bootout "gui/${UID_NUM}" "$PLIST_DEST" >/dev/null 2>&1 || true
launchctl bootstrap "gui/${UID_NUM}" "$PLIST_DEST"
launchctl enable "gui/${UID_NUM}/${LABEL}"

NTFY_TOPIC="$("$NODE_PATH" "$ROOT_DIR/dist/bin/beckon-config.js")"

echo
echo "beckon daemon installed and running (logs: $LOG_PATH)."
echo
echo "Mobile push (optional): install the ntfy app (iOS/Android — ntfy.sh/app),"
echo "subscribe to this topic, and every notification also reaches your phone,"
echo "even if you're not near this machine:"
echo
echo "    ${NTFY_TOPIC}"
echo
echo "This topic is your only 'auth' on the public ntfy.sh server — treat it"
echo "like a shared secret. It's stored in ~/.beckon/config.json; re-run"
echo "'node ${ROOT_DIR}/dist/bin/beckon-config.js' any time to see it again,"
echo "or run your own ntfy server and set ntfyServer in that file."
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
            "command": "${NODE_PATH} ${ROOT_DIR}/dist/bin/beckon-hook.js"
          }
        ]
      }
    ]
  }
}
EOF
