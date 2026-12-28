import * as THREE from 'three';
import { TILE_SIZE, type GridCoord, type SkillId } from '@chuanqi/shared';

interface ActiveVfx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  ageSec: number;
  maxAgeSec: number;
  growScale: number;
}

/**
 * 技能网格范围特效管理器（普攻刀光 / 半月弯刀扇形 / 烈火剑法火柱）
 */
export class SkillVfxManager {
  private readonly scene: THREE.Scene;
  private readonly items: ActiveVfx[] = [];
  private readonly tileGeo: THREE.PlaneGeometry;
  private readonly pillarGeo: THREE.CylinderGeometry;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.tileGeo = new THREE.PlaneGeometry(TILE_SIZE * 0.88, TILE_SIZE * 0.88);
    this.tileGeo.rotateX(-Math.PI / 2);
    this.pillarGeo = new THREE.CylinderGeometry(0.35, 0.65, 3.6, 10, 1, true);
  }

  public spawnSkillEffect(skillId: SkillId, affectedTiles: readonly GridCoord[]): void {
    const color =
      skillId === 'fire_sword'
        ? 0xff5a1f
        : skillId === 'half_moon'
        ? 0x38bdf8
        : 0xf8e7c2;

    for (const tile of affectedTiles) {
      const wx = (tile.x + 0.5) * TILE_SIZE;
      const wz = (tile.y + 0.5) * TILE_SIZE;

      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });

      const mesh =
        skillId === 'fire_sword'
          ? new THREE.Mesh(this.pillarGeo, mat)
          : new THREE.Mesh(this.tileGeo, mat);

      mesh.position.set(wx, skillId === 'fire_sword' ? 1.8 : 0.08, wz);
      this.scene.add(mesh);

      this.items.push({
        mesh,
        mat,
        ageSec: 0,
        maxAgeSec: skillId === 'fire_sword' ? 0.42 : 0.28,
        growScale: skillId === 'half_moon' ? 1.25 : 1.1,
      });
    }
  }

  public update(dtSec: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i]!;
      item.ageSec += dtSec;
      const t = item.ageSec / item.maxAgeSec;
      if (t >= 1) {
        this.scene.remove(item.mesh);
        item.mat.dispose();
        this.items.splice(i, 1);
        continue;
      }
      item.mat.opacity = (1 - t) * 0.75;
      const s = 0.85 + t * (item.growScale - 0.85);
      item.mesh.scale.set(s, 1, s);
    }
  }

  public dispose(): void {
    for (const item of this.items) {
      this.scene.remove(item.mesh);
      item.mat.dispose();
    }
    this.items.length = 0;
    this.tileGeo.dispose();
    this.pillarGeo.dispose();
  }
}
