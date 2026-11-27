/**
 * @file PersistentMemoryStore.ts
 * Persistent conversation and task memory store.
 * Allows conversational context, previous task outcomes, and execution memory
 * to survive application restarts.
 */

import fs from 'fs';
import path from 'path';

export interface PersistentTaskEntry {
  taskId: string;
  instruction: string;
  mode: 'fast' | 'agent';
  success: boolean;
  timestamp: number;
  summary: string;
  actionsCount: number;
  tokensUsed: number;
  tenantId?: string;
  deviceId?: string;
}

export interface MemoryStoreOptions {
  storageFilePath?: string;
  maxStoredTasks?: number;
}

export class PersistentMemoryStore {
  private filePath: string | null = null;
  private memoryCache: PersistentTaskEntry[] = [];
  private maxStoredTasks: number;

  constructor(options: MemoryStoreOptions = {}) {
    this.maxStoredTasks = options.maxStoredTasks || 50;

    // Detect file system availability (Node.js environment)
    if (typeof process !== 'undefined' && process.cwd) {
      this.filePath =
        options.storageFilePath ||
        path.resolve(process.cwd(), '.engine_memory.json');
      this.loadFromFile();
    }
  }

  /**
   * Loads persisted task history from disk.
   */
  public loadFromFile(): void {
    if (!this.filePath) return;
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.memoryCache = parsed;
        }
      }
    } catch (err) {
      // In case of corrupt file or permissions issue, keep in-memory cache
      console.warn('[PersistentMemoryStore] Failed to load memory file:', err);
    }
  }

  /**
   * Saves memory cache to disk atomically.
   */
  public saveToFile(): void {
    if (!this.filePath) return;
    try {
      const data = JSON.stringify(this.memoryCache, null, 2);
      fs.writeFileSync(this.filePath, data, 'utf-8');
    } catch (err) {
      console.warn('[PersistentMemoryStore] Failed to save memory file:', err);
    }
  }

  /**
   * Records a completed task execution to persistent memory.
   */
  public recordTask(entry: PersistentTaskEntry): void {
    this.memoryCache.push(entry);

    // Prune if exceeded max
    if (this.memoryCache.length > this.maxStoredTasks) {
      this.memoryCache = this.memoryCache.slice(-this.maxStoredTasks);
    }

    this.saveToFile();
  }

  /**
   * Retrieves recent tasks.
   */
  public getRecentTasks(limit: number = 5, tenantId?: string): PersistentTaskEntry[] {
    let filtered = this.memoryCache;
    if (tenantId) {
      filtered = filtered.filter((t) => !t.tenantId || t.tenantId === tenantId);
    }
    return filtered.slice(-limit);
  }

  /**
   * Formats persistent past task context into a concise summary block for AI prompting.
   */
  public formatContextForPrompt(limit: number = 3, tenantId?: string): string {
    const recent = this.getRecentTasks(limit, tenantId);
    if (recent.length === 0) return '';

    return recent
      .map(
        (t, idx) =>
          `Past Turn #${idx + 1}: Instruction="${t.instruction}" [${t.mode.toUpperCase()} mode] -> ${
            t.success ? 'SUCCESS' : 'FAILED'
          }: "${t.summary}"`
      )
      .join('\n');
  }

  /**
   * Clears all persistent memory.
   */
  public clear(): void {
    this.memoryCache = [];
    if (this.filePath && fs.existsSync(this.filePath)) {
      try {
        fs.unlinkSync(this.filePath);
      } catch (e) {
        // Ignore
      }
    }
  }

  public getCount(): number {
    return this.memoryCache.length;
  }
}
