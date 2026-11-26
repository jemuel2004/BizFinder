import type { Writable } from "node:stream";

/** One value in PostgreSQL COPY text format. */
function encode(v: unknown): string {
  if (v === null || v === undefined) return "\\N";
  if (typeof v === "boolean") return v ? "t" : "f";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "\\N";
  return String(v).replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
}

/**
 * Buffers rows and streams them into `COPY … FROM STDIN`, respecting
 * backpressure. COPY is the fastest way into PostgreSQL: hundreds of thousands
 * of rows per second, in one round trip.
 */
export class CopyWriter {
  private buf: string[] = [];
  private size = 0;
  private failed: Error | null = null;
  rows = 0;

  constructor(private stream: Writable) {
    stream.on("error", (err) => (this.failed = err));
  }

  async write(values: unknown[]) {
    if (this.failed) throw this.failed;
    const line = values.map(encode).join("\t") + "\n";
    this.buf.push(line);
    this.size += line.length;
    this.rows++;
    if (this.size > 1 << 20) await this.flush();
  }

  private async flush() {
    if (!this.buf.length) return;
    const chunk = this.buf.join("");
    this.buf = [];
    this.size = 0;
    if (!this.stream.write(chunk)) {
      await new Promise<void>((resolve, reject) => {
        const onDrain = () => {
          this.stream.off("error", onError);
          resolve();
        };
        const onError = (err: Error) => {
          this.stream.off("drain", onDrain);
          reject(err);
        };
        this.stream.once("drain", onDrain);
        this.stream.once("error", onError);
      });
    }
  }

  async end() {
    await this.flush();
    if (this.failed) throw this.failed;
    await new Promise<void>((resolve, reject) => {
      this.stream.once("error", reject);
      this.stream.end(() => resolve());
    });
    if (this.failed) throw this.failed;
  }
}
