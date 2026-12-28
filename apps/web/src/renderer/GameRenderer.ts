import * as THREE from 'three';
import { type GameEvent, type GridCoord, type MapConfig } from '@chuanqi/shared';
import type { ITransport } from '../bridge/ITransport';
import { useStage1Store } from '../bridge/store';
import { HudOverlay2D } from '../overlay/HudOverlay2D';
import { GroundPicker } from './GroundPicker';
import { LightingRig } from './LightingRig';
import { buildMapScene, type BuiltMapScene } from './MapMeshBuilder';
import { PlayerPlaceholder } from './PlayerPlaceholder';

const BASE_FRUSTUM_SIZE = 20;
const MIN_ZOOM = 0.65;
const MAX_ZOOM = 1.85;
// 锁定 45° 俯仰角 + 45° 偏航角：水平向量 (1, 0, 1) 长度 sqrt(2)，高度 sqrt(2) -> 严格 45°
const CAMERA_ISO_OFFSET = new THREE.Vector3(26, 26 * Math.SQRT2, 26);

/**
 * 原生 Three.js 2.5D 锁视角渲染器（完全绕开 React 虚拟 DOM 独立 60-144 FPS 运行）
 */
export class GameRenderer {
  private readonly container: HTMLElement;
  private readonly transport: ITransport;
  private readonly mapConfig: MapConfig;
  private readonly isWalkableCheck: (x: number, y: number) => boolean;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;
  private readonly lighting: LightingRig;
  private readonly builtMap: BuiltMapScene;
  private readonly groundPicker: GroundPicker;
  private readonly player: PlayerPlaceholder;
  private readonly overlay: HudOverlay2D;

  private readonly cameraTarget = new THREE.Vector3();
  private readonly headWorldPos = new THREE.Vector3();
  private zoom = 1.0;

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private fpsFrames = 0;
  private fpsElapsed = 0;
  private unsubscribeTransport: (() => void) | null = null;
  private unsubscribeGridToggle: (() => void) | null = null;

  constructor(
    container: HTMLElement,
    overlayCanvas: HTMLCanvasElement,
    transport: ITransport,
    mapConfig: MapConfig,
    isWalkableCheck: (x: number, y: number) => boolean
  ) {
    this.container = container;
    this.transport = transport;
    this.mapConfig = mapConfig;
    this.isWalkableCheck = isWalkableCheck;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    // 1. WebGLRenderer（ACES Filmic 色调映射 + 柔和阴影）
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    // 2. 暗黑氛围场景与距离雾效
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x100e12);
    this.scene.fog = new THREE.Fog(0x100e12, 34, 78);

    // 3. 45° 正交锁视角摄像机
    const aspect = width / height;
    const halfH = BASE_FRUSTUM_SIZE / 2;
    const halfW = halfH * aspect;
    this.camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.5, 160);

    // 4. 光照、地图合批、O(1) 拾取器、主角占位模型、2D 顶层叠加层
    this.lighting = new LightingRig(this.scene);
    this.builtMap = buildMapScene(mapConfig);
    this.scene.add(this.builtMap.root);

    this.groundPicker = new GroundPicker(this.scene);
    this.player = new PlayerPlaceholder(mapConfig.playerSpawn);
    this.scene.add(this.player.root);

    this.cameraTarget.copy(this.player.root.position);
    this.syncCameraPosition();

    this.overlay = new HudOverlay2D(overlayCanvas);
    this.overlay.resize(width, height);

    // 5. 绑定输入事件与核心事件流
    this.bindDomEvents();
    this.unsubscribeTransport = this.transport.subscribe(this.handleGameEvent);
    this.unsubscribeGridToggle = useStage1Store.subscribe((state) => {
      this.builtMap.gridLines.visible = state.showGridLines;
    });
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();

    const loop = (now: number) => {
      const dtSec = Math.min(0.1, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;

      this.update(dtSec);
      this.renderer.render(this.scene, this.camera);

      // 紧随 WebGL 渲染后批量绘制 2D Canvas 顶层叠加层
      this.player.getHeadWorldPosition(this.headWorldPos);
      this.overlay.render(dtSec, this.camera, {
        playerName: useStage1Store.getState().playerName,
        playerHeadWorld: this.headWorldPos,
        hpRatio: 1,
      });

      this.collectMetrics(dtSec);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public resetZoom(): void {
    this.zoom = 1.0;
    this.camera.zoom = this.zoom;
    this.camera.updateProjectionMatrix();
  }

  public dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unbindDomEvents();
    this.unsubscribeTransport?.();
    this.unsubscribeGridToggle?.();
    this.groundPicker.dispose();
    this.builtMap.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  private update(dtSec: number): void {
    this.player.update(dtSec);
    this.groundPicker.update(dtSec);

    // 平滑阻尼跟随主角
    const damp = 1 - Math.exp(-8 * dtSec);
    this.cameraTarget.lerp(this.player.root.position, damp);
    this.syncCameraPosition();
    this.lighting.updateFollow(this.cameraTarget);
  }

  private syncCameraPosition(): void {
    this.camera.position.copy(this.cameraTarget).add(CAMERA_ISO_OFFSET);
    this.camera.lookAt(this.cameraTarget);
  }

  private handleGameEvent = (event: GameEvent): void => {
    const store = useStage1Store.getState();
    switch (event.type) {
      case 'WORLD_INIT': {
        this.player.snapToGrid(event.snapshot.player.pos);
        this.cameraTarget.copy(this.player.root.position);
        this.syncCameraPosition();
        store.setWorldMeta(
          this.mapConfig.name,
          event.snapshot.player.name,
          event.snapshot.player.pos
        );
        break;
      }
      case 'TILE_CLICK_RESULT': {
        this.groundPicker.triggerClickEffect(event.target, event.accepted);
        store.setLastClick({
          target: event.target,
          walkable: event.walkable,
          accepted: event.accepted,
          tick: event.tick,
        });
        this.overlay.pushClickToast(event.target, event.accepted);
        break;
      }
      case 'ENTITY_MOVED': {
        if (event.entityId === 'player_1') {
          this.player.moveToGrid(event.to, event.facing, event.durationMs);
          store.setPlayerGrid(event.to);
        }
        break;
      }
      default:
        break;
    }
  };

  private collectMetrics(dtSec: number): void {
    this.fpsFrames += 1;
    this.fpsElapsed += dtSec;
    if (this.fpsElapsed >= 0.4) {
      const fps = Math.round(this.fpsFrames / this.fpsElapsed);
      useStage1Store.getState().setMetrics({
        fps,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        zoom: Number(this.zoom.toFixed(2)),
      });
      this.fpsFrames = 0;
      this.fpsElapsed = 0;
    }
  }

  private isInBounds(coord: GridCoord): boolean {
    return (
      coord.x >= 0 &&
      coord.y >= 0 &&
      coord.x < this.mapConfig.width &&
      coord.y < this.mapConfig.height
    );
  }

  private onPointerMove = (e: PointerEvent): void => {
    const coord = this.groundPicker.pickGridFromClientPoint(
      e.clientX,
      e.clientY,
      this.renderer.domElement,
      this.camera
    );
    if (!coord || !this.isInBounds(coord)) {
      this.groundPicker.setHoverTile(null, false);
      useStage1Store.getState().setHover(null, false);
      return;
    }
    const walkable = this.isWalkableCheck(coord.x, coord.y);
    this.groundPicker.setHoverTile(coord, walkable);
    useStage1Store.getState().setHover(coord, walkable);
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    const coord = this.groundPicker.pickGridFromClientPoint(
      e.clientX,
      e.clientY,
      this.renderer.domElement,
      this.camera
    );
    if (!coord || !this.isInBounds(coord)) return;

    this.transport.sendCommand({
      type: 'CLICK_TILE',
      target: coord,
      mode: e.shiftKey ? 'walk' : 'run',
    });
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom + delta));
    this.camera.zoom = this.zoom;
    this.camera.updateProjectionMatrix();
  };

  private onResize = (): void => {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const aspect = width / height;
    const halfH = BASE_FRUSTUM_SIZE / 2;
    const halfW = halfH * aspect;

    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(width, height);
    this.overlay.resize(width, height);
  };

  private bindDomEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('resize', this.onResize);
  }

  private unbindDomEvents(): void {
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('resize', this.onResize);
  }
}
