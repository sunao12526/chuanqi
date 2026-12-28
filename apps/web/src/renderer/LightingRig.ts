import * as THREE from 'three';

const SHADOW_FRUSTUM_HALF = 12; // 24m x 24m 主角周边局部动态阴影覆盖范围
const SHADOW_MAP_SIZE = 2048;

/**
 * 复古暗黑写实光照与动态跟随局部阴影视锥
 * 每帧同步跟随主角并进行阴影纹素对齐（Texel Snapping），消除边缘闪烁
 */
export class LightingRig {
  private readonly dirLight: THREE.DirectionalLight;
  private readonly playerTorch: THREE.PointLight;
  private readonly lightOffset = new THREE.Vector3(14, 24, 10);

  constructor(scene: THREE.Scene) {
    // 冷暖层次环境光与半球光
    const ambient = new THREE.AmbientLight(0x3a3444, 0.55);
    scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0x6d7aa8, 0x261d17, 0.65);
    scene.add(hemi);

    // 主平行光（模拟暗黑天光/月光）
    this.dirLight = new THREE.DirectionalLight(0xffdfba, 1.45);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
    this.dirLight.shadow.camera.left = -SHADOW_FRUSTUM_HALF;
    this.dirLight.shadow.camera.right = SHADOW_FRUSTUM_HALF;
    this.dirLight.shadow.camera.top = SHADOW_FRUSTUM_HALF;
    this.dirLight.shadow.camera.bottom = -SHADOW_FRUSTUM_HALF;
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 70;
    this.dirLight.shadow.bias = -0.0005;
    this.dirLight.shadow.normalBias = 0.02;

    scene.add(this.dirLight);
    scene.add(this.dirLight.target);

    // 主角随身暖色微弱点光源（增强暗黑氛围与角色辨识度）
    this.playerTorch = new THREE.PointLight(0xffa454, 2.2, 11, 1.8);
    scene.add(this.playerTorch);
  }

  public updateFollow(targetPos: THREE.Vector3): void {
    // 阴影纹素步进对齐，防止平移时锯齿抖动
    const worldUnitsPerTexel = (SHADOW_FRUSTUM_HALF * 2) / SHADOW_MAP_SIZE;
    const snappedX = Math.round(targetPos.x / worldUnitsPerTexel) * worldUnitsPerTexel;
    const snappedZ = Math.round(targetPos.z / worldUnitsPerTexel) * worldUnitsPerTexel;

    this.dirLight.target.position.set(snappedX, 0, snappedZ);
    this.dirLight.position.set(
      snappedX + this.lightOffset.x,
      this.lightOffset.y,
      snappedZ + this.lightOffset.z
    );
    this.dirLight.target.updateMatrixWorld();

    this.playerTorch.position.set(targetPos.x, targetPos.y + 2.1, targetPos.z);
  }
}
