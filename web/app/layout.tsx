import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Audit-Oracle — Autonomous smart-contract audits, paid by agents",
  description:
    "An autonomous AI smart-contract audit kernel. Other AI agents rent audits on demand via x402 micropayments on X Layer. Dual-LLM review, TEE-signed, on-chain attested.",
  icons: {
    icon: "/audit-oracle.png",
    shortcut: "/audit-oracle.png",
    apple: "/audit-oracle.png",
  },
  openGraph: {
    title: "Audit-Oracle",
    description:
      "Autonomous audits. Paid by agents. Verified on-chain.",
    images: ["/audit-oracle.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
