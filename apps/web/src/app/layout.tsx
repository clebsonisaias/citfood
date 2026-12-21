import type { Metadata, Viewport } from "next";
import { Inter, Righteous } from "next/font/google";
import "./globals.css";
import { RegisterSW } from "@/components/register-sw";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const righteous = Righteous({ subsets: ["latin"], weight: "400", variable: "--font-righteous", display: "swap" });

export const metadata: Metadata = {
  title: { default: "CITfood", template: "%s · CITfood" },
  description: "Delivery dos restaurantes da sua cidade. Um produto CITmax.",
  applicationName: "CITfood",
  appleWebApp: { capable: true, title: "CITfood", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#008B87", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${righteous.variable}`}>
      <body className="font-sans antialiased">
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
