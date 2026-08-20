import type { BeckonedConfig } from "./config.js";

const DEFAULT_SERVER = "https://ntfy.sh";

// HTTP header values must be byte-range ASCII (fetch/undici throws
// otherwise — confirmed live with an em dash in a title). A project's
// folder name is caller-controlled and could be anything, so encode rather
// than trust it: RFC 2047 "encoded word" form, which ntfy (like email
// headers) decodes back to the original text for display.
function isAscii(s: string): boolean {
  return /^[\x00-\x7F]*$/.test(s);
}
function headerSafe(s: string): string {
  return isAscii(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`;
}

/**
 * Pushes a mobile notification via ntfy (https://ntfy.sh, or a self-hosted
 * server via config.ntfyServer). No-ops if no topic is configured — mobile
 * push is opt-in. Fire-and-forget: a failed push should never take the
 * daemon down or block the local macOS notification.
 */
export function pushToNtfy(title: string, message: string, config: BeckonedConfig): void {
  if (!config.ntfyTopic) return;
  const server = (config.ntfyServer ?? DEFAULT_SERVER).replace(/\/+$/, "");
  const url = `${server}/${config.ntfyTopic}`;
  fetch(url, {
    method: "POST",
    headers: { Title: headerSafe(title), Priority: "high" },
    body: message,
  }).catch((err) => {
    console.error("[beckoned] ntfy push failed:", err instanceof Error ? err.message : String(err));
  });
}
