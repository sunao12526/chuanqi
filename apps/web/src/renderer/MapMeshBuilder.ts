import * as THREE from 'three';
import { TILE_SIZE, type MapConfig, type PropPlacement } from '@chuanqi/shared';

export interface BuiltMapScene {
  root: THREE.Group;
  gridLines: THREE.LineSegments;
  dispose: () => void;
}

/**
 * 程序化生成暗黑复古石砖地表贴图（零外部资源即可跑通阶段一视觉验收）
 */
function createGroundTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#25211d';
  ctx.fillRect(0, 0, size, size);

  // 细微土壤/石面颗粒噪声
  for (let i = 0; i < 1800; i++) {
    const x = (i * 73) % size;
    const y = (i * 137) % size;
    const shade = 28 + ((i * 29) % 24);
    ctx.fillStyle = `rgb(${shade + 6}, ${shade + 2}, ${shade - 2})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // 单格石板边缘微弱暗缝
  ctx.strokeStyle = 'rgba(10, 8, 7, 0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  ctx.strokeStyle = 'rgba(130, 114, 92, 0.12)';
  ctx.lineWidth = 2;
  ctx.strokeRect(6, 6, size - 12, size - 12);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function buildGridLines(width: number, height: number): THREE.LineSegments {
  const worldW = width * TILE_SIZE;
  const worldH = height * TILE_SIZE;
  const vertices: number[] = [];
  const y = 0.025;

  for (let x = 0; x <= width; x++) {
    const wx = x * TILE_SIZE;
    vertices.push(wx, y, 0, wx, y, worldH);
  }
  for (let z = 0; z <= height; z++) {
    const wz = z * TILE_SIZE;
    vertices.push(0, y, wz, worldW, y, wz);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  const material = new THREE.LineBasicMaterial({
    color: 0x8f7a58,
    transparent: true,
    opacity: 0.22,
  });
  return new THREE.LineSegments(geometry, material);
}

/**
 * 构建静态地图场景：
 * - 地表网格
 * - 安全区与刷怪区地面标识
 * - 所有重复静态环境件强制使用 InstancedMesh 合批渲染
 */
export function buildMapScene(config: MapConfig): BuiltMapScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const worldW = config.width * TILE_SIZE;
  const worldH = config.height * TILE_SIZE;

  // 1. 地表主平面
  const groundTex = createGroundTexture();
  groundTex.repeat.set(config.width, config.height);
  disposables.push(groundTex);

  const groundGeo = new THREE.PlaneGeometry(worldW, worldH);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    roughness: 0.92,
    metalness: 0.06,
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.position.set(worldW / 2, 0, worldH / 2);
  groundMesh.receiveShadow = true;
  root.add(groundMesh);
  disposables.push(groundGeo, groundMat);

  // 2. 逻辑网格线（可在验收面板开关）
  const gridLines = buildGridLines(config.width, config.height);
  root.add(gridLines);
  disposables.push(gridLines.geometry, gridLines.material as THREE.Material);

  // 3. 新手安全区石台印记
  const safeSize = (config.safeZoneRadius * 2 + 1) * TILE_SIZE;
  const safeGeo = new THREE.PlaneGeometry(safeSize, safeSize);
  safeGeo.rotateX(-Math.PI / 2);
  const safeMat = new THREE.MeshStandardMaterial({
    color: 0x3b352c,
    roughness: 0.85,
    metalness: 0.12,
  });
  const safeMesh = new THREE.Mesh(safeGeo, safeMat);
  safeMesh.position.set(
    (config.safeZoneCenter.x + 0.5) * TILE_SIZE,
    0.012,
    (config.safeZoneCenter.y + 0.5) * TILE_SIZE
  );
  safeMesh.receiveShadow = true;
  root.add(safeMesh);
  disposables.push(safeGeo, safeMat);

  // 4. 刷怪区地面暗红法阵轮廓（供阶段二刷怪区直观定位）
  for (const zone of config.spawnZones) {
    const ringGeo = new THREE.RingGeometry(
      zone.radius * TILE_SIZE - 0.12,
      zone.radius * TILE_SIZE,
      36
    );
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x8b2626,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(
      (zone.center.x + 0.5) * TILE_SIZE,
      0.02,
      (zone.center.y + 0.5) * TILE_SIZE
    );
    root.add(ring);
    disposables.push(ringGeo, ringMat);
  }

  // 5. 按种类分组静态物件并执行 InstancedMesh 合批
  const grouped: Record<PropPlacement['kind'], PropPlacement[]> = {
    wall: [],
    tree: [],
    rock: [],
    pillar: [],
    torch: [],
  };
  for (const prop of config.props) {
    grouped[prop.kind].push(prop);
  }

  const dummy = new THREE.Object3D();

  const createInstanced = (
    items: PropPlacement[],
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    yOffset: number,
    castShadow = true
  ) => {
    if (items.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, items.length);
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    items.forEach((item, idx) => {
      const s = item.scale ?? 1;
      dummy.position.set(
        (item.pos.x + 0.5) * TILE_SIZE,
        yOffset * s,
        (item.pos.y + 0.5) * TILE_SIZE
      );
      dummy.rotation.set(0, item.rotationY ?? 0, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    root.add(inst);
    disposables.push(geo, mat);
  };

  // 城墙 / 遗迹石壁
  createInstanced(
    grouped.wall,
    new THREE.BoxGeometry(TILE_SIZE * 0.96, 2.3, TILE_SIZE * 0.96),
    new THREE.MeshStandardMaterial({ color: 0x3b3734, roughness: 0.9, metalness: 0.1 }),
    1.15
  );

  // 石柱
  createInstanced(
    grouped.pillar,
    new THREE.CylinderGeometry(0.42, 0.52, 3.2, 8),
    new THREE.MeshStandardMaterial({ color: 0x5c5347, roughness: 0.85, metalness: 0.15 }),
    1.6
  );

  // 岩石（低模十二面体）
  createInstanced(
    grouped.rock,
    new THREE.DodecahedronGeometry(0.62, 0),
    new THREE.MeshStandardMaterial({ color: 0x4b4640, roughness: 0.95, metalness: 0.05 }),
    0.45
  );

  // 暗黑枯松（树干 + 树冠各 1 个 DrawCall）
  createInstanced(
    grouped.tree,
    new THREE.CylinderGeometry(0.14, 0.24, 1.5, 6),
    new THREE.MeshStandardMaterial({ color: 0x3a281d, roughness: 0.95 }),
    0.75
  );
  createInstanced(
    grouped.tree,
    new THREE.ConeGeometry(0.85, 2.4, 7),
    new THREE.MeshStandardMaterial({ color: 0x1e3022, roughness: 0.9 }),
    2.45
  );

  // 火把底座与火焰（自发光）
  createInstanced(
    grouped.torch,
    new THREE.CylinderGeometry(0.12, 0.18, 1.6, 6),
    new THREE.MeshStandardMaterial({ color: 0x2e2620, roughness: 0.8, metalness: 0.4 }),
    0.8
  );
  createInstanced(
    grouped.torch,
    new THREE.OctahedronGeometry(0.24, 0),
    new THREE.MeshStandardMaterial({
      color: 0xffa030,
      emissive: 0xff6a00,
      emissiveIntensity: 2.2,
      roughness: 0.4,
    }),
    1.78,
    false
  );

  return {
    root,
    gridLines,
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
