import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const api = `http://127.0.0.1:${process.env.PORT || "3000"}`;

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    proxy: {
      "/auth": api,
      "/admin": api,
      "/me": api,
      "/ops": api,
      "/appeals": api,
      "/lab-drafts": api,
      "/lab-templates": api,
      "/classes": api,
      "/labs": api,
      "/submissions": api,
      "/health": api,
      "/version": api,
    },
  },
  build: {
    outDir: resolve(import.meta.dirname, "../dist/web"),
    emptyOutDir: true,
  },
});
