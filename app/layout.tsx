import type { ReactNode } from "react";
import "./style.css";

export const metadata = { title: "New Sky · Feed and profiles" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header>
          <nav>
            <strong>New Sky</strong>
            <a href="/">My feed</a>
            <a href="/profiles/7">Follow an author</a>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
