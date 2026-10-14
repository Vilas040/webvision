// Shared hook for the "Download report (PDF)" buttons (Live Analytics panel
// and History session detail). Dynamically imports buildReport.js/
// renderCharts.js/renderPdf.js only when actually triggered - this is the
// one place those 3 files (and, transitively, jspdf/jspdf-autotable) are
// ever imported, so Vite/Rollup keeps them out of the main bundle entirely
// until a user actually clicks the button.

import { useState } from "react";
import { downloadPdfBlob, buildReportFilename } from "./downloadPdfBlob.js";

export function useReportDownload() {
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState(null);

  async function downloadReport(session, durationSeconds) {
    setIsGenerating(true);
    setError(null);
    try {
      const [{ buildReport }, { renderReportCharts }, { renderSessionReportPdf }] = await Promise.all([
        import("./buildReport.js"),
        import("./renderCharts.js"),
        import("./renderPdf.js"),
      ]);

      const reportData = buildReport(session, { durationSeconds });
      const chartImages = await renderReportCharts(reportData.chartData);
      const blob = await renderSessionReportPdf(reportData, chartImages);
      downloadPdfBlob(blob, buildReportFilename());
    } catch (err) {
      setError("Couldn't generate the PDF report. Please try again.");
      console.error("PDF report generation failed:", err);
    } finally {
      setIsGenerating(false);
    }
  }

  return { downloadReport, isGenerating, error };
}
