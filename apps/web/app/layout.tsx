import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Shipcheck",
  description: "Paste your repo. Find launch blockers before deploy.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
