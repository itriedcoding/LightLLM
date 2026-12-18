import crypto from "node:crypto";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, promises as fsp, readdirSync, rmSync } from "node:fs";
import { once } from "node:events";
import path from "node:path";
import type { DownloadJob, DownloadStatus, InstalledModel } from "../shared/types.js";
import { formatBytes } from "../shared/types.js";
import { findVariant, huggingFaceFileUrl } from "./catalog.js";
import { upsertInstalled } from "./db.js";
import { freeDiskBytes } from "./hardware.js";

export class DownloadError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "DownloadError";
    this.status = status;
  }
}

interface InternalJob {
  controller: AbortController | null;
  running: boolean;
  pauseRequested: boolean;
  cancelRequested: boolean;
  /** Set when resume is pressed before the previous runner has fully unwound. */
  restartRequested: boolean;
  lastSampleAt: number;
  lastSampleBytes: number;
  lastProgressEmit: number;
  destDir: string;
  destFiles: string[];
  partFiles: string[];
}

type PublicJob = DownloadJob;

const SPEED_WINDOW_MS = 500;
const MIN_FREE_DISK_MARGIN = 64 * 1024 * 1024;

export class DownloadManager {
  private readonly jobs = new Map<string, PublicJob>();
  private readonly internal = new Map<string, InternalJob>();

  constructor(
    private readonly getModelsDir: () => string,
    private readonly getHfToken: () => string,
  ) {}

  list(): DownloadJob[] {
    return [...this.jobs.values()].map((j) => ({ ...j }));
  }

  get(id: string): DownloadJob | null {
    const job = this.jobs.get(id);
    return job ? { ...job } : null;
  }

  isActive(id: string): boolean {
    const job = this.jobs.get(id);
    return Boolean(job && job.status !== "paused" && job.status !== "error");
  }

  private sanitizeQuant(quant: string): string {
    return quant.replace(/[^A-Za-z0-9_.-]/g, "_");
  }

  private makeJob(variantIdOrCatalogQuant: string): { job: PublicJob; internal: InternalJob } {
    const found = findVariant(variantIdOrCatalogQuant);
    if (!found) throw new DownloadError("Unknown model variant.", 404);
    const { model, variant } = found;
    const modelsDir = this.getModelsDir();
    const destDir = path.join(modelsDir, model.id, this.sanitizeQuant(variant.quant));
    const destFiles = variant.files.map((f) => path.join(destDir, path.basename(f.path)));
    const partFiles = destFiles.map((f) => `${f}.part`);
    const now = Date.now();
    const job: PublicJob = {
      id: variant.id,
      catalogId: model.id,
      variantId: variant.id,
      modelName: model.name,
      quant: variant.quant,
      status: "queued",
      bytesTotal: variant.sizeBytes,
      bytesDownloaded: 0,
      speedBps: 0,
      etaSeconds: null,
      currentFile: path.basename(variant.files[0]?.path ?? ""),
      fileIndex: 0,
      filesTotal: variant.files.length,
      createdAt: now,
      updatedAt: now,
    };
    const internal: InternalJob = {
      controller: null,
      running: false,
      pauseRequested: false,
      cancelRequested: false,
      restartRequested: false,
      lastSampleAt: 0,
      lastSampleBytes: 0,
      lastProgressEmit: 0,
      destDir,
      destFiles,
      partFiles,
    };
    return { job, internal };
  }

  /** Sync partial sizes from disk into the job. */
  private async sumPartBytes(job: PublicJob, internal: InternalJob): Promise<void> {
    let downloaded = 0;
    let currentFile = 0;
    for (let i = 0; i < internal.partFiles.length; i++) {
      const part = internal.partFiles[i];
      const dest = internal.destFiles[i];
      try {
        const st = await fsp.stat(part);
        downloaded += st.size;
      } catch {
        // The file may already be complete and renamed.
        try {
          const st = await fsp.stat(dest);
          downloaded += st.size;
        } catch { /* not downloaded yet */ }
      }
    }
    void currentFile;
    job.bytesDownloaded = Math.min(job.bytesTotal, downloaded);
  }

  async start(variantId: string): Promise<DownloadJob> {
    const existingJob = this.jobs.get(variantId);
    if (existingJob) {
      if (existingJob.status === "paused" || existingJob.status === "error") return this.resume(variantId);
      throw new DownloadError("This model is already downloading.", 409);
    }
    // Already installed? Check files on disk to avoid duplicate downloads.
    const found = findVariant(variantId);
    if (!found) throw new DownloadError("Unknown model variant.", 404);
    const { job, internal } = this.makeJob(variantId);
    const firstFile = internal.destFiles[0];
    if (firstFile && existsSync(firstFile)) {
      throw new DownloadError("This model variant is already installed. Delete it first to download it again.", 409);
    }

    // Disk-space check before we start. Account for byte ranges: worst case is the full size.
    const free = freeDiskBytes(this.getModelsDir());
    if (free < job.bytesTotal + MIN_FREE_DISK_MARGIN) {
      throw new DownloadError(
        `Not enough free disk space. This download needs ${formatBytes(job.bytesTotal)}, and ${formatBytes(free)} is free.`,
        409,
      );
    }
    mkdirSync(internal.destDir, { recursive: true });
    await this.sumPartBytes(job, internal);
    this.jobs.set(job.id, job);
    this.internal.set(job.id, internal);
    void this.run(job, internal);
    return { ...job };
  }

  pause(variantId: string): DownloadJob {
    const job = this.jobs.get(variantId);
    const internal = this.internal.get(variantId);
    if (!job || !internal) throw new DownloadError("No active download with that id.", 404);
    if (job.status === "paused" || job.status === "error") return { ...job };
    internal.pauseRequested = true;
    job.status = "paused";
    job.speedBps = 0;
    job.etaSeconds = null;
    job.updatedAt = Date.now();
    internal.controller?.abort();
    return { ...job };
  }

  async resume(variantId: string): Promise<DownloadJob> {
    const job = this.jobs.get(variantId);
    const internal = this.internal.get(variantId);
    if (!job || !internal) throw new DownloadError("No paused download with that id.", 404);
    if (internal.running) {
      // The previous runner is still unwinding after a pause/abort. Ask it to start
      // again as soon as it exits.
      internal.pauseRequested = false;
      internal.restartRequested = true;
      job.status = "queued";
      job.updatedAt = Date.now();
      return { ...job };
    }
    internal.pauseRequested = false;
    internal.cancelRequested = false;
    internal.restartRequested = false;
    job.error = undefined;
    job.status = "queued";
    job.updatedAt = Date.now();
    // Check space for the remaining bytes before resuming.
    await this.sumPartBytes(job, internal);
    const remaining = Math.max(0, job.bytesTotal - job.bytesDownloaded);
    const free = freeDiskBytes(this.getModelsDir());
    if (free < remaining + MIN_FREE_DISK_MARGIN) {
      job.status = "error";
      job.error = `Not enough free disk space to resume. ${formatBytes(remaining)} more is needed, and ${formatBytes(free)} is free.`;
      job.updatedAt = Date.now();
      throw new DownloadError(job.error, 409);
    }
    void this.run(job, internal);
    return { ...job };
  }

  cancel(variantId: string): boolean {
    const job = this.jobs.get(variantId);
    const internal = this.internal.get(variantId);
    if (!job || !internal) return false;
    internal.cancelRequested = true;
    internal.pauseRequested = false;
    internal.restartRequested = false;
    job.status = "paused"; // stop the loop without treating it as an error
    internal.controller?.abort();
    this.jobs.delete(variantId);
    this.internal.delete(variantId);
    // Delete partial files now; the runner only reads from its own stream handles.
    for (const part of internal.partFiles) {
      rmSync(part, { force: true });
    }
    // Remove any leftover files for this download, then the directory if it is empty.
    try {
      for (const name of readdirSync(internal.destDir)) {
        if (name.endsWith(".part")) rmSync(path.join(internal.destDir, name), { force: true });
      }
      removeDirIfEmpty(internal.destDir);
    } catch { /* ignore */ }
    return true;
  }

  private updateSpeed(job: PublicJob, internal: InternalJob, force = false): void {
    const now = Date.now();
    if (!force && now - internal.lastSampleAt < SPEED_WINDOW_MS) return;
    if (internal.lastSampleAt > 0) {
      const dt = (now - internal.lastSampleAt) / 1000;
      const db = job.bytesDownloaded - internal.lastSampleBytes;
      if (dt > 0 && db >= 0) {
        const instant = db / dt;
        job.speedBps = job.speedBps > 0 ? job.speedBps * 0.55 + instant * 0.45 : instant;
        const remain = Math.max(0, job.bytesTotal - job.bytesDownloaded);
        job.etaSeconds = job.speedBps > 1 ? remain / job.speedBps : null;
      }
    }
    internal.lastSampleAt = now;
    internal.lastSampleBytes = job.bytesDownloaded;
    job.updatedAt = now;
  }

  private async run(job: PublicJob, internal: InternalJob): Promise<void> {
    if (internal.running) return;
    internal.running = true;
    internal.pauseRequested = false;
    internal.cancelRequested = false;
    internal.restartRequested = false;
    job.status = "downloading";
    job.error = undefined;
    job.speedBps = 0;
    job.etaSeconds = null;
    internal.lastSampleAt = 0;
    internal.lastSampleBytes = job.bytesDownloaded;
    job.updatedAt = Date.now();

    const found = findVariant(job.variantId);
    if (!found) {
      job.status = "error";
      job.error = "The model catalog changed while downloading.";
      internal.running = false;
      return;
    }
    const { model, variant } = found;

    try {
      mkdirSync(internal.destDir, { recursive: true });
      // Recompute how much is already on disk so resume continues from the real byte offset.
      await this.sumPartBytes(job, internal);
      const token = this.getHfToken().trim();
      let hashedPrefixFor = -1;

      for (let i = 0; i < variant.files.length; i++) {
        if (internal.cancelRequested) return;
        if (internal.pauseRequested) {
          job.status = "paused";
          return;
        }
        const file = variant.files[i];
        const dest = internal.destFiles[i];
        const part = internal.partFiles[i];
        let existing = 0;
        try { existing = (await fsp.stat(part)).size; } catch { existing = 0; }
        if (existing > file.size) {
          await fsp.rm(part, { force: true });
          existing = 0;
        }
        job.currentFile = path.basename(file.path);
        job.fileIndex = i;
        // If the complete file is already present (for example, a finished earlier file),
        // skip the network transfer for it.
        try {
          const destStat = await fsp.stat(dest);
          if (destStat.size === file.size) {
            job.bytesDownloaded = Math.max(job.bytesDownloaded, 0);
            continue;
          }
        } catch { /* not complete yet */ }

        // Bytes for files before i are complete; bytes for file i are `existing`.
        let before = 0;
        for (let j = 0; j < i; j++) before += variant.files[j].size;
        job.bytesDownloaded = before + existing;

        let hasher = createHash("sha256");
        if (existing > 0 && hashedPrefixFor !== i) {
          // Hash the existing prefix before appending so the full-file checksum stays valid.
          hasher = await hashFilePrefix(part, existing);
          hashedPrefixFor = i;
        } else if (existing === 0) {
          hasher = createHash("sha256");
        }

        if (existing < file.size) {
          internal.controller = new AbortController();
          const headers: Record<string, string> = { "User-Agent": "LightLLM/0.1" };
          if (existing > 0) headers.Range = `bytes=${existing}-`;
          if (token) headers.Authorization = `Bearer ${token}`;
          let res: Response;
          try {
            res = await fetch(huggingFaceFileUrl(model.repo, file.path), {
              headers,
              signal: internal.controller.signal,
              redirect: "follow",
            });
          } catch (err) {
            if (internal.pauseRequested || internal.cancelRequested) {
              job.status = "paused";
              return;
            }
            throw new Error(`Network error while contacting Hugging Face: ${(err as Error).message}`);
          }
          if (res.status === 401 || res.status === 403) {
            throw new Error(`Hugging Face refused the download (HTTP ${res.status}). This model may need an access token in Settings.`);
          }
          if (res.status === 404) {
            throw new Error(`Hugging Face could not find ${path.basename(file.path)} in ${model.repo}. The repository may have changed.`);
          }
          if (res.status === 416 && existing >= file.size) {
            // Nothing left to fetch.
          } else if (!res.ok && res.status !== 206 && res.status !== 200) {
            throw new Error(`Download failed for ${path.basename(file.path)} (HTTP ${res.status}).`);
          } else {
            let append = existing > 0 && res.status === 206;
            if (res.status === 200) {
              // Server ignored our Range header. Start this file again.
              append = false;
              existing = 0;
              job.bytesDownloaded = before;
              hasher = createHash("sha256");
            }
            const out = createWriteStream(part, { flags: append ? "a" : "w" });
            try {
              if (!res.body) throw new Error("Hugging Face returned an empty response body.");
              for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
                const buf = Buffer.from(chunk);
                if (!out.write(buf)) await once(out, "drain");
                hasher.update(buf);
                job.bytesDownloaded += buf.length;
                this.updateSpeed(job, internal);
                if (internal.pauseRequested || internal.cancelRequested) break;
              }
            } finally {
              await new Promise<void>((resolve) => {
                out.end(() => resolve());
                out.once("error", () => resolve());
              });
            }
          }
        }

        if (internal.cancelRequested) return;
        if (internal.pauseRequested) {
          job.status = "paused";
          job.speedBps = 0;
          job.etaSeconds = null;
          job.updatedAt = Date.now();
          return;
        }

        // Verify size then SHA-256 against the Hugging Face LFS object id.
        const partStat = await fsp.stat(part).catch(() => null);
        if (!partStat || partStat.size !== file.size) {
          throw new Error(`Incomplete download for ${path.basename(file.path)} (${partStat?.size ?? 0} of ${file.size} bytes). Resume to continue.`);
        }
        const digest = hasher.digest("hex");
        internal.controller = null;
        if (file.sha256 && digest !== file.sha256) {
          await fsp.rm(part, { force: true });
          throw new Error(`Checksum mismatch for ${path.basename(file.path)}. The partial file was removed; start the download again.`);
        }
        await fsp.rename(part, dest);
        job.bytesDownloaded = before + file.size;
        job.fileIndex = i + 1;
        hashedPrefixFor = -1;
        this.updateSpeed(job, internal, true);
      }

      if (internal.cancelRequested) return;
      // All files are complete and verified. Register the installed model.
      const installed: InstalledModel = {
        id: variant.id,
        catalogId: model.id,
        variantId: variant.id,
        name: `${model.name} ${variant.quant}`,
        family: model.family,
        quant: variant.quant,
        paramsB: model.paramsB,
        activeParamsB: model.activeParamsB,
        kvBytesPerToken: model.kvBytesPerToken,
        contextLength: model.contextLength,
        sizeBytes: job.bytesTotal,
        path: internal.destFiles[0],
        files: internal.destFiles,
        source: "catalog",
        copied: true,
        architecture: null,
        createdAt: Date.now(),
      };
      upsertInstalled(installed);
      this.jobs.delete(job.id);
      this.internal.delete(job.id);
    } catch (err) {
      if (internal.cancelRequested) return;
      if (internal.pauseRequested) {
        job.status = "paused";
        job.speedBps = 0;
        job.etaSeconds = null;
        job.updatedAt = Date.now();
        return;
      }
      job.status = "error";
      job.error = (err as Error)?.message || "Download failed.";
      job.speedBps = 0;
      job.etaSeconds = null;
      job.updatedAt = Date.now();
    } finally {
      internal.running = false;
      internal.controller = null;
      if (internal.pauseRequested && job.status !== "error" && this.jobs.has(job.id)) {
        job.status = "paused";
        job.speedBps = 0;
        job.etaSeconds = null;
        job.updatedAt = Date.now();
      }
      if (internal.restartRequested && !internal.cancelRequested && this.jobs.has(job.id) && job.status !== "error") {
        internal.restartRequested = false;
        void this.run(job, internal);
      }
    }
  }
}

function hashFilePrefix(filePath: string, byteLength: number) {
  return new Promise<crypto.Hash>((resolve, reject) => {
    const hash = createHash("sha256");
    let remaining = byteLength;
    const stream = createReadStream(filePath, { start: 0, end: Math.max(0, byteLength - 1) });
    stream.on("data", (chunk: string | Buffer) => {
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      if (remaining <= 0) return;
      const slice = buf.length > remaining ? buf.subarray(0, remaining) : buf;
      hash.update(slice);
      remaining -= slice.length;
    });
    stream.on("end", () => resolve(hash));
    stream.on("error", (err) => reject(err));
  });
}

function removeDirIfEmpty(dir: string): void {
  try {
    rmSync(dir, { recursive: false });
  } catch { /* not empty or missing */ }
}

/** Exposed for tests. */
export function isCompletePartFile(partPath: string, expectedSize: number): Promise<boolean> {
  return fsp.stat(partPath).then((s) => s.size === expectedSize).catch(() => false);
}
