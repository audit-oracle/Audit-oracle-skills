/**
 * PDF report renderer (pdfkit, in-memory buffer).
 *
 * Used by the GET /report/:id/pdf endpoint. Single-column, monochrome layout —
 * we don't need anything fancy, just a printable summary that judges can save
 * during the demo.
 */
import PDFDocument from "pdfkit";
import type { AuditReport } from "../audit/pipeline.js";

export async function renderReportPdf(report: AuditReport): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.font("Helvetica-Bold").fontSize(20).text("Audit-Oracle Report", { align: "left" });
    doc.moveDown(0.5);
    doc.font("Helvetica").fontSize(10).fillColor("#666");
    doc.text(`reportId: ${report.reportId}`);
    doc.text(`generated: ${new Date(report.generatedAt).toISOString()}`);
    doc.fillColor("black");
    doc.moveDown();

    doc.font("Helvetica-Bold").fontSize(13).text("Subject");
    doc.font("Helvetica").fontSize(11).text(`Contract: ${report.contract}`);
    doc.text(`Chain ID: ${report.chainId}`);
    if (report.sourceMissing) doc.fillColor("#a04").text("⚠ source not verified — degraded mode").fillColor("black");
    doc.moveDown();

    const verdictColor =
      report.verdict === "PASS" ? "#080" : report.verdict === "WARN" ? "#a60" : "#a00";
    doc.font("Helvetica-Bold").fontSize(13).text("Verdict");
    doc.fontSize(18).fillColor(verdictColor).text(`${report.verdict}   (score ${report.score}/100)`);
    doc.fillColor("black");
    doc.moveDown();

    if (report.payment) {
      doc.font("Helvetica-Bold").fontSize(13).text("Payment");
      doc.font("Helvetica").fontSize(10);
      doc.text(`amount: ${report.payment.amount} ${report.payment.asset} (${report.payment.depth})`);
      doc.text(`payer:  ${report.payment.payer}`);
      doc.text(`tx:     ${report.payment.txHash}`);
      doc.moveDown();
    }

    if (report.consensus.agreement !== null) {
      doc.font("Helvetica-Bold").fontSize(13).text("Dual-engine consensus");
      doc.font("Helvetica").fontSize(10);
      doc.text(`Agreement: ${(report.consensus.agreement * 100).toFixed(0)}%`);
      doc.text(`Disagreements: ${report.consensus.disagreements.length}`);
      doc.moveDown();
    }

    doc.font("Helvetica-Bold").fontSize(13).text(`Findings (${report.findings.length})`);
    doc.moveDown(0.3);
    for (const f of report.findings) {
      doc.font("Helvetica-Bold").fontSize(11).text(`[${f.severity}] ${f.title}`);
      doc.font("Helvetica-Oblique").fontSize(9).fillColor("#555");
      const meta: string[] = [`source: ${f.source}`];
      if (f.swcId) meta.push(f.swcId);
      if (f.location) meta.push(`${f.location.file}:${f.location.lines[0]}-${f.location.lines[1]}`);
      doc.text(meta.join("  ·  "));
      doc.fillColor("black").font("Helvetica").fontSize(10).text(f.description);
      doc.moveDown(0.5);
    }

    if (report.onchain) {
      doc.moveDown();
      doc.font("Helvetica-Bold").fontSize(11).text("On-chain attestation");
      doc.font("Helvetica").fontSize(9);
      doc.text(`tx:    ${report.onchain.auditLogTxHash}`);
      doc.text(`block: ${report.onchain.blockNumber}`);
      doc.text(report.onchain.xLayerExplorerUrl, { link: report.onchain.xLayerExplorerUrl, underline: true });
    }

    doc.end();
  });
}
