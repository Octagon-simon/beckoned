#!/usr/bin/env node
import { ensureNtfyTopic } from "../src/config.js";

// Prints the ntfy topic, generating one on first run. Used by install.sh;
// also handy to re-run standalone to recall the topic later.
console.log(ensureNtfyTopic());
