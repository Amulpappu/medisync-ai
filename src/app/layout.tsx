import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MediSync AI – Medicine Supply Intelligence",
  description:
    "Predict medicine stockouts, prevent expiry wastage and redistribute stock between healthcare facilities with explainable AI.",
};

export const viewport: Viewport = { themeColor: "#0b5f58", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
