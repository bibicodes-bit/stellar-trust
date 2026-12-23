import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwind()],
  build: { chunkSizeWarningLimit: 1500 },
  server: { port: 5173, proxy: { "/api": `http://localhost:${process.env.PORT || 4020}` } },
});
