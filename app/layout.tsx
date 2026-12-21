import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "EssaCell ERP",
  description: "Integrated electronics retail operations platform",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
