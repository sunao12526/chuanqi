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
import type { AssetManager, ClonedRiggedInstance } from './AssetManager';

interface FlashableMaterial {
  mat: THREE.MeshStandardMaterial;
  baseEmissiveHex: number;
  baseEmissiveIntensity: number;
}

/**
 * 怪物 3D 视图：
 * - 支持通过 AssetManager 异步加载 .glb（含 Draco 解码与骨骼克隆）
 * - 模型未就绪或未配置时自动展示程序化低模占位
 * - 无骨骼动画片段的静态模型自动启用程序化待机微晃、跳步移动与前倾攻击表现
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

  private readonly visualPivot = new THREE.Group();
  private readonly placeholderGroup = new THREE.Group();
  private readonly bodyMat: THREE.MeshStandardMaterial;
  private readonly flashTargets: FlashableMaterial[] = [];
  private readonly clonedMaterials: THREE.Material[] = [];

  private riggedInstance: ClonedRiggedInstance | null = null;
  private hasGlbAnimations = false;
  private disposed = false;

  private readonly startPos = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();
  private moveElapsedMs = 0;
  private moveDurationMs = 0;
  private isMoving = false;
  private hitFlashSec = 0;
  private attackAnimSec = 0;
  private animPhase = Math.random() * Math.PI * 2;
  private elapsedSec = 0;

  constructor(snapshot: EntitySnapshot, assets?: AssetManager) {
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
    this.flashTargets.push({
      mat: this.bodyMat,
      baseEmissiveHex: 0x000000,
      baseEmissiveIntensity: 0,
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
    this.placeholderGroup.add(torso);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), this.bodyMat);
    head.position.y = 1.5;
    head.castShadow = true;
    this.placeholderGroup.add(head);

    const weapon = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.95, 0.16), accentMat);
    weapon.position.set(0.46, 1.05, 0.24);
    weapon.rotation.x = 0.35;
    weapon.castShadow = true;
    this.placeholderGroup.add(weapon);

    this.visualPivot.add(this.placeholderGroup);
    this.root.add(this.visualPivot);

    // 简化隐形点选包围盒（避免对高面数三角网格做射线检测）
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

    if (tpl?.modelUrl && assets) {
      void this.attachGlbModel(assets, tpl.modelUrl);
    }
  }

  private async attachGlbModel(assets: AssetManager, url: string): Promise<void> {
    const loaded = await assets.loadGlbModel(url);
    if (!loaded || this.disposed) return;

    const instance = assets.cloneRiggedCharacter(loaded);
    instance.root.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      node.castShadow = true;
      node.receiveShadow = true;

      if (Array.isArray(node.material)) {
        node.material = node.material.map((m) => this.cloneAndRegisterMaterial(m));
      } else if (node.material) {
        node.material = this.cloneAndRegisterMaterial(node.material);
      }
    });

    this.riggedInstance = instance;
    this.hasGlbAnimations = loaded.clips.length > 0;
    if (this.hasGlbAnimations) {
      instance.crossFadeTo('idle', 0);
    }

    this.placeholderGroup.visible = false;
    this.visualPivot.add(instance.root);
  }

  private cloneAndRegisterMaterial(material: THREE.Material): THREE.Material {
    const cloned = material.clone();
    this.clonedMaterials.push(cloned);
    if (cloned instanceof THREE.MeshStandardMaterial) {
      this.flashTargets.push({
        mat: cloned,
        baseEmissiveHex: cloned.emissive.getHex(),
        baseEmissiveIntensity: cloned.emissiveIntensity,
      });
    }
    return cloned;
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
    if (this.hasGlbAnimations) {
      this.riggedInstance?.crossFadeTo('walk', 0.12);
    }
  }

  public setFacing(facing: Direction8): void {
    const offset = DIR8_OFFSETS[facing] ?? [0, 1];
    this.root.rotation.y = Math.atan2(offset[0], offset[1]);
  }

  public triggerHitFlash(): void {
    this.hitFlashSec = 0.14;
    for (const target of this.flashTargets) {
      target.mat.emissive.setHex(0xffffff);
      target.mat.emissiveIntensity = 0.72;
    }
  }

  public triggerAttackAnim(): void {
    this.attackAnimSec = 0.28;
    if (this.hasGlbAnimations) {
      this.riggedInstance?.crossFadeTo('attack', 0.08);
    }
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
    this.attackAnimSec = 0;
    this.visualPivot.position.set(0, 0, 0);
    this.visualPivot.rotation.set(0, 0, 0);
    this.snapToGrid(snapshot.pos);
    this.setFacing(snapshot.facing);
    this.root.visible = true;
    if (this.hasGlbAnimations) {
      this.riggedInstance?.crossFadeTo('idle', 0);
    }
  }

  public update(dtSec: number): void {
    if (!this.alive) return;
    this.elapsedSec += dtSec;

    if (this.isMoving) {
      this.moveElapsedMs += dtSec * 1000;
      const t = Math.min(1, this.moveElapsedMs / this.moveDurationMs);
      this.root.position.lerpVectors(this.startPos, this.targetPos, t);
      if (t >= 1) {
        this.isMoving = false;
        if (this.hasGlbAnimations) {
          this.riggedInstance?.crossFadeTo('idle', 0.12);
        }
      }
    }

    if (this.riggedInstance && this.hasGlbAnimations) {
      this.riggedInstance.mixer.update(dtSec);
    } else {
      // 无骨骼动画片段时启用程序化动态：待机微晃、移动跳步、攻击前倾
      if (this.attackAnimSec > 0) {
        this.attackAnimSec = Math.max(0, this.attackAnimSec - dtSec);
        const p = 1 - this.attackAnimSec / 0.28;
        const lunge = Math.sin(p * Math.PI);
        this.visualPivot.rotation.x = lunge * 0.42;
        this.visualPivot.position.z = lunge * 0.22;
        this.visualPivot.position.y = lunge * 0.08;
        this.visualPivot.rotation.z = 0;
      } else if (this.isMoving) {
        const stride = this.elapsedSec * 11 + this.animPhase;
        this.visualPivot.position.y = Math.abs(Math.sin(stride)) * 0.14;
        this.visualPivot.position.z = 0;
        this.visualPivot.rotation.z = Math.sin(stride) * 0.09;
        this.visualPivot.rotation.x = 0.08;
      } else {
        const sway = this.elapsedSec * 2.1 + this.animPhase;
        this.visualPivot.position.set(0, 0, 0);
        this.visualPivot.rotation.set(0, 0, Math.sin(sway) * 0.045);
      }
    }

    if (this.hitFlashSec > 0) {
      this.hitFlashSec = Math.max(0, this.hitFlashSec - dtSec);
      if (this.hitFlashSec === 0) {
        for (const target of this.flashTargets) {
          target.mat.emissive.setHex(target.baseEmissiveHex);
          target.mat.emissiveIntensity = target.baseEmissiveIntensity;
        }
      }
    }
  }

  public getHeadWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    const h = this.isElite ? 2.45 : 2.1;
    return out.set(this.root.position.x, this.root.position.y + h, this.root.position.z);
  }

  public dispose(): void {
    this.disposed = true;
    this.riggedInstance?.mixer.stopAllAction();
    for (const mat of this.clonedMaterials) {
      mat.dispose();
    }
    this.clonedMaterials.length = 0;
  }

  private gridToWorld(coord: GridCoord): THREE.Vector3 {
    return new THREE.Vector3((coord.x + 0.5) * TILE_SIZE, 0, (coord.y + 0.5) * TILE_SIZE);
  }
}
