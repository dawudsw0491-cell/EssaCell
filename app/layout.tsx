import type { Metadata } from "next";
import "./globals.css";
import AppFrame from "@/components/app-frame";
export const metadata:Metadata={title:"ERP Kasir dan Inventory",description:"Sistem kasir dan manajemen inventory. Powered by HexaCore."};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="id"><body><AppFrame>{children}</AppFrame></body></html>}