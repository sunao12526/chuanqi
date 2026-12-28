import * as THREE from 'three';
import {
  TILE_SIZE,
  type EquipSlot,
  type GameEvent,
  type GridCoord,
  type ItemQuality,
  type MapConfig,
  type SkillId,
} from '@chuanqi/shared';
import type { ITransport } from '../bridge/ITransport';
import { useStage1Store, type MinimapBlip } from '../bridge/store';
import {
  HudOverlay2D,
  type EntityBarEntry,
  type LootLabelEntry,
} from '../overlay/HudOverlay2D';
import { GroundPicker } from './GroundPicker';
import { LightingRig } from './LightingRig';
import { LootVisual } from './LootVisual';
import { buildMapScene, type BuiltMapScene } from './MapMeshBuilder';
import { MonsterVisual } from './MonsterVisual';
import { PlayerPlaceholder } from './PlayerPlaceholder';
import { SkillVfxManager } from './SkillVfxManager';

const BASE_FRUSTUM_SIZE = 20;
const MIN_ZOOM = 0.65;
const MAX_ZOOM = 1.85;
const CAMERA_ISO_OFFSET = new THREE.Vector3(26, 26 * Math.SQRT2, 26);

export interface RendererSaveCallback {
  onKeyEventSave: (reason: string) => void;
}

export class GameRenderer {
  private readonly container: HTMLElement;
  private readonly transport: ITransport;
  private readonly mapConfig: MapConfig;
  private readonly isWalkableCheck: (x: number, y: number) => boolean;
  private readonly saveCb?: RendererSaveCallback;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;
  private readonly lighting: LightingRig;
  private readonly builtMap: BuiltMapScene;
  private readonly groundPicker: GroundPicker;
  private readonly player: PlayerPlaceholder;
  private readonly overlay: HudOverlay2D;
  private readonly vfx: SkillVfxManager;

  private readonly monsters = new Map<string, MonsterVisual>();
  private readonly loots = new Map<string, LootVisual>();
  private readonly entityRaycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();

  private readonly cameraTarget = new THREE.Vector3();
  private readonly tempHeadPos = new THREE.Vector3();
  private zoom = 1.0;

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private fpsFrames = 0;
  private fpsElapsed = 0;
  private minimapElapsed = 0;
  private unsubscribeTransport: (() => void) | null = null;
  private unsubscribeGridToggle: (() => void) | null = null;

  constructor(
    container: HTMLElement,
    overlayCanvas: HTMLCanvasElement,
    transport: ITransport,
    mapConfig: MapConfig,
    isWalkableCheck: (x: number, y: number) => boolean,
    saveCb?: RendererSaveCallback
  ) {
    this.container = container;
    this.transport = transport;
    this.mapConfig = mapConfig;
    this.isWalkableCheck = isWalkableCheck;
    this.saveCb = saveCb;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x100e12);
    this.scene.fog = new THREE.Fog(0x100e12, 34, 78);

    const aspect = width / height;
    const halfH = BASE_FRUSTUM_SIZE / 2;
    const halfW = halfH * aspect;
    this.camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.5, 160);

    this.lighting = new LightingRig(this.scene);
    this.builtMap = buildMapScene(mapConfig);
    this.builtMap.gridLines.visible = useStage1Store.getState().showGridLines;
    this.scene.add(this.builtMap.root);

    this.groundPicker = new GroundPicker(this.scene);
    this.vfx = new SkillVfxManager(this.scene);
    this.player = new PlayerPlaceholder(mapConfig.playerSpawn);
    this.scene.add(this.player.root);

    this.cameraTarget.copy(this.player.root.position);
    this.syncCameraPosition();

    this.overlay = new HudOverlay2D(overlayCanvas);
    this.overlay.resize(width, height);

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
      this.renderOverlay(dtSec);

      this.collectLowFreqUiMetrics(dtSec);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public resetZoom(): void {
    this.zoom = 1.0;
    this.camera.zoom = this.zoom;
    this.camera.updateProjectionMatrix();
  }

  public triggerSkill(skillId: SkillId): void {
    this.transport.sendCommand({ type: 'USE_SKILL', skillId });
  }

  public triggerPickupNearby(): void {
    this.transport.sendCommand({ type: 'PICKUP_LOOT' });
  }

  public triggerUsePotion(): void {
    this.transport.sendCommand({ type: 'USE_POTION' });
  }

  public triggerEquipItem(itemInstanceId: string): void {
    this.transport.sendCommand({ type: 'EQUIP_ITEM', itemInstanceId });
  }

  public triggerUnequipItem(slot: EquipSlot): void {
    this.transport.sendCommand({ type: 'UNEQUIP_ITEM', slot });
  }

  public triggerSortBag(): void {
    this.transport.sendCommand({ type: 'SORT_BAG' });
  }

  public triggerDismantleItem(itemInstanceId: string): void {
    this.transport.sendCommand({ type: 'DISMANTLE_ITEM', itemInstanceId });
  }

  public triggerSetLootFilter(minQuality: ItemQuality): void {
    this.transport.sendCommand({ type: 'SET_LOOT_FILTER', minQuality });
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
    this.vfx.dispose();
    this.builtMap.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  private update(dtSec: number): void {
    this.player.update(dtSec);
    this.groundPicker.update(dtSec);
    this.vfx.update(dtSec);

    for (const m of this.monsters.values()) {
      m.update(dtSec);
    }
    for (const l of this.loots.values()) {
      l.update(dtSec);
    }

    const damp = 1 - Math.exp(-8 * dtSec);
    this.cameraTarget.lerp(this.player.root.position, damp);
    this.syncCameraPosition();
    this.lighting.updateFollow(this.cameraTarget);
  }

  private renderOverlay(dtSec: number): void {
    const store = useStage1Store.getState();
    const bars: EntityBarEntry[] = [];

    this.player.getHeadWorldPosition(this.tempHeadPos);
    bars.push({
      name: `${store.playerName} Lv.${store.playerStats.level}`,
      worldHead: this.tempHeadPos.clone(),
      hpRatio: store.playerStats.hp / Math.max(1, store.playerStats.maxHp),
      isPlayer: true,
    });

    for (const m of this.monsters.values()) {
      if (!m.alive) continue;
      const head = new THREE.Vector3();
      m.getHeadWorldPosition(head);
      bars.push({
        name: m.name,
        worldHead: head,
        hpRatio: m.hp / Math.max(1, m.maxHp),
        isPlayer: false,
        isElite: m.isElite,
        statusTag: m.aiState === 'return' ? '归位回血' : undefined,
      });
    }

    const lootLabels: LootLabelEntry[] = [];
    for (const l of this.loots.values()) {
      const pos = new THREE.Vector3();
      l.getLabelWorldPosition(pos);
      lootLabels.push({
        name: l.snapshot.name,
        quality: l.snapshot.quality,
        worldPos: pos,
      });
    }

    this.overlay.render(dtSec, this.camera, bars, lootLabels);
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
        if (event.snapshot.player.appearance) {
          this.player.applyAppearance(event.snapshot.player.appearance);
        }
        this.cameraTarget.copy(this.player.root.position);
        this.syncCameraPosition();
        store.setWorldMeta(
          this.mapConfig.name,
          event.snapshot.player.name,
          event.snapshot.player.pos,
          event.snapshot.playerStats
        );

        // 同步怪物实例（支持读档后重绘不重复叠加）
        for (const ent of event.snapshot.entities) {
          if (ent.kind === 'monster') {
            const existing = this.monsters.get(ent.id);
            if (existing) {
              if (ent.alive) existing.respawn(ent);
              else existing.setDead();
            } else {
              const mv = new MonsterVisual(ent);
              this.monsters.set(ent.id, mv);
              this.scene.add(mv.root);
            }
          }
        }
        break;
      }

      case 'APPEARANCE_CHANGED': {
        if (event.entityId === 'player_1') {
          this.player.applyAppearance(event.appearance);
        }
        break;
      }

      case 'SAVE_TRIGGERED': {
        this.saveCb?.onKeyEventSave(event.reason);
        break;
      }

      case 'ENTITY_SPAWNED': {
        if (event.entity.kind === 'monster') {
          const existing = this.monsters.get(event.entity.id);
          if (existing) {
            existing.respawn(event.entity);
          } else {
            const mv = new MonsterVisual(event.entity);
            this.monsters.set(event.entity.id, mv);
            this.scene.add(mv.root);
          }
        }
        break;
      }

      case 'TILE_CLICK_RESULT': {
        this.groundPicker.triggerClickEffect(event.target, event.accepted);
        this.overlay.pushClickToast(event.target, event.accepted);
        break;
      }

      case 'ENTITY_MOVED': {
        if (event.entityId === 'player_1') {
          this.player.moveToGrid(event.to, event.facing, event.durationMs);
          store.setPlayerGrid(event.to);
        } else {
          const m = this.monsters.get(event.entityId);
          m?.moveToGrid(event.to, event.facing, event.durationMs);
        }
        break;
      }

      case 'ENTITY_AI_STATE_CHANGED': {
        const m = this.monsters.get(event.entityId);
        if (m) m.aiState = event.aiState;
        break;
      }

      case 'SKILL_CAST': {
        if (event.casterId === 'player_1') {
          this.player.setFacing(event.facing);
        }
        this.vfx.spawnSkillEffect(event.skillId, event.affectedTiles);
        break;
      }

      case 'DAMAGE_DEALT': {
        const monster = this.monsters.get(event.targetId);
        if (monster) {
          monster.hp = event.targetHp;
          if (!event.isMiss) monster.triggerHitFlash();
        }
        if (event.isMiss) {
          this.overlay.spawnFloatingText(event.targetPos, 'MISS', '#a8a29e', 13, 28);
        } else if (event.isCrit) {
          this.overlay.spawnFloatingText(
            event.targetPos,
            `暴击 -${event.amount}`,
            event.targetId === 'player_1' ? '#ef4444' : '#facc15',
            18,
            46
          );
        } else {
          this.overlay.spawnFloatingText(
            event.targetPos,
            `-${event.amount}`,
            event.targetId === 'player_1' ? '#f87171' : '#ffffff',
            14,
            34
          );
        }
        break;
      }

      case 'ENTITY_HEALED': {
        const m = this.monsters.get(event.entityId);
        if (m) m.hp = event.hp;
        this.overlay.spawnFloatingText(event.pos, `+${event.amount}`, '#4ade80', 14, 34);
        break;
      }

      case 'ENTITY_DIED': {
        const m = this.monsters.get(event.entityId);
        m?.setDead();
        if (event.expGained) {
          this.overlay.spawnFloatingText(event.pos, `+${event.expGained} EXP`, '#c084fc', 13, 44);
        }
        break;
      }

      case 'LOOT_DROPPED': {
        const lv = new LootVisual(event.loot);
        this.loots.set(event.loot.lootId, lv);
        this.scene.add(lv.root);
        break;
      }

      case 'LOOT_PICKED':
      case 'LOOT_EXPIRED': {
        const lv = this.loots.get(event.lootId);
        if (lv) {
          this.scene.remove(lv.root);
          this.loots.delete(event.lootId);
        }
        break;
      }

      case 'PLAYER_STATS_CHANGED': {
        store.setPlayerStats(event.stats, event.logMessage);
        break;
      }

      default:
        break;
    }
  };

  private pickInteractiveEntity(clientX: number, clientY: number): {
    kind: 'monster' | 'loot';
    id: string;
  } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.entityRaycaster.setFromCamera(this.pointerNdc, this.camera);

    const targets: THREE.Object3D[] = [];
    for (const m of this.monsters.values()) {
      if (m.alive) targets.push(m.pickMesh);
    }
    for (const l of this.loots.values()) {
      targets.push(l.pickMesh);
    }
    if (targets.length === 0) return null;

    const hits = this.entityRaycaster.intersectObjects(targets, false);
    const first = hits[0]?.object;
    if (!first) return null;

    if (first.userData.pickKind === 'monster') {
      return { kind: 'monster', id: String(first.userData.entityId) };
    }
    if (first.userData.pickKind === 'loot') {
      return { kind: 'loot', id: String(first.userData.lootId) };
    }
    return null;
  }

  private collectLowFreqUiMetrics(dtSec: number): void {
    this.fpsFrames += 1;
    this.fpsElapsed += dtSec;
    if (this.fpsElapsed >= 0.45) {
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

    // 小地图低频刷新（4Hz），避免每帧触发 React 重绘
    this.minimapElapsed += dtSec;
    if (this.minimapElapsed >= 0.25) {
      this.minimapElapsed = 0;
      const blips: MinimapBlip[] = [];
      for (const m of this.monsters.values()) {
        if (!m.alive) continue;
        blips.push({
          x: Math.floor(m.root.position.x / TILE_SIZE),
          y: Math.floor(m.root.position.z / TILE_SIZE),
          kind: m.isElite ? 'elite' : 'monster',
        });
      }
      for (const l of this.loots.values()) {
        if (l.snapshot.quality !== 'white') {
          blips.push({
            x: l.snapshot.pos.x,
            y: l.snapshot.pos.y,
            kind: 'loot',
            quality: l.snapshot.quality,
          });
        }
      }
      useStage1Store.getState().setMinimapBlips(blips);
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
    if (useStage1Store.getState().activeModal !== 'none') return;

    const picked = this.pickInteractiveEntity(e.clientX, e.clientY);
    if (picked) {
      if (picked.kind === 'monster') {
        this.transport.sendCommand({ type: 'ATTACK_ENTITY', targetEntityId: picked.id });
      } else {
        this.transport.sendCommand({ type: 'PICKUP_LOOT', lootId: picked.id });
      }
      return;
    }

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

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    const key = e.key.toLowerCase();
    const store = useStage1Store.getState();

    if (key === 'b' || key === 'i') {
      store.toggleModal('inventory');
      return;
    }
    if (e.key === 'Escape') {
      if (store.activeModal === 'inventory') {
        store.setActiveModal('none');
      } else {
        store.toggleModal('system');
      }
      return;
    }

    if (store.activeModal !== 'none') return;

    if (key === '1') {
      this.triggerSkill('half_moon');
    } else if (key === '2') {
      this.triggerSkill('fire_sword');
    } else if (e.key === ' ' || key === 'f') {
      e.preventDefault();
      this.triggerPickupNearby();
    } else if (key === 'q') {
      this.triggerUsePotion();
    }
  };

  private onWheel = (e: WheelEvent): void => {
    if (useStage1Store.getState().activeModal !== 'none') return;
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
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('resize', this.onResize);
  }

  private unbindDomEvents(): void {
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('resize', this.onResize);
  }
}
