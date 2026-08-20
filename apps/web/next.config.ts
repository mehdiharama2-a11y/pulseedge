import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  poweredByHeader: false,
  transpilePackages: ["@pulseedge/shared"],
  // Next 16 defaults to the CLI checker; the compiler API is more reliable in
  // this npm-workspaces layout while `npm run typecheck` remains the CI gate.
  experimental: {
    useTypeScriptCli: false,
  },
};

export default nextConfig;
