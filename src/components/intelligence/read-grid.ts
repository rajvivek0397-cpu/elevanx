import Papa from "papaparse";

/** File types every uploader reads: Excel, CSV, and the tab-separated .txt/.tsv reports Amazon and Flipkart download. */
export const SHEET_ACCEPT = ".xlsx,.csv,.txt,.tsv,text/csv,text/plain,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Checks the file's name before reading it. Returns a message to show, or null when the file can be read.
 * Some marketplace downloads keep an upper-case or doubled extension (REPORT.CSV, report.csv.txt), which is fine.
 */
export function checkSheetFile(file: File, maxBytes: number): string | null {
  const name = file.name.toLowerCase();
  if (/\.xls$/.test(name)) return 'This is an old Excel file (.xls). Open it in Excel, choose File > Save As, pick "Excel Workbook (.xlsx)" or "CSV", and upload that file.';
  if (/\.(numbers|ods)$/.test(name)) return "Export this file as Excel (.xlsx) or CSV first (File > Export To), then upload that file.";
  if (/\.(zip|gz)$/.test(name)) return "This file is compressed. Unzip it first (double-click it), then upload the .csv, .txt or .xlsx file inside.";
  if (/\.pdf$/.test(name)) return "PDF files can't be read. Download the report as CSV or Excel from the marketplace instead.";
  if (!/\.(csv|xlsx|txt|tsv)$/.test(name)) return "Please choose an Excel (.xlsx), CSV, or tab-separated .txt file.";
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
const looksLikeHtml = (text: string) => /^\s*<(!doctype|html|table)/i.test(text);

/** Reads an .xlsx, .csv, .txt or .tsv file in the browser into a grid of cells. */
export async function readGrid(file: File): Promise<unknown[][]> {
  const bytes = new Uint8Array(await file.arrayBuffer());

  // Go by the file's contents, not only its name: marketplaces sometimes name Excel files .csv and the other way round.
  if (looksLikeOldExcel(bytes)) {
    throw new Error("this is an old Excel (.xls) file with a new name. Open it in Excel, choose File > Save As > Excel Workbook (.xlsx), and upload that file");
  }
  if (looksLikeZip(bytes)) {
    const { default: readXlsxFile } = await import("read-excel-file/universal-single-thread");
    let sheets: Awaited<ReturnType<typeof readXlsxFile>>;
    try {
      sheets = await readXlsxFile(file);
    } catch {
      throw new Error("this doesn't look like a normal Excel file (it may be a .zip, or password-protected). Open it in Excel, choose File > Save As > CSV, and upload that file");
    }
    // Use the sheet with the most rows: templates often start with an instructions tab.
    const best = sheets.reduce((a, b) => (b.data.length > a.data.length ? b : a), sheets[0]);
    return (best?.data ?? []) as unknown[][];
  }
  // Anything else is text, including CSV files that were renamed to .xlsx.
  const text = decodeText(bytes);
  if (looksLikeHtml(text)) {
    throw new Error("this file is a web page saved with a spreadsheet name, not a real spreadsheet. Open it in Excel, choose File > Save As > Excel Workbook (.xlsx), and upload that file");
  }
  return parseTextGrid(text);
}
