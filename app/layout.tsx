import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import Providers from './providers'

import 'react-image-crop/dist/ReactCrop.css'

const inter = Inter({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Image-Video Tools',
  description: 'Design and manage Images and Videos',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className={inter.className}>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}