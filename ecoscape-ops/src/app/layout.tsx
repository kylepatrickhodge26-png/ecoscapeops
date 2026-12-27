import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { RegisterServiceWorker } from "@/components/register-service-worker";
import { APP_NAME, APP_SHORT_NAME, APP_TAGLINE } from "@/lib/brand";

// Same typefaces as the prototype: Fraunces for headings, Inter for everything else. The files
// are kept here so a build never depends on downloading them from Google.
const fraunces = localFont({
  src: "./fonts/fraunces-latin-wght-normal.woff2",
  variable: "--font-display",
  weight: "100 900",
  adjustFontFallback: "Times New Roman",
});
const inter = localFont({ src: "./fonts/inter-latin-wght-normal.woff2", variable: "--font-body", weight: "100 900" });

export const metadata: Metadata = {
  // Pages give their own title ("Customers"); the app's name is added after it.
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: APP_TAGLINE,
  appleWebApp: { capable: true, title: APP_SHORT_NAME, statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#0e3b2c" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${fraunces.variable} ${inter.variable}`}>
      <body>
        {children}
        <RegisterServiceWorker />
      </body>
    </html>
  );
}
