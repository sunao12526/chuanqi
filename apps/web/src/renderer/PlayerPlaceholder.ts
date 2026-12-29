import * as THREE from 'three';
import {
  DIR8_OFFSETS,
  QUALITY_COLOR_HEX,
  TILE_SIZE,
  type Direction8,
  type GridCoord,
  type PlayerAppearance,
} from '@chuanqi/shared';
import type { AssetManager, ClonedRiggedInstance, LoadedCharacterAsset } from './AssetManager';

const HERO_MODEL_URL = '/assets/models/hero.glb';
const WEAPON_MODEL_URL = '/assets/models/weapon_hero.glb';
const TARGET_HERO_HEIGHT = 1.78;
const TARGET_WEAPON_LENGTH = 1.38;

function disposeProceduralTree(group: THREE.Object3D): void {
  while (group.children.length > 0) {
    const child = group.children[0]!;
    group.remove(child);
    if (child.userData.sharedAsset) {
      // 仅释放实例克隆材质，保留 AssetManager 缓存的共享几何体与贴图
      child.traverse((node) => {
        if (node instanceof THREE.Mesh && node.userData.clonedMat) {
          if (Array.isArray(node.material)) {
            node.material.forEach((m) => m.dispose());
          } else {
            node.material.dispose();
          }
        }
      });
      continue;
    }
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
 * 主角 3D 视图与实时挂点换装系统：
 * - 自动加载 public/assets/models/hero.glb 与 weapon_hero.glb 并自适应标准化身高与武器长度
 * - 未压缩/无骨骼动画阶段自动启用程序化呼吸、奔跑起伏与挥砍弧线动画
 * - 后续替换为绑骨动画版 GLB 后自动切换为 AnimationMixer 骨骼驱动
 */
export class PlayerPlaceholder {
  public readonly root = new THREE.Group();
  public readonly weaponSocket = new THREE.Object3D();
  public readonly wingsSocket = new THREE.Object3D();

  private readonly bodyGroup = new THREE.Group();
  private readonly placeholderBody = new THREE.Group();
  private readonly armorMat: THREE.MeshStandardMaterial;
  private readonly pauldronMat: THREE.MeshStandardMaterial;

  private readonly startPos = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();
  private moveElapsedMs = 0;
  private moveDurationMs = 0;
  private isMoving = false;
  private bobTime = 0;
  private wingPhase = 0;
  private attackAnimSec = 0;

  private leftWing: THREE.Object3D | null = null;
  private rightWing: THREE.Object3D | null = null;

  private heroRig: ClonedRiggedInstance | null = null;
  private hasHeroAnimations = false;
  private weaponGlbAsset: LoadedCharacterAsset | null = null;
  private lastAppearance: PlayerAppearance | null = null;
  private disposed = false;

  constructor(spawn: GridCoord, assets?: AssetManager) {
    this.root.add(this.bodyGroup);
    this.bodyGroup.add(this.placeholderBody);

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
    this.placeholderBody.add(torso);

    const leftPauldron = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), this.pauldronMat);
    leftPauldron.position.set(-0.38, 1.24, 0);
    leftPauldron.castShadow = true;
    this.placeholderBody.add(leftPauldron);

    const rightPauldron = leftPauldron.clone();
    rightPauldron.position.x = 0.38;
    this.placeholderBody.add(rightPauldron);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.36), skinMat);
    head.position.y = 1.54;
    head.castShadow = true;
    this.placeholderBody.add(head);

    const helm = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.24, 6), this.pauldronMat);
    helm.position.y = 1.78;
    helm.castShadow = true;
    this.placeholderBody.add(helm);

    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.3), this.pauldronMat);
    legs.position.y = 0.28;
    legs.castShadow = true;
    this.placeholderBody.add(legs);

    this.weaponSocket.name = 'RightHandWeaponSocket';
    this.weaponSocket.position.set(0.46, 0.92, 0.16);
    this.weaponSocket.rotation.set(0.42, 0, -0.14);
    this.bodyGroup.add(this.weaponSocket);

    this.wingsSocket.name = 'BackWingsSocket';
    this.wingsSocket.position.set(0, 1.15, -0.22);
    this.bodyGroup.add(this.wingsSocket);

    const p = this.gridToWorld(spawn);
    this.root.position.copy(p);
    this.startPos.copy(p);
    this.targetPos.copy(p);

    if (assets) {
      void this.loadHeroAndWeaponModels(assets);
    }
  }

  private async loadHeroAndWeaponModels(assets: AssetManager): Promise<void> {
    const [heroAsset, weaponAsset] = await Promise.all([
      assets.loadGlbModel(HERO_MODEL_URL),
      assets.loadGlbModel(WEAPON_MODEL_URL),
    ]);
    if (this.disposed) return;

    if (heroAsset) {
      const rig = assets.cloneRiggedCharacter(heroAsset);
      const box = new THREE.Box3().setFromObject(rig.root);
      const size = new THREE.Vector3();
      box.getSize(size);
      const scale = size.y > 0.01 ? TARGET_HERO_HEIGHT / size.y : 1.0;

      const wrapper = new THREE.Group();
      wrapper.userData.sharedAsset = true;
      rig.root.scale.setScalar(scale);
      rig.root.position.y = -box.min.y * scale;
      wrapper.add(rig.root);

      this.heroRig = rig;
      this.hasHeroAnimations = heroAsset.clips.length > 0;
      if (this.hasHeroAnimations) {
        rig.crossFadeTo('idle', 0);
      }

      this.placeholderBody.visible = false;
      this.bodyGroup.add(wrapper);
    }

    if (weaponAsset) {
      this.weaponGlbAsset = weaponAsset;
      if (this.lastAppearance) {
        this.rebuildWeaponSlot(this.lastAppearance);
      }
    }
  }

  public applyAppearance(appearance: PlayerAppearance): void {
    this.lastAppearance = appearance;
    this.rebuildWeaponSlot(appearance);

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

    disposeProceduralTree(this.wingsSocket);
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

  private rebuildWeaponSlot(appearance: PlayerAppearance): void {
    disposeProceduralTree(this.weaponSocket);
    if (!appearance.weaponTemplateId) return;

    const qualityColor = appearance.weaponQuality
      ? QUALITY_COLOR_HEX[appearance.weaponQuality]
      : 0xd4d8de;
    const isGlowing =
      appearance.weaponQuality === 'blue' ||
      appearance.weaponQuality === 'purple' ||
      appearance.weaponQuality === 'orange';

    if (this.weaponGlbAsset) {
      this.weaponSocket.add(
        this.buildGlbWeaponInstance(
          this.weaponGlbAsset,
          appearance.weaponTemplateId,
          qualityColor,
          isGlowing
        )
      );
      return;
    }

    this.weaponSocket.add(
      this.buildWeaponMesh(appearance.weaponTemplateId, qualityColor, isGlowing)
    );
  }

  private buildGlbWeaponInstance(
    asset: LoadedCharacterAsset,
    templateId: string,
    glowHex: number,
    isGlowing: boolean
  ): THREE.Group {
    const group = new THREE.Group();
    group.userData.sharedAsset = true;

    const clone = asset.scene.clone(true);
    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxAxis = Math.max(size.y, size.x, size.z, 0.01);
    const targetLen =
      templateId === 'dragon_slayer' ? TARGET_WEAPON_LENGTH * 1.18 : TARGET_WEAPON_LENGTH;
    const scale = targetLen / maxAxis;

    clone.scale.setScalar(scale);
    clone.position.y = -box.min.y * scale - 0.12;

    if (isGlowing || templateId === 'dragon_slayer') {
      const tintHex = templateId === 'dragon_slayer' ? 0xea580c : glowHex;
      clone.traverse((node) => {
        if (!(node instanceof THREE.Mesh) || !node.material) return;
        const applyGlow = (m: THREE.Material): THREE.Material => {
          const clonedMat = m.clone();
          if (clonedMat instanceof THREE.MeshStandardMaterial) {
            clonedMat.emissive.setHex(tintHex);
            clonedMat.emissiveIntensity = templateId === 'dragon_slayer' ? 0.35 : 0.22;
          }
          return clonedMat;
        };
        node.userData.clonedMat = true;
        node.material = Array.isArray(node.material)
          ? node.material.map(applyGlow)
          : applyGlow(node.material);
      });
    }

    group.add(clone);
    return group;
  }

  private buildWeaponMesh(
    templateId: string,
    glowHex: number,
    isGlowing: boolean
  ): THREE.Group {
    const group = new THREE.Group();
    const handleMat = new THREE.MeshStandardMaterial({ color: 0x3b281c, roughness: 0.85 });
    const metalMat = new THREE.MeshStandardMaterial({
      color:
        templateId === 'dragon_slayer'
          ? 0xf59e0b
          : templateId === 'bronze_sword'
            ? 0xc28a4f
            : 0xd8dee6,
      emissive: templateId === 'dragon_slayer' ? 0xea580c : isGlowing ? glowHex : 0x000000,
      emissiveIntensity: templateId === 'dragon_slayer' ? 0.75 : isGlowing ? 0.55 : 0,
      roughness: 0.2,
      metalness: 0.92,
    });

    if (templateId === 'dragon_slayer') {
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
    if (this.hasHeroAnimations) {
      this.heroRig?.crossFadeTo('run', 0.1);
    }
  }

  public setFacing(facing: Direction8): void {
    const offset = DIR8_OFFSETS[facing] ?? [0, 1];
    this.root.rotation.y = Math.atan2(offset[0], offset[1]);
  }

  public triggerAttackAnim(): void {
    this.attackAnimSec = 0.26;
    if (this.hasHeroAnimations) {
      this.heroRig?.crossFadeTo('attack', 0.06);
    }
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
        if (this.hasHeroAnimations) {
          this.heroRig?.crossFadeTo('idle', 0.12);
        }
      }
    } else {
      this.bobTime += dtSec * 2.5;
      this.bodyGroup.position.y = Math.sin(this.bobTime) * 0.025;
    }

    if (this.heroRig && this.hasHeroAnimations) {
      this.heroRig.mixer.update(dtSec);
    }

    // 武器挥砍程序化弧线动画
    if (this.attackAnimSec > 0) {
      this.attackAnimSec = Math.max(0, this.attackAnimSec - dtSec);
      const p = 1 - this.attackAnimSec / 0.26;
      const swing = Math.sin(p * Math.PI);
      this.weaponSocket.rotation.set(0.42 + swing * 1.15, -swing * 0.75, -0.14 - swing * 0.35);
      this.bodyGroup.rotation.x = swing * 0.12;
    } else {
      this.weaponSocket.rotation.set(0.42, 0, -0.14);
      this.bodyGroup.rotation.x = 0;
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

  public dispose(): void {
    this.disposed = true;
    this.heroRig?.mixer.stopAllAction();
    disposeProceduralTree(this.weaponSocket);
    disposeProceduralTree(this.wingsSocket);
  }

  private gridToWorld(coord: GridCoord): THREE.Vector3 {
    return new THREE.Vector3((coord.x + 0.5) * TILE_SIZE, 0, (coord.y + 0.5) * TILE_SIZE);
  }
}
