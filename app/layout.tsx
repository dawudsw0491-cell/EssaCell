
import type { Metadata, Viewport } from "next";
import { Roboto } from "next/font/google";
import "./globals.css";
import AppFrame from "@/components/app-frame";
import PwaRegister from "@/app/pwa-register";
import PwaSplashScreen from "@/components/pwa-splash-screen";

const roboto = Roboto({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-roboto",
});

export const metadata: Metadata = {
  title: "ERP Sistem",
  description: "ERP Sistem ESA CELL",
  applicationName: "ERP Sistem",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "ERP Sistem",
  },
  icons: {
    icon: "/icons/icon-512.png",
    apple: "/icons/icon-512.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b1f3a",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id">
      <body className={roboto.variable}>
        <PwaSplashScreen />
        <PwaRegister />
        <AppFrame>{children}</AppFrame>
      </body>
    </html>
  );
}
