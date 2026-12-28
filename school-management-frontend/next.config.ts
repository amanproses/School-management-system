import type { NextConfig } from "next";

const api = process.env.API_ORIGIN ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  // Compiles Tailwind. Without this rule the build still succeeds, but with no utility classes.
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },
  // The browser only sees this origin, so auth cookies stay first-party.
  rewrites: () => [{ source: "/api/v1/:path*", destination: `${api}/api/v1/:path*` }],
  headers: () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    },
  ],
};
export default nextConfig;
