import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { BECKONED_DIR } from "./paths.js";

const CONFIG_PATH = join(BECKONED_DIR, "config.json");

export interface BeckonedConfig {
  /** ntfy.sh topic to push mobile notifications to. Unset = mobile push disabled. */
  ntfyTopic?: string;
  /** Defaults to the public instance. Point at a self-hosted server for full privacy. */
  ntfyServer?: string;
}

export function readConfig(): BeckonedConfig {
  if (!existsSync(CONFIG_PATH)) return {};
  try {
    return JSON.parse(readFileSync(CONFIG_PATH, "utf8")) as BeckonedConfig;
  } catch {
    return {};
  }
}

function writeConfig(config: BeckonedConfig): void {
  mkdirSync(BECKONED_DIR, { recursive: true });
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + "\n");
}

/**
 * Ensures a topic exists, generating one on first run. The public ntfy.sh
 * instance has no auth beyond the topic name itself being hard to guess, so
 * this is random, not a friendly slug — anyone who learns it can read (and
 * spam) your notifications.
 */
export function ensureNtfyTopic(): string {
  const config = readConfig();
  if (config.ntfyTopic) return config.ntfyTopic;
  const topic = `beckoned-${randomBytes(8).toString("hex")}`;
  writeConfig({ ...config, ntfyTopic: topic });
  return topic;
}
