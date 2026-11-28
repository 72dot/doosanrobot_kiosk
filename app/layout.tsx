import type { Metadata } from "next";
import "./globals.css";

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: "HD HYUNDAI ROBOTICS | ROBOT GALLERY",
  description: "HD Hyundai Robotics : Hand Gesture Interaction System",
  icons: {
    icon: "https://72dot.com/viewer/img/hdrobotics_symbol.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <head>
        <meta httpEquiv="Content-Security-Policy" content="default-src 'self' https: data: 'unsafe-inline' 'unsafe-eval'; connect-src 'self' https: blob: data:; worker-src 'self' blob:; img-src 'self' https: data: blob:;" />
        <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,0..200" rel="stylesheet" />
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
