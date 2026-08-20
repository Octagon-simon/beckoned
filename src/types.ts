/** The subset of a Claude Code `Notification` hook payload beckoned cares about. */
export interface HookPayload {
  session_id: string;
  cwd: string;
  hook_event_name: string;
  notification_type: string;
}

/** What the hook script sends the daemon — one line of JSON per event. */
export interface BeckonedEvent {
  source: "claude-code" | "antigravity" | "eigent" | "gemini-cli" | "test";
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
  /**
   * Antigravity's PreToolUse fires for every tool call, whether or not it'll
   * actually pause for a human — confirmed live: list_dir resolves in the
   * same second, run_command and ask_question genuinely wait. There's no
   * signal that tells a hook in advance which kind a given call is (Antigravity
   * itself confirmed this when asked), so instead of guessing, a "pending"
   * event is held for `delayMs` before it turns into a real notification; the
   * matching "resolved" event (same correlationKey, sent from PostToolUse)
   * cancels it if the call turned out to resolve on its own.
   */
  phase?: "pending" | "resolved";
  /** Shared between a "pending" event and its "resolved" cancellation — e.g. `${conversationId}:${stepIdx}`. Required when phase is set. */
  correlationKey?: string;
  /** Only meaningful with phase: "pending". How long to hold before actually notifying. Omitted or 0 fires immediately (used for tool calls, like ask_question, that never auto-resolve). */
  delayMs?: number;
}
