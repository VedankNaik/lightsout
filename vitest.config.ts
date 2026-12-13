import { defineConfig } from "vitest/config";

// These tests run real git and shell commands; on a slow machine the 5s default times out.
export default defineConfig({ test: { testTimeout: 120_000 } });
