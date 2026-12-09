import type { Metadata, Viewport } from "next"
import { Be_Vietnam_Pro, JetBrains_Mono, Playfair_Display } from "next/font/google"
import { Toaster } from "@/components/ui/sonner"
import "./globals.css"

const Analytics = () => null

const beVietnam = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-sans-app",
  display: "swap",
})

const playfair = Playfair_Display({
  subsets: ["latin", "vietnamese"],
  weight: ["600", "700", "800", "900"],
  variable: "--font-display-app",
  display: "swap",
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin", "vietnamese"],
  weight: ["500", "600", "700"],
  variable: "--font-mono-app",
  display: "swap",
})

export const metadata: Metadata = {
  title: "Aetheria — Fantasy Turn-Based Saga",
  description:
    "Triệu hồi anh hùng, đào cổ vật, xây dựng đội hình tộc hệ và chinh phục các tầng tháp trong RPG chiến thuật theo lượt.",
  generator: "v0.app",
}

export const viewport: Viewport = {
  themeColor: "#111420",
  width: "device-width",
  initialScale: 1,
  maximumScale: 2,
  userScalable: true,
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="vi"
      suppressHydrationWarning
      className={`dark ${beVietnam.variable} ${playfair.variable} ${jetbrainsMono.variable} bg-background`}
    >
      <body className="font-sans antialiased min-h-screen">
        {children}
        <Toaster richColors position="top-center" />
        {process.env.NODE_ENV === "production" && <Analytics />}
      </body>
    </html>
  )
}
