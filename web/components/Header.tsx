import Image from "next/image";
import Link from "next/link";

export function Header() {
  return (
    <header className="border-b border-[var(--color-ink)]">
      <div className="container-wide flex items-center justify-between py-4">
        <Link href="/" className="flex items-center gap-3">
          <Image
            src="/audit-oracle.png"
            alt="Audit-Oracle"
            width={32}
            height={32}
            priority
          />
          <span className="font-mono text-[11px] tracking-[0.18em] uppercase">
            Audit · Oracle
          </span>
        </Link>
        <nav className="flex items-center gap-6 font-mono text-[12px] tracking-[0.1em] uppercase">
          <a href="#how" className="doc-link">
            How
          </a>
          <a href="#architecture" className="doc-link">
            Architecture
          </a>
          <a href="#skills" className="doc-link">
            Skills
          </a>
          <a href="#demo" className="doc-link">
            Demo
          </a>
          <a
            href="https://github.com"
            target="_blank"
            rel="noreferrer"
            className="doc-link"
          >
            Github ↗
          </a>
        </nav>
      </div>
    </header>
  );
}
