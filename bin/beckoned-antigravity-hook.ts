#!/usr/bin/env node
import { runAntigravityHook } from "../src/adapters/antigravity-hook.js";

await runAntigravityHook(process.argv[2]);
