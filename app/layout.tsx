import type React from "react"
import type { Metadata } from "next"
import { Oswald } from "next/font/google"
import { Analytics } from "@vercel/analytics/next"
import "./globals.css"
import { Toaster } from "@/components/ui/sonner"
import { ThemeProvider } from "@/components/theme-provider"

const oswald = Oswald({
  subsets: ["latin"],
  weight: "variable",
  variable: "--font-oswald",
  display: "swap",
})

export const metadata: Metadata = {
  title: "InstaAuto â€” Instagram Automation",
  description: "Auto-reply to comments, DMs, and stories with keyword triggers.",
  icons: {
    icon: [
      {
        url: "/icon-light-32x32.png?v=p8-mono",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/icon-dark-32x32.png?v=p8-mono",
        media: "(prefers-color-scheme: dark)",
      },
      {
        url: "/icon.svg?v=p8-mono",
        type: "image/svg+xml",
      },
    ],
    apple: "/apple-icon.png?v=p8-mono",
  },
}

const themeBootstrap = `
(function() {
  try {
    var stored = window.localStorage.getItem('insta-p8-theme');
    var theme = (stored === 'light' || stored === 'dark' || stored === 'system') ? stored : 'dark';
    var resolved = theme === 'system'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : theme;
    var root = document.documentElement;
    root.classList.toggle('dark', resolved === 'dark');
    root.style.colorScheme = resolved;
    root.dataset.theme = resolved;
  } catch (_) { /* noop */ }
})();
`.trim()

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Pre-hydration theme bootstrap â€” prevents flash of wrong theme */}
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body className={`${oswald.variable} font-sans antialiased bg-background text-foreground`} suppressHydrationWarning>
        <ThemeProvider>
          {children}
        </ThemeProvider>
        <Analytics />
        <Toaster />
      </body>
    </html>
  )
}
