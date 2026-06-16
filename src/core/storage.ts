import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { createId } from "./ids.js";
import { assertInsideRoot, rootPath } from "./paths.js";

export async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return fallback;
    }
    throw error;
  }
}

export async function writeJsonFile(root: string, filePath: string, value: unknown): Promise<void> {
  assertInsideRoot(root, filePath);
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${createId("tmp")}.tmp`;
  await writeFile(tmpPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(tmpPath, filePath);
}

export class JsonDocumentStore<T> {
  constructor(
    private readonly root: string,
    private readonly filePath: string,
    private readonly fallback: T,
  ) {}

  async read(): Promise<T> {
    return readJsonFile<T>(this.filePath, this.fallback);
  }

  async write(value: T): Promise<void> {
    await writeJsonFile(this.root, this.filePath, value);
  }
}

export class JsonCollectionStore<T extends { id: string }> {
  private readonly directory: string;

  constructor(
    private readonly root: string,
    directoryName: string,
  ) {
    this.directory = rootPath(root, directoryName);
  }

  pathFor(id: string): string {
    const safeId = id.replace(/[^a-zA-Z0-9_.-]/g, "_");
    const target = path.join(this.directory, `${safeId}.json`);
    assertInsideRoot(this.root, target);
    return target;
  }

  async put(record: T): Promise<T> {
    await writeJsonFile(this.root, this.pathFor(record.id), record);
    return record;
  }

  async get(id: string): Promise<T | null> {
    const value = await readJsonFile<T | null>(this.pathFor(id), null);
    return value;
  }

  async list(): Promise<T[]> {
    try {
      const entries = await readdir(this.directory, { withFileTypes: true });
      const records: T[] = [];
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith(".json")) {
          continue;
        }
        const target = path.join(this.directory, entry.name);
        assertInsideRoot(this.root, target);
        records.push(JSON.parse(await readFile(target, "utf8")) as T);
      }
      return records.sort((a, b) => a.id.localeCompare(b.id));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return [];
      }
      throw error;
    }
  }
}
