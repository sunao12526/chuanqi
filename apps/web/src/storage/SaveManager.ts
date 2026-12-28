import Dexie, { type Table } from 'dexie';
import type { SaveSnapshot } from '@chuanqi/shared';
import { verifySaveSnapshot } from '@chuanqi/core';

const ROLLING_SLOT_COUNT = 3;

export interface RollingSaveRecord {
  slotId: number; // 0, 1, 2
  savedAt: number;
  snapshot: SaveSnapshot;
}

interface SaveMetaRecord {
  key: 'activeSlot';
  slotId: number;
}

class ChuanqiSaveDB extends Dexie {
  public saves!: Table<RollingSaveRecord, number>;
  public meta!: Table<SaveMetaRecord, string>;

  constructor() {
    super('ChuanqiWebSaveDB');
    this.version(1).stores({
      saves: 'slotId, savedAt',
      meta: 'key',
    });
  }
}

export interface SaveSlotSummary {
  slotId: number;
  savedAt: number;
  level: number;
  gold: number;
  bagCount: number;
  valid: boolean;
  isActive: boolean;
}

/**
 * 本地 IndexedDB 存档管理器（Dexie.js）：
 * - 维护 3 份循环滚动快照，写入成功后再切换主指针，防止异常中断坏档
 * - 读档时自动校验完整性摘要，主槽位损坏时自动回退至最近有效快照
 * - 支持手动导出带校验摘要的 .json 备份文件与安全导入恢复
 */
export class SaveManager {
  private readonly db = new ChuanqiSaveDB();

  public async saveRollingSnapshot(snapshot: SaveSnapshot): Promise<number> {
    const activeMeta = await this.db.meta.get('activeSlot');
    const nextSlot = activeMeta ? (activeMeta.slotId + 1) % ROLLING_SLOT_COUNT : 0;

    await this.db.transaction('rw', this.db.saves, this.db.meta, async () => {
      await this.db.saves.put({
        slotId: nextSlot,
        savedAt: snapshot.savedAt,
        snapshot,
      });
      await this.db.meta.put({ key: 'activeSlot', slotId: nextSlot });
    });

    return nextSlot;
  }

  /**
   * 优先读取主槽位；若校验失败则自动按时间倒序回退至最近一份有效滚动快照
   */
  public async loadLatestValidSnapshot(): Promise<{
    snapshot: SaveSnapshot;
    slotId: number;
    recoveredFromFallback: boolean;
  } | null> {
    const activeMeta = await this.db.meta.get('activeSlot');
    const allRecords = await this.db.saves.toArray();
    if (allRecords.length === 0) return null;

    if (activeMeta !== undefined) {
      const primary = allRecords.find((r) => r.slotId === activeMeta.slotId);
      if (primary && verifySaveSnapshot(primary.snapshot)) {
        return {
          snapshot: primary.snapshot,
          slotId: primary.slotId,
          recoveredFromFallback: false,
        };
      }
    }

    // 主槽位缺失或校验不通过 -> 按时间倒序回退寻找有效滚动备份
    const sorted = [...allRecords].sort((a, b) => b.savedAt - a.savedAt);
    for (const rec of sorted) {
      if (verifySaveSnapshot(rec.snapshot)) {
        await this.db.meta.put({ key: 'activeSlot', slotId: rec.slotId });
        return {
          snapshot: rec.snapshot,
          slotId: rec.slotId,
          recoveredFromFallback: true,
        };
      }
    }

    return null;
  }

  public async listSlots(): Promise<SaveSlotSummary[]> {
    const [activeMeta, records] = await Promise.all([
      this.db.meta.get('activeSlot'),
      this.db.saves.toArray(),
    ]);
    return records
      .sort((a, b) => b.savedAt - a.savedAt)
      .map((r) => ({
        slotId: r.slotId,
        savedAt: r.savedAt,
        level: r.snapshot?.player?.level ?? 1,
        gold: r.snapshot?.player?.gold ?? 0,
        bagCount: r.snapshot?.player?.bag?.length ?? 0,
        valid: verifySaveSnapshot(r.snapshot),
        isActive: activeMeta?.slotId === r.slotId,
      }));
  }

  public async clearAllSaves(): Promise<void> {
    await this.db.transaction('rw', this.db.saves, this.db.meta, async () => {
      await this.db.saves.clear();
      await this.db.meta.clear();
    });
  }

  public exportToJsonText(snapshot: SaveSnapshot): string {
    return JSON.stringify(snapshot, null, 2);
  }

  public parseAndValidateImport(jsonText: string): { ok: true; snapshot: SaveSnapshot } | { ok: false; error: string } {
    try {
      const parsed: unknown = JSON.parse(jsonText);
      if (!verifySaveSnapshot(parsed)) {
        return {
          ok: false,
          error: '存档完整性校验失败：文件可能被篡改或已损坏，已安全拦截导入。',
        };
      }
      return { ok: true, snapshot: parsed };
    } catch {
      return {
        ok: false,
        error: '存档文件格式无效（非合法 JSON），已安全拦截导入。',
      };
    }
  }
}
