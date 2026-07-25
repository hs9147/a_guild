const apiBaseUrl = process.env.API_BASE_URL ?? "http://127.0.0.1:4000";

/** @type {import("next").NextConfig} */
const nextConfig = {
  experimental: {
    useTypeScriptCli: true,
  },
  poweredByHeader: false,
  transpilePackages: ["@artist-guild/contracts"],
  async rewrites() {
    return [
      {
        source: "/backend/:path*",
        destination: `${apiBaseUrl}/:path*`,
      },
    ];
  },
};

export default nextConfig;
