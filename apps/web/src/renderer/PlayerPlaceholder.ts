import * as THREE from 'three';
import {
  DIR8_OFFSETS,
  QUALITY_COLOR_HEX,
  TILE_SIZE,
  type Direction8,
  type GridCoord,
  type PlayerAppearance,
} from '@chuanqi/shared';

function disposeObjectTree(group: THREE.Object3D): void {
  while (group.children.length > 0) {
    const child = group.children[0]!;
    group.remove(child);
    child.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        node.geometry.dispose();
        if (Array.isArray(node.material)) {
          node.material.forEach((m) => m.dispose());
        } else {
          node.material.dispose();
        }
      }
    });
  }
}

/**
 * 主角低模占位与实时挂点换装系统（支持屠龙宝刀 / 裁决之杖 / 炼狱战斧 / 斩马刀 / 青铜剑 + 赤月战甲 + 赤金战翼）
 */
export class PlayerPlaceholder {
  public readonly root = new THREE.Group();
  public readonly weaponSocket = new THREE.Object3D();
  public readonly wingsSocket = new THREE.Object3D();

  private readonly armorMat: THREE.MeshStandardMaterial;
  private readonly pauldronMat: THREE.MeshStandardMaterial;
  private readonly startPos = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();
  private moveElapsedMs = 0;
  private moveDurationMs = 0;
  private isMoving = false;
  private bobTime = 0;
  private wingPhase = 0;
  private leftWing: THREE.Object3D | null = null;
  private rightWing: THREE.Object3D | null = null;

  private readonly bodyGroup = new THREE.Group();

  constructor(spawn: GridCoord) {
    this.root.add(this.bodyGroup);

    this.armorMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.45,
      metalness: 0.55,
    });
    this.pauldronMat = new THREE.MeshStandardMaterial({
      color: 0xa8b2bd,
      roughness: 0.3,
      metalness: 0.8,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xd9b38c,
      roughness: 0.75,
    });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.38), this.armorMat);
    torso.position.y = 0.96;
    torso.castShadow = true;
    this.bodyGroup.add(torso);

    const leftPauldron = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), this.pauldronMat);
    leftPauldron.position.set(-0.38, 1.24, 0);
    leftPauldron.castShadow = true;
    this.bodyGroup.add(leftPauldron);

    const rightPauldron = leftPauldron.clone();
    rightPauldron.position.x = 0.38;
    this.bodyGroup.add(rightPauldron);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), skinMat);
    head.position.y = 1.54;
    head.castShadow = true;
    this.bodyGroup.add(head);

    const helm = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.24, 6), this.pauldronMat);
    helm.position.y = 1.78;
    helm.castShadow = true;
    this.bodyGroup.add(helm);

    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.3), this.pauldronMat);
    legs.position.y = 0.28;
    legs.castShadow = true;
    this.bodyGroup.add(legs);

    this.weaponSocket.name = 'RightHandWeaponSocket';
    this.weaponSocket.position.set(0.45, 0.86, 0.24);
    this.bodyGroup.add(this.weaponSocket);

    this.wingsSocket.name = 'BackWingsSocket';
    this.wingsSocket.position.set(0, 1.15, -0.22);
    this.bodyGroup.add(this.wingsSocket);

    const p = this.gridToWorld(spawn);
    this.root.position.copy(p);
    this.startPos.copy(p);
    this.targetPos.copy(p);
  }

  public applyAppearance(appearance: PlayerAppearance): void {
    disposeObjectTree(this.weaponSocket);
    if (appearance.weaponTemplateId) {
      const qualityColor = appearance.weaponQuality
        ? QUALITY_COLOR_HEX[appearance.weaponQuality]
        : 0xd4d8de;
      const isGlowing =
        appearance.weaponQuality === 'blue' ||
        appearance.weaponQuality === 'purple' ||
        appearance.weaponQuality === 'orange';

      this.weaponSocket.add(
        this.buildWeaponMesh(appearance.weaponTemplateId, qualityColor, isGlowing)
      );
    }

    if (appearance.armorTemplateId === 'crimson_armor') {
      this.armorMat.color.setHex(0x6b0f1a);
      this.armorMat.metalness = 0.82;
      this.pauldronMat.color.setHex(0xf59e0b);
    } else if (appearance.armorTemplateId === 'heavy_armor') {
      this.armorMat.color.setHex(0x8c1d1d);
      this.armorMat.metalness = 0.72;
      this.pauldronMat.color.setHex(0xd4a24c);
    } else if (appearance.armorTemplateId === 'light_armor') {
      this.armorMat.color.setHex(0x526075);
      this.armorMat.metalness = 0.5;
      this.pauldronMat.color.setHex(0xa8b2bd);
    } else {
      this.armorMat.color.setHex(0x4a3f35);
      this.armorMat.metalness = 0.12;
      this.pauldronMat.color.setHex(0x6b6054);
    }

    disposeObjectTree(this.wingsSocket);
    this.leftWing = null;
    this.rightWing = null;
    if (appearance.wingsTemplateId === 'crimson_wings') {
      const wingMat = new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xea580c,
        emissiveIntensity: 0.75,
        roughness: 0.3,
        metalness: 0.6,
        side: THREE.DoubleSide,
      });
      const wingGeo = new THREE.BoxGeometry(0.95, 0.52, 0.06);

      const lw = new THREE.Mesh(wingGeo, wingMat);
      lw.position.set(-0.56, 0.12, -0.15);
      lw.rotation.set(0.15, 0.42, 0.25);
      this.wingsSocket.add(lw);

      const rw = new THREE.Mesh(wingGeo.clone(), wingMat.clone());
      rw.position.set(0.56, 0.12, -0.15);
      rw.rotation.set(0.15, -0.42, -0.25);
      this.wingsSocket.add(rw);

      this.leftWing = lw;
      this.rightWing = rw;
    }
  }

  private buildWeaponMesh(
    templateId: string,
    glowHex: number,
    isGlowing: boolean
  ): THREE.Group {
    const group = new THREE.Group();
    const handleMat = new THREE.MeshStandardMaterial({ color: 0x3b281c, roughness: 0.85 });
    const metalMat = new THREE.MeshStandardMaterial({
      color: templateId === 'dragon_slayer' ? 0xf59e0b : templateId === 'bronze_sword' ? 0xc28a4f : 0xd8dee6,
      emissive: templateId === 'dragon_slayer' ? 0xea580c : isGlowing ? glowHex : 0x000000,
      emissiveIntensity: templateId === 'dragon_slayer' ? 0.75 : isGlowing ? 0.55 : 0,
      roughness: 0.2,
      metalness: 0.92,
    });

    if (templateId === 'dragon_slayer') {
      // 屠龙宝刀：霸气厚背暗金巨刃
      const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.16), handleMat);
      hilt.position.y = 0.08;
      group.add(hilt);

      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.75, 0.34), metalMat);
      blade.position.y = 0.92;
      blade.castShadow = true;
      group.add(blade);
    } else if (templateId === 'purgatory_axe') {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.45, 6), handleMat);
      shaft.position.y = 0.52;
      group.add(shaft);

      const axeHead = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.44, 0.12), metalMat);
      axeHead.position.y = 1.05;
      axeHead.castShadow = true;
      group.add(axeHead);
    } else if (templateId === 'judgment_rod') {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 1.55, 8), handleMat);
      shaft.position.y = 0.58;
      group.add(shaft);

      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.12, 0.52, 6), metalMat);
      head.position.y = 1.25;
      head.castShadow = true;
      group.add(head);
    } else if (templateId === 'zhanma_blade') {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.45, 0.22), metalMat);
      blade.position.y = 0.6;
      blade.castShadow = true;
      group.add(blade);
    } else {
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.12), handleMat);
      guard.position.y = 0.08;
      group.add(guard);

      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.15, 0.14), metalMat);
      blade.position.y = 0.64;
      blade.castShadow = true;
      group.add(blade);
    }

    group.rotation.x = Math.PI * 0.18;
    return group;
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

  public update(dtSec: number): void {
    if (this.isMoving) {
      this.moveElapsedMs += dtSec * 1000;
      const t = Math.min(1, this.moveElapsedMs / this.moveDurationMs);
      this.root.position.lerpVectors(this.startPos, this.targetPos, t);

      this.bobTime += dtSec * 14;
      this.bodyGroup.position.y = Math.abs(Math.sin(this.bobTime)) * 0.1;

      if (t >= 1) {
        this.isMoving = false;
        this.bodyGroup.position.y = 0;
      }
    } else {
      this.bobTime += dtSec * 2.5;
      this.bodyGroup.position.y = Math.sin(this.bobTime) * 0.025;
    }

    if (this.leftWing && this.rightWing) {
      this.wingPhase += dtSec * (this.isMoving ? 9 : 3.2);
      const flap = Math.sin(this.wingPhase) * 0.14;
      this.leftWing.rotation.y = 0.42 + flap;
      this.rightWing.rotation.y = -0.42 - flap;
    }
  }

  public getHeadWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.root.position.x, this.root.position.y + 2.15, this.root.position.z);
  }

  private gridToWorld(coord: GridCoord): THREE.Vector3 {
    return new THREE.Vector3((coord.x + 0.5) * TILE_SIZE, 0, (coord.y + 0.5) * TILE_SIZE);
  }
}
