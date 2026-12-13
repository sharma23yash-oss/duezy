import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import './globals.css'
import { Pwa } from './pwa'

export const metadata: Metadata = {
  title: 'Duezy',
  description: 'Dues made easy',
  appleWebApp: { capable: true, title: 'Duezy' },
}

export const viewport: Viewport = { themeColor: '#0b4a35' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <body>
        <Pwa />
        {children}
      </body>
    </html>
  )
}
