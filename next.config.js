/** @type {import('next').NextConfig} */
// The stick-figure admin preview must render captions in the same typeface as
// the rendered MP4; the font binaries live with the upstream skill (with their
// OFL licenses) and are restored into the public mirror instead of committed
// twice. Runs on every dev-server start and production build, never throws.
try {
  require('./scripts/restore-stick-figure-preview-fonts.js').restoreStickFigurePreviewFonts({ quiet: true })
} catch {}

const withPWA = require('next-pwa')({
  dest: 'public',
  register: true,
  skipWaiting: true,
  disable: process.env.NODE_ENV === 'development',
  runtimeCaching: [],
})
const nextConfig = withPWA({
  async redirects() {
    return [
      {
        source: '/past-question-search',
        destination: '/tools/past-questions',
        permanent: true,
      },
      {
        source: '/favicon.ico',
        destination: '/icon.svg',
        permanent: true,
      },
    ];
  },
  reactStrictMode: true,
  swcMinify: true,
  images: {
    // Images are already hosted on Cloudinary/Supabase. Disable Vercel's
    // Image Optimization to prevent Image Optimization Transformations usage.
    unoptimized: true,
    remotePatterns: [
      { protocol: 'https', hostname: 'res.cloudinary.com' },
      { protocol: 'https', hostname: '*.supabase.co' },
    ],
  },
  experimental: {
    serverComponentsExternalPackages: [
      '@napi-rs/canvas',
      'pdf-parse',
      'pdfjs-dist',
    ],
    outputFileTracingIncludes: {
      '/api/**/*': [
        './public/fonts/**',
        './node_modules/pdfjs-dist/legacy/build/**',
      ],
    },
  },
  webpack: (config, { isServer }) => {
    // Fix for external HTTPS imports (e.g., jszip from CDN)
    if (!isServer) {
      config.plugins.push(
        new (require('webpack').NormalModuleReplacementPlugin)(
          /^https:\/\/cdn\.jsdelivr\.net\/npm\/jszip@3\.10\.1\/+esm$/,
          require.resolve('jszip')
        )
      )
    }
    return config
  },
})
module.exports = nextConfig
