import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Serve `index.html` for client routes like `/login` in dev. */
function spaFallback(): Plugin {
  return {
    name: "spa-fallback",
    configureServer(server) {
      return () => {
        server.middlewares.use((req, res, next) => {
          const request = req as typeof req & { method?: string; url?: string };
          if (request.method !== "GET" || !request.url) {
            next();
            return;
          }
          const pathname = request.url.split("?")[0];
          if (
            pathname === "/" ||
            pathname.startsWith("/@") ||
            pathname.startsWith("/src") ||
            pathname.startsWith("/node_modules") ||
            pathname.startsWith("/assets") ||
            pathname === "/favicon.ico" ||
            pathname.startsWith("/health") ||
            pathname.startsWith("/v1") ||
            pathname.startsWith("/collab-ws")
          ) {
            next();
            return;
          }
          if (pathname.includes(".") && !pathname.endsWith(".html")) {
            next();
            return;
          }
          request.url = "/index.html";
          next();
        });
      };
    },
  };
}

export default defineConfig({
  plugins: [react(), spaFallback()],
  server: {
    port: 5173,
    proxy: {
      "/health": "http://localhost:8080",
      "/v1": "http://localhost:8080",
      /** Same-origin WS in dev so two machines can use one LAN URL to Vite; upgrades forward to Yjs collab. */
      "/collab-ws": {
        target: "http://127.0.0.1:1234",
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/collab-ws/, "") || "/",
      },
    },
  },
});
