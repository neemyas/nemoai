import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // msedge-tts usa WebSocket nativo (ws): fora do bundle do servidor.
  serverExternalPackages: ['msedge-tts'],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
