import type { Metadata } from "next";
import Script from "next/script";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const siteUrl = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://yt-tutka.fi"
).replace(/\/+$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "YT-tutka.fi — Suomen työnantajien YT-lämpömittari",
    template: "%s | YT-tutka.fi",
  },
  description:
    "Reaaliaikainen ja riippumaton näkymä Suomen suurimpien työnantajien muutosneuvotteluihin, pörssitiedotteisiin ja työmarkkinasignaaleihin.",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "fi_FI",
    url: siteUrl,
    siteName: "YT-tutka.fi",
    title: "YT-tutka.fi — Suomen työnantajien YT-lämpömittari",
    description:
      "Seuraa Suomen suurimpien työnantajien YT-lämpötilaa, vahvistettuja muutosneuvottelu-uutisia ja anonyymia työpaikkapulssia.",
    images: [
      {
        url: "/api/og",
        width: 1200,
        height: 630,
        alt: "YT-tutka.fi — Suomen työnantajien YT-lämpömittari",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "YT-tutka.fi — Suomen työnantajien YT-lämpömittari",
    description:
      "Reaaliaikainen YT-lämpömittari Suomen suurimpien työnantajien muutosneuvotteluista ja työmarkkinasignaaleista.",
    images: ["/api/og"],
  },
  icons: {
    icon: "/icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="fi"
      suppressHydrationWarning
      className={`${inter.variable} ${jetbrainsMono.variable} bg-[#F8FAFC] text-[#0F172A] dark:bg-[#0B1120] dark:text-[#F8FAFC]`}
    >
      <body className="min-h-screen bg-[#F8FAFC] text-[#0F172A] dark:bg-[#0B1120] dark:text-[#F8FAFC] font-sans antialiased terminal-grid-bg flex flex-col">
        {children}
        <Script
          src="https://cloud.umami.is/script.js"
          data-website-id="47cbd0ec-1cf6-4c5b-baf0-c46fcb8c5dd0"
          data-domains="yt-tutka.fi"
          strategy="afterInteractive"
        />
      </body>
    </html>
  );
}
