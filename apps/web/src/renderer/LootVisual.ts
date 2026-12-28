import * as THREE from 'three';
import {
  QUALITY_COLOR_HEX,
  TILE_SIZE,
  type GroundLootSnapshot,
} from '@chuanqi/shared';

/**
 * 地面掉落物与品质冲天光柱（白/绿/蓝/紫/橙）
 */
export class LootVisual {
  public readonly snapshot: GroundLootSnapshot;
  public readonly root = new THREE.Group();
  public readonly pickMesh: THREE.Mesh;

  private readonly beamMat: THREE.MeshBasicMaterial | null;
  private readonly boxMesh: THREE.Mesh;
  private ageSec = 0;

  constructor(snapshot: GroundLootSnapshot) {
    this.snapshot = snapshot;
    const color = QUALITY_COLOR_HEX[snapshot.quality];
    const isRare = snapshot.quality === 'blue' || snapshot.quality === 'purple' || snapshot.quality === 'orange';

    // 地面战利品盒体
    const boxSize = snapshot.kind === 'gold' ? 0.28 : 0.38;
    const boxMat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: isRare ? 0.6 : 0.25,
      roughness: 0.35,
      metalness: 0.6,
    });
    this.boxMesh = new THREE.Mesh(new THREE.OctahedronGeometry(boxSize, 0), boxMat);
    this.boxMesh.position.y = 0.28;
    this.root.add(this.boxMesh);

    // 绿装以上触发冲天品质光柱（紫/橙更高更醒目）
    if (snapshot.quality !== 'white') {
      const beamHeight =
        snapshot.quality === 'orange'
          ? 7.5
          : snapshot.quality === 'purple'
          ? 6.0
          : snapshot.quality === 'blue'
          ? 4.4
          : 2.8;
      const beamRadius = snapshot.quality === 'orange' ? 0.22 : 0.14;
      this.beamMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: isRare ? 0.45 : 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(beamRadius * 0.45, beamRadius, beamHeight, 10, 1, true),
        this.beamMat
      );
      beam.position.y = beamHeight / 2;
      this.root.add(beam);
    } else {
      this.beamMat = null;
    }

    // 简化点选包围盒
    this.pickMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 1.4, 1.1),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.pickMesh.position.y = 0.7;
    this.pickMesh.userData = { pickKind: 'loot', lootId: snapshot.lootId };
    this.root.add(this.pickMesh);

    this.root.position.set(
      (snapshot.pos.x + 0.5) * TILE_SIZE,
      0,
      (snapshot.pos.y + 0.5) * TILE_SIZE
    );
  }

  public update(dtSec: number): void {
    this.ageSec += dtSec;
    this.boxMesh.rotation.y += dtSec * 2.2;
    this.boxMesh.position.y = 0.28 + Math.sin(this.ageSec * 4) * 0.06;
    if (this.beamMat) {
      const base = this.snapshot.quality === 'orange' ? 0.5 : 0.36;
      this.beamMat.opacity = base + Math.sin(this.ageSec * 5) * 0.1;
    }
  }

  public getLabelWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.root.position.x, 0.85, this.root.position.z);
  }
}
