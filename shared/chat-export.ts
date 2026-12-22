export type ExportRow = { sender: string; body: string; time: string };

// Turkish Android and iPhone exports use day/month/year and device-local time.
export function parseExport(text: string) {
  const rows: ExportRow[] = [];
  let last: ExportRow | undefined;
  for (const raw of text.replace(/[\u200e\u200f\ufeff]/g, "").split(/\r?\n/)) {
    const stamp = raw.match(
      /^\[?(\d{1,2})[./-](\d{1,2})[./-](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\]?\s*(?:-\s*)?(.*)$/,
    );
    if (!stamp) {
      if (last) last.body += "\n" + raw;
      continue;
    }
    last = undefined;
    const [, day, month, year, h, min, sec, rest] = stamp;
    const msg = rest.match(/^([^:]{1,256}):\s+(.+)$/);
    if (!msg) continue;
    const iso =
      [
        year.length === 2 ? "20" + year : year,
        month.padStart(2, "0"),
        day.padStart(2, "0"),
      ].join("-") +
      "T" +
      h.padStart(2, "0") +
      ":" +
      min +
      ":" +
      (sec || "00") +
      "+03:00";
    if (!Number.isFinite(Date.parse(iso))) continue;
    last = {
      time: new Date(iso).toISOString(),
      sender: msg[1].trim(),
      body: msg[2],
    };
    rows.push(last);
  }
  for (const r of rows) r.body = r.body.trim();
  return rows.filter((r) => r.body && r.sender);
}
