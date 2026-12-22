"use client";

import { usePathname } from "next/navigation";
import { Icon } from "./icons";

const links = [
  ["/", "feed", "Feed"], ["/cache", "cache", "Cache"],
  ["/timeouts", "timer", "Timeouts"], ["/profiles/7", "profile", "Profile"],
] as const;

export default function Navigation() {
  const current = usePathname();
  return (
    <header>
      <div className="bar">
        <a className="logo" href="/">
          <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true">
            <path d="M1 31 15 6q2-4 4 0l5 9-9 16Z" fill="#4989ff"/>
            <path d="M17 31 27 13q2-4 4 0l9 18Z" fill="#152e66"/>
            <path d="m8 31 11-14 3 3-6 11Z" fill="#b2d5ff"/>
          </svg>New Sky
        </a>
        <nav className="glass" aria-label="Main">
          {links.map(([url, icon, label]) => (
            <a href={url} key={url} aria-current={current === url ? "page" : undefined}>
              <Icon name={icon} />{label}
            </a>
          ))}
        </nav>
        <a className="source" href="https://github.com/EliKiz/new-sky#readme" target="_blank" rel="noreferrer">
          Design notes <Icon name="arrow" />
        </a>
      </div>
    </header>
  );
}
