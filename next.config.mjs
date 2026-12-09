/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  // Performance: compress responses
  compress: true,
  // Reduce bundle size: remove source maps in production
  productionBrowserSourceMaps: false,
  // Experimental perf: package import optimization
  experimental: {
    optimizePackageImports: ['lucide-react', '@radix-ui/react-tooltip', '@radix-ui/react-dialog', '@radix-ui/react-tabs'],
  },
}

nextConfig.webpack = (config, { isServer }) => {
  if (!isServer) config.output.globalObject = 'self'
  config.watchOptions = {
    ...config.watchOptions,
    ignored: /node_modules|\.next|\.playwright-cli/,
  }
  return config
}
export default nextConfig
