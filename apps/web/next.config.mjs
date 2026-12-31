import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** @type {import("next").NextConfig} */
const nextConfig = {
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../../"),
  outputFileTracingExcludes: {
    "*": [
      "**/apps/desktop/release/**",
      "**/.turbo/**",
      "**/test-deploy/**",
    ],
  },
  transpilePackages: [
    "@workspace/ui",
    "@workspace/canvas",
    "@workspace/types",
    "@wterm/dom",
    "@wterm/react",
  ],
  crossOrigin: "use-credentials",
  experimental: {
    mcpServer: true,
    optimizePackageImports: [
      "lucide-react",
      "@hugeicons/core-free-icons",
      "@hugeicons/react",
      "@xyflow/react",
      "date-fns",
    ],
  },
};

export default nextConfig;
