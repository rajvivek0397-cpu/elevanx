import Papa from "papaparse";

/** File types every uploader reads: Excel, CSV, and the tab-separated .txt/.tsv reports Amazon and Flipkart download. */
export const SHEET_ACCEPT = ".xlsx,.xls,.csv,application/vnd.ms-excel,.txt,.tsv,text/csv,text/plain,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Checks the file's name before reading it. Returns a message to show, or null when the file can be read.
 * An .xls name is let through: many seller-hub ".xls" downloads are really .xlsx or a web page table, and
 * readSheets explains what to do when it is a true old-style Excel file.
 * Some marketplace downloads keep an upper-case or doubled extension (REPORT.CSV, report.csv.txt), which is fine.
 */
export function checkSheetFile(file: File, maxBytes: number): string | null {
  const name = file.name.toLowerCase();
  if (/\.(numbers|ods)$/.test(name)) return "Export this file as Excel (.xlsx) or CSV first (File > Export To), then upload that file.";
  if (/\.(zip|gz)$/.test(name)) return "This file is compressed. Unzip it first (double-click it), then upload the .csv, .txt or .xlsx file inside.";
  if (/\.pdf$/.test(name)) return "PDF files can't be read. Download the report as CSV or Excel from the marketplace instead.";
  if (!/\.(csv|xlsx|xls|txt|tsv)$/.test(name)) return "Please choose an Excel (.xlsx or .xls), CSV, or tab-separated .txt file.";
  if (file.size === 0) return "This file is empty. Download it again from the marketplace, then upload it.";
  if (file.size > maxBytes)
    return `The file is ${(file.size / 1024 / 1024).toFixed(1)} MB; the limit here is ${Math.round(maxBytes / 1024 / 1024)} MB. Download a shorter date range, or split the file.`;
  return null;
}

/**
 * Decodes a text file whatever encoding it was saved in. Amazon's tab-separated reports are often
 * UTF-16 ("Unicode Text" from Excel), and older Windows exports are Windows-1252, which a plain
 * UTF-8 read turns into garbage, so no column is ever found.
 */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder("utf-8").decode(bytes.subarray(3));
  // UTF-16 without a byte-order mark: every other byte of plain text is zero.
  const sample = bytes.subarray(0, 400);
  let evenZeros = 0;
  let oddZeros = 0;
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] !== 0) continue;
    if (i % 2) oddZeros++;
    else evenZeros++;
  }
  if (sample.length > 8 && oddZeros > sample.length / 4) return new TextDecoder("utf-16le").decode(bytes);
  if (sample.length > 8 && evenZeros > sample.length / 4) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Splits CSV or tab-separated text into a grid of cells. */
export function parseTextGrid(text: string): unknown[][] {
  // Excel's "sep=," first line, when present, names the delimiter.
  const sep = /^sep=(.)\r?\n/i.exec(text);
  const body = sep ? text.slice(sep[0].length) : text;
  const out = Papa.parse<unknown[]>(body, {
    header: false,
    skipEmptyLines: "greedy",
    delimiter: sep?.[1] ?? "",
    delimitersToGuess: [",", "\t", ";", "|"],
  });
  return out.data;
}

const looksLikeZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b;
const looksLikeOldExcel = (b: Uint8Array) => b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;
const looksLikeHtml = (text: string) => /^\s*(<\?xml[^>]*>\s*)?<(!doctype|html|table|head|body|meta)/i.test(text) && /<table/i.test(text);

const OLD_EXCEL_MESSAGE =
  "this is an old-style Excel file (.xls), which can't be read here. Open it in Excel (or Google Sheets), choose File > Save As (or Download), pick \"Excel Workbook (.xlsx)\" or \"CSV\", and upload that new file";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/**
 * Reads the tables of a web page. Some seller hubs export "Excel" files that are really an HTML
 * table with an .xls name; Excel opens them, so sellers expect them to upload too.
 */
export function parseHtmlTables(html: string): unknown[][][] {
  const tables = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
  return tables.map((table) =>
    (table.match(/<tr[\s\S]*?<\/tr>/gi) ?? []).map((tr) =>
      (tr.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) ?? []).map((cell) =>
        decodeEntities(
          cell
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<[^>]+>/g, "")
            .replace(/[ \t\r\n]+/g, " "),
        ).trim(),
      ),
    ),
  );
}

/**
 * Reads every sheet of a file. A CSV or text file has one sheet. Goes by the file's contents, not
 * only its name: seller hubs sometimes give Excel files a .csv or .xls name and the other way round.
 */
export async function readSheets(file: File): Promise<unknown[][][]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (looksLikeOldExcel(bytes)) throw new Error(OLD_EXCEL_MESSAGE);
  if (looksLikeZip(bytes)) {
    const { default: readXlsxFile } = await import("read-excel-file/universal-single-thread");
    try {
      const sheets = await readXlsxFile(file);
      return sheets.map((s) => s.data as unknown[][]);
    } catch {
      throw new Error("this doesn't look like a normal Excel file (it may be a .zip, or password-protected). Open it in Excel, choose File > Save As > CSV, and upload that file");
    }
  }
  // Anything else is text: CSV, tab-separated .txt, CSV renamed to .xlsx, or a web page saved as .xls.
  const text = decodeText(bytes);
  if (looksLikeHtml(text)) {
    const tables = parseHtmlTables(text).filter((t) => t.length);
    if (tables.length) return tables;
    throw new Error("this file is a web page, not a spreadsheet. Download the report again as CSV or Excel");
  }
  return [parseTextGrid(text)];
}

/**
 * Reads an .xlsx, .xls-named web page, .csv, .txt or .tsv file into a grid of cells.
 * With several sheets, it picks the one with the highest score (by default the one with most rows:
 * templates often start with an instructions tab).
 */
export async function readGrid(file: File, score: (grid: unknown[][]) => number = (g) => g.length): Promise<unknown[][]> {
  const sheets = await readSheets(file);
  if (sheets.length <= 1) return sheets[0] ?? [];
  let best = sheets[0];
  let bestScore = -Infinity;
  for (const sheet of sheets) {
    const sc = score(sheet);
    if (sc > bestScore) {
      best = sheet;
      bestScore = sc;
    }
  }
  return best;
}
