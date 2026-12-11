import Papa from "papaparse";

/** Reads an .xlsx or .csv file in the browser into a grid of cells. */
export async function readGrid(file: File): Promise<unknown[][]> {
  if (/\.xlsx$/i.test(file.name)) {
    const { default: readXlsxFile } = await import("read-excel-file/universal-single-thread");
    const sheets = await readXlsxFile(file);
    // Use the sheet with the most rows: templates often start with an instructions tab.
    const best = sheets.reduce((a, b) => (b.data.length > a.data.length ? b : a), sheets[0]);
    return (best?.data ?? []) as unknown[][];
  }
  return new Promise((resolve, reject) => {
    Papa.parse<unknown[]>(file, {
      header: false,
      skipEmptyLines: "greedy",
      complete: (out) => resolve(out.data),
      error: (err) => reject(err),
    });
  });
}
