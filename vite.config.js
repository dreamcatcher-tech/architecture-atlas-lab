import { defineConfig } from "vite";

export default defineConfig({
  base: "/architecture-atlas-lab/",
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
