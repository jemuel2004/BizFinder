import { isUtf8 } from "node:buffer";
import fs from "node:fs";
import { Transform, type Readable } from "node:stream";
import { parse } from "csv-parse";
import ExcelJS from "exceljs";
import type { RawRecord, ReaderContext } from "./types";

/** Counts bytes flowing through, for progress. */
function counter(total: number, ctx: ReaderContext) {
  let bytes = 0;
  let last = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      bytes += chunk.length;
      if (bytes - last > 1 << 20) {
        last = bytes;
        ctx.progress(bytes, total);
      }
      cb(null, chunk);
    },
    flush(cb) {
      ctx.progress(total, total);
      cb();
    },
  });
}

/** Re-encodes Windows-1252 text (Excel's "CSV" on many PCs) as UTF-8 so ñ and accents survive. */
function latin1ToUtf8() {
  const decoder = new TextDecoder("windows-1252");
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      cb(null, Buffer.from(decoder.decode(chunk, { stream: true }), "utf8"));
    },
    flush(cb) {
      const rest = decoder.decode();
      cb(null, rest ? Buffer.from(rest, "utf8") : undefined);
    },
  });
}

function sniff(file: string) {
  const fd = fs.openSync(file, "r");
  const head = Buffer.alloc(64 * 1024);
  const n = fs.readSync(fd, head, 0, head.length, 0);
  fs.closeSync(fd);
  const sample = head.subarray(0, n);
  // A multi-byte character may be cut at the end of the sample; check up to the last newline.
  const lastNl = sample.lastIndexOf(10);
  const utf8 = isUtf8(lastNl > 0 ? sample.subarray(0, lastNl) : sample);
  const firstLine = sample.toString(utf8 ? "utf8" : "latin1").replace(/^﻿/, "").split(/\r?\n/)[0] ?? "";
  const counts: [string, number][] = [",", ";", "\t", "|"].map((d) => [d, firstLine.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return { utf8, delimiter: counts[0][1] > 0 ? counts[0][0] : "," };
}

/** Header names made unique ("Name", "Name" → "Name", "Name_2") and never empty. */
function uniqueHeaders(header: unknown[]) {
  const seen = new Map<string, number>();
  return header.map((h, i) => {
    let name = String(h ?? "").replace(/^﻿/, "").trim() || `column_${i + 1}`;
    const n = (seen.get(name.toLowerCase()) ?? 0) + 1;
    seen.set(name.toLowerCase(), n);
    if (n > 1) name = `${name}_${n}`;
    return name;
  });
}

export async function* readCsv(file: string, ctx: ReaderContext, forceDelimiter?: string): AsyncGenerator<RawRecord> {
  const total = fs.statSync(file).size;
  const { utf8, delimiter } = sniff(file);
  if (!utf8) ctx.warn("The file isn't UTF-8; it was read as Windows-1252 text.");
  let input: Readable = fs.createReadStream(file, { highWaterMark: 1 << 20 }).pipe(counter(total, ctx));
  if (!utf8) input = input.pipe(latin1ToUtf8());
  const parser = input.pipe(
    parse({
      columns: uniqueHeaders,
      delimiter: forceDelimiter ?? delimiter,
      bom: true,
      relax_column_count: true,
      relax_quotes: true,
      skip_empty_lines: true,
      skip_records_with_empty_values: true,
      trim: true,
    }),
  );
  let row = 1; // header is row 1
  for await (const rec of parser) {
    row++;
    yield { row, props: rec as Record<string, unknown> };
  }
}

function cellValue(v: ExcelJS.CellValue): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v !== "object") return v;
  if (v instanceof Date) return v.toISOString();
  if ("richText" in v) return v.richText.map((t) => t.text).join("");
  if ("text" in v && typeof v.text === "string") return v.text;
  if ("result" in v) return cellValue(v.result as ExcelJS.CellValue);
  if ("error" in v) return null;
  return String(v);
}

/** Every worksheet with a header row; rows stream without loading the workbook. */
export async function* readXlsx(file: string, ctx: ReaderContext): AsyncGenerator<RawRecord> {
  const total = fs.statSync(file).size;
  const input = fs.createReadStream(file).pipe(counter(total, ctx));
  const workbook = new ExcelJS.stream.xlsx.WorkbookReader(input, { sharedStrings: "cache", hyperlinks: "cache", styles: "ignore", worksheets: "emit", entries: "ignore" });
  let sheetIndex = 0;
  for await (const sheet of workbook) {
    sheetIndex++;
    let headers: string[] | null = null;
    for await (const r of sheet) {
      const row = r as ExcelJS.Row;
      const values = (row.values as ExcelJS.CellValue[]).slice(1).map(cellValue);
      if (!headers) {
        if (values.filter((v) => v !== null && String(v).trim() !== "").length < 2) continue;
        headers = uniqueHeaders(values);
        continue;
      }
      const props: Record<string, unknown> = {};
      let any = false;
      headers.forEach((h, i) => {
        const v = values[i];
        if (v !== null && v !== undefined && String(v).trim() !== "") {
          props[h] = typeof v === "string" ? v.trim() : v;
          any = true;
        }
      });
      if (any) yield { row: row.number, props: sheetIndex > 1 ? { ...props, _sheet: sheetIndex } : props };
    }
  }
}
