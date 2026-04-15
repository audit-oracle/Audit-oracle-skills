export function Footer() {
  return (
    <footer className="border-t border-[var(--color-ink)]">
      <div className="container-wide py-10 flex flex-wrap items-start justify-between gap-6">
        <div className="max-w-[360px]">
          <div className="font-mono text-[11px] tracking-[0.18em] uppercase mb-2">
            Audit · Oracle
          </div>
          <p className="text-[13px] text-[var(--color-muted)] leading-[1.55]">
            An OKX Onchain OS Hackathon entry. Autonomous audits, paid by
            agents, verified on X Layer. MIT license.
          </p>
        </div>

        <nav className="grid grid-cols-3 gap-x-10 gap-y-2 font-mono text-[12px] tracking-[0.1em] uppercase">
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
          <a href="#numbers" className="doc-link">
            Numbers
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

        <div className="font-mono text-[11px] text-[var(--color-muted)] tracking-[0.1em] uppercase">
          © 2026 · v0.1.0
        </div>
      </div>
    </footer>
  );
}
