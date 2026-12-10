import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `npm run dev` proxies /api to `netlify dev` (port 8888) so the functions keep working locally.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://localhost:8888" } },
  build: { outDir: "dist" },
});
