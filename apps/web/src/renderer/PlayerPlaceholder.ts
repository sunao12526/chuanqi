import * as THREE from 'three';
import { DIR8_OFFSETS, TILE_SIZE, type Direction8, type GridCoord } from '@chuanqi/shared';

/**
 * 阶段一主角灰盒低模占位（身高约 1.75m，脚底归零）
 * 预置标准右手武器挂点（weaponSocket），供阶段三实时换装直接挂载武器模型
 */
export class PlayerPlaceholder {
  public readonly root = new THREE.Group();
  public readonly weaponSocket = new THREE.Object3D();

  private readonly startPos = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();
  private moveElapsedMs = 0;
  private moveDurationMs = 0;
  private isMoving = false;
  private bobTime = 0;

  private readonly bodyGroup = new THREE.Group();

  constructor(spawn: GridCoord) {
    this.root.add(this.bodyGroup);

    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x7c2d2d,
      roughness: 0.45,
      metalness: 0.55,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xa8b2bd,
      roughness: 0.3,
      metalness: 0.8,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xd9b38c,
      roughness: 0.75,
    });

    // 躯干战甲
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.38), armorMat);
    torso.position.y = 0.96;
    torso.castShadow = true;
    this.bodyGroup.add(torso);

    // 护肩
    const leftPauldron = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), steelMat);
    leftPauldron.position.set(-0.38, 1.24, 0);
    leftPauldron.castShadow = true;
    this.bodyGroup.add(leftPauldron);

    const rightPauldron = leftPauldron.clone();
    rightPauldron.position.x = 0.38;
    this.bodyGroup.add(rightPauldron);

    // 头部与头盔
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), skinMat);
    head.position.y = 1.54;
    head.castShadow = true;
    this.bodyGroup.add(head);

    const helm = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.24, 6), steelMat);
    helm.position.y = 1.78;
    helm.castShadow = true;
    this.bodyGroup.add(helm);

    // 腿部底座
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.3), steelMat);
    legs.position.y = 0.28;
    legs.castShadow = true;
    this.bodyGroup.add(legs);

    // 右手武器挂点 + 初始铁剑占位
    this.weaponSocket.name = 'RightHandWeaponSocket';
    this.weaponSocket.position.set(0.45, 0.86, 0.24);
    this.bodyGroup.add(this.weaponSocket);

    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 1.15, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xd4d8de, roughness: 0.22, metalness: 0.9 })
    );
    blade.position.set(0, 0.45, 0.12);
    blade.rotation.x = Math.PI * 0.18;
    blade.castShadow = true;
    this.weaponSocket.add(blade);

    const p = this.gridToWorld(spawn);
    this.root.position.copy(p);
    this.startPos.copy(p);
    this.targetPos.copy(p);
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
    const angle = Math.atan2(offset[0], offset[1]);
    this.root.rotation.y = angle;
  }

  public update(dtSec: number): void {
    if (this.isMoving) {
      this.moveElapsedMs += dtSec * 1000;
      const t = Math.min(1, this.moveElapsedMs / this.moveDurationMs);
      this.root.position.lerpVectors(this.startPos, this.targetPos, t);

      // 跑动起伏反馈
      this.bobTime += dtSec * 14;
      this.bodyGroup.position.y = Math.abs(Math.sin(this.bobTime)) * 0.1;

      if (t >= 1) {
        this.isMoving = false;
        this.bodyGroup.position.y = 0;
      }
    } else {
      // 待机微弱呼吸感
      this.bobTime += dtSec * 2.5;
      this.bodyGroup.position.y = Math.sin(this.bobTime) * 0.025;
    }
  }

  public getHeadWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.root.position.x, this.root.position.y + 2.15, this.root.position.z);
  }

  private gridToWorld(coord: GridCoord): THREE.Vector3 {
    return new THREE.Vector3((coord.x + 0.5) * TILE_SIZE, 0, (coord.y + 0.5) * TILE_SIZE);
  }
}
