import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'SF CAPITAL FX | Institutional Forex & Gold Signals',
  description:
    'Structured Forex, Gold and Crypto signals delivered from TradingView to Telegram and the web in real time.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-obsidian text-slate-200">{children}</body>
    </html>
  )
}
