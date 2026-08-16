/** The subset of a Claude Code `Notification` hook payload beckon cares about. */
export interface HookPayload {
  session_id: string;
  cwd: string;
  hook_event_name: string;
  notification_type: string;
}

/** What the hook script sends the daemon — one line of JSON per event. */
export interface BeckonEvent {
  source: "claude-code";
  sessionId: string;
  /** Basename of cwd — the thing a human actually recognizes at a glance. */
  project: string;
  /** Full cwd — needed (not just the basename) to target the exact window via editorCliPath. */
  cwd: string;
  kind: string;
  receivedAt: number;
  /** Bundle id of the editor/terminal app the session is running in, if found by walking the hook's own process ancestry. Lets a click bring that app forward. */
  appBundleId?: string;
  /** Human-friendly name for the same app (e.g. "Antigravity IDE") — shown in the notification so it reads as identity, not a cryptic id. */
  appName?: string;
  /** Path to that app's bundled CLI, if it's a VS Code fork — lets a click reuse the exact already-open window for this project (`<cli> -r <cwd>`) instead of just bringing the app forward generically. */
  editorCliPath?: string;
}
