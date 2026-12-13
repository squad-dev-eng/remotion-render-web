/** @type {import('next').NextConfig} */
const nextConfig = {
  // Docker builds set BUILD_STANDALONE=1 so the image can run server.js.
  // Local builds stay on `next start`.
  output: process.env.BUILD_STANDALONE === '1' ? 'standalone' : undefined,
  experimental: {
    serverComponentsExternalPackages: ['yauzl'],
  },
};

export default nextConfig;
