import type { GridCoord } from './grid';

export type PropKind = 'wall' | 'tree' | 'rock' | 'pillar' | 'torch';

export type MapTheme = 'outskirts' | 'mine' | 'demon_hall';

export interface PropPlacement {
  readonly kind: PropKind;
  readonly pos: GridCoord;
  readonly scale?: number;
  readonly rotationY?: number;
  /** 是否阻挡网格行走 */
  readonly blocksMovement: boolean;
}

export interface SpawnZoneConfig {
  readonly id: string;
  readonly label: string;
  readonly center: GridCoord;
  readonly radius: number;
  readonly monsterTemplateId: string;
  readonly maxCount: number;
}

export interface PortalConfig {
  readonly id: string;
  readonly label: string;
  readonly pos: GridCoord;
  readonly targetMapId: string;
  readonly targetSpawn: GridCoord;
  readonly minLevel: number;
  readonly colorHex: number;
}

export interface MapConfig {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly theme: MapTheme;
  readonly recommendedLevel: string;
  readonly width: number;
  readonly height: number;
  readonly playerSpawn: GridCoord;
  readonly safeZoneCenter: GridCoord;
  readonly safeZoneRadius: number;
  readonly props: readonly PropPlacement[];
  readonly spawnZones: readonly SpawnZoneConfig[];
  readonly portals: readonly PortalConfig[];
}
