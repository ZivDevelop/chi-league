import { customMove, sample, legModeOf, type Move } from '@/studio/model';
import { EffectClip } from '@/studio/effects';
import type { Appearance } from '@/data/appearance';
import * as THREE from 'three';
import { martialAccent, sampleMove, trackFromPair, type MoveTrack } from './animation';
import { moveTrackFor } from './move-anim';
import { registerLimbs, unregisterLimbs, type Limb, type LimbSource } from './limbs';
import { DodgeAura, dodgeMotion } from './dodge';
import { FIGHTER, IMPACT } from '@/data/arena';
import { activeAbilityOf, chainStepOf, getKit } from '@/data/elements';
import type { Fighter, WorldState } from '@/sim/types';
import { TICK_RATE } from '@/sim/types';
import { glow, TEAM_COLORS } from './materials';
import { buildFlair, type FlairMesh } from './flair-mesh';
import type { Flair } from '@/league/flair';
import {
  AIR_FALL,
  AIR_RISE,
  CHANNEL,
  CROUCH,
  DEFAULT_POSE,
  GUARD,
  JOINTS,
  LUNGE,
  POSE_BY_ABILITY,
  ROLL_TUCK,
  STAGGER,
  SURF_STANCE,
  lerpPose,
  mirrorPose,
  rigRotation,
  type Euler3,
  type Pose,
} from './poses';
import { buildRig, type Rig } from './rig';
import { requestSkinnedAssets, skinnedEnabled, skinnedReady, SkinnedBody } from './skinned-body';
import { TeamAura } from './team-aura';

/** Weight on the rear leg: the load before a strike (right hand leading). */
const WEIGHT_BACK: Pose = { hipL: [0.32, 0, 0.12], kneeL: [-0.3, 0, 0], hipR: [0.42, 0, -0.14], kneeR: [-1.05, 0, 0] };
/** Stepped in: lead knee bent over the toe, rear leg driving long. */
const WEIGHT_STEP: Pose = { hipL: [0.78, 0, 0.12], kneeL: [-1.05, 0, 0], hipR: [-0.5, 0, -0.12], kneeR: [-0.35, 0, 0] };

const hex = (value: string | undefined, fallback: number): number => (value && /^#[0-9a-f]{6}$/i.test(value) ? Number.parseInt(value.slice(1), 16) : fallback);

/** Flash target. Reused rather than allocated per frame per material. */
const WHITE = new THREE.Color(0xffffff);

/**
 * Renders and animates one fighter.
 *
 * Poses are driven directly by simulation state and by how far through a
 * committed window the fighter is, so the animation cannot drift out of sync
 * with what the hitboxes are actually doing — the windup you see IS the windup
 * you can punish.
 */
export class FighterView implements LimbSource {
  readonly group = new THREE.Group();
  /** Ally/enemy rim and foot ring; the match view sets the relation. */
  readonly teamAura: TeamAura;

  private readonly rig: Rig;
  /** The fighter id this view registered its limbs under (see ./limbs). */
  private limbId = -1;
  private readonly aura: THREE.Mesh;
  /** Gold rings under a bender on a Last Stand. */
  private readonly standRing: THREE.Group;
  /** Set by the match view while this bender is on a Last Stand. */
  lastStand = false;
  /** The share of the Last Stand surge still left, 0..1, and whether it has run dry. */
  standLeft = 1;
  standSpent = false;
  /** The surge's countdown: a gold arc around the rings that drains to red. */
  private readonly standTimer: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly trail: THREE.Mesh;
  private readonly dodgeAura: DodgeAura;
  private wasFlipping = false;
  private flipYaw = 0;
  private readonly kitColor: number;

  /** Gait phase, advanced by distance travelled so the feet do not skate. */
  private studioClips: EffectClip[] = [];
  private studioId = '';
  private studioDirectionStamp = '';
  private studioDirection = 0;
  private stride = 0;
  private cinematicFloor = 0;
  private executionGlow=false;
  private lastX = 0;
  private lastZ = 0;
  private landSquash = 0;
  /** Current hit-flash strength, so materials are only touched when it moves. */
  private flash = 0;
  private castEntry: Pose = GUARD;
  private lastCastStart = -1;
  private renderedPose: Pose = GUARD;
  private renderTick = 0;
  /** Costume colours, captured lazily so the flash can restore them exactly. */
  private readonly baseColors = new Map<THREE.Material, THREE.Color>();
  /** The dud/star look over the head (league/flair.ts), riding the neck. */
  private flair: FlairMesh | null = null;
  /** The skinned character, once its assets have loaded. The procedural rig keeps running underneath as its driver. */
  private skin: SkinnedBody | null = null;
  private readonly appearance?: Appearance;
  private readonly hipsRest = new THREE.Vector3();
  private flinchForward = 0;
  private flinchSide = 0;
  /** Body hop from the move track (jump kicks, ultimate lifts), in world units. */
  private rise = 0;
  /** The current move's track takes the legs (kicks, stomps): walking never overrides them. */
  private trackLegs = false;

  constructor(fighter: Fighter, appearance?: Appearance, accent?: number) {
    const kit = getKit(fighter.element);
    this.kitColor = kit.color;
    this.appearance = appearance;
    requestSkinnedAssets();
    // Costume carries the ELEMENT, the sash carries the SEAT. In a mirror match
    // the two fighters still have to be told apart at a glance.
    this.rig = buildRig(accent ?? TEAM_COLORS[fighter.id === 0 ? 0 : 1], kit.colorDim, kit.color, appearance);
    this.group.add(this.rig.root);
    this.hipsRest.copy(this.rig.hips.position);
    this.dodgeAura = new DodgeAura(fighter.element);
    this.group.add(this.dodgeAura.group);

    // Speed streak shown during a dash. Replaces flickering the body on and
    // off, which read as a rendering bug rather than as invulnerability.
    const trailGeo = new THREE.ConeGeometry(0.42, 1.9, 32, 8, true);
    trailGeo.rotateX(Math.PI / 2);
    trailGeo.translate(0, 0, 0.95);
    this.trail = new THREE.Mesh(trailGeo, glow(kit.color, 0.3));
    this.trail.position.y = 1.0;
    this.trail.visible = false;
    this.group.add(this.trail);

    const auraGeo = new THREE.RingGeometry(0.68, 0.72, 64);
    auraGeo.rotateX(-Math.PI / 2);
    this.aura = new THREE.Mesh(auraGeo, glow(kit.color, 0.3));
    this.aura.position.y = 0.03;
    this.group.add(this.aura);
    this.standRing = new THREE.Group();
    for (const [inner, outer, opacity] of [[0.9, 1.05, 0.85], [1.3, 1.36, 0.5]] as const) {
      const g = new THREE.RingGeometry(inner, outer, 64);
      g.rotateX(-Math.PI / 2);
      this.standRing.add(new THREE.Mesh(g, glow(0xffc83d, opacity)));
    }
    this.standRing.position.y = 0.05;
    this.standRing.visible = false;
    this.group.add(this.standRing);
    // One theta band, so the draw range trims it from the start like a clock hand.
    const timerGeo = new THREE.RingGeometry(1.5, 1.66, 64, 1, Math.PI / 2, Math.PI * 2);
    timerGeo.rotateX(-Math.PI / 2);
    this.standTimer = new THREE.Mesh(timerGeo, glow(0xffc83d, 0.9));
    this.standTimer.position.y = 0.06;
    this.standTimer.visible = false;
    this.group.add(this.standTimer);

    // Blob shadow: grounds the fighter far better than the shadow map alone at
    // this camera distance, and it is the main cue for jump height.
    const shadowGeo = new THREE.CircleGeometry(0.46, 48);
    shadowGeo.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.36 }),
    );
    this.shadow.position.y = 0.016;
    this.group.add(this.shadow);

    this.lastX = fighter.pos.x;
    this.lastZ = fighter.pos.z;
    this.teamAura = new TeamAura(this.group, this.rig.root);
  }

  /** A hand or foot in world space, as last posed (see ./limbs). */
  limbPosition(limb: Limb, out: THREE.Vector3): THREE.Vector3 {
    if (this.skin) return this.skin.anchors[limb].getWorldPosition(out);
    if (limb === 'handL' || limb === 'handR') return this.rig[limb].getWorldPosition(out);
    return this.rig[limb === 'footL' ? 'kneeL' : 'kneeR'].localToWorld(out.set(0, -0.46, -0.05));
  }

  /** Sample the actual animated hand at release, before the next render frame. */
  emissionPoint(world: WorldState, f: Fighter): THREE.Vector3 {
    this.sync(world, f, f.pos.x, f.pos.z, 0, world.tick / TICK_RATE);
    this.group.updateMatrixWorld(true);
    const def = activeAbilityOf(f, f.activeAbility);
    const sign = def?.kind === 'arc' || def?.kind === 'hitscan' ? -1 : def ? chainStepOf(def, f.chainStep).hand ?? 1 : 1;
    if (this.skin) { this.skin.finalize(); this.group.updateMatrixWorld(true); }
    const hand = this.skin ? (sign >= 0 ? this.skin.anchors.handL : this.skin.anchors.handR) : sign >= 0 ? this.rig.handL : this.rig.handR;
    return hand.getWorldPosition(new THREE.Vector3());
  }

  /** Swaps the procedural meshes for the skinned character. The procedural joints stay as the driver. */
  private attachSkin(fighter: Fighter): void {
    const a = this.appearance;
    const kit = getKit(fighter.element);
    const face = a?.face ?? fighter.id * 137 + 11;
    const female = face % 2 === 1;
    const shirt = hex(a?.armor, kit.colorDim);
    const pants = new THREE.Color(shirt).multiplyScalar(0.09).getHex();
    this.rig.root.traverse((o) => { if (o instanceof THREE.Mesh) o.visible = false; });
    this.skin = new SkinnedBody(this.rig, {
      female,
      build: ((face * 7919) % 100) / 100,
      skin: hex(a?.skin, 0xc68e64),
      hair: hex(a?.hair, 0x241c19),
      style: a?.style ?? face % 6,
      beard: !female && face % 5 === 0,
      shirt,
      pants,
      trim: hex(a?.trim, 0xe8e2d6),
      wrap: hex(a?.cloth, 0xd9d0bd),
      element: fighter.element,
      elementColor: kit.color,
    }, this.hipsRest);
    if (this.flair) { this.flair.group.parent?.remove(this.flair.group); this.skin.anchors.neck.add(this.flair.group); }
  }

  /** Victory beat on the skinned body (no-op on the procedural rig). Empty string ends it. */
  celebrate(clip: '' | 'Dance_Loop' | 'Yes' | 'Idle_FoldArms_Loop'): void { this.skin?.celebrate(clip); }

  /** Where flair and the first-person camera ride: the skinned head, or the procedural neck. */
  private get head(): THREE.Object3D { return this.skin ? this.skin.anchors.neck : this.rig.neck; }

  /**
   * Trailer first-person cam: the world point between the eyes, and hides the
   * head so the camera is not inside it. The next sync() shows it again.
   */
  /** Put a dud/star look on the head (or take it off with null). Cosmetic only. */
  setFlair(f: Flair | null): void {
    if (this.flair) {
      this.flair.group.parent?.remove(this.flair.group);
      this.flair.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    }
    this.flair = f ? buildFlair(f) : null;
    if (this.flair) this.head.add(this.flair.group);
  }

  eyePoint(out: THREE.Vector3): THREE.Vector3 {
    if (this.skin) {
      this.skin.finalize();
      this.group.updateMatrixWorld(true);
      const p = this.skin.anchors.neck.localToWorld(out.set(0, 0.1, -0.02));
      this.skin.headScale = 0.001;
      return p;
    }
    this.group.updateMatrixWorld(true);
    this.rig.neck.visible = false;
    return this.rig.neck.localToWorld(out.set(0, 0.11, 0));
  }

  /** After a respawn teleport, jump the view instead of interpolating to it. */
  snapTo(x: number, z: number): void {
    this.lastX = x;
    this.lastZ = z;
    this.stride = 0;
    this.landSquash = 0;
    this.lastCastStart = -1;
    this.renderedPose = GUARD;
    this.group.position.set(x, 0, z);
  }

  /**
   * @param x,z interpolated ground position (between sim ticks)
   * @param dt  real seconds since the last frame
   */
  sync(
    world: WorldState,
    fighter: Fighter,
    x: number,
    z: number,
    dt: number,
    elapsed: number,
    subTick = 0,
  ): void {
    if (!this.skin && skinnedReady() && skinnedEnabled()) this.attachSkin(fighter);
    if (this.skin) { this.skin.force = false; this.skin.headScale = 1; }
    registerLimbs(fighter.id, this);
    this.limbId = fighter.id;
    this.flinchForward = 0; this.flinchSide = 0;
    if(this.executionGlow){for(const material of this.heatMaterials()){material.emissive.setHex(0);material.emissiveIntensity=1;}this.executionGlow=false;}
    this.rig.neck.position.set(0,.615,0);this.rig.neck.scale.setScalar(1);this.rig.neck.visible=true;
    this.flair?.update(elapsed);
    this.renderTick = world.tick + subTick;
    this.cinematicFloor = fighter.y;
    this.group.position.set(x, 0, z);
    const defensive = fighter.state === 'dash' && !fighter.activeAbility && !fighter.airDashing;
    if (defensive && !this.wasFlipping) {
      this.flipYaw = Math.hypot(fighter.vel.x, fighter.vel.z) > 0.01
        ? Math.atan2(fighter.vel.x, fighter.vel.z) : -fighter.yaw;
    }
    // Local +Z is the backflip travel direction. Commit it for the entire dodge.
    this.group.rotation.y = defensive ? this.flipYaw : -fighter.yaw;

    const dx = x - this.lastX;
    const dz = z - this.lastZ;
    const travelled = Math.hypot(dx, dz);
    this.lastX = x;
    this.lastZ = z;

    const planarSpeed = Math.hypot(fighter.vel.x, fighter.vel.z);
    this.stride += travelled * 2.5;

    if (fighter.state === 'cast' && fighter.castStartedAt !== this.lastCastStart) {
      this.castEntry = this.renderedPose;
      this.lastCastStart = fighter.castStartedAt;
    }
    this.rise = 0;
    this.trackLegs = false;
    let pose = this.poseFor(world, fighter, planarSpeed, elapsed);
    const base = activeAbilityOf(fighter, fighter.activeAbility);
    const def = base ? chainStepOf(base, fighter.chainStep) : null;
    const authored = customMove(fighter.activeAbility);
    // Walking drives the legs underneath an attack. Carry the same gait through
    // the final studio pose application so it cannot be overwritten afterwards.
    // Airborne moves, offensive dashes and paired cinematics keep authored legs.
    let locomotion: Pose | undefined;
    const walkingAttack = ['cast', 'active', 'recovery'].includes(fighter.state)
      || (!!authored && fighter.state === 'channel');
    if (fighter.grounded && planarSpeed > 0.5 && walkingAttack && !this.trackLegs &&
      (authored ? legModeOf(authored)==='walking' : def?.combat.weight === 'light')) {
      locomotion = this.locomotionPose(fighter, planarSpeed, elapsed);
      pose = { ...pose };
      for (const joint of ['hipL', 'hipR', 'kneeL', 'kneeR'] as const) pose[joint] = locomotion[joint];
    }
    if(authored && legModeOf(authored)==='grounded' && fighter.grounded)locomotion=GUARD;
    // Weight: the whole body loads back, steps in and drops into the strike.
    const weight = authored ? null : this.attackWeight(fighter, def);
    if (weight) {
      const { load, strike, w, hand } = weight;
      const lean = w * (0.28 * strike - 0.12 * load);
      const twist = hand * w * (0.34 * load - 0.42 * strike);
      const spine = pose.spine ?? [0, 0, 0], hips = pose.hips ?? [0, 0, 0];
      pose = { ...pose, spine: [spine[0] + lean, spine[1] + twist * 0.6, spine[2]], hips: [hips[0] + lean * 0.4, hips[1] + twist, hips[2]] };
      if (!locomotion && !this.trackLegs && fighter.grounded) {
        const stance = (legs: Pose) => (hand < 0 ? mirrorPose(legs) : legs);
        pose = lerpPose(pose, { ...pose, ...stance(WEIGHT_BACK) }, load * 0.8);
        pose = lerpPose(pose, { ...pose, ...stance(WEIGHT_STEP) }, strike);
      }
    }
    // The attack timeline already eases motion; filtering again would delay contact.
    const committed = fighter.state === 'cast' || fighter.state === 'active' || fighter.state === 'recovery' || (fighter.state === 'dash' && !fighter.activeAbility);
    this.applyPose(pose, committed ? 1 : 1 - Math.exp(-18 * dt));

    this.updateBody(fighter, planarSpeed, dt, elapsed);
    // After foot planting, so the hop lifts both feet off the deck.
    if (this.rise > 0) this.rig.body.position.y += this.rise;
    if (weight) {
      // The body faces -Z: rock back onto the rear leg, then drive through the
      // target and sink. The feet stay planted, so the knees take the drop.
      const { load, strike, w } = weight;
      this.rig.body.position.z += w * (0.14 * load - 0.42 * strike);
      if (this.rise <= 0) this.rig.body.position.y -= w * (0.05 * load + 0.13 * Math.max(0, strike));
    }
    this.alignReleaseHand(fighter);
    this.updateEffects(world, fighter, planarSpeed, elapsed);
    this.updateHitReaction(world, fighter);

    if(authored && ['cast','active','channel','dash','recovery'].includes(fighter.state)) {
      this.studioAnimation(authored, Math.min(authored.duration,(this.renderTick-fighter.castStartedAt)/TICK_RATE), false, locomotion);
      if(legModeOf(authored)==='directional') {
        const stamp=authored.id+'/'+fighter.castStartedAt+'/'+(fighter.studioBeat??0)+'/'+(fighter.state==='dash'?'dash':'attack');
        if(planarSpeed>.5 && this.studioDirectionStamp!==stamp){
          this.studioDirection=Math.atan2(fighter.vel.x,-fighter.vel.z);this.studioDirectionStamp=stamp;
        }
        if(this.studioDirectionStamp===stamp){const turn=fighter.yaw-this.studioDirection;this.rig.hips.rotation.y+=turn;this.rig.spine.rotation.y-=turn;}
      }
      if(legModeOf(authored)==='grounded' && fighter.grounded){
        this.group.updateMatrixWorld(true);
        const feet=['kneeL','kneeR'].map(j=>this.rig[j as 'kneeL'|'kneeR'].localToWorld(new THREE.Vector3(0,-.46,-.05)).y);
        this.rig.body.position.y+=fighter.y-Math.min(...feet);
      }
    } else { this.studioClips.forEach(c=>c.group.visible=false); } 
    if(world.floorAt)this.shadow.position.y=world.floorAt(x,z,fighter.y+.05)+.016;

    if (fighter.falling) {
      // Off the deck: tumble backwards, and drop the ground-anchored effects —
      // a contact shadow floating in mid-air over the void is the one thing
      // that would break the drop completely.
      if (fighter.state === 'stagger' || fighter.state === 'down') this.rig.body.rotation.x -= dt * 2.2;
      this.shadow.visible = false;
      this.aura.visible = false;
      this.trail.visible = false;
    } else {
      this.shadow.visible = true;
      this.aura.visible = true;
    }
    if (this.skin) this.driveSkin(fighter, dt, planarSpeed, !!locomotion && locomotion !== GUARD, !!authored);
    const standing = this.lastStand && !fighter.falling && fighter.state !== 'down';
    this.standRing.visible = standing && !this.standSpent;
    this.standTimer.visible = standing && !this.standSpent;
    if (this.standTimer.visible) {
      const left = Math.max(0, Math.min(1, this.standLeft));
      this.standTimer.geometry.setDrawRange(0, Math.ceil(64 * left) * 6);
      const mat = this.standTimer.material as THREE.MeshBasicMaterial;
      mat.color.setHex(left > 0.5 ? 0xffc83d : left > 0.25 ? 0xff8a2a : 0xff3b2a);
      mat.opacity = left > 0.25 ? 0.9 : 0.55 + 0.4 * Math.abs(Math.sin(elapsed * 10));
    }
    if (this.standRing.visible) {
      const pulse = 1 + Math.sin(elapsed * 9) * 0.12;
      this.standRing.scale.setScalar(pulse);
      this.standRing.rotation.y = elapsed * 1.5;
    }
  }

  studioAnimation(move: Move, time: number, victim = false, locomotion?: Pose): void {
    if (this.skin) this.skin.force = true;
    const frame=sample(move,time);
    const pose={...(victim?frame.victim:frame.pose)};
    if(locomotion && !victim) for(const joint of ['hipL','hipR','kneeL','kneeR'] as const) pose[joint]=locomotion[joint];
    this.applyPose(pose,1);
    this.rig.body.position.set(...(victim?frame.victimRoot:frame.root));this.rig.body.position.y+=this.cinematicFloor;
    this.rig.body.rotation.set(0,0,0);this.rig.body.scale.setScalar(1);
    if(!victim){if(this.studioId!==move.id){this.studioClips.forEach(c=>c.dispose());this.studioClips=move.effects.map(e=>new EffectClip(e));this.studioClips.forEach(c=>this.group.add(c.group));this.studioId=move.id;}this.studioClips.forEach(c=>c.seek(time,this.rig));}
  }

  /** Optional paired cinematic pose, applied after normal simulation-driven sync. */
  cinematic(pose: Pose, lower = 0, roll = 0, turn = 0, plantFeet = true, size = 1): void {
    if (this.skin) this.skin.force = true;
    this.applyPose(pose, 1);
    this.rig.body.position.y = this.cinematicFloor + lower + .85*(1-Math.cos(roll));
    this.rig.body.position.z = 0;
    this.rig.body.scale.setScalar(size);
    this.rig.body.rotation.x = roll;
    if(plantFeet&&Math.abs(roll)<.001){
      this.group.updateMatrixWorld(true);
      const left=this.rig.kneeL.localToWorld(new THREE.Vector3(0,-.46,-.05)).y;
      const right=this.rig.kneeR.localToWorld(new THREE.Vector3(0,-.46,-.05)).y;
      this.rig.body.position.y+=this.cinematicFloor+lower-Math.min(left,right);
    }
    this.group.rotation.y += turn;
  }

  ladderCinematic(pose:Pose,phase:number):void {
    this.cinematic(pose,0,0,0,false);
    this.rig.body.position.z=-.25*Math.max(0,Math.min(1,(.78-phase)/.13));
  }
  handPosition(side:'left'|'right'='right'):THREE.Vector3 {
    if (this.skin) { this.skin.finalize(); this.group.updateMatrixWorld(true); return (side==='left'?this.skin.anchors.handL:this.skin.anchors.handR).getWorldPosition(new THREE.Vector3()); }
    this.group.updateMatrixWorld(true);
    return (side==='left'?this.rig.handL:this.rig.handR).getWorldPosition(new THREE.Vector3());
  }

  severedHead(progress:number):void {
    const t=Math.max(0,Math.min(1,progress));
    this.rig.neck.position.x=.35*t;this.rig.neck.position.y=.615+Math.sin(t*Math.PI)*.22;
    this.rig.neck.rotation.z+=t*1.3;this.rig.neck.scale.setScalar(1-t);this.rig.neck.visible=t<1;
    if (this.skin) this.skin.headScale = Math.max(0.001, 1 - t);
  }

  hideCombatAura():void {this.aura.visible=false;this.trail.visible=false;}

  executionHeat(amount:number):void {
    this.executionGlow=true;
    for(const material of this.heatMaterials()){material.emissive.setHex(0xff3b08);material.emissiveIntensity=amount;}
  }

  private heatMaterials(): (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[] {
    return [...Object.values(this.rig.appearanceMaterials), ...(this.skin?.materials ?? [])];
  }

  anatomyPoint(part:'head'|'heart'):THREE.Vector3 {
    if (this.skin) {
      this.skin.finalize();
      this.group.updateMatrixWorld(true);
      return part==='head'?this.skin.anchors.neck.localToWorld(new THREE.Vector3(0,.08,0)):this.skin.anchors.spine.localToWorld(new THREE.Vector3(-.08,.36,0));
    }
    this.group.updateMatrixWorld(true);
    return part==='head'?this.rig.neck.localToWorld(new THREE.Vector3(0,.12,0)):this.rig.spine.localToWorld(new THREE.Vector3(-.08,.39,0));
  }

  /** Solve a committed grip against the other actor after both authored poses are applied. */
  pinHand(target:THREE.Vector3,side:'left'|'right',weight=1):void {
    const hand=side==='left'?this.rig.handL:this.rig.handR;
    const joints=side==='left'?[this.rig.elbowL,this.rig.shoulderL]:[this.rig.elbowR,this.rig.shoulderR];
    for(let pass=0;pass<4;pass++)for(const joint of joints){
      this.group.updateMatrixWorld(true);
      const origin=joint.getWorldPosition(new THREE.Vector3()),from=hand.getWorldPosition(new THREE.Vector3()).sub(origin),to=target.clone().sub(origin);
      if(from.lengthSq()<1e-8||to.lengthSq()<1e-8)continue;
      const rotation=new THREE.Quaternion().setFromUnitVectors(from.normalize(),to.normalize());
      const parent=joint.parent!.getWorldQuaternion(new THREE.Quaternion());
      const local=parent.clone().invert().multiply(rotation).multiply(parent).multiply(joint.quaternion);
      joint.quaternion.slerp(local,weight*.7);
    }
    this.group.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------------ //

  /**
   * THE VICTIM ACKNOWLEDGES THE HIT.
   *
   * Two things, both driven by the weight the sim recorded on the hit:
   *
   * 1. A white flash over the whole body. This is the single cheapest, most
   *    legible "that connected" signal there is, and the game had none.
   * 2. A lean away from the impact direction, applied on TOP of whatever pose
   *    the fighter is in, so being hit mid-cast still visibly hurts without
   *    replacing the animation that is telling you what they were doing.
   *
   * Applied after `applyPose` deliberately — it is a displacement of the pose,
   * not a pose of its own, so it composes with everything.
   */
  private updateHitReaction(world: WorldState, f: Fighter): void {
    const flashLeft = f.hitFlashUntil - world.tick;
    const flash = flashLeft > 0 ? Math.min(1, flashLeft / (TICK_RATE * 0.11)) : 0;
    if (flash !== this.flash) {
      this.flash = flash;
      this.applyFlash(flash * (0.55 + f.lastHitWeight * 0.45));
    }

    const flinchLeft = f.flinchUntil - world.tick;
    if (flinchLeft <= 0) return;

    // Ease out: the snap happens on contact, the recovery is the slow part.
    const k = Math.min(1, flinchLeft / (TICK_RATE * 0.22));
    const amount = k * k * IMPACT.flinchLean * (0.4 + f.lastHitWeight * 0.6);

    // The hit direction is in world space; the rig is rotated by yaw, so bring
    // it into the body's own frame before deciding which way to fold.
    const cos = Math.cos(f.yaw);
    const sin = Math.sin(f.yaw);
    const localForward = f.flinchDirZ * -cos + f.flinchDirX * sin;
    const localSide = f.flinchDirX * cos + f.flinchDirZ * sin;

    this.flinchForward = localForward * amount;
    this.flinchSide = localSide * amount;
    this.rig.spine.rotation.x -= localForward * amount;
    this.rig.spine.rotation.z -= localSide * amount;
    this.rig.neck.rotation.x -= localForward * amount * 0.7;
    this.rig.hips.rotation.x -= localForward * amount * 0.35;
  }

  /** Blends every material on the body toward white. 0 restores the costume. */
  private applyFlash(amount: number): void {
    this.rig.root.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const mat = child.material as THREE.Material & { color?: THREE.Color; emissive?: THREE.Color };
      if (!mat.color) return;

      // Remember the costume colour the first time we touch this material.
      let base = this.baseColors.get(mat);
      if (!base) {
        base = mat.color.clone();
        this.baseColors.set(mat, base);
      }
      mat.color.copy(base).lerp(WHITE, amount);
      if (mat.emissive) mat.emissive.copy(WHITE).multiplyScalar(amount * 0.6);
    });
  }

  private poseFor(world: WorldState, f: Fighter, speed: number, elapsed: number): Pose {
    switch (f.state) {
      case 'down':
        return CROUCH;

      case 'stagger':
        return STAGGER;

      case 'channel':
        // A held ability holds its own STRIKE pose: a flame jet braces behind
        // both palms, a shield hides behind a raised guard, a self-heal sits
        // in a meditative stance. They are all the same sim state and used to
        // be the same picture.
        return this.abilityTrack(f)?.strike ?? CHANNEL;

      case 'dash': {
        if (f.airDashing) return lerpPose(AIR_RISE, LUNGE, 0.65);
        // An offensive dash lunges; a defensive dodge tucks and rolls. Some
        // dashes have their own shape entirely — Stone curls into a boulder,
        // Tide stands up on the wave it is riding.
        if (!f.activeAbility) return this.dodgePose(f);
        const def = activeAbilityOf(f, f.activeAbility);
        if (def?.surf) return SURF_STANCE;
        if (f.activeAbility === 'boulder_roll') return ROLL_TUCK;
        return this.abilityTrack(f)?.strike ?? LUNGE;
      }

      case 'cast':
        return this.castPose(world, f);

      case 'active': {
        const track = this.abilityTrack(f);
        if (!track) return LUNGE;
        const s = sampleMove(track, 'active', this.renderTick, 0, 1);
        this.rise = s.rise;
        return s.pose;
      }

      case 'recovery':
        return this.recoveryPose(world, f);

      default:
        if (!f.grounded) return f.vy > 0 ? AIR_RISE : AIR_FALL;
        return this.locomotionPose(f, speed, elapsed);
    }
  }

  /** Guard stance with a gait swing blended in proportionally to speed. */
  private locomotionPose(f: Fighter, speed: number, elapsed: number): Pose {
    const pose: Pose = {
      hips: [...(GUARD.hips ?? [0, 0, 0])] as Euler3,
      spine: [...(GUARD.spine ?? [0, 0, 0])] as Euler3,
      neck: [...(GUARD.neck ?? [0, 0, 0])] as Euler3,
      shoulderL: [...(GUARD.shoulderL ?? [0, 0, 0])] as Euler3,
      shoulderR: [...(GUARD.shoulderR ?? [0, 0, 0])] as Euler3,
      elbowL: [...(GUARD.elbowL ?? [0, 0, 0])] as Euler3,
      elbowR: [...(GUARD.elbowR ?? [0, 0, 0])] as Euler3,
      hipL: [...(GUARD.hipL ?? [0, 0, 0])] as Euler3,
      hipR: [...(GUARD.hipR ?? [0, 0, 0])] as Euler3,
      kneeL: [...(GUARD.kneeL ?? [0, 0, 0])] as Euler3,
      kneeR: [...(GUARD.kneeR ?? [0, 0, 0])] as Euler3,
    };

    const gait = Math.min(speed / FIGHTER.moveSpeed, 1.2);
    const swing = Math.sin(this.stride) * gait;
    const lift = Math.max(0, Math.cos(this.stride)) * gait;

    pose.hipL![0] += swing * 0.72;
    pose.hipR![0] -= swing * 0.72;
    pose.kneeL![0] -= Math.max(0, -swing) * 0.85 + lift * 0.2;
    pose.kneeR![0] -= Math.max(0, swing) * 0.85 + lift * 0.2;

    // Arms counter-swing, but stay in guard when standing still.
    pose.shoulderL![0] -= swing * 0.42;
    pose.shoulderR![0] += swing * 0.42;

    // Breathing, so an idle fighter is never perfectly static.
    const breath = Math.sin(elapsed * 1.9) * (1 - gait * 0.7);
    pose.spine![0] += breath * 0.022;
    pose.neck![0] -= breath * 0.016;

    // Blocking pulls the guard tight and square to the threat.
    if (f.blocking) {
      pose.shoulderL = [-1.15, 0.25, 0.42];
      pose.elbowL = [-1.85, 0, 0];
      pose.shoulderR = [-1.2, -0.25, -0.42];
      pose.elbowR = [-1.9, 0, 0];
      pose.spine = [0.2, 0, 0];
    }

    return pose;
  }

  /**
   * The move track for whatever this fighter is currently casting (see
   * move-anim.ts). Chains resolve per press: Ember's Fire Fan jabs, crosses,
   * then thrusts; Tide's whip alternates arms before the wave.
   */
  private abilityTrack(f: Fighter): MoveTrack | null {
    if (!f.activeAbility) return null;
    const base = activeAbilityOf(f, f.activeAbility);
    const step = base ? chainStepOf(base, f.chainStep) : null;
    const track = base && step ? moveTrackFor({ id: f.activeAbility, kind: base.kind }, step, f.chainStep) : null;
    const resolved = track ?? trackFromPair(POSE_BY_ABILITY[f.activeAbility] ?? DEFAULT_POSE);
    this.trackLegs = !!resolved.legs;
    return resolved;
  }

  /** During hitstop the attacker freezes ON the contact pose, not somewhere in the follow-through. */
  private heldStrike(world: WorldState, f: Fighter, track: MoveTrack): Pose | null {
    if (world.hitstop <= 0) return null;
    if (f.state !== 'recovery') return null;
    const t = (this.renderTick - f.recoveryStartedAt) / Math.max(1, f.stateUntil - f.recoveryStartedAt);
    if (t > 0.5) return null;
    const s = sampleMove(track, 'active', 0, 0, 1);
    this.rise = s.rise;
    return s.pose;
  }

  /**
   * How far into its wind-up (load) and its strike a committed attack is, for
   * the whole-body weight shift. Strike overshoots slightly on the way back, so
   * the body springs home instead of sliding.
   */
  private attackWeight(f: Fighter, def: ReturnType<typeof chainStepOf> | null): { load: number; strike: number; w: number; hand: number } | null {
    if (!def || !f.activeAbility) return null;
    if (f.state !== 'cast' && f.state !== 'active' && f.state !== 'recovery') return null;
    const w = def.combat.weight === 'light' ? 0.65 : def.combat.weight === 'heavy' ? 1 : 1.2;
    const hand = def.hand ?? 1;
    const ease = (x: number) => 1 - (1 - x) ** 3;
    let load = 0, strike = 0;
    if (f.state === 'cast') {
      const span = Math.max(1, f.stateUntil - f.castStartedAt);
      const t = Math.min(1, Math.max(0, (this.renderTick - f.castStartedAt) / span));
      const frac = def.combat.weight === 'ultimate'
        ? Math.min(0.22, Math.max(0.1, 8 / span))
        : Math.min(0.5, Math.max(0.24, (span <= 8 ? span * 0.45 : Math.min(6, span * 0.35)) / span));
      const pre = 1 - frac;
      if (t < pre) load = ease(t / pre);
      else { strike = ease((t - pre) / frac); load = 1 - strike; }
    } else if (f.state === 'active') strike = 1;
    else {
      const t = Math.min(1, Math.max(0, (this.renderTick - f.recoveryStartedAt) / Math.max(1, f.stateUntil - f.recoveryStartedAt)));
      const x = Math.max(0, (t - 0.12) / 0.88);
      strike = x <= 0 ? 1 : Math.exp(-4.2 * x) * Math.cos(5.2 * x) * (1 - x ** 3);
    }
    return { load, strike, w, hand };
  }

  private castPose(_world: WorldState, f: Fighter): Pose {
    const track = this.abilityTrack(f)!;
    const t = (this.renderTick - f.castStartedAt) / Math.max(1, f.stateUntil - f.castStartedAt);
    const s = sampleMove(track, 'cast', this.renderTick, f.castStartedAt, f.stateUntil, this.castEntry);
    this.rise = s.rise;
    return martialAccent(s.pose, f.element, t, f.chainStep % 2 ? -1 : 1);
  }

  private recoveryPose(world: WorldState, f: Fighter): Pose {
    if (!f.activeAbility) return lerpPose(CROUCH, GUARD, Math.min(1, (this.renderTick - f.recoveryStartedAt) / Math.max(1, f.stateUntil - f.recoveryStartedAt)));
    const track = this.abilityTrack(f)!;
    const held = this.heldStrike(world, f, track);
    if (held) return held;
    const s = sampleMove(track, 'recovery', this.renderTick, f.recoveryStartedAt, f.stateUntil);
    this.rise = s.rise;
    return s.pose;
  }

  private dodgeProgress(f: Fighter): number {
    const duration=Math.round(FIGHTER.dodgeSeconds*TICK_RATE);
    return THREE.MathUtils.clamp(1-(f.stateUntil-this.renderTick)/duration,0,1);
  }

  /** Coil, tuck through the inversion, then open the legs before landing. */
  private dodgePose(f: Fighter): Pose {
    const {tuck}=dodgeMotion(this.dodgeProgress(f));
    return lerpPose(GUARD,ROLL_TUCK,tuck);
  }

  private applyPose(pose: Pose, t: number): void {
    this.renderedPose = lerpPose(this.renderedPose, pose, t);
    for (const joint of JOINTS) {
      const target = rigRotation(joint, this.renderedPose[joint] ?? [0, 0, 0]);
      const node = this.rig[joint];
      node.rotation.set(target[0], target[1], target[2]);
    }
  }

  /** Whole-body motion: jump height, landing squash, knockdown. */
  private updateBody(f: Fighter, speed: number, dt: number, elapsed: number): void {
    const flipping=f.state==='dash' && !f.activeAbility && !f.airDashing;
    if(this.wasFlipping && !flipping) {
      this.rig.body.rotation.x=0;
      this.landSquash=0.5;
    }
    this.wasFlipping=flipping;
    this.rig.body.position.x=0;
    this.rig.body.position.z=0;
    const gait = Math.min(speed / FIGHTER.moveSpeed, 1);
    const bob = f.state === 'idle' ? Math.abs(Math.sin(this.stride)) * gait * 0.025 : 0;
    const breathe = Math.sin(elapsed * 1.9) * 0.008;

    if (this.landSquash > 0) this.landSquash = Math.max(0, this.landSquash - dt * 5.5);
    // Squash on impact, then spring back — the classic landing read.
    const squash = this.landSquash * 0.22;

    this.rig.body.position.y = f.y + bob + breathe - squash * 0.5;
    this.rig.body.scale.set(1 + squash * 0.15, 1 - squash * 0.35, 1 + squash * 0.15);
    this.rig.clothPanels.forEach((panel, i) => {
      const swing = Math.sin(this.stride + i * 0.8) * gait * 0.09;
      const bend = Math.abs(this.rig.spine.rotation.x) * 0.12;
      panel.rotation.x = (i % 2 ? -1 : 1) * (0.06 + bend) + swing;
    });

    if(flipping) {
      const progress=this.dodgeProgress(f);
      const {angle,lift}=dodgeMotion(progress);
      // Rotate around the hips, not the feet: this keeps the tuck above the deck.
      this.rig.body.rotation.x=angle;
      this.rig.body.position.y=f.y+lift+0.95*(1-Math.cos(angle));
      this.rig.body.position.z=-0.95*Math.sin(angle);
      this.rig.body.scale.setScalar(1);
      this.dodgeAura.update(progress,f.y+lift,true);
      return;
    }
    this.dodgeAura.update(0,0,false);

    // Knocked down: fall backwards rather than standing in a crouch.
    const downTarget = f.state === 'down' && !this.skin ? -1.25 : 0;
    this.rig.body.rotation.x += (downTarget - this.rig.body.rotation.x) * Math.min(1, dt * 7);
    if (f.state === 'down') this.rig.body.position.y = f.y + (this.skin ? 0 : 0.35);
    if (f.grounded && !f.falling && f.state !== 'down' && f.state !== 'dash') {
      this.group.updateMatrixWorld(true);
      const soleL = this.rig.kneeL.localToWorld(new THREE.Vector3(0,-0.46,-0.05)).y;
      const soleR = this.rig.kneeR.localToWorld(new THREE.Vector3(0,-0.46,-0.05)).y;
      this.rig.body.position.y += f.y - Math.min(soleL, soleR);
    }
  }

  /** Two-bone aim correction connects the release gesture to the projectile's flight height. */
  private alignReleaseHand(f: Fighter): void {
    const base = activeAbilityOf(f, f.activeAbility);
    if (!base) return;
    const def = chainStepOf(base, f.chainStep);
    if (!def.projectile || (f.state !== 'cast' && f.state !== 'recovery')) return;
    const start = f.state === 'cast' ? f.castStartedAt : f.recoveryStartedAt;
    const t = THREE.MathUtils.clamp((this.renderTick-start)/Math.max(1,f.stateUntil-start),0,1);
    const smooth = (v: number) => {const x=THREE.MathUtils.clamp(v,0,1);return x*x*(3-2*x)};
    // The move track owns the strike silhouette; the release arm only leans toward
    // the spawn line (less on kicks, which carry the release with the leg).
    const weight = (f.state === 'cast' ? smooth((t-0.58)/0.42) : 1-smooth((t-0.12)/0.88)) * (this.trackLegs ? 0.1 : 0.22);
    if (weight <= 0) return;
    const side = (def.hand ?? 1) >= 0 ? 1 : -1;
    const shoulder = side > 0 ? this.rig.shoulderL : this.rig.shoulderR;
    const elbow = side > 0 ? this.rig.elbowL : this.rig.elbowR;
    const originalShoulder = shoulder.quaternion.clone(), originalElbow = elbow.quaternion.clone();
    this.group.updateMatrixWorld(true);
    const target = this.group.localToWorld(new THREE.Vector3(side*0.34, f.y+def.projectile.height, -0.38));
    const origin = shoulder.getWorldPosition(new THREE.Vector3());
    const direction = target.clone().sub(origin);
    // Full reach along the shoulder→spawn line: the strike lands with the arm driven
    // through the release point instead of folded back onto it.
    const distance = 0.31+0.325-0.002; direction.normalize();
    const bend = new THREE.Vector3(side,0.1,0.3).transformDirection(this.group.matrixWorld);
    bend.addScaledVector(direction,-bend.dot(direction)).normalize();
    const along = (0.31*0.31-0.325*0.325+distance*distance)/(2*distance);
    const height = Math.sqrt(Math.max(0,0.31*0.31-along*along));
    const elbowTarget=origin.clone().addScaledVector(direction,along).addScaledVector(bend,height);
    const parentInverse=shoulder.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
    const upperDirection=elbowTarget.clone().sub(origin).normalize().applyQuaternion(parentInverse);
    shoulder.quaternion.setFromUnitVectors(new THREE.Vector3(0,-1,0),upperDirection);
    this.group.updateMatrixWorld(true);
    const lowerDirection=target.clone().sub(elbow.getWorldPosition(new THREE.Vector3())).normalize()
      .applyQuaternion(shoulder.getWorldQuaternion(new THREE.Quaternion()).invert());
    elbow.quaternion.setFromUnitVectors(new THREE.Vector3(0,-1,0),lowerDirection);
    const aimedShoulder=shoulder.quaternion.clone(), aimedElbow=elbow.quaternion.clone();
    shoulder.quaternion.copy(originalShoulder).slerp(aimedShoulder,weight);
    elbow.quaternion.copy(originalElbow).slerp(aimedElbow,weight);
  }

  private updateEffects(world: WorldState, f: Fighter, speed: number, elapsed: number): void {
    // Shadow shrinks and fades with height — the primary altitude cue.
    const visualLift = f.state === 'dash' && !f.activeAbility ? dodgeMotion(this.dodgeProgress(f)).lift : 0;
    const heightFade = THREE.MathUtils.clamp(1 - (f.y+visualLift) / 2.4, 0.25, 1);
    this.shadow.scale.setScalar(heightFade);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.36 * heightFade;

    const dashing = f.state === 'dash';
    this.trail.visible = dashing && !!f.activeAbility && f.activeAbility !== 'blaze_dash' && speed > 6;
    if (this.trail.visible) {
      this.trail.position.y = f.y + 1.0;
      this.trail.scale.set(1, 1, THREE.MathUtils.clamp(speed / FIGHTER.dodgeSpeed, 0.5, 1.6));
      (this.trail.material as THREE.MeshBasicMaterial).opacity = 0.34;
    }

    this.aura.position.y = f.y + 0.03;
    this.teamAura.update(f.y);
    this.aura.rotation.y = elapsed * 0.7;

    const auraMat = this.aura.material as THREE.MeshBasicMaterial;
    const invulnerable = world.tick < f.iframesUntil;
    if (invulnerable) {
      // A bright, steady ring during i-frames: legible without strobing.
      auraMat.color.setHex(0xffffff);
      auraMat.opacity = 0.85;
      this.aura.scale.setScalar(1.25);
    } else {
      auraMat.color.setHex(f.blocking ? 0x9ecbff : this.kitColor);
      auraMat.opacity = f.blocking ? 0.6 : 0.24 + Math.sin(elapsed * 3) * 0.05;
      this.aura.scale.setScalar(1);
    }
  }

  /** Called from the land event so the squash matches the real impact. */
  triggerLand(speed: number): void {
    this.landSquash = THREE.MathUtils.clamp(speed / FIGHTER.jumpSpeed, 0.25, 1);
  }

  /** Tells the skinned body what the fighter is doing this frame. */
  private driveSkin(f: Fighter, dt: number, speed: number, walkingLegs: boolean, authored: boolean): void {
    const skin = this.skin!;
    const st = f.state;
    let upper = 0, lower = 0;
    const committed = (st === 'cast' || st === 'active' || st === 'channel' || st === 'recovery') && !!f.activeAbility;
    if (committed || (authored && st !== 'idle')) { upper = 1; lower = walkingLegs && !this.trackLegs ? 0 : 1; }
    else if (st === 'dash') { upper = 1; lower = 1; }
    else if (st === 'idle' && f.blocking) { upper = 1; lower = 0; }
    const cos = Math.cos(f.yaw), sin = Math.sin(f.yaw);
    const body = this.rig.body;
    const planted = f.grounded && !f.falling && st !== 'down' && st !== 'dash' && st !== 'stagger';
    skin.update({
      dt,
      state: st,
      grounded: f.grounded && !f.falling,
      falling: f.falling,
      vy: f.vy,
      vx: speed > 0.05 ? f.vel.x * cos + f.vel.z * sin : 0,
      vz: speed > 0.05 ? -f.vel.x * sin + f.vel.z * cos : 0,
      hitWeight: f.lastHitWeight,
      upper,
      lower,
      snap: st === 'dash' && !f.activeAbility,
      ground: planted ? (f.y + this.rise - body.position.y) / Math.max(0.2, body.scale.y) : null,
      flinchForward: upper < 0.5 ? this.flinchForward : 0,
      flinchSide: upper < 0.5 ? this.flinchSide : 0,
    });
  }

  dispose(): void {
    if (this.limbId >= 0) unregisterLimbs(this.limbId, this);
    this.teamAura.dispose();
    this.skin?.dispose();
    this.skin = null;
    this.studioClips.forEach(c=>c.dispose());
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mat = obj.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat.dispose();
      }
    });
  }
}






