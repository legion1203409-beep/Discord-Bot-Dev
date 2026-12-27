import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

const rawPort = process.env.PORT;

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH;

if (!basePath) {
  throw new Error(
    "BASE_PATH environment variable is required but was not provided.",
  );
}

// Public files keep stable names; change the browser cache key whenever the
// generated artwork changes, rather than leaving a hand-maintained version.
const previewsDirectory = path.resolve(import.meta.dirname, "public/activity-bars");
const previewHash = createHash("sha256");
for (const filename of readdirSync(previewsDirectory).filter((name) => name.endsWith(".gif")).sort()) {
  previewHash.update(filename);
  previewHash.update(readFileSync(path.join(previewsDirectory, filename)));
}

export default defineConfig({
  base: basePath,
  define: {
    "import.meta.env.VITE_ACTIVITY_BAR_PREVIEW_VERSION": JSON.stringify(previewHash.digest("hex")),
  },
  plugins: [
    react(),
    tailwindcss(),
    // Doar la dezvoltare; la Publish scria „Error” degeaba în loguri.
    ...(process.env.NODE_ENV === "production" ? [] : [runtimeErrorOverlay()]),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    port,
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
