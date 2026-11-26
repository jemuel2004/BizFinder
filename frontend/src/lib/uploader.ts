"use client";

/**
 * Resumable chunked uploads. Each file is split into pieces (size set by the
 * server), several pieces upload at once, failed pieces retry with backoff,
 * and an interrupted upload resumes by asking which pieces already arrived.
 * Small pieces also keep every request under serverless body limits.
 */
export type UploadProgress = { loaded: number; total: number };

function putChunk(url: string, blob: Blob, onProgress: (loaded: number) => void, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", "application/octet-stream");
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(safeError(xhr.responseText) ?? `Upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("The connection dropped"));
    xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(blob);
  });
}

function safeError(text: string) {
  try {
    return (JSON.parse(text) as { error?: string }).error;
  } catch {
    return undefined;
  }
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body as T;
}

export async function uploadFile(file: File, onProgress: (p: UploadProgress) => void, signal: AbortSignal, existingId?: string): Promise<string> {
  let id = existingId;
  let chunkSize: number;
  let chunkCount: number;
  let parallel = 4;
  let received = new Set<number>();
  if (id) {
    const s = await json<{ chunkSize: number; chunkCount: number; received: number[] }>(`/api/admin/uploads/${id}`);
    chunkSize = s.chunkSize;
    chunkCount = s.chunkCount;
    received = new Set(s.received);
  } else {
    const s = await json<{ id: string; chunkSize: number; chunkCount: number; parallel: number }>("/api/admin/uploads", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fileName: file.name, size: file.size }),
      signal,
    });
    id = s.id;
    chunkSize = s.chunkSize;
    chunkCount = s.chunkCount;
    parallel = s.parallel;
  }
  const loaded = new Map<number, number>();
  for (const i of received) loaded.set(i, Math.min(chunkSize, file.size - i * chunkSize));
  const report = () => onProgress({ loaded: [...loaded.values()].reduce((a, b) => a + b, 0), total: file.size });
  report();

  const queue = Array.from({ length: chunkCount }, (_, i) => i).filter((i) => !received.has(i));
  const worker = async () => {
    while (queue.length) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      const i = queue.shift()!;
      const blob = file.slice(i * chunkSize, Math.min(file.size, (i + 1) * chunkSize));
      for (let attempt = 0; ; attempt++) {
        try {
          await putChunk(`/api/admin/uploads/${id}/chunks/${i}`, blob, (n) => {
            loaded.set(i, n);
            report();
          }, signal);
          loaded.set(i, blob.size);
          report();
          break;
        } catch (err) {
          if ((err as Error).name === "AbortError" || attempt >= 4) throw err;
          loaded.set(i, 0);
          await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, Math.max(1, queue.length)) }, worker));
  await json(`/api/admin/uploads/${id}/complete`, { method: "POST" });
  return id!;
}
