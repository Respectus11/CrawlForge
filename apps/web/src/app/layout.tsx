import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CrawlForge Control Plane",
  description: "Distributed fault-tolerant crawl and enrichment orchestrator"
};

export default function RootLayout({
  children
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased selection:bg-emerald-500/30">
        {children}
      </body>
    </html>
  );
}
