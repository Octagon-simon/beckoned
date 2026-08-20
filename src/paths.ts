import { homedir } from "node:os";
import { join } from "node:path";

export const BECKONED_DIR = join(homedir(), ".beckoned");
export const SOCKET_PATH = join(BECKONED_DIR, "beckoned.sock");
export const LOG_PATH = join(BECKONED_DIR, "daemon.log");
