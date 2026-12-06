import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";

// Django owns HTML and routing. Vite only produces static JS/CSS and a manifest.
// main: the editor. site: the account, team and project pages. showcase: the log-in graph.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  base: "./",
  build: {
    outDir: "../backend/editor/static/editor/dist",
    emptyOutDir: true,
    manifest: "manifest.json",
    rollupOptions: { input: ["src/main.tsx", "src/site.ts", "src/showcase.tsx"] },
  },
});
