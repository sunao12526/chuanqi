import * as THREE from 'three';
import {
  TILE_SIZE,
  type MapConfig,
  type MapTheme,
  type PropPlacement,
} from '@chuanqi/shared';

export interface BuiltMapScene {
  root: THREE.Group;
  gridLines: THREE.LineSegments;
  portalRings: THREE.Mesh[];
  portalPickMeshes: THREE.Mesh[];
  dispose: () => void;
}

const THEME_PALETTE: Readonly<
  Record<
    MapTheme,
    {
      groundBase: string;
      wallColor: number;
      pillarColor: number;
      rockColor: number;
      treeLeafColor: number;
      safeFloorColor: number;
      fogColor: number;
    }
  >
> = {
  outskirts: {
    groundBase: '#25211d',
    wallColor: 0x3b3734,
    pillarColor: 0x5c5347,
    rockColor: 0x4b4640,
    treeLeafColor: 0x1e3022,
    safeFloorColor: 0x3b352c,
    fogColor: 0x100e12,
  },
  mine: {
    groundBase: '#1a2029',
    wallColor: 0x2a3340,
    pillarColor: 0x475569,
    rockColor: 0x334155,
    treeLeafColor: 0x1e293b,
    safeFloorColor: 0x263244,
    fogColor: 0x0b1018,
  },
  demon_hall: {
    groundBase: '#241414',
    wallColor: 0x3a1818,
    pillarColor: 0x592020,
    rockColor: 0x451a1a,
    treeLeafColor: 0x450a0a,
    safeFloorColor: 0x3b1c18,
    fogColor: 0x180909,
  },
};

export function getMapFogColor(theme: MapTheme): number {
  return THEME_PALETTE[theme].fogColor;
}

function createGroundTexture(baseColor: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 1800; i++) {
    const x = (i * 73) % size;
    const y = (i * 137) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  ctx.strokeStyle = 'rgba(180, 150, 110, 0.1)';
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
 * 构建支持多主题切换的静态地图场景 + 跨图传送门法阵（全部重复物件 InstancedMesh 合批）
 */
export function buildMapScene(config: MapConfig): BuiltMapScene {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const portalRings: THREE.Mesh[] = [];
  const portalPickMeshes: THREE.Mesh[] = [];
  const palette = THEME_PALETTE[config.theme];

  const worldW = config.width * TILE_SIZE;
  const worldH = config.height * TILE_SIZE;

  const groundTex = createGroundTexture(palette.groundBase);
  groundTex.repeat.set(config.width, config.height);
  disposables.push(groundTex);

  const groundGeo = new THREE.PlaneGeometry(worldW, worldH);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    roughness: 0.92,
    metalness: 0.08,
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.position.set(worldW / 2, 0, worldH / 2);
  groundMesh.receiveShadow = true;
  root.add(groundMesh);
  disposables.push(groundGeo, groundMat);

  const gridLines = buildGridLines(config.width, config.height);
  root.add(gridLines);
  disposables.push(gridLines.geometry, gridLines.material as THREE.Material);

  // 安全区地砖
  const safeSize = (config.safeZoneRadius * 2 + 1) * TILE_SIZE;
  const safeGeo = new THREE.PlaneGeometry(safeSize, safeSize);
  safeGeo.rotateX(-Math.PI / 2);
  const safeMat = new THREE.MeshStandardMaterial({
    color: palette.safeFloorColor,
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

  // 刷怪区地面法阵
  for (const zone of config.spawnZones) {
    const ringGeo = new THREE.RingGeometry(
      zone.radius * TILE_SIZE - 0.12,
      zone.radius * TILE_SIZE,
      36
    );
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x991b1b,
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

  // 跨图传送门旋涡光柱
  for (const portal of config.portals) {
    const wx = (portal.pos.x + 0.5) * TILE_SIZE;
    const wz = (portal.pos.y + 0.5) * TILE_SIZE;

    const ringGeo = new THREE.RingGeometry(0.45, 0.78, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: portal.colorHex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(wx, 0.06, wz);
    root.add(ring);
    portalRings.push(ring);
    disposables.push(ringGeo, ringMat);

    const beamGeo = new THREE.CylinderGeometry(0.55, 0.72, 3.8, 16, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: portal.colorHex,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(wx, 1.9, wz);
    root.add(beam);
    disposables.push(beamGeo, beamMat);

    const pickGeo = new THREE.BoxGeometry(1.5, 2.8, 1.5);
    const pickMat = new THREE.MeshBasicMaterial({ visible: false });
    const pickMesh = new THREE.Mesh(pickGeo, pickMat);
    pickMesh.position.set(wx, 1.4, wz);
    pickMesh.userData = {
      pickKind: 'portal',
      targetMapId: portal.targetMapId,
      targetSpawn: portal.targetSpawn,
      minLevel: portal.minLevel,
      label: portal.label,
    };
    root.add(pickMesh);
    portalPickMeshes.push(pickMesh);
    disposables.push(pickGeo, pickMat);
  }

  // 静态物件 InstancedMesh 合批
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

  createInstanced(
    grouped.wall,
    new THREE.BoxGeometry(TILE_SIZE * 0.96, 2.3, TILE_SIZE * 0.96),
    new THREE.MeshStandardMaterial({ color: palette.wallColor, roughness: 0.9, metalness: 0.12 }),
    1.15
  );
  createInstanced(
    grouped.pillar,
    new THREE.CylinderGeometry(0.42, 0.52, 3.2, 8),
    new THREE.MeshStandardMaterial({ color: palette.pillarColor, roughness: 0.85, metalness: 0.18 }),
    1.6
  );
  createInstanced(
    grouped.rock,
    new THREE.DodecahedronGeometry(0.62, 0),
    new THREE.MeshStandardMaterial({ color: palette.rockColor, roughness: 0.95, metalness: 0.06 }),
    0.45
  );
  createInstanced(
    grouped.tree,
    new THREE.CylinderGeometry(0.14, 0.24, 1.5, 6),
    new THREE.MeshStandardMaterial({ color: 0x3a281d, roughness: 0.95 }),
    0.75
  );
  createInstanced(
    grouped.tree,
    new THREE.ConeGeometry(0.85, 2.4, 7),
    new THREE.MeshStandardMaterial({ color: palette.treeLeafColor, roughness: 0.9 }),
    2.45
  );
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
    portalRings,
    portalPickMeshes,
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
