// Saves a generated PDF Blob to the user's device. Desktop/Android get a
// normal download via a temporary <a download> click (same technique
// HistoryTab.jsx's downloadTextFile already uses for the CSV export, just
// generalized to take a Blob directly instead of building one from text).
// iOS Safari doesn't reliably honor the `download` attribute for blob:
// URLs, so there it opens in a new tab instead - the user can then use
// Safari's own share sheet/"Save to Files" from its built-in PDF viewer.

function isLikelyIOS() {
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  // iPadOS 13+ reports as "MacIntel" in the UA string, indistinguishable
  // from a real Mac except that it's touch-capable.
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

export function downloadPdfBlob(blob, filename) {
  const url = URL.createObjectURL(blob);

  if (isLikelyIOS()) {
    window.open(url, "_blank");
    // Can't revoke immediately - the new tab needs the URL to still be
    // valid while it loads. A short delay is a pragmatic cleanup; nothing
    // else in this codebase has a more sophisticated blob-lifetime pattern
    // to mirror.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }

  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

// "webvision-report-YYYY-MM-DD-HHmm.pdf", in local time (matching how
// session timestamps are already displayed elsewhere, e.g.
// toLocaleString() in HistoryTab.jsx).
export function buildReportFilename(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(
    now.getMinutes()
  )}`;
  return `webvision-report-${stamp}.pdf`;
}
