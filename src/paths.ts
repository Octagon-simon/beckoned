import { homedir } from "node:os";
import { join } from "node:path";

export const BECKON_DIR = join(homedir(), ".beckon");
export const SOCKET_PATH = join(BECKON_DIR, "beckon.sock");
export const LOG_PATH = join(BECKON_DIR, "daemon.log");
