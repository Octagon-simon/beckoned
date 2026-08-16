#!/usr/bin/env bash
# Builds beckon (Node daemon + native notifier), installs both as launchd
# user agents (start on login, restart if they die), and prints the Claude
# Code hook snippet to add to ~/.claude/settings.json.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_PATH="$(command -v node)"
BECKON_DIR="$HOME/.beckon"
UID_NUM="$(id -u)"

DAEMON_LABEL="ai.beckon.daemon"
DAEMON_PLIST_DEST="$HOME/Library/LaunchAgents/${DAEMON_LABEL}.plist"
DAEMON_LOG="$BECKON_DIR/daemon.log"

AGENT_LABEL="com.beckon.notifier-agent"
AGENT_PLIST_DEST="$HOME/Library/LaunchAgents/${AGENT_LABEL}.plist"
AGENT_LOG="$BECKON_DIR/notifier-agent.log"
NOTIFIER_BIN="$ROOT_DIR/native/Beckon.app/Contents/MacOS/beckon-notifier"

if [ -z "$NODE_PATH" ]; then
  echo "error: node not found on PATH — install Node 20+ first." >&2
  exit 1
fi
if ! command -v swiftc >/dev/null 2>&1; then
  echo "error: swiftc not found — install Xcode Command Line Tools (xcode-select --install)." >&2
  exit 1
fi

echo "Building Node daemon..."
cd "$ROOT_DIR"
npm install --no-fund --no-audit
npm run build

echo "Building native notifier..."
"$ROOT_DIR/scripts/build-notifier.sh"

mkdir -p "$BECKON_DIR" "$HOME/Library/LaunchAgents"

echo "Writing launchd agent → $DAEMON_PLIST_DEST"
sed \
  -e "s#__NODE_PATH__#${NODE_PATH}#g" \
  -e "s#__DIST_DAEMON_PATH__#${ROOT_DIR}/dist/bin/beckon-daemon.js#g" \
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

NTFY_TOPIC="$("$NODE_PATH" "$ROOT_DIR/dist/bin/beckon-config.js")"

echo
echo "beckon installed and running:"
echo "  - Node daemon      (logs: $DAEMON_LOG)"
echo "  - notifier agent   (logs: $AGENT_LOG)"
echo
echo "First run: macOS should prompt 'beckon Would Like to Send You"
echo "Notifications' — Allow it, or notifications will silently not appear."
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
