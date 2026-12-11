import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // `pg` reaches for Node's own APIs and resolves some of its internals at run
  // time, which the Server Components bundler cannot follow — bundling it leaves
  // the modules that import it with no exports at all. Load it through Node instead.
  serverExternalPackages: ["pg"],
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
