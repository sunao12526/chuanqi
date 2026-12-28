import * as THREE from 'three';
import { TILE_SIZE, type GridCoord } from '@chuanqi/shared';

/**
 * O(1) 虚拟数学平面射线检测器
 * 严禁对高面数地形或装饰模型执行全局三角面射线检测，直接与 Y=0 虚拟平面求交并取整
 */
export class GroundPicker {
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly hitPoint = new THREE.Vector3();

  private readonly hoverMesh: THREE.Mesh;
  private readonly hoverMat: THREE.MeshBasicMaterial;
  private readonly clickRing: THREE.Mesh;
  private readonly clickRingMat: THREE.MeshBasicMaterial;
  private clickAnimProgress = 1;

  constructor(scene: THREE.Scene) {
    // 鼠标悬停逻辑格高亮框
    const hoverGeo = new THREE.PlaneGeometry(TILE_SIZE * 0.92, TILE_SIZE * 0.92);
    hoverGeo.rotateX(-Math.PI / 2);
    this.hoverMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    this.hoverMesh = new THREE.Mesh(hoverGeo, this.hoverMat);
    this.hoverMesh.position.y = 0.04;
    this.hoverMesh.visible = false;
    scene.add(this.hoverMesh);

    // 点击地面扩散波纹指示环
    const ringGeo = new THREE.RingGeometry(0.22, 0.36, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.clickRingMat = new THREE.MeshBasicMaterial({
      color: 0xf5c451,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.clickRing = new THREE.Mesh(ringGeo, this.clickRingMat);
    this.clickRing.position.y = 0.05;
    this.clickRing.visible = false;
    scene.add(this.clickRing);
  }

  /**
   * 将浏览器鼠标坐标通过 O(1) 平面求交映射为整数逻辑网格坐标
   */
  public pickGridFromClientPoint(
    clientX: number,
    clientY: number,
    domElement: HTMLElement,
    camera: THREE.Camera
  ): GridCoord | null {
    const rect = domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.ndc, camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.hitPoint);
    if (!hit) return null;

    return {
      x: Math.floor(this.hitPoint.x / TILE_SIZE),
      y: Math.floor(this.hitPoint.z / TILE_SIZE),
    };
  }

  public setHoverTile(coord: GridCoord | null, walkable: boolean): void {
    if (!coord) {
      this.hoverMesh.visible = false;
      return;
    }
    this.hoverMesh.visible = true;
    this.hoverMesh.position.set(
      (coord.x + 0.5) * TILE_SIZE,
      0.04,
      (coord.y + 0.5) * TILE_SIZE
    );
    this.hoverMat.color.setHex(walkable ? 0x4ade80 : 0xef4444);
  }

  public triggerClickEffect(coord: GridCoord, accepted: boolean): void {
    this.clickRing.position.set(
      (coord.x + 0.5) * TILE_SIZE,
      0.055,
      (coord.y + 0.5) * TILE_SIZE
    );
    this.clickRingMat.color.setHex(accepted ? 0xf5c451 : 0xef4444);
    this.clickRing.visible = true;
    this.clickAnimProgress = 0;
  }

  public update(dtSec: number): void {
    if (this.clickAnimProgress >= 1) return;
    this.clickAnimProgress = Math.min(1, this.clickAnimProgress + dtSec * 2.6);
    const scale = 0.7 + this.clickAnimProgress * 1.45;
    this.clickRing.scale.setScalar(scale);
    this.clickRingMat.opacity = (1 - this.clickAnimProgress) * 0.85;
    if (this.clickAnimProgress >= 1) {
      this.clickRing.visible = false;
    }
  }

  public dispose(): void {
    this.hoverMesh.geometry.dispose();
    this.hoverMat.dispose();
    this.clickRing.geometry.dispose();
    this.clickRingMat.dispose();
  }
}
