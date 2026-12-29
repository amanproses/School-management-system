import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import type { Metadata } from "next";
import "@fontsource-variable/lexend";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "School Management", template: "%s | School Management" },
  description: "Run admissions, academics, attendance, fees and results in one place.",
};
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
