import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@qlear/sdk"],
  reactStrictMode: true,
};

export default config;
