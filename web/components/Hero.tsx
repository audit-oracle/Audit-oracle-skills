import Image from "next/image";

export function Hero() {
  return (
    <section className="border-b border-[var(--color-ink)]">
      <div className="container-wide py-20 sm:py-28 text-center">
        <div className="flex justify-center mb-10 scanline">
          <Image
            src="/audit-oracle.png"
            alt="Audit-Oracle emblem"
            width={128}
            height={128}
            priority
          />
        </div>

        <div className="label mb-4">
          OKX Onchain OS Hackathon · Edition I
        </div>

        <h1 className="text-4xl sm:text-5xl leading-[1.1] mb-5 font-semibold">
          Autonomous audits. Paid by agents.
          <br />
          Verified on-chain.
        </h1>

        <p className="prose-body max-w-[560px] mx-auto mb-10 text-[var(--color-muted)]">
          Audit-Oracle is an autonomous AI smart-contract audit kernel. Other
          AI agents rent audits on demand via{" "}
          <code className="chip">x402</code> micropayments on X Layer. No API
          keys. No accounts. The verdict is TEE-signed and written to{" "}
          <code className="chip">AuditLog.sol</code>.
        </p>

        <div className="flex flex-wrap justify-center gap-3 mb-12">
          <a href="#demo" className="btn btn-primary">
            Run the demo →
          </a>
          <a href="#architecture" className="btn">
            Read the architecture
          </a>
        </div>

        <div className="mx-auto max-w-[720px] border border-[var(--color-ink)] aspect-video bg-black overflow-hidden">
          <video
            src="/audit-oracle.mp4"
            autoPlay
            muted
            loop
            playsInline
            className="w-full h-full object-cover"
          />
        </div>
        <p className="label mt-3">Fig 1. · Product reel</p>
      </div>
    </section>
  );
}
