import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    host: "0.0.0.0",
    port: 43127,
    strictPort: true,
    // Local dev: run `XAI_API_KEY=... npm run api` and set VITE_PARSER_API_URL=/api/parse-raffle in .env.local.
    proxy: { "/api": "http://127.0.0.1:8787" },
  },
})
