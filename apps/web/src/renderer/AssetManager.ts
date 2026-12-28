import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface LoadedCharacterAsset {
  scene: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

export interface ClonedRiggedInstance {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  crossFadeTo: (clipName: string, durationSec?: number) => void;
}

/**
 * 3D 美术资产加载与骨骼复用管理器（阶段四标准管线）：
 * - 统一采用 GLTFLoader + DRACOLoader 加载二进制 .glb
 * - 同类角色/怪物强制使用 SkeletonUtils.clone() 深层蒙皮重绑定克隆
 * - 支持 0.12s CrossFade 动作融合过渡
 * - 当 public/assets/models/*.glb 尚未放入美术模型时静默返回 null，无缝降级至程序化低模
 */
export class AssetManager {
  private readonly gltfLoader: GLTFLoader;
  private readonly dracoLoader: DRACOLoader;
  private readonly cache = new Map<string, Promise<LoadedCharacterAsset | null>>();

  constructor(dracoDecoderPath = '/assets/draco/') {
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath(dracoDecoderPath);

    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
  }

  public loadGlbModel(url: string): Promise<LoadedCharacterAsset | null> {
    const existing = this.cache.get(url);
    if (existing) return existing;

    const task = new Promise<LoadedCharacterAsset | null>((resolve) => {
      this.gltfLoader.load(
        url,
        (gltf: GLTF) => {
          gltf.scene.traverse((node) => {
            if (node instanceof THREE.Mesh) {
              node.castShadow = true;
              node.receiveShadow = true;
            }
          });
          resolve({ scene: gltf.scene, clips: gltf.animations });
        },
        undefined,
        () => {
          // 资产文件未就绪时无缝降级，避免阻断游戏主循环
          resolve(null);
        }
      );
    });

    this.cache.set(url, task);
    return task;
  }

  /**
   * 蒙皮网格安全克隆规范：严禁浅拷贝，必须使用 SkeletonUtils.clone()
   */
  public cloneRiggedCharacter(asset: LoadedCharacterAsset): ClonedRiggedInstance {
    const clonedRoot = SkeletonUtils.clone(asset.scene);
    const mixer = new THREE.AnimationMixer(clonedRoot);
    const actions = new Map<string, THREE.AnimationAction>();
    for (const clip of asset.clips) {
      actions.set(clip.name.toLowerCase(), mixer.clipAction(clip));
    }

    let currentAction: THREE.AnimationAction | null = null;
    const crossFadeTo = (clipName: string, durationSec = 0.12) => {
      const next = actions.get(clipName.toLowerCase());
      if (!next || next === currentAction) return;
      next.reset().play();
      if (currentAction) {
        currentAction.crossFadeTo(next, durationSec, false);
      }
      currentAction = next;
    };

    return { root: clonedRoot, mixer, actions, crossFadeTo };
  }

  public dispose(): void {
    this.dracoLoader.dispose();
    this.cache.clear();
  }
}
