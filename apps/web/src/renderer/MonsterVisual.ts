import * as THREE from 'three';
import {
  DIR8_OFFSETS,
  MONSTER_TEMPLATES,
  TILE_SIZE,
  type Direction8,
  type EntitySnapshot,
  type GridCoord,
  type MonsterAIState,
} from '@chuanqi/shared';

/**
 * 怪物 3D 低模占位视图（含独立简化点选包围盒、平滑插值位移、受击闪白）
 */
export class MonsterVisual {
  public readonly id: string;
  public readonly root = new THREE.Group();
  public readonly pickMesh: THREE.Mesh;

  public name: string;
  public hp: number;
  public maxHp: number;
  public alive: boolean;
  public aiState: MonsterAIState;
  public isElite: boolean;

  private readonly bodyMat: THREE.MeshStandardMaterial;
  private readonly startPos = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();
  private moveElapsedMs = 0;
  private moveDurationMs = 0;
  private isMoving = false;
  private hitFlashSec = 0;

  constructor(snapshot: EntitySnapshot) {
    this.id = snapshot.id;
    this.name = snapshot.name;
    this.hp = snapshot.hp;
    this.maxHp = snapshot.maxHp;
    this.alive = snapshot.alive;
    this.aiState = snapshot.aiState ?? 'idle';
    this.isElite = Boolean(snapshot.isElite);

    const tpl = snapshot.templateId ? MONSTER_TEMPLATES[snapshot.templateId] : undefined;
    const scale = tpl?.scale ?? 1.0;
    const bodyColor = tpl?.colorHex ?? 0x9ca3af;
    const accentColor = tpl?.accentHex ?? 0x991b1b;

    this.bodyMat = new THREE.MeshStandardMaterial({
      color: bodyColor,
      roughness: 0.65,
      metalness: 0.25,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: this.isElite ? 0.45 : 0.15,
      roughness: 0.5,
    });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.85, 0.42), this.bodyMat);
    torso.position.y = 0.85;
    torso.castShadow = true;
    this.root.add(torso);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), this.bodyMat);
    head.position.y = 1.5;
    head.castShadow = true;
    this.root.add(head);

    const weapon = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, 0.16), accentMat);
    weapon.position.set(0.46, 1.05, 0.24);
    weapon.rotation.x = 0.35;
    weapon.castShadow = true;
    this.root.add(weapon);

    // 简化隐形点选包围盒（避免对复杂三角面做射线检测）
    this.pickMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 2.0, 1.15),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.pickMesh.position.y = 1.0;
    this.pickMesh.userData = { pickKind: 'monster', entityId: this.id };
    this.root.add(this.pickMesh);

    this.root.scale.setScalar(scale);
    this.snapToGrid(snapshot.pos);
    this.setFacing(snapshot.facing);
  }

  public snapToGrid(coord: GridCoord): void {
    const p = this.gridToWorld(coord);
    this.root.position.copy(p);
    this.startPos.copy(p);
    this.targetPos.copy(p);
    this.isMoving = false;
  }

  public moveToGrid(to: GridCoord, facing: Direction8, durationMs: number): void {
    this.startPos.copy(this.root.position);
    this.targetPos.copy(this.gridToWorld(to));
    this.moveElapsedMs = 0;
    this.moveDurationMs = Math.max(80, durationMs);
    this.isMoving = true;
    this.setFacing(facing);
  }

  public setFacing(facing: Direction8): void {
    const offset = DIR8_OFFSETS[facing] ?? [0, 1];
    this.root.rotation.y = Math.atan2(offset[0], offset[1]);
  }

  public triggerHitFlash(): void {
    this.hitFlashSec = 0.14;
    this.bodyMat.emissive.setHex(0xffffff);
    this.bodyMat.emissiveIntensity = 0.75;
  }

  public setDead(): void {
    this.alive = false;
    this.root.visible = false;
  }

  public respawn(snapshot: EntitySnapshot): void {
    this.hp = snapshot.hp;
    this.maxHp = snapshot.maxHp;
    this.alive = true;
    this.aiState = snapshot.aiState ?? 'idle';
    this.snapToGrid(snapshot.pos);
    this.setFacing(snapshot.facing);
    this.root.visible = true;
  }

  public update(dtSec: number): void {
    if (!this.alive) return;
    if (this.isMoving) {
      this.moveElapsedMs += dtSec * 1000;
      const t = Math.min(1, this.moveElapsedMs / this.moveDurationMs);
      this.root.position.lerpVectors(this.startPos, this.targetPos, t);
      if (t >= 1) this.isMoving = false;
    }

    if (this.hitFlashSec > 0) {
      this.hitFlashSec = Math.max(0, this.hitFlashSec - dtSec);
      if (this.hitFlashSec === 0) {
        this.bodyMat.emissive.setHex(0x000000);
        this.bodyMat.emissiveIntensity = 0;
      }
    }
  }

  public getHeadWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    const h = this.isElite ? 2.45 : 2.1;
    return out.set(this.root.position.x, this.root.position.y + h, this.root.position.z);
  }

  private gridToWorld(coord: GridCoord): THREE.Vector3 {
    return new THREE.Vector3((coord.x + 0.5) * TILE_SIZE, 0, (coord.y + 0.5) * TILE_SIZE);
  }
}
