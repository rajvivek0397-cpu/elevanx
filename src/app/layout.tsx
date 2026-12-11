import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });

export const metadata: Metadata = {
  title: { default: "ElevanX", template: "%s · ElevanX" },
  description: "ElevanX: AI e-commerce accelerator for Indian D2C and retail brands.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#0b1b3f",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`h-full ${jakarta.variable}`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
