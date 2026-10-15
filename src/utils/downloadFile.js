// Builds a small text file in the browser and clicks a temporary link to
// download it - the standard way to save a file with no server involved.
// Shared by HistoryTab.jsx (exporting a past session) and AppView.jsx
// (exporting the current, possibly still-running session) so both go
// through the exact same download mechanics.
export function downloadTextFile(filename, text, mimeType = "text/csv") {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
