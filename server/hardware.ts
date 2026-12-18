import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import si from "systeminformation";
import type {
  BackendInfo,
  CpuInfo,
  GpuInfo,
  HardwareInfo,
  MemoryInfo,
  StorageInfo,
  SystemMetrics,
} from "../shared/types.js";
import { planningRamBytes, ramTier } from "./optimizer.js";

const execFileAsync = promisify(execFile);

const GB = 1024 ** 3;
const MB = 1024 ** 2;

let backendInfo: BackendInfo = {
  type: "unknown",
  label: "Detecting backend…",
  buildType: null,
  llamaVersion: null,
  cpuMathCores: null,
  maxThreads: null,
  supportsMmap: null,
  supportsGpuOffloading: null,
};

let cachedHardware: HardwareInfo | null = null;
let cachedHardwareKey = "";
let cachedHardwareAt = 0;
const HARDWARE_TTL_MS = 4000;

interface StorageCacheEntry {
  at: number;
  data: StorageInfo;
  measured: boolean;
}
const storageCache = new Map<string, StorageCacheEntry>();
const storageInFlight = new Map<string, Promise<StorageCacheEntry>>();
const STORAGE_TTL_MS = 10 * 60 * 1000;

let nvidiaSmiMissingUntil = 0;

export function setBackendInfo(info: BackendInfo): void {
  backendInfo = info;
  cachedHardware = null;
  cachedHardwareAt = 0;
}

export function getBackendInfo(): BackendInfo {
  return backendInfo;
}

function cpuFeatures(flags: string[], arch: string, brand: string): CpuInfo["features"] {
  const set = new Set(flags.map((f) => f.toLowerCase()));
  const arm = /arm|aarch64/i.test(arch);
  const isApple = /apple/i.test(brand);
  return {
    sse42: set.has("sse4_2") || set.has("sse4.2"),
    avx: set.has("avx"),
    avx2: set.has("avx2"),
    fma: set.has("fma") || set.has("fma3"),
    avx512: [...set].some((f) => f.startsWith("avx512")),
    neon: arm || set.has("neon") || set.has("asimd") || isApple,
    hypervisor: set.has("hypervisor") || /kvm|qemu|vmware|virtualbox|xen/i.test(brand),
  };
}

async function queryNvidiaSmi(): Promise<Array<{ name: string; vramBytes: number; utilization: number | null }>> {
  if (Date.now() < nvidiaSmiMissingUntil) return [];
  try {
    const { stdout } = await execFileAsync(
      "nvidia-smi",
      ["--query-gpu=name,memory.total,utilization.gpu", "--format=csv,noheader,nounits"],
      { timeout: 2000, windowsHide: true },
    );
    return stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name, mem, util] = line.split(",").map((s) => s.trim());
        const memMb = Number(mem);
        const utilNum = Number(util);
        return {
          name: name || "NVIDIA GPU",
          vramBytes: Number.isFinite(memMb) ? memMb * MB : 0,
          utilization: Number.isFinite(utilNum) ? utilNum : null,
        };
      });
  } catch {
    // Remember for a short time so every metrics poll does not spawn a failing process.
    nvidiaSmiMissingUntil = Date.now() + 60_000;
    return [];
  }
}

function nvidiaHardwareSnapshot(): Array<{ name: string; vramBytes: number; utilization: number | null }> {
  return nvidiaSnapshot;
}
let nvidiaSnapshot: Array<{ name: string; vramBytes: number; utilization: number | null }> = [];

function gpuNameFromBackend(type: BackendInfo["type"]): { name: string; vendor: string } {
  if (type === "metal") return { name: "Apple GPU (Metal)", vendor: "Apple" };
  if (type === "cuda") return { name: "NVIDIA GPU (CUDA)", vendor: "NVIDIA" };
  if (type === "vulkan") return { name: "GPU (Vulkan)", vendor: "Unknown" };
  return { name: "", vendor: "" };
}

function estimateIntegrated(vendor: string, model: string): boolean {
  const text = `${vendor} ${model}`.toLowerCase();
  if (text.includes("nvidia")) return false;
  if (/(radeon\s+(rx|pro)|arc\s+a\d|arc\s+b\d)/i.test(text)) return false;
  return /intel|apple|uhd|iris|vega|radeon graphics|mali|adreno/.test(text);
}

function classifyOsPlatform(platform: NodeJS.Platform): HardwareInfo["platform"] {
  if (platform === "linux" || platform === "darwin" || platform === "win32") return platform;
  return "other";
}

function tierLabel(tier: HardwareInfo["tier"]): string {
  switch (tier) {
    case "2gb":
      return "2 GB RAM class";
    case "4gb":
      return "4 GB RAM class";
    case "8gb":
      return "8 GB RAM class";
    case "16gb":
      return "16 GB RAM class";
    default:
      return "32 GB+ RAM class";
  }
}

/** Small, honest storage speed probe: write 16 MiB, fsync it, read it back, delete it. */
async function measureStorageWrite(modelsDir: string): Promise<number | null> {
  const size = 16 * MB;
  const chunk = Buffer.alloc(1 * MB);
  for (let i = 0; i < chunk.length; i += 4096) chunk.writeUInt32LE((i * 2654435761) >>> 0, i);
  const file = path.join(modelsDir, `.lightllm-speedtest-${process.pid}-${Date.now()}.tmp`);
  let fd: number | null = null;
  try {
    fs.mkdirSync(modelsDir, { recursive: true });
    fd = fs.openSync(file, "w");
    const start = process.hrtime.bigint();
    for (let written = 0; written < size; written += chunk.length) {
      fs.writeSync(fd, chunk, 0, chunk.length, written);
    }
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    const elapsedSec = Number(process.hrtime.bigint() - start) / 1e9;
    const mbps = size / MB / Math.max(0.0001, elapsedSec);
    return Math.min(20000, mbps);
  } catch {
    return null;
  } finally {
    if (fd != null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    try { fs.unlinkSync(file); } catch { /* ignore */ }
  }
}

function quickStorage(modelsDir: string, hardware: HardwareInfo | null): StorageInfo {
  let freeBytes = 0;
  let totalBytes = 0;
  try {
    fs.mkdirSync(modelsDir, { recursive: true });
    const st = fs.statfsSync(modelsDir);
    totalBytes = Number(st.blocks) * Number(st.bsize);
    freeBytes = Number(st.bavail) * Number(st.bsize);
  } catch {
    // Leave zeros; the UI shows "unknown".
  }
  const cached = storageCache.get(modelsDir);
  if (cached) return { ...cached.data, freeBytes, totalBytes };
  return {
    modelsPath: modelsDir,
    freeBytes,
    totalBytes,
    type: "unknown",
    typeLabel: "Storage (speed not measured)",
    measuredWriteMBps: null,
    estimatedReadMBps: 400,
    measuredAt: null,
  };
}

async function probeStorage(modelsDir: string, allowMeasure: boolean): Promise<StorageCacheEntry> {
  const now = Date.now();
  const existing = storageCache.get(modelsDir);
  if (existing && existing.measured && now - existing.at < STORAGE_TTL_MS) return existing;
  if (!allowMeasure) {
    const quick = quickStorage(modelsDir, null);
    return { at: existing?.at ?? 0, data: quick, measured: false };
  }
  const inFlight = storageInFlight.get(modelsDir);
  if (inFlight) return inFlight;

  const job = (async (): Promise<StorageCacheEntry> => {
    let measuredWriteMBps: number | null = null;
    try {
      measuredWriteMBps = await measureStorageWrite(modelsDir);
    } catch {
      measuredWriteMBps = null;
    }
    const quick = quickStorage(modelsDir, null);

    // Physical disk hints from the OS. On virtual machines these labels describe the
    // virtual disk, not the real hardware, so ignore them when a hypervisor is present.
    let hint: "nvme" | "ssd" | "hdd" | null = null;
    let isVirtual = false;
    try {
      const cpu = await si.cpu();
      isVirtual = /hypervisor/i.test(String(cpu.flags ?? "")) || /kvm|qemu|vmware|virtualbox|xen|bochs/i.test(`${cpu.manufacturer} ${cpu.brand} ${cpu.model}`);
      if (!isVirtual) {
        const blocks = await si.blockDevices();
        const types = blocks.flatMap((b) => [String((b as { physical?: string }).physical ?? ""), String((b as { interfaceType?: string }).interfaceType ?? ""), String((b as { name?: string }).name ?? "")]).join(" ").toLowerCase();
        if (types.includes("nvme")) hint = "nvme";
        else if (types.includes("ssd")) hint = "ssd";
        else if (types.includes("hdd") || types.includes("rotational")) hint = "hdd";
      }
    } catch {
      // hints are optional
    }

    const write = measuredWriteMBps;
    let type: StorageInfo["type"] = "unknown";
    let read = 400;
    if (hint === "nvme" || (write != null && write >= 900)) {
      type = "nvme";
      read = Math.max(1800, (write ?? 0) * 1.5);
    } else if (hint === "hdd" || (write != null && write < 80 && hint !== "ssd")) {
      type = "hdd";
      read = Math.max(60, (write ?? 100) * 1.2);
    } else if (write != null && write >= 200) {
      type = "ssd";
      read = Math.max(450, write * 2);
    } else if (hint === "ssd" || (write != null && write >= 80)) {
      type = "ssd";
      read = Math.max(280, (write ?? 200) * 2.5);
    } else if (write != null) {
      type = "unknown";
      read = Math.max(120, write * 2);
    } else {
      type = "unknown";
      read = 350;
    }
    read = Math.min(12000, Math.round(read));
    const typeLabel =
      type === "nvme" ? "NVMe SSD" : type === "ssd" ? "SSD" : type === "hdd" ? "Hard disk (HDD)" : "Storage (unknown type)";
    const data: StorageInfo = {
      ...quick,
      type,
      typeLabel,
      measuredWriteMBps: write != null ? Math.round(write) : null,
      estimatedReadMBps: read,
      measuredAt: write != null ? Date.now() : null,
    };
    const entry: StorageCacheEntry = { at: Date.now(), data, measured: write != null };
    storageCache.set(modelsDir, entry);
    return entry;
  })();

  storageInFlight.set(modelsDir, job);
  try {
    return await job;
  } finally {
    storageInFlight.delete(modelsDir);
  }
}

export interface DetectHardwareOptions {
  modelsDir: string;
  force?: boolean;
  /** When false, use a cached storage probe or a quick statfs-only estimate. */
  measureStorage?: boolean;
}

export async function detectHardware(options: DetectHardwareOptions): Promise<HardwareInfo> {
  const { modelsDir, force = false, measureStorage = true } = options;
  const key = `${modelsDir}|${measureStorage ? "m" : "q"}|${backendInfo.type}|${backendInfo.buildType}`;
  const now = Date.now();
  if (!force && cachedHardware && cachedHardwareKey === key && now - cachedHardwareAt < HARDWARE_TTL_MS) {
    return cachedHardware;
  }

  const [cpuRaw, memRaw, osRaw, graphicsRaw, nvidia, storageEntry] = await Promise.all([
    si.cpu(),
    si.mem(),
    si.osInfo(),
    si.graphics().catch(() => ({ controllers: [] as Array<Record<string, unknown>> })),
    queryNvidiaSmi(),
    probeStorage(modelsDir, measureStorage),
  ]);
  nvidiaSnapshot = nvidia;

  const brand = [cpuRaw.manufacturer, cpuRaw.brand].filter(Boolean).join(" ").trim() || os.arch();
  const flags = String((cpuRaw as { flags?: string }).flags ?? "")
    .split(/\s+/)
    .filter(Boolean);
  // On Linux systeminformation exposes flags; if it does not, read /proc/cpuinfo directly.
  if (!flags.length && process.platform === "linux") {
    try {
      const txt = fs.readFileSync("/proc/cpuinfo", "utf8");
      const m = txt.match(/^flags\s*:\s*(.+)$/m);
      if (m) flags.push(...m[1].split(/\s+/));
    } catch { /* ignore */ }
  }
  const arch = osRaw.arch || os.arch();
  const threads = Math.max(1, Number(cpuRaw.cores) || os.cpus().length || 1);
  const physicalCores = Math.max(1, Number(cpuRaw.physicalCores) || threads);
  const features = cpuFeatures(flags, arch, brand);
  const cpu: CpuInfo = {
    manufacturer: cpuRaw.manufacturer || "Unknown",
    brand: cpuRaw.brand || "Unknown CPU",
    architecture: arch,
    cores: Number(cpuRaw.cores) || threads,
    physicalCores,
    threads,
    speedGhz: Number(cpuRaw.speed) || (os.cpus()[0]?.speed ?? 0) / 1000 || 0,
    flags: flags.slice(0, 80),
    features,
  };

  const totalBytes = Number(memRaw.total) || os.totalmem();
  const availableBytes = Math.max(0, Number(memRaw.available) || Number(memRaw.free) || os.freemem());
  const usedBytes = Number(memRaw.used) || Math.max(0, totalBytes - availableBytes);
  const memoryStub = { totalBytes, availableBytes } as MemoryInfo;
  const memory: MemoryInfo = {
    totalBytes,
    availableBytes,
    usedBytes,
    swapTotalBytes: Number(memRaw.swaptotal) || 0,
    swapUsedBytes: Number(memRaw.swapused) || 0,
    planningBudgetBytes: planningRamBytes({ memory: memoryStub }),
  };

  // GPUs from the OS + nvidia-smi + the backend llama.cpp actually selected.
  const gpus: GpuInfo[] = [];
  for (const c of (graphicsRaw.controllers ?? []) as Array<Record<string, unknown>>) {
    const model = String(c.model ?? c.name ?? "").trim();
    const vendor = String(c.vendor ?? "").trim();
    if (!model) continue;
    if (/virtual|remote|microsoft basic|parsec|citrix/i.test(model)) continue;
    const memMb = Number(c.memoryTotal ?? c.vram ?? 0);
    gpus.push({
      name: model,
      vendor: vendor || "Unknown",
      vramBytes: Number.isFinite(memMb) && memMb > 0 ? memMb * MB : null,
      integrated: estimateIntegrated(vendor, model),
      source: "system",
    });
  }
  for (const n of nvidia) {
    const existing = gpus.find((g) => g.name.toLowerCase() === n.name.toLowerCase());
    if (existing) {
      if (!existing.vramBytes && n.vramBytes) existing.vramBytes = n.vramBytes;
      existing.source = "nvidia-smi";
    } else {
      gpus.push({ name: n.name, vendor: "NVIDIA", vramBytes: n.vramBytes || null, integrated: false, source: "nvidia-smi" });
    }
  }
  if (backendInfo.type !== "cpu" && backendInfo.type !== "unknown") {
    const pseudo = gpuNameFromBackend(backendInfo.type);
    if (!gpus.some((g) => g.name.includes(pseudo.name.split(" (")[0]) || (backendInfo.type === "metal" && g.vendor === "Apple"))) {
      gpus.push({ name: pseudo.name, vendor: pseudo.vendor, vramBytes: null, integrated: backendInfo.type === "metal", source: "backend" });
    }
  }

  const tier = ramTier(totalBytes);
  const hardware: HardwareInfo = {
    detectedAt: Date.now(),
    platform: classifyOsPlatform(osRaw.platform as NodeJS.Platform),
    os: {
      platform: osRaw.platform,
      distro: osRaw.distro || osRaw.platform,
      release: osRaw.release || "",
      arch,
      hostname: osRaw.hostname || os.hostname(),
    },
    cpu,
    memory,
    gpus,
    backend: backendInfo,
    storage: storageEntry.data,
    tier,
    tierLabel: tierLabel(tier),
  };
  cachedHardware = hardware;
  cachedHardwareKey = key;
  cachedHardwareAt = Date.now();
  return hardware;
}

/** Latest GPU utilization snapshot. Returns null when the GPU does not expose utilization. */
async function readGpuUtilization(hardware: HardwareInfo): Promise<SystemMetrics["gpu"]> {
  const gpu = hardware.gpus[0];
  const label = gpu ? gpu.name : hardware.backend.type === "cpu" ? "CPU inference" : "No GPU detected";
  const nvidia = await queryNvidiaSmi();
  if (nvidia.length) {
    nvidiaSnapshot = nvidia;
    return {
      available: true,
      label: nvidia[0].name,
      usagePercent: nvidia[0].utilization,
      vramUsedBytes: null,
      vramTotalBytes: nvidia[0].vramBytes || gpu?.vramBytes || null,
    };
  }
  if (gpu) {
    // systeminformation can report utilization for some AMD/Intel drivers.
    let util: number | null = null;
    try {
      const g = await si.graphics();
      const match = g.controllers?.find((c) => c.model === gpu.name) ?? g.controllers?.[0];
      const u = Number((match as { utilizationGpu?: number } | undefined)?.utilizationGpu);
      if (Number.isFinite(u) && u >= 0) util = u;
    } catch { /* ignore */ }
    return {
      available: true,
      label,
      usagePercent: util,
      vramUsedBytes: null,
      vramTotalBytes: gpu.vramBytes,
    };
  }
  return { available: false, label, usagePercent: null, vramUsedBytes: null, vramTotalBytes: null };
}

// CPU usage is computed from os.cpus() deltas so polling stays cheap.
let prevCpuSnapshot: { idle: number; total: number } | null = null;
function readCpuUsage(): number {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  const prev = prevCpuSnapshot;
  prevCpuSnapshot = { idle, total };
  if (!prev) return 0;
  const idleDelta = idle - prev.idle;
  const totalDelta = total - prev.total;
  if (totalDelta <= 0) return 0;
  return Math.max(0, Math.min(100, (1 - idleDelta / totalDelta) * 100));
}

export async function getLiveSystemMetrics(hardware: HardwareInfo): Promise<SystemMetrics> {
  const [mem, io, gpu] = await Promise.all([
    si.mem().catch(() => null),
    si.disksIO().catch(() => null),
    readGpuUtilization(hardware).catch((): SystemMetrics["gpu"] => ({
      available: false,
      label: "Unavailable",
      usagePercent: null,
      vramUsedBytes: null,
      vramTotalBytes: null,
    })),
  ]);
  const total = hardware.memory.totalBytes;
  const availableBytes = mem ? Math.max(0, Number(mem.available) || 0) : hardware.memory.availableBytes;
  const usedBytes = Math.max(0, total - availableBytes);
  const read = Number((io as { rIO_sec?: number | null } | null)?.rIO_sec);
  const write = Number((io as { wIO_sec?: number | null } | null)?.wIO_sec);
  const storage = quickStorage(hardware.storage.modelsPath, hardware);
  return {
    timestamp: Date.now(),
    memory: {
      totalBytes: total,
      usedBytes,
      availableBytes,
      usagePercent: total > 0 ? Math.min(100, (usedBytes / total) * 100) : 0,
    },
    cpu: { usagePercent: readCpuUsage(), cores: hardware.cpu.threads },
    gpu,
    disk: {
      freeBytes: storage.freeBytes,
      totalBytes: storage.totalBytes,
      usagePercent: storage.totalBytes > 0 ? Math.min(100, ((storage.totalBytes - storage.freeBytes) / storage.totalBytes) * 100) : 0,
      readMBps: Number.isFinite(read) ? read / MB : null,
      writeMBps: Number.isFinite(write) ? write / MB : null,
      typeLabel: hardware.storage.typeLabel,
    },
  };
}

/** Current free bytes on the models volume, used before starting a download. */
export function freeDiskBytes(modelsDir: string): number {
  try {
    fs.mkdirSync(modelsDir, { recursive: true });
    const st = fs.statfsSync(modelsDir);
    return Number(st.bavail) * Number(st.bsize);
  } catch {
    return 0;
  }
}

/** Test seam: clear caches between tests. */
export function clearHardwareCaches(): void {
  cachedHardware = null;
  cachedHardwareAt = 0;
  cachedHardwareKey = "";
  storageCache.clear();
  prevCpuSnapshot = null;
  nvidiaSnapshot = [];
}

export function getMeasuredStorage(modelsDir: string): StorageInfo | null {
  return storageCache.get(modelsDir)?.data ?? null;
}
