import type { Metadata } from "next";
import { Roboto } from "next/font/google";
const roboto = Roboto({ subsets: ["latin"], weight: ["400", "500", "600", "700"], style: ["normal", "italic"], display: "swap", variable: "--font-roboto" });
import "./globals.css";
import AppFrame from "@/components/app-frame";
export const metadata:Metadata={title:"ESA CELL | ERP Kasir & Inventory",description:"ESA CELL — Sistem kasir dan manajemen inventory. Powered by HexaCore."};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="id"><body className={roboto.variable}><AppFrame>{children}</AppFrame></body></html>}