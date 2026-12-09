import type { Metadata } from "next";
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
  },
  twitter: {
    card: "summary_large_image",
    title: "YT-tutka.fi — Suomen työnantajien YT-lämpömittari",
    description:
      "Reaaliaikainen YT-lämpömittari Suomen suurimpien työnantajien muutosneuvotteluista ja työmarkkinasignaaleista.",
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
      className={`${inter.variable} ${jetbrainsMono.variable} dark bg-[#0B1120] text-[#F8FAFC]`}
    >
      <body className="min-h-screen bg-[#0B1120] text-[#F8FAFC] font-sans antialiased terminal-grid-bg flex flex-col">
        {children}
      </body>
    </html>
  );
}
