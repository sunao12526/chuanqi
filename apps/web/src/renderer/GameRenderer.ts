import * as THREE from 'three';
import {
  TILE_SIZE,
  WORLD_MAPS,
  type EquipSlot,
  type GameEvent,
  type GridCoord,
  type ItemQuality,
  type MapConfig,
  type SkillId,
  type WorldSnapshot,
} from '@chuanqi/shared';
import type { ITransport } from '../bridge/ITransport';
import { useStage1Store, type MinimapBlip } from '../bridge/store';
import {
  HudOverlay2D,
  type EntityBarEntry,
  type LootLabelEntry,
} from '../overlay/HudOverlay2D';
import { AssetManager } from './AssetManager';
import { GroundPicker } from './GroundPicker';
import { LightingRig } from './LightingRig';
import { LootVisual } from './LootVisual';
import {
  buildMapScene,
  getMapFogColor,
  type BuiltMapScene,
} from './MapMeshBuilder';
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
  private mapConfig: MapConfig;
  private readonly isWalkableCheck: (x: number, y: number) => boolean;
  private readonly saveCb?: RendererSaveCallback;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;
  private readonly lighting: LightingRig;
  private builtMap: BuiltMapScene;
  private readonly groundPicker: GroundPicker;
  private readonly player: PlayerPlaceholder;
  private readonly overlay: HudOverlay2D;
  private readonly vfx: SkillVfxManager;
  private readonly assets: AssetManager;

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
    initialMapConfig: MapConfig,
    isWalkableCheck: (x: number, y: number) => boolean,
    saveCb?: RendererSaveCallback
  ) {
    this.container = container;
    this.transport = transport;
    this.mapConfig = initialMapConfig;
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
    const fogHex = getMapFogColor(initialMapConfig.theme);
    this.scene.background = new THREE.Color(fogHex);
    this.scene.fog = new THREE.Fog(fogHex, 34, 78);

    const aspect = width / height;
    const halfH = BASE_FRUSTUM_SIZE / 2;
    const halfW = halfH * aspect;
    this.camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.5, 160);

    this.assets = new AssetManager();
    this.lighting = new LightingRig(this.scene);
    this.builtMap = buildMapScene(initialMapConfig);
    this.builtMap.gridLines.visible = useStage1Store.getState().showGridLines;
    this.scene.add(this.builtMap.root);

    this.groundPicker = new GroundPicker(this.scene);
    this.vfx = new SkillVfxManager(this.scene);
    this.player = new PlayerPlaceholder(initialMapConfig.playerSpawn, this.assets);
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

  public triggerEnhanceItem(
    targetKind: 'equipped' | 'bag',
    slot?: EquipSlot,
    itemInstanceId?: string
  ): void {
    this.transport.sendCommand({ type: 'ENHANCE_ITEM', targetKind, slot, itemInstanceId });
  }

  public triggerSetLootFilter(minQuality: ItemQuality): void {
    this.transport.sendCommand({ type: 'SET_LOOT_FILTER', minQuality });
  }

  public triggerTeleportMap(targetMapId: string, targetSpawn?: GridCoord): void {
    this.transport.sendCommand({ type: 'TELEPORT_MAP', targetMapId, targetSpawn });
  }

  public dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.unbindDomEvents();
    this.unsubscribeTransport?.();
    this.unsubscribeGridToggle?.();
    this.clearDynamicEntities();
    this.player.dispose();
    this.groundPicker.dispose();
    this.vfx.dispose();
    this.builtMap.dispose();
    this.assets.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  private clearDynamicEntities(): void {
    for (const m of this.monsters.values()) {
      m.dispose();
      this.scene.remove(m.root);
    }
    this.monsters.clear();
    for (const l of this.loots.values()) {
      this.scene.remove(l.root);
    }
    this.loots.clear();
  }

  /**
   * 跨图切换时彻底释放旧地图几何体与贴图显存，防止长时跨图显存泄漏
   */
  private rebuildForSnapshot(snapshot: WorldSnapshot): void {
    const nextConfig = WORLD_MAPS[snapshot.mapId] ?? this.mapConfig;
    if (nextConfig.id !== this.mapConfig.id) {
      this.scene.remove(this.builtMap.root);
      this.builtMap.dispose();

      this.mapConfig = nextConfig;
      this.builtMap = buildMapScene(nextConfig);
      this.builtMap.gridLines.visible = useStage1Store.getState().showGridLines;
      this.scene.add(this.builtMap.root);

      const fogHex = getMapFogColor(nextConfig.theme);
      this.scene.background = new THREE.Color(fogHex);
      this.scene.fog = new THREE.Fog(fogHex, 34, 78);
    }

    this.clearDynamicEntities();

    this.player.snapToGrid(snapshot.player.pos);
    if (snapshot.player.appearance) {
      this.player.applyAppearance(snapshot.player.appearance);
    }
    this.cameraTarget.copy(this.player.root.position);
    this.syncCameraPosition();

    const store = useStage1Store.getState();
    store.setWorldMeta(
      this.mapConfig.id,
      this.mapConfig.name,
      snapshot.player.name,
      snapshot.player.pos,
      snapshot.playerStats
    );

    let bossEnt = null;
    for (const ent of snapshot.entities) {
      if (ent.kind === 'monster') {
        const mv = new MonsterVisual(ent, this.assets);
        this.monsters.set(ent.id, mv);
        this.scene.add(mv.root);
        if (ent.isBoss) bossEnt = ent;
      }
    }
    store.setBossHud(
      bossEnt
        ? { name: bossEnt.name, hp: bossEnt.hp, maxHp: bossEnt.maxHp, alive: bossEnt.alive }
        : null
    );
  }

  private update(dtSec: number): void {
    this.player.update(dtSec);
    this.groundPicker.update(dtSec);
    this.vfx.update(dtSec);

    for (const ring of this.builtMap.portalRings) {
      ring.rotation.z += dtSec * 1.4;
    }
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
    // 传送门标签
    for (const portal of this.mapConfig.portals) {
      lootLabels.push({
        name: `❖ ${portal.label}`,
        quality: 'blue',
        worldPos: new THREE.Vector3(
          (portal.pos.x + 0.5) * TILE_SIZE,
          2.6,
          (portal.pos.y + 0.5) * TILE_SIZE
        ),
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
      case 'WORLD_INIT':
      case 'MAP_CHANGED': {
        this.rebuildForSnapshot(event.snapshot);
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
            const mv = new MonsterVisual(event.entity, this.assets);
            this.monsters.set(event.entity.id, mv);
            this.scene.add(mv.root);
          }
          if (event.entity.isBoss) {
            store.setBossHud({
              name: event.entity.name,
              hp: event.entity.hp,
              maxHp: event.entity.maxHp,
              alive: true,
            });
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
          this.player.triggerAttackAnim();
        }
        this.vfx.spawnSkillEffect(event.skillId, event.affectedTiles);
        break;
      }

      case 'DAMAGE_DEALT': {
        const attackerMonster = this.monsters.get(event.attackerId);
        attackerMonster?.triggerAttackAnim();
        const monster = this.monsters.get(event.targetId);
        if (monster) {
          monster.hp = event.targetHp;
          if (!event.isMiss) monster.triggerHitFlash();
          if (store.bossHud && monster.name === store.bossHud.name) {
            store.setBossHud({
              ...store.bossHud,
              hp: event.targetHp,
              alive: event.targetHp > 0,
            });
          }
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
        if (m) {
          m.hp = event.hp;
          if (store.bossHud && m.name === store.bossHud.name) {
            store.setBossHud({ ...store.bossHud, hp: event.hp });
          }
        }
        this.overlay.spawnFloatingText(event.pos, `+${event.amount}`, '#4ade80', 14, 34);
        break;
      }

      case 'ENTITY_DIED': {
        const m = this.monsters.get(event.entityId);
        if (m) {
          m.setDead();
          if (store.bossHud && m.name === store.bossHud.name) {
            store.setBossHud({ ...store.bossHud, hp: 0, alive: false });
          }
        }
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

  private pickInteractiveEntity(clientX: number, clientY: number):
    | { kind: 'monster'; id: string }
    | { kind: 'loot'; id: string }
    | { kind: 'portal'; targetMapId: string; targetSpawn: GridCoord }
    | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.entityRaycaster.setFromCamera(this.pointerNdc, this.camera);

    const targets: THREE.Object3D[] = [...this.builtMap.portalPickMeshes];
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
    if (first.userData.pickKind === 'portal') {
      return {
        kind: 'portal',
        targetMapId: String(first.userData.targetMapId),
        targetSpawn: first.userData.targetSpawn as GridCoord,
      };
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

    this.minimapElapsed += dtSec;
    if (this.minimapElapsed >= 0.25) {
      this.minimapElapsed = 0;
      const blips: MinimapBlip[] = [];
      for (const m of this.monsters.values()) {
        if (!m.alive) continue;
        blips.push({
          x: Math.floor(m.root.position.x / TILE_SIZE),
          y: Math.floor(m.root.position.z / TILE_SIZE),
          kind: m.name.includes('首领') ? 'boss' : m.isElite ? 'elite' : 'monster',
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
      } else if (picked.kind === 'loot') {
        this.transport.sendCommand({ type: 'PICKUP_LOOT', lootId: picked.id });
      } else if (picked.kind === 'portal') {
        this.triggerTeleportMap(picked.targetMapId, picked.targetSpawn);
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
