import type { Metadata, Viewport } from "next";
import { Roboto } from "next/font/google";
import "./globals.css";
import AppFrame from "@/components/app-frame";
import PwaRegister from "@/app/pwa-register";

const roboto = Roboto({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-roboto",
});

export const metadata: Metadata = {
  title: "E.R.P",
  description: "ESA CELL — Sistem ERP",
  applicationName: "E.R.P",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "E.R.P",
  },
  icons: {
    icon: [{ url: "/icons/erp.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icons/icon-180.png", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b1f3a",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body className={roboto.variable}>
        <PwaRegister />
        <AppFrame>{children}</AppFrame>
      </body>
    </html>
  );
}
