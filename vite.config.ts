import { defineConfig } from "vite";

// Relative base so the built app works from any static host path (e.g. GitHub Pages).
export default defineConfig({
  base: "./",
  test: { environment: "node" },
} as never);
