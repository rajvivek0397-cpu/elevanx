import type { Metadata, Viewport } from "next";
import "./globals.css";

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
    <html lang="en-IN" className="h-full">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
