import type { NextConfig } from 'next'

const config: NextConfig = {
  // The home folder is also a git repo, so say where this project starts.
  turbopack: { root: import.meta.dirname },
}

export default config
