import type { ReactNode } from "react";
import Navigation from "./navigation";
import "./style.css";

export const metadata = { title: "New Sky · Field journal", description: "Travel photographs, subscriptions and delivery checks." };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Navigation />
        <main>{children}</main>
      </body>
    </html>
  );
}
