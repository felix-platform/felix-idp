export function downloadCsv(filename: string, rows: string[][]) {
  const csv = rows.map(row => row.map(value => '"' + (/^\s*[=+@-]/.test(value) ? "'" : "") +
    value.replaceAll('"', '""') + '"').join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv" }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
