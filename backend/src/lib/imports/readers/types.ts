/** What every file reader produces: one flat record per row or feature. */
export type RawRecord = {
  /** 1-based row or feature number in the file, used in error reports. */
  row: number;
  props: Record<string, unknown>;
  /** Representative point from the record's geometry, when the format has one. */
  point?: { x: number; y: number } | null;
  /** Coordinate system of `point` (4326 unless the file says otherwise). */
  srid?: number;
  /** Set when the geometry couldn't be read. */
  geometryError?: string;
};

export type ReaderContext = {
  /** Called as bytes (or rows, for random-access formats) are consumed, for progress. */
  progress: (done: number, total: number) => void;
  warn: (message: string) => void;
};
