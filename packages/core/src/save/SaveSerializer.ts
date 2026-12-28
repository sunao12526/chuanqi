import {
  SAVE_SCHEMA_VERSION,
  type SavePlayerState,
  type SaveSnapshot,
} from '@chuanqi/shared';

/**
 * 纯 JS 确定性 FNV-1a 64-bit(双 32-bit 拼接) 完整性摘要，零浏览器加密 API 依赖
 */
export function computeSaveChecksum(payload: Omit<SaveSnapshot, 'checksum'>): string {
  const serialized = JSON.stringify({
    schemaVersion: payload.schemaVersion,
    savedAt: payload.savedAt,
    mapId: payload.mapId,
    player: payload.player,
  });

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < serialized.length; i++) {
    const ch = serialized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function createSignedSnapshot(
  mapId: string,
  player: SavePlayerState,
  savedAt = Date.now()
): SaveSnapshot {
  const base: Omit<SaveSnapshot, 'checksum'> = {
    schemaVersion: SAVE_SCHEMA_VERSION,
    savedAt,
    mapId,
    player,
  };
  return {
    ...base,
    checksum: computeSaveChecksum(base),
  };
}

export function verifySaveSnapshot(raw: unknown): raw is SaveSnapshot {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Partial<SaveSnapshot>;
  if (typeof candidate.schemaVersion !== 'number' || candidate.schemaVersion < 1) return false;
  if (typeof candidate.savedAt !== 'number' || !Number.isFinite(candidate.savedAt)) return false;
  if (typeof candidate.mapId !== 'string' || !candidate.mapId) return false;
  if (typeof candidate.checksum !== 'string' || candidate.checksum.length !== 16) return false;
  if (!candidate.player || typeof candidate.player !== 'object') return false;

  const expected = computeSaveChecksum({
    schemaVersion: candidate.schemaVersion,
    savedAt: candidate.savedAt,
    mapId: candidate.mapId,
    player: candidate.player,
  });
  return expected === candidate.checksum;
}

/**
 * 向后兼容版本迁移补全（保障未来版本新增字段时老存档永不失效）
 */
export function migrateSaveSnapshot(snapshot: SaveSnapshot): SaveSnapshot {
  const p = snapshot.player;
  const normalizedPlayer: SavePlayerState = {
    name: typeof p.name === 'string' && p.name.length > 0 ? p.name : '落霞战神',
    level: Math.max(1, Math.floor(p.level ?? 1)),
    exp: Math.max(0, Math.floor(p.exp ?? 0)),
    nextLevelExp: Math.max(100, Math.floor(p.nextLevelExp ?? 100)),
    hp: Math.max(1, Math.floor(p.hp ?? 300)),
    mp: Math.max(0, Math.floor(p.mp ?? 100)),
    pos: {
      x: Math.floor(p.pos?.x ?? 24),
      y: Math.floor(p.pos?.y ?? 24),
    },
    gold: Math.max(0, Math.floor(p.gold ?? 0)),
    potions: Math.max(0, Math.floor(p.potions ?? 3)),
    killCount: Math.max(0, Math.floor(p.killCount ?? 0)),
    lootFilterQuality: p.lootFilterQuality ?? 'white',
    equipped: p.equipped ? { ...p.equipped } : {},
    bag: Array.isArray(p.bag) ? [...p.bag] : [],
  };

  if (snapshot.schemaVersion === SAVE_SCHEMA_VERSION) {
    return { ...snapshot, player: normalizedPlayer };
  }

  return createSignedSnapshot(snapshot.mapId, normalizedPlayer, snapshot.savedAt);
}
