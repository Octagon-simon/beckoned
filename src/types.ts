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
  kind: string;
  receivedAt: number;
  /** Bundle id of the editor/terminal app the session is running in, if found by walking the hook's own process ancestry. Lets a click bring that app forward. */
  appBundleId?: string;
}
