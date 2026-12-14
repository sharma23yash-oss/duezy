import type { NextConfig } from 'next'

const config: NextConfig = {
  // The home folder is also a git repo, so say where this project starts.
  turbopack: { root: import.meta.dirname },
  poweredByHeader: false,
  headers: async () => [{
    source: '/:path*',
    headers: [
      // No other site may show Duezy in a frame and trick people into clicking.
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      // A demo should not turn up in search results.
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
    ],
  }],
}

export default config
