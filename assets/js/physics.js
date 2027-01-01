/* COIN PUSHER CHRONICLE 3D盤面・物理エンジン・初期配置（Step 2分離）
   index.html 本体から移したベクトル/クォータニオン・剛体/形状/SDF・
   台/プッシャー形状と軌道制御・接触生成/ソルバ/落下処理/stepPhysics・
   Three.jsレンダラ/シーン/カメラ/テーマ/メッシュ同期・コイン/BOX/結晶/
   ボール生成/スポーン/初期配置一式。挙動・確定物理値・初期配置は
   分離前と完全同一。
   本体とは window.CPC.createPhysics(hooks) で接続する。外部状態
   （ptmRun / MISSIONS / currentMissionIndex / swellCamX / dropPlane /
   updateHud / rendererPixelRatio）は hooks 経由で受け取り、参照型
   （bodies / P / impactQueue / laneFloorMats / laneFlashUntil /
   sideWallEnvs / envBoxes 等）は戻り値APIで同一インスタンスを共有、
   プリミティブ状態は phys.state.* を本体と両方で読み書きする。
   ギミック本体・バトル・PTM・UIは index.html 側に残す。 */
window.CPC = window.CPC || {};
window.CPC.createPhysics = function (hooks) {
"use strict";
var D = window.CPC.DATA;

var DEFAULTS = D.DEFAULTS;
var P = { thick: D.P.thick, coinWeight: D.P.coinWeight, friction: D.P.friction, landSlide: D.P.landSlide, pusherSpeed: D.P.pusherSpeed, stroke: D.P.stroke, slope: D.P.slope };
/* エリア4「凍結」ギミック中だけ盤面摩擦へ掛ける倍率（通常1／凍結中0.5）。
   P.friction（確定値1.10・歯車調整・保存値）自体は書き換えず、解除・
   クラッシュ・WAVE移行・リセットで必ず1へ戻す（contactMu参照） */
var COIN_R = D.COIN_R, COIN_MASS = D.COIN_MASS, MAX_COINS = D.MAX_COINS, GRAV = D.GRAV;
/* モンスターボール：各WAVEクリア時に一定確率で出現する、「？」の入った半透明の球体。
   青が通常・赤がレア。手前のレーンへ落とせたらゲット（中身はクリア後の
   リザルトで自動開封されるまで不明）、左右へ落ちたら失敗で消える。
   出現率と赤の割合は歯車メニューの調整で変更できる。テスト用に初期値は
   出現率100%（毎WAVE必ず出る）・青90%／赤10%で、
   将来は出現率20%程度・赤はもっと低くする想定 */
var BALL_R = D.BALL_R;
/* スキルBOX：コイン直径1.0よりほんの少しだけ小さい0.92角。
   見た目（boxGeo）と物理（half）は必ずこの値で揃える */
var SKILL_BOX_SIZE = D.SKILL_BOX_SIZE, SKILL_BOX_HALF = D.SKILL_BOX_HALF;

/* 値が切り替わるプリミティブ状態は共有オブジェクト state に集約し、
   本体（バトル・ギミック・歯車スライダー・スリープ保存/復元）と
   physics.js の両方で同じ phys.state.* を読み書きする（コピーによる
   値ズレ防止）。初期値は分離前の var 宣言と完全同一：
   freezeMuScale=1（凍結中のみ0.5）／壁上下ずれ初期値=WALL_DOWN_OFF(-2.85)／
   pusherPhase=-Math.PI/2（1.2枚分を残して引っ込んだ状態）／
   pusherOff=-0.30・pusherVelCur=0／godUntil=-1・godBlend=0（神威衝
   10秒）／godPusherUntil=-1（神威衝由来の期限のみ。天雷降臨は
   godUntilだけを更新するため、終焉衝の同時発動高速化はこちらで
   判定し天雷降臨とは干渉しない。Ver.-76）／
   stopUntil=-1（時間凍結5秒）／endState=null・endQueued=0・
   endQueuedPower=1／sweepState=null（盤面一掃専用）／
   taipanUntil・taipanNextShock=-1（旧タイマー、保存互換）／
   barrelPushStart=-1・barrelPushAmp=0.38／simTime=0／
   shakeUntil=0・shakeAmp=0（画面の揺れ）／pusherGlowUntil=0。
   Ver.2026-12-26-31：壁は左右独立（leftWallUntil／rightWallUntil、
   両壁は両方を更新）、幻影壁 phantomWallUntil、スリップ slipUntil。
   Ver.2026-12-26-32：バトル連動系 critBuffUntil（+critBuffBonus）・
   comboBoostUntil・doubleCountUntil・allLaneUntil も同じ simTime
   期限で一元管理する（コピー持ち禁止・Math.max延長保護）。
   期限はすべて simTime 基準で phys.state に一元管理し、歯車メニュー・
   カットイン・スリープ中は simTime が止まるため残り時間も止まる。
   アニメ進行度・上下ずれ・発動中フラグも左右別に持つ */
var state = {
  simTime: 0, freezeMuScale: 1, vineMuScale: 1, // エリア5ツタ中のみ約1.45（確定摩擦は不変）
  vineReliefUntil: 0, tailwindUntil: 0, // モスリン軽減／クモッピ追い風（simTime期限）
  gravityScale: 1, // エリア8重力異変中のみ約1.55（確定重力GRAVは不変）
  pusherPhase: -Math.PI / 2, pusherOff: -0.30, pusherVelCur: 0,
  godUntil: -1, godPusherUntil: -1, godBlend: 0, stopUntil: -1,
  endState: null, endQueued: 0, endQueuedPower: 1, sweepState: null,
  taipanUntil: -1, taipanNextShock: -1,
  barrelPushStart: -1, barrelPushAmp: 0.38,
  leftWallUntil: 0, rightWallUntil: 0, phantomWallUntil: 0, slipUntil: 0,
  critBuffUntil: 0, critBuffBonus: 0, comboBoostUntil: 0,
  doubleCountUntil: 0, allLaneUntil: 0,
  magnetCore: null, // 獄炎引力立体球体塊（仮想コア＋相対固定、Ver.2026-12-26-35）
  seaQuake: null, // 大海震専用状態（時間凍結とは独立、Ver.2026-12-26-39）
  leftWallAnim: 0, rightWallAnim: 0, phantomAnim: 0,
  leftWallOffCur: -2.85, rightWallOffCur: -2.85,
  leftWallWasActive: false, rightWallWasActive: false,
  shakeUntil: 0, shakeAmp: 0, pusherGlowUntil: 0,
  clearPusherHold: null, // 緊急CLEAR演出だけの最奥固定（通常・塔・PVでは常にnull）
  upperGuardReleased: false, // 上段初期コインの無操作慣性落下ガード解除済みか
  skyGaleActive: false, skyGaleDir: 1, skyGaleDrift: 0, // エリア7 天空の突風（落下中コインのみ横ドリフト）
  rootSurgeFx: { active: false, phase: 0, pulse: 0, relief: false }, // エリア5 大樹の根の突上げ立体3D FX
  snowBankFx: { active: false, phase: 0, burst: 0 }, // エリア4 手前雪山3D FX（Ver.-133）
  snowDragActive: false, // Ver.-135 雪の抵抗帯（通常エリア4雪山中のみ）
  quicksandFx: { active: false, phase: 0, pulse: 0 }, // エリア6 流砂の渦立体3D FX
  darkMagnetFx: { active: false, side: -1, blocked: false, phase: 0 } // エリア8 暗黒の引力2列床FX
};

/* ================= 小さなベクトル/クォータニオン ================= */
function qRot(q, x, y, z, out) {
  var qx=q[0], qy=q[1], qz=q[2], qw=q[3];
  var ix =  qw*x + qy*z - qz*y, iy = qw*y + qz*x - qx*z, iz = qw*z + qx*y - qy*x, iw = -qx*x - qy*y - qz*z;
  out[0] = ix*qw + iw*-qx + iy*-qz - iz*-qy;
  out[1] = iy*qw + iw*-qy + iz*-qx - ix*-qz;
  out[2] = iz*qw + iw*-qz + ix*-qy - iy*-qx;
  return out;
}
function qRotInv(q, x, y, z, out) {
  var qx=-q[0], qy=-q[1], qz=-q[2], qw=q[3];
  var ix =  qw*x + qy*z - qz*y, iy = qw*y + qz*x - qx*z, iz = qw*z + qx*y - qy*x, iw = -qx*x - qy*y - qz*z;
  out[0] = ix*qw + iw*-qx + iy*-qz - iz*-qy;
  out[1] = iy*qw + iw*-qy + iz*-qx - ix*-qz;
  out[2] = iz*qw + iw*-qz + ix*-qy - iy*-qx;
  return out;
}
function qFromAxisAngle(ax, ay, az, ang) {
  var s = Math.sin(ang/2), l = Math.hypot(ax,ay,az) || 1;
  return [ax/l*s, ay/l*s, az/l*s, Math.cos(ang/2)];
}
function qMul(a, b) {
  return [
    a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],
    a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
    a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],
    a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]
  ];
}
var _t1=[0,0,0], _t2=[0,0,0], _t3=[0,0,0];

/* ================= 剛体 =================
   コイン = 厚い円盤、箱 = 直方体。接触は「表面サンプル点 × 相手形状の符号付き距離」で取る。
   これで面で積み重なり、縁で転がる挙動が自然に出る。 */
var bodies = [];
var nextId = 1;

function coinPoints(h) {
  var pts = [], i, a;
  for (i = 0; i < 12; i++) {           // 縁（上下）。角度を散らして並べる
    a = ((i * 5) % 12) / 12 * Math.PI * 2;
    pts.push([Math.cos(a)*COIN_R, -h, Math.sin(a)*COIN_R]);
    pts.push([Math.cos(a)*COIN_R,  h, Math.sin(a)*COIN_R]);
  }
  for (i = 0; i < 4; i++) {            // 面の内側
    a = (i / 4 + 0.125) * Math.PI * 2;
    pts.push([Math.cos(a)*COIN_R*0.55,  h, Math.sin(a)*COIN_R*0.55]);
    pts.push([Math.cos(a)*COIN_R*0.55, -h, Math.sin(a)*COIN_R*0.55]);
  }
  pts.push([0, h, 0]); pts.push([0, -h, 0]);
  return pts;
}
function ballPoints() {
  // 球面サンプル点（フィボナッチ球、34点）。コイン・箱との接触に使う。
  // 台との接触は中心からの解析接触（ballEnvContact）で正確に転がす
  var pts = [], n = 34, ga = Math.PI * (3 - Math.sqrt(5));
  for (var i = 0; i < n; i++) {
    var y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(Math.max(0, 1 - y * y)), th = ga * i;
    pts.push([Math.cos(th) * r * BALL_R, y * BALL_R, Math.sin(th) * r * BALL_R]);
  }
  return pts;
}
function boxPoints(hx, hy, hz) {
  var pts = [], sx, sy, sz;
  for (sx=-1;sx<=1;sx+=2) for (sy=-1;sy<=1;sy+=2) for (sz=-1;sz<=1;sz+=2)
    pts.push([sx*hx, sy*hy, sz*hz]);
  pts.push([hx,0,0],[-hx,0,0],[0,hy,0],[0,-hy,0],[0,0,hz],[0,0,-hz]);
  pts.push([0,hy,hz*0.6],[0,hy,-hz*0.6],[hx*0.6,hy,0],[-hx*0.6,hy,0]);
  return pts;
}
function makeBody(kind, x, y, z, quat, mesh, colorKind) {
  var b = {
    id: nextId++, kind: kind, color: colorKind || "silver",
    p: [x,y,z], v: [0,0,0], q: quat || [0,0,0,1], w: [0,0,0],
    pv: [0,0,0], pw: [0,0,0], // めり込み補正専用の疑似速度（本物の速度には混ぜない）
    invMass: 1, invI: [1,1,1], mesh: mesh, asleep: false, sleepT: 0, dropping: false,
    shelfDrop: 0, dropKind: null, laneX: 0, wasOnPusher: false, lastOnPusher: -10,
    counted: false, sideFallen: false, born: performance.now(), half: [0.5,0.5,0.5],
    taipanFlyUntil: 0, taipanQ: null,
    landSlideUntil: 0, landSlideK: 0, // 着地後の滑り（調整バー、初期値0では無効）
    edgeTilt: 0, tiltExit: 0, dropFallH: 0 // 縁から落ちる時の傾き（姿勢だけ、軌道・判定には影響しない）
  };
  refreshShape(b);
  bodies.push(b);
  return b;
}
function refreshShape(b) {
  if (b.kind === "coin") {
    var h = P.thick / 2, m = COIN_MASS * P.coinWeight; // 重さバー×1.00で従来の質量2.0
    b.invMass = 1 / m;
    b.half = [COIN_R, h, COIN_R];
    b.points = coinPoints(h);
    var iAxis = 0.5*m*COIN_R*COIN_R;
    var iSide = 0.25*m*COIN_R*COIN_R + (1/12)*m*P.thick*P.thick;
    b.invI = [1/iSide, 1/iAxis, 1/iSide];
    b.boundR = Math.hypot(COIN_R, h);
    if (b.mesh) b.mesh.scale.set(1, P.thick, 1);
  } else if (b.kind === "ball") {
    var bm = 1.6; // 中空のカプセルらしくコイン1枚より少し軽く、山に押されて転がる
    b.invMass = 1 / bm;
    b.half = [BALL_R, BALL_R, BALL_R];
    b.points = ballPoints();
    var iBall = 0.55 * bm * BALL_R * BALL_R; // 中空球に近い慣性（転がりやすさ）
    b.invI = [1 / iBall, 1 / iBall, 1 / iBall];
    b.boundR = BALL_R;
  } else {
    b.points = boxPoints(b.half[0], b.half[1], b.half[2]);
    var hx=b.half[0]*2, hy=b.half[1]*2, hz=b.half[2]*2;
    // スキルBOX単体を軽量化（質量1.5＝銀コイン1枚より軽く、摩擦も
    // contactMu側で大幅に下げてある）。後ろから銀コイン数枚に押され
    // るだけで素直に前へ滑り、中央レーンを塞ぐ防波堤にならない。
    // 銀コイン本体の確定物理値は不変。ボム・マグマ玉・黒曜石は
    // 従来通りコイン2枚分の重さ
    var mm=((b.skillBox || b.isCrystal) ? 1.5 : 4.0) * P.coinWeight;
    b.invMass = 1/mm;
    b.invI = [12/(mm*(hy*hy+hz*hz)), 12/(mm*(hx*hx+hz*hz)), 12/(mm*(hx*hx+hy*hy))];
    b.boundR = Math.hypot(b.half[0], b.half[1], b.half[2]);
  }
}
/* 点と形状の関係を [pen, 法線x,y,z] で返す（法線は形状の外向き）。
   pen>0 はめり込み深さ、pen<0 は表面までの距離（近い時だけ返す）。
   落下コインは1ステップで厚み近く進むため、触れる直前から接触を作って
   速度を抑えないと、下のコインをすり抜けて重なってしまう。 */
var SDF_MARGIN = 0.04;
function sdfHit(b, wx, wy, wz, out) {
  if (b.kind === "ball") { // 球：中心からの距離だけ（回転によらない）
    var bdx = wx-b.p[0], bdy = wy-b.p[1], bdz = wz-b.p[2];
    var bd = Math.hypot(bdx, bdy, bdz), bpen = BALL_R - bd;
    if (bpen < -SDF_MARGIN) return false;
    if (bd < 1e-6) { out[0]=bpen; out[1]=0; out[2]=1; out[3]=0; }
    else { out[0]=bpen; out[1]=bdx/bd; out[2]=bdy/bd; out[3]=bdz/bd; }
    return true;
  }
  qRotInv(b.q, wx-b.p[0], wy-b.p[1], wz-b.p[2], _t1);
  var lx=_t1[0], ly=_t1[1], lz=_t1[2], nx, ny, nz, pen;
  if (b.kind === "coin") {
    var r = Math.hypot(lx, lz), dr = r - COIN_R, dy = Math.abs(ly) - b.half[1];
    if (dr > 0 || dy > 0) {
      var ox = Math.max(dr, 0), oy = Math.max(dy, 0);
      var dist = Math.hypot(ox, oy);
      if (dist > SDF_MARGIN) return false;
      pen = -dist;
      var ir = r > 1e-6 ? 1/r : 0, sy = ly >= 0 ? 1 : -1;
      if (dr > 0 && dy > 0) { nx=lx*ir*dr/dist; ny=sy*dy/dist; nz=lz*ir*dr/dist; }
      else if (dr > 0)      { nx=lx*ir; ny=0; nz=lz*ir; }
      else                  { nx=0; ny=sy; nz=0; }
    } else if (dr > dy) { pen = -dr; var inv = r > 1e-6 ? 1/r : 0; nx=lx*inv; ny=0; nz=lz*inv; }
    else { pen = -dy; nx=0; ny = ly >= 0 ? 1 : -1; nz=0; }
  } else {
    var dx = Math.abs(lx)-b.half[0], dyy = Math.abs(ly)-b.half[1], dz = Math.abs(lz)-b.half[2];
    if (dx > 0 || dyy > 0 || dz > 0) {
      var bx = Math.max(dx, 0), by = Math.max(dyy, 0), bz = Math.max(dz, 0);
      var bd = Math.hypot(bx, by, bz);
      if (bd > SDF_MARGIN) return false;
      pen = -bd;
      nx = (lx >= 0 ? 1 : -1) * bx / bd;
      ny = (ly >= 0 ? 1 : -1) * by / bd;
      nz = (lz >= 0 ? 1 : -1) * bz / bd;
    }
    else if (dx >= dyy && dx >= dz) { pen=-dx; nx=lx>=0?1:-1; ny=0; nz=0; }
    else if (dyy >= dz)        { pen=-dyy; nx=0; ny=ly>=0?1:-1; nz=0; }
    else                       { pen=-dz; nx=0; ny=0; nz=lz>=0?1:-1; }
  }
  qRot(b.q, nx, ny, nz, _t2);
  out[0]=pen; out[1]=_t2[0]; out[2]=_t2[1]; out[3]=_t2[2];
  return true;
}

/* ================= 台（下の台＋2段目兼プッシャー） ================= */
var envBoxes = [];
function envBox(cx,cy,cz,hx,hy,hz,moving,mode) {
  // mode: その面が押し返す向き。大きな板では最短軸だと法線が寝てしまうため面ごとに固定する
  var e = { c:[cx,cy,cz], half:[hx,hy,hz], vz:0, moving:!!moving, baseZ:cz, mode:mode||"y" };
  envBoxes.push(e); return e;
}
var FLOOR_FRONT = 1.5, WALL_X = 2.9;
// プッシャー（2段目兼プッシャー）の高さは、コインを縦に立てた1枚分。
// 下の台の上面（y=0）からプッシャー上面までの段差が、コインの直径と
// ちょうど同じになる。厚みスライダーを変えても段差は直径分のまま。
function shelfTop() { return COIN_R * 2; }
// 横幅はコイン5枚分（余白込みで奥5.0枚・手前5.5枚）。手前に向かって少し広がる台形。
// 下の台は奥行き6.0。その上に2段目兼プッシャー（奥行き3.0＝コイン3枚分）が乗る。
// プッシャーは全体が消えるのではなく、コイン1.2枚分のスペースを残して引っ込む。
// 引っ込み切っても上面が奥壁の前（z[-4.50,-3.30]）にコイン1.2枚分の奥行きだけ
// 台の上に残り、コインは一番奥、その残ったスペースの中央に落ちる
// （コインの前後に0.1ずつ余裕があるので、きっちり収まらない）。
// 前進すると奥からせり出してきて前面で下の台のコインを手前へ押す。
// 出切った前面（z=-1.50）から手前の落下口（z=1.50）まではコイン3枚分の
// スペースで、そこに4枚並ぶと先頭が押し出されて落ちる。
// 引っ込み位置と出切り位置をこの2つの寸法で決めるため、往復は1.8になる。
var BACK_WALL_Z = -4.50;                   // 奥壁の前面
var PLATFORM_BASE_Z = -4.50;               // プッシャー中心の基準（前縁基準-3.00／後縁基準-6.00）
var PLATFORM_FRONT = PLATFORM_BASE_Z + 1.5;
/* 伸縮天板：プッシャー上面は奥壁の開口部から伸びる天板として、奥側へ
   長く伸ばしておく（上面の奥行き7.2）。神威衝で前面が大きく
   手前へ出ても、終焉衝で手前ギリギリまで貫いても、天板の
   後縁は常に奥壁より奥に残るため、奥壁から前面まで上面が途切れず
   連続する。奥に隙間が開いてコインが下の台へ落ち、前面の裏に閉じ
   込められてカウント無効になる経路はない（通常往復でも同じ）。
   前面（下の台を押す面）の位置・往復幅は従来通りで、天板の中心だけを
   後ろへずらして前縁を従来の前面位置に合わせる。 */
var PLATFORM_TOP_HALF_Z = 3.60;            // 天板の半奥行き（奥行き7.2）
var PLATFORM_TOP_CENTER_OFF = -(PLATFORM_TOP_HALF_Z - 1.5); // 前縁を前面に合わせる中心のずれ
var DROP_Z = -3.90;                        // 投下位置は一番奥（残った1.2枚分の上面の中央）
function halfWAt(z) { // 台の半幅：奥2.50 → 手前2.75
  var t = Math.max(0, Math.min(1, (z - BACK_WALL_Z) / 6.00));
  return 2.50 + 0.25 * t;
}
function slopeDrop(x, z) { // 中央が高く、左右の端へ向かって下がる（端で P.slope だけ低い）
  var hw = halfWAt(z), u = Math.min(1, Math.abs(x) / hw);
  return P.slope * u * u * u;
}
/* 段差がコインの直径分あるため、上面に乗るコインの中心は y≒1.05、
   下の台の山や箱（上面 y=0.72）はそれより下にある。中心の高さと
   前縁からの位置で「上の層」かどうかを判定し、プッシャー上面は
   上の層だけを支え、前面は下の層だけを押すように分ける。
   これがないと、高い前面が上面のコインの底の点を押し続けたり、
   上面が下の台の山や箱の後ろの点を持ち上げたりしてしまう。
   前縁から落ちかけたコインは中心が前へ出るか高さが下がった時点で
   下の層になり、前面に沿って下の台へ落ちる。 */
function isOnPusher(b) {
  // ボールは中心が高い（下の台で0.62／上面で1.62）ので、しきい値を上げる
  var yMin = b.kind === "ball" ? shelfTop() + BALL_R * 0.5 : shelfTop() - 0.30;
  return b.p[2] < pusherFrontZ() + 0.35 && b.p[1] > yMin;
}
var floorEnv = envBox(0,-0.25,-1.50, 2.75,0.25,3.00);          // 下の台 z[-4.50,1.5]
floorEnv.sloped = true; floorEnv.trap = true;
// 台の摩擦は前後（z）に強く、横（x）はやや弱め：ツルツル滑らず山が安定しつつ、
// 横傾斜と山の圧力で横にも流れて落ちる余地を残す（表示1.10で実効 前後0.46／横0.26）。
// プッシャーが動くたびに手前へ滑り落ちて台上が50〜90枚で循環するよう、
// スライダー初期値（摩擦1.10）はそのままに内部の伝わり方だけ少し滑らかにした
floorEnv.muScale = 0.42; floorEnv.muScaleZ = 0.42; floorEnv.muScaleX = 0.24;
/* エリア4 手前雪山（Ver.-135）：垂直コライダーは廃止し常時disabled。
   互換用オブジェクトだけ残し、抵抗はstepPhysicsの速度減衰ゾーンで与える */
var snowBankEnv = envBox(0, 0.085, 1.38, 2.75, 0.085, 0.12, false, "z-");
snowBankEnv.disabled = true; snowBankEnv.snowBank = true; snowBankEnv.muScale = 0.18;
// 2段目兼プッシャー：上面（伸縮天板。コインが乗る）と前面（下の台の
// コインを押す）が同じ台として一緒に前後する。通常の引っ込みでは上面が
// 1.2枚分だけ台上に残り、手前へ大きく出ても天板が奥壁まで連続する。
var platformTopEnv = envBox(0, shelfTop()/2, PLATFORM_BASE_Z + PLATFORM_TOP_CENTER_OFF,
  2.625, shelfTop()/2, PLATFORM_TOP_HALF_Z, true);
platformTopEnv.pusherTop = true; // 上面の層のコインだけを支える（下の台のコインは持ち上げない）
platformTopEnv.sloped = true; platformTopEnv.trap = true;
platformTopEnv.slopeScale = 0.35;          // プッシャー上面の横傾斜は弱め（横へ流れる前に手前へ運ぶ）
// 上面の摩擦は前進・引っ込みとも強くする。プッシャーの上のコインは
// 往復に付いていき、引っ込む時も一緒に奥へ戻る（上面だけ滑って戻ると、
// 支えを失ったコインが真下に落ちてしまう）。手前の台へ移るのは、
// 山の圧力で前面の縁から押し出された時と、前面に押される下の台のコイン。
platformTopEnv.muScale = 1.90; platformTopEnv.muScaleZ = 1.90; platformTopEnv.muScaleX = 0.45; // 横は斜面から滑り戻れる程度に（前後は強く食いつく）
// 前面の高さもコインを立てた1枚分（直径分）：下の台の山と箱を押す。
// 上端はプッシャー上面と一致させ、下端は台の下へ少し伸ばして、最下層コインの
// 下側の縁の点も確実に前面に当たるようにする（上面のコインは層判定で除く）。
// 前面の幅は天板の幅（±2.625）に合わせる。端のBox・コインも真っ直ぐ
// 手前へ押され、45度斜面の下端（|x|=2.66）の内側に収まる
var platformFrontEnv = envBox(0, shelfTop()/2 - 0.02, PLATFORM_BASE_Z, 2.62, shelfTop()/2 + 0.02, 1.5, true, "z+");
platformFrontEnv.pusherFront = true;
platformFrontEnv.muScale = 0.38; // 前面は滑らかにして、押し出されたコインが乗り上げず手前へ滑る
/* 両端の45度傾斜バンクと、スキル「両壁」の壁は同じ断面・同じ高さ・
   同じデザインで統一する。常設のバンクは奥側だけに付け、奥壁から
   デフォルト（通常）のプッシャーが一番前に出た前面の位置
   （z = -3.00 - 0.30 + 1.70 = -1.60）までの長さにする。
   両壁はそのバンクの手前端（z=-1.60）から手前エッジ（z=1.50）までを
   カバーし、発動中はバンクと一続きになって奥から手前まで両脇を塞ぐ。
   斜面は内側下端（|x|=2.66, y=0.90）から45度で外側上端
   （|x|≒3.47, y≒1.71）まで上がる。プッシャー上面の横幅（コイン5枚分）
   はそのまま確保しつつ、両端にコインを積み上げても横へ寄ったコインは
   45度斜面を滑って台の内側へ戻り、斜面に落としたコインも摩擦の
   小さい斜面を滑り落ちて台の上に戻る。上端には真鍮のガードフィンを
   立て、山の圧力で斜面を登り切ったコインも両脇へこぼれないように
   する。バンクより手前の下の台の横落ちカウント無効は従来通りで、
   両壁の発動中だけその範囲も塞ぐ（クリア時全回収の自動両壁も同じ）。 */
var SLOPE_BASE_X = 2.66, SLOPE_BASE_Y = 0.90;
var SLOPE_ANG = 45 * Math.PI / 180, SLOPE_LEN = 1.15;
var SLOPE_SIN = Math.sin(SLOPE_ANG), SLOPE_COS = Math.cos(SLOPE_ANG);
var SLOPE_TAN = Math.tan(SLOPE_ANG);
var SLOPE_TOP_X = SLOPE_BASE_X + SLOPE_COS * SLOPE_LEN;
var SLOPE_TOP_Y = SLOPE_BASE_Y + SLOPE_SIN * SLOPE_LEN;
var SLOPE_Z0 = -4.55; // 奥壁の少し奥から
var SLOPE_Z1 = PLATFORM_FRONT - 0.30 + DEFAULTS.stroke; // デフォルトのプッシャーの前面位置（z=-1.60）まで
var WALL_Z0 = SLOPE_Z1, WALL_Z1 = FLOOR_FRONT; // 両壁はバンクの手前端から手前エッジまで
var WALL_DOWN_OFF = -2.85; // 下がった時のyずれ（ガードフィン上端も台面より下に隠れる）
function slopeSurfaceY(absX, baseY) { // 斜面の高さ（範囲外は端の高さ）
  var x = Math.max(SLOPE_BASE_X, Math.min(SLOPE_TOP_X, absX));
  return (baseY === undefined ? SLOPE_BASE_Y : baseY) + (x - SLOPE_BASE_X) * SLOPE_TAN;
}
/* バンク／両壁に共通の物理形状（45度斜面＋斜面下の垂直な内壁＋
   上端のガードフィン）を z[zA,zB] に作る。両壁用は初期は下がって
   無効で、updateWalls が baseY からのずれで上下させる。 */
function makeBankEnvs(side, zA, zB, isWall) {
  var list = [];
  var e = envBox(side * (SLOPE_BASE_X + SLOPE_TOP_X) / 2, (SLOPE_BASE_Y + SLOPE_TOP_Y) / 2,
    (zA + zB) / 2, (SLOPE_TOP_X - SLOPE_BASE_X) / 2 + 0.02,
    (SLOPE_TOP_Y - SLOPE_BASE_Y) / 2 + 0.02, (zB - zA) / 2, false, "slope");
  e.side = side;
  e.slopeBaseY = SLOPE_BASE_Y; // 両壁では上下に合わせて書き換える
  e.muScale = 0.12; // 斜面の摩擦は小さく、きっちり滑る（表示1.10で実効約0.13）
  list.push(e);
  // 斜面の下の垂直な内壁（台の横から壁の中へ入り込まないように）
  var w = envBox(side * (SLOPE_BASE_X + 0.23), 0.31, (zA + zB) / 2,
    0.23, 0.59, (zB - zA) / 2, false, side > 0 ? "x-" : "x+");
  w.muScale = 0.45;
  list.push(w);
  // 斜面上端のガードフィン：45度斜面を登り切ったコインも両脇へ出さない。
  // 見た目でも真鍮フィン＋ネオン縁として同じ位置に立てる（bankProfileMesh）
  var g = envBox(side * (SLOPE_TOP_X + 0.06), SLOPE_TOP_Y + 0.38, (zA + zB) / 2,
    0.06, 0.42, (zB - zA) / 2, false, side > 0 ? "x-" : "x+");
  g.muScale = 0.30;
  list.push(g);
  list.forEach(function (env) {
    env.side = side; // 左右独立壁：斜面・内壁・フィンすべてに側を持たせる
    env.baseY = env.c[1];
    if (isWall) {
      env.c[1] = env.baseY + WALL_DOWN_OFF;
      if (env.mode === "slope") env.slopeBaseY = SLOPE_BASE_Y + WALL_DOWN_OFF;
      env.disabled = true;
    }
  });
  return list;
}
[-1, 1].forEach(function (side) { makeBankEnvs(side, SLOPE_Z0, SLOPE_Z1, false); });
// 両端は通常なし（横から落ちる）。スキル発動時だけ10秒、バンクと
// 同じ45度断面の壁がバンクの手前端から手前エッジまでせり上がる
var sideWallEnvs = makeBankEnvs(-1, WALL_Z0, WALL_Z1, true)
  .concat(makeBankEnvs(1, WALL_Z0, WALL_Z1, true));
var backWallEnv = envBox(0, 1.6, BACK_WALL_Z-0.30, 2.75, 1.6, 0.3, false, "z+"); // 奥壁（前面 z=-4.50）
backWallEnv.muScale = 0.45;
var trayEnv = envBox(0,-1.59, 2.7, 2.95, 0.18, 1.2);          // 受け皿の底（両端なし）
trayEnv.muScale = 0.80;
/* 手前の落下口の5レーン境界。手前の台の幅5.5を5等分し、1レーン幅1.1
   （コイン1枚分＋余白）。Ver.-91で仕切り4枚の物理当たり判定
   （旧 envBox：厚み0.05・y[-1.41,-0.11]・z[1.50,3.60]）と描画3D
   フィン＋真鍮天板を同時撤廃し、トレイ床面フラッシュな真鍮／発光
   インレイ線（コライダーなし）へ置換した。仕切りは盤面コインを
   支えておらず（上面y=-0.11は台面より下・開始z=1.50はエッジそのもの）、
   開幕無操作15秒落下0枚・落ちにくさに無関係だったため、撤廃しても
   確定物理パラメータ・初期配置の安定は不変。珠の橋渡し引っかかりと
   BOX／ボム系の沈下時横滑り見た目も解消する。レーン判定は従来通り
   エッジ越え時点のX座標で確定し（collectFallen／laneIndexAt）、
   トレイ内位置では再判定しない（DEV_RULES 5.24）。両端側壁x=±2.82・
   5色レーン床・背面板・リップは維持 */
var LANE_COUNT = 5, LANE_W = 1.1, LANE_LEFT = -2.75;
var LANE_DIV_X = [-1.65, -0.55, 0.55, 1.65];
function laneIndexAt(x) {
  var i = Math.floor((x - LANE_LEFT) / LANE_W + 1e-6); // レーン境界ちょうどの浮動小数点誤差対策
  return Math.max(0, Math.min(LANE_COUNT - 1, i));
}
/* 回収ポケットの両脇ガード。終焉衝で勢いよく押し出された
   端のBox・コインがポケットの横から飛び出さないよう、5レーンの
   外側を塞ぐ（見た目も同じ位置に暗い側板＋真鍮縁を置く）。 */
[-1, 1].forEach(function (side) {
  var pg = envBox(side * 2.82, -0.55, 2.55, 0.07, 0.95, 1.05, false, side > 0 ? "x-" : "x+");
  pg.muScale = 0.40;
});

var PUSH_PERIOD = 3.0; // 山を押し崩せる速さを保ちつつ、速くなり過ぎない周期
/* プッシャーの現在位置と速度。スキル（終焉衝／神威衝／時間凍結）で
   動きが変わるため、位相からの計算ではなく状態として保持する。
   引っ込んだ位置は「上面がコイン1.2枚分だけ残る」（前面z=-3.30、
   基準から-0.30）に固定し、そこから前へだけ動く。 */
function pusherOffset() { return state.pusherOff; }
function pusherVel() { return state.pusherVelCur; }
function pusherFrontZ() { return PLATFORM_FRONT + state.pusherOff; }
function syncPusherEnv(off, vel) {
  state.pusherOff = off; state.pusherVelCur = vel;
  platformTopEnv.c[2] = PLATFORM_BASE_Z + off + PLATFORM_TOP_CENTER_OFF; platformTopEnv.vz = vel;
  platformFrontEnv.c[2] = PLATFORM_BASE_Z + off; platformFrontEnv.vz = vel;
  // 上面の摩擦は向きによらず強いまま。上のコインは前進でも
  // 引っ込みでもプッシャーと一緒に動く。
}
/* スキル状態（時刻は物理の simTime 基準。両壁だけ壁アニメ側で管理） */
function stopActive() { return state.simTime < state.stopUntil; }

/* ===== 大海震（Ver.2026-12-26-39）：プッシャー停止→大波→引き潮 =====
   時間凍結（stopUntil）とは完全に独立した専用状態 state.seaQuake で
   管理する単発スキル。発動中だけ updatePusher が位相を進めず現在位置で
   停止し、終了でそのまま往復へ戻るため、時間凍結が併用中でも誤解除
   しない（stopUntil には一切触れない）。左上ピル・カード「発動中！」は
   出さない（skillRemain 側で -1）。
   進行は simTime 基準：歯車メニュー・カットイン・スリープ中は
   stepPhysics 自体が止まり、敵攻撃モーション中・WAVE遷移・WARNING中は
   hooks.seaQuakeFrozen で開始時刻をずらして進行・演出とも凍結する
   （プッシャーは停止したまま）。スリープ保存は大海震を保存せず、
   現在座標・停止位置のまま既存互換構造で保存し、復元時は通常往復へ
   安全に戻る（pusherPhase／pusherOff をそのまま引き継ぐため跳ばない）。
   第1波（約0.5秒）：手前→奥へ大波が駆け上がり、対象（銀コイン・
   3色珠・スキルBOX・結晶。マグマ玉・ボム・黒曜石は対象外）を軽く
   浮かせて奥へ少し押し戻すタメ。下段はプッシャー前面より奥へ
   めり込まないよう速度ガード＋前面接触で止める。
   第2波（約1.0秒）：引き潮。確定摩擦1.10自体は変えず、引き潮中だけ
   接触摩擦へ一時倍率（contactMu の seaScale）とわずかな浮上力を掛け、
   手前への強い牽引＋弱い中央寄せ（ばね＋減衰）で手前〜中盤を
   ゴッソリ落とす。覚醒は牽引・上限速度・持続を強化する */
function seaQuakeActive() {
  return !!state.seaQuake && state.simTime < state.seaQuake.until;
}
function startSeaQuake(awk) {
  var waveDur = 0.5, ebbDur = awk ? 0.95 : 0.85;
  state.seaQuake = {
    startAt: state.simTime, waveDur: waveDur,
    waveUntil: state.simTime + waveDur,
    until: state.simTime + waveDur + ebbDur,
    awk: !!awk, token: state.simTime
  };
  syncPusherEnv(state.pusherOff, 0); // その場でプッシャーを止める
  return state.seaQuake;
}
function cancelSeaQuake() { state.seaQuake = null; }
function isSeaQuakeTarget(b) {
  if (!b || b.magnetMember || b.ponHop || b.counted || b.sideFallen ||
      b.dropping || b.shelfDrop) return false;
  if (b.isBomb || b.isMagma || b.isObsidian) return false; // マグマ等は対象外
  var kindOk = b.kind === "coin" || b.kind === "ball" ||
    (b.kind === "box" && (b.skillBox || b.isCrystal));
  if (!kindOk) return false;
  if (b.initialUpper && upperGuardActive()) return false; // 開幕ガード中は触らない
  return b.p[1] > -0.15 && b.p[2] <= FLOOR_FRONT + 0.05 &&
    Math.abs(b.p[0]) < 3.0;
}
function updateSeaQuake(dt) {
  var sq = state.seaQuake;
  if (!sq) return;
  /* 敵攻撃モーション中・WAVE遷移・WARNING中は進行を凍結する
     （開始時刻をずらすので残り時間・演出位置とも止まる） */
  if (typeof hooks.seaQuakeFrozen === "function" && hooks.seaQuakeFrozen()) {
    sq.startAt += dt; sq.waveUntil += dt; sq.until += dt;
    return;
  }
  if (state.simTime >= sq.until) { state.seaQuake = null; return; }
  var t = state.simTime - sq.startAt;
  var front = pusherFrontZ();
  if (t < sq.waveDur) {
    /* 第1波：大波の前線が手前（z=1.5）から奥（z=-3.4）へ駆け上がる */
    var u = t / sq.waveDur;
    var waveZ = FLOOR_FRONT + (BACK_WALL_Z + 1.1 - FLOOR_FRONT) * u;
    var env = Math.sin(Math.PI * Math.min(1, u * 1.08));
    bodies.forEach(function (b) {
      if (!isSeaQuakeTarget(b)) return;
      var dz = b.p[2] - waveZ;
      if (dz < -0.55 || dz > 1.15) return; // 前線付近だけに効かせる
      b.asleep = false; b.sleepT = 0;
      var heavy = b.kind === "box" ? 0.8 : b.kind === "ball" ? 0.9 : 1;
      var fall = Math.max(0, 1 - Math.abs(dz - 0.3) / 1.0);
      b.v[2] -= 15 * env * fall * heavy * dt;
      if (b.v[2] < -2.1) b.v[2] = -2.1;
      /* 波が通過した瞬間に一度だけ軽く浮かせる（タメ） */
      if (b.seaWaveToken !== sq.token && dz < 0.45) {
        b.seaWaveToken = sq.token;
        if (b.v[1] < 1.15 * heavy) b.v[1] = 1.15 * heavy;
      }
      /* 上段めり込みガード：下段はプッシャー前面より奥へ進ませず、
         上段も奥壁手前で止める（前面・奥壁の接触判定と二重に守る） */
      var upper = b.p[1] >= shelfTop() - 0.12 && b.p[2] < front + 0.10;
      var minZ = upper ? BACK_WALL_Z + 0.58 : front + 0.44;
      if (b.p[2] <= minZ && b.v[2] < 0) b.v[2] = 0;
    });
    return;
  }
  /* 第2波：引き潮（浮上＋一時摩擦補正は contactMu 側＋手前牽引＋中央寄せ） */
  var ebbDur = sq.until - sq.waveUntil;
  var eu = Math.min(1, (t - sq.waveDur) / ebbDur);
  var eenv = Math.min(1, eu / 0.14) * (1 - 0.30 * eu);
  var pull = (sq.awk ? 27 : 22) * eenv;
  var vzCap = sq.awk ? 4.2 : 3.6;
  bodies.forEach(function (b) {
    if (!isSeaQuakeTarget(b)) return;
    b.asleep = false; b.sleepT = 0;
    var heavy = b.kind === "box" ? 0.85 : b.kind === "ball" ? 0.92 : 1;
    if (b.v[2] < vzCap) {
      b.v[2] = Math.min(vzCap, b.v[2] + pull * heavy * dt);
    }
    /* わずかな浮上力：重力-24自体は変えず、接触圧（＝摩擦上限）を
       下げて滑りやすくする。上向き速度には上限を付け跳ねさせない */
    if (b.p[1] < 1.45 && b.v[1] < 0.85) {
      b.v[1] = Math.min(0.85, b.v[1] + 13 * eenv * dt);
    }
    /* 弱い中央寄せ（ばね＋減衰）：珠・BOXの横落ち事故を減らす */
    b.v[0] += (-b.p[0] * 3.0 - b.v[0] * 2.4) * eenv * dt;
  });
}

/* ===== 獄炎引力立体球体塊（仮想コア＋相対固定、Ver.2026-12-26-35） =====
   上段プッシャー前面上端と同じ高さ（中心Y=shelfTop()=1.00）に半径
   0.90（覚醒0.95）の仮想磁力コアを置き、範囲内の銀コイン・3色珠・
   スキルBOX・結晶（通常20個／覚醒30個、覚醒は範囲も拡大。ボム即解除で
   生まれたコインも含む。マグマ玉・黒曜石は対象外）を約0.35秒で
   コア周囲360度のランダムな3D角度へ吸着させ、宇宙デブリの球体塊に
   する。お宝（珠・BOX・結晶）はコインより外側・表面寄り（中心距離
   0.88〜0.96）かつ見える側（上・手前寄り）へ配置し、銀コインは
   内側（0.58〜0.80）に接線向きで張り付く。吸着中アイテムは個別物理
   （接触・重力・縁落下・回収判定）を止め、コア本体だけがプッシャー
   前面と後続コインの圧力で手前へ進む。手前（+Z）への移動量に連動
   して塊全体がX軸回転（回転角=移動量/半径）でゴロゴロ転がる。
   手前エッジを越えたら全アイテムを落下時点の実X座標のまま一斉に
   落下口へ解放して通常回収経路へ渡す。時間切れ（吸着0.35秒＋一体
   プッシュ通常9.0秒／覚醒9.5秒）・再発動・クリア確定では、回転した
   球面姿勢のまま落とすと床下めり込み・吹き飛びが起きるため、発動時に
   割り当てた「解除用スロット」（平らな姿勢・安全な高さの円盤配置）へ
   戻してから個別物理へ返す。スリープ保存も同じ解除用スロット姿勢を
   既存 SLEEP_SAVE_KEY 互換構造で書き、磁力は復元しない（保存時点で
   生きている塊自体は解除しない）。
   期限・回転はすべて simTime／コア移動量基準で、歯車メニュー・
   カットイン・敵攻撃ロック・スリープ中は simTime が止まるため
   残り時間も回転も止まる。WAVE遷移・WARNING中は
   shiftMagnetDeadlines で期限をずらして凍結する。
   確定物理パラメータ・盤面160枚上限・左右境界は不変 */
var magnetFx = null; // コアの見た目（scene構築後に生成）
function isMagnetTarget(b) {
  if (!b || (b.magnetMember || b.ponHop) || b.counted || b.sideFallen ||
      b.dropping || b.shelfDrop) return false;
  var kindOk = b.kind === "coin" || b.kind === "ball" ||
    (b.kind === "box" && (b.skillBox || b.isCrystal));
  if (!kindOk) return false; // ボム・マグマ玉・黒曜石は吸着しない
  // 下段テーブルのものだけ（プッシャー上面・受け皿・横落ち途中は除く）
  return b.p[1] > -0.15 && b.p[1] < 1.02 &&
    b.p[2] > pusherFrontZ() - 0.40 && b.p[2] < FLOOR_FRONT - 0.02 &&
    Math.abs(b.p[0]) < 2.80;
}
function magnetSlot(i, cap, radius) {
  // 解除用スロット：黄金角スパイラルで円盤状に散らす（決定論的）
  var ang = i * 2.399963, rad = radius * Math.sqrt((i + 0.5) / cap);
  return { dx: Math.cos(ang) * rad, dz: Math.sin(ang) * rad * 0.92, rad: rad };
}
/* 球面方向をランダムに引く。お宝は埋もれないよう見える側
   （下向き・奥向きを除外）だけ、銀コインは360度すべて。
   既存方向と近すぎる候補は避けてデブリを球面へ散らす */
function magnetDir(treasure, taken) {
  var best = null, bestScore = -2;
  for (var t = 0; t < 14; t++) {
    var uy = Math.random() * 2 - 1;
    var th = Math.random() * Math.PI * 2;
    var rr = Math.sqrt(Math.max(0, 1 - uy * uy));
    var u = [rr * Math.cos(th), uy, rr * Math.sin(th)];
    if (treasure && (uy < -0.30 || u[2] < -0.50)) continue;
    var score = 2; // 既存方向との最大dotが小さいほど良い
    for (var i = 0; i < taken.length; i++) {
      var dot = u[0]*taken[i][0] + u[1]*taken[i][1] + u[2]*taken[i][2];
      score = Math.min(score, 1 - dot);
    }
    if (score > bestScore) { bestScore = score; best = u; }
    if (bestScore > 0.55) break;
  }
  if (!best) best = treasure ? [0, 0.7, 0.7] : [0, 1, 0];
  var l = Math.hypot(best[0], best[1], best[2]) || 1;
  return [best[0]/l, best[1]/l, best[2]/l];
}
/* ローカルY軸（コインの面法線・BOXの上面）を球面方向uへ向け、
   u周りにランダム回転させた姿勢。コインは球面へ接線向きに張り付く */
function magnetQuat(u) {
  var align;
  if (u[1] > 0.999) align = [0, 0, 0, 1];
  else if (u[1] < -0.999) align = qFromAxisAngle(1, 0, 0, Math.PI);
  else align = qFromAxisAngle(u[2], 0, -u[0], Math.acos(Math.max(-1, Math.min(1, u[1]))));
  return qMul(qFromAxisAngle(u[0], u[1], u[2], Math.random() * Math.PI * 2), align);
}
/* 現在の回転角でのメンバー姿勢（コア中心＋X軸回転した相対位置） */
function magnetMemberPose(core, m) {
  var ox = m.u[0] * m.d, oy0 = m.u[1] * m.d, oz0 = m.u[2] * m.d;
  var c = Math.cos(core.roll), sn = Math.sin(core.roll);
  return {
    p: [core.x + ox, core.y + oy0 * c - oz0 * sn, core.z + oy0 * sn + oz0 * c],
    q: qMul(qFromAxisAngle(1, 0, 0, core.roll), m.tq)
  };
}
/* 解除用スロット姿勢：回転状態によらず平ら・安全な高さで個別物理へ
   戻すための姿勢。collect時は落下時点の実X座標を保って落下口へ出す */
function magnetReleasePose(core, m, collect) {
  var b = m.b;
  if (collect) {
    var pose = magnetMemberPose(core, m);
    return {
      p: [Math.max(-2.45, Math.min(2.45, pose.p[0])),
          b.kind === "ball" ? 0.48 : m.ry + 0.30,
          FLOOR_FRONT + 0.42 + Math.max(0, pose.p[2] - core.z + core.radius) * 0.16],
      q: m.releaseQ.slice(), v: [0, -0.4, 1.7]
    };
  }
  return {
    p: [Math.max(-2.35, Math.min(2.35, core.x + m.rx)),
        m.ry,
        Math.max(-2.20, Math.min(FLOOR_FRONT - 0.28, core.z + m.rz))],
    q: m.releaseQ.slice(), v: [m.rx * 0.15, 0, 0.28]
  };
}
/* スリープ保存用：塊のメンバーは球面姿勢ではなく解除用スロット姿勢で
   保存し、復元時にめり込み・吹き飛びなく個別アイテムとして再開する。
   生きている塊自体は解除しない（同一ページ復帰では塊が続く） */
function magnetSleepPose(b) {
  var core = state.magnetCore;
  if (!core || !b || !b.magnetMember) return null;
  for (var i = 0; i < core.members.length; i++) {
    if (core.members[i].b === b) return magnetReleasePose(core, core.members[i], false);
  }
  return null;
}
function pinMagnetMembers(core, attractT) {
  core.members.forEach(function (m) {
    var b = m.b, pose = magnetMemberPose(core, m);
    if (attractT < 1) {
      var e = attractT * attractT * (3 - 2 * attractT); // smoothstep
      var lift = Math.sin(Math.PI * attractT) * (0.16 + m.dist * 0.05);
      b.p[0] = m.sx + (pose.p[0] - m.sx) * e;
      b.p[1] = m.sy + (pose.p[1] - m.sy) * e + lift;
      b.p[2] = m.sz + (pose.p[2] - m.sz) * e;
      var dot = b.q[0]*pose.q[0] + b.q[1]*pose.q[1] + b.q[2]*pose.q[2] + b.q[3]*pose.q[3];
      var sgn = dot < 0 ? -1 : 1, qi;
      for (qi = 0; qi < 4; qi++) {
        b.q[qi] = m.sq[qi] + (sgn * pose.q[qi] - m.sq[qi]) * e;
      }
      var ql = Math.hypot(b.q[0], b.q[1], b.q[2], b.q[3]) || 1;
      b.q[0] /= ql; b.q[1] /= ql; b.q[2] /= ql; b.q[3] /= ql;
    } else {
      b.p[0] = pose.p[0]; b.p[1] = pose.p[1]; b.p[2] = pose.p[2];
      b.q = pose.q;
    }
    b.v = [0, 0, core.vz || 0];
    b.w = [(core.vz || 0) / core.radius, 0, 0]; // 転がり回転速度
    b.pv = [0, 0, 0]; b.pw = [0, 0, 0];
    b.asleep = false; b.sleepT = 0;
  });
}
function startMagnetCore(awk, bornCoins) {
  if (state.magnetCore) releaseMagnetCore(false); // 再発動は旧コアを安全解除
  var cap = awk ? 20 : 14; /* Ver.-114：コンプ報酬適正化（通常14・覚醒20） */
  var range = awk ? 2.65 : 2.15;
  var core = {
    x: 0, y: shelfTop(), z: -0.90, vz: 0, roll: 0,
    radius: awk ? 0.95 : 0.90,
    cap: cap, awk: !!awk,
    startAt: state.simTime, attractDur: 0.35,
    attractUntil: state.simTime + 0.35,
    until: state.simTime + 0.35 + (awk ? 9.5 : 9.0),
    members: []
  };
  var born = (bornCoins || []).filter(function (b) {
    return b && bodies.indexOf(b) >= 0 && !b.counted && !b.sideFallen;
  });
  var treasures = [], coins = [];
  bodies.forEach(function (b) {
    if (born.indexOf(b) >= 0 || !isMagnetTarget(b)) return;
    var dx = b.p[0] - core.x, dz = b.p[2] - core.z;
    var dist = Math.hypot(dx, dz);
    if (dist > range) return;
    if (b.kind === "coin") coins.push({ b: b, dist: dist });
    else treasures.push({ b: b, dist: dist });
  });
  treasures.sort(function (a, c) { return a.dist - c.dist; });
  coins.sort(function (a, c) { return a.dist - c.dist; });
  // ボム解除コインとお宝（珠・BOX・結晶）を優先し、残り枠を近い銀コインで埋める
  var picked = born.map(function (b) { return { b: b, dist: 0, born: true }; })
    .concat(treasures).concat(coins).slice(0, cap);
  // 解除用スロット：お宝は手前寄りの目立つ位置へ、銀コインは残りへ
  var slots = [];
  for (var i = 0; i < picked.length; i++) slots.push(magnetSlot(i, cap, 1.02));
  var frontSlots = slots.slice().sort(function (a, c) { return c.dz - a.dz; });
  var usedSlots = [], takenDirs = [];
  var scale = core.radius / 0.90;
  picked.forEach(function (entry, idx) {
    var b = entry.b;
    var treasure = b.kind !== "coin";
    var slot;
    if (treasure) {
      slot = frontSlots.shift();
    } else {
      slot = slots.find(function (s) {
        return usedSlots.indexOf(s) < 0 && frontSlots.indexOf(s) < 0;
      }) || frontSlots.shift() || slots[idx];
    }
    usedSlots.push(slot);
    var fi = frontSlots.indexOf(slot);
    if (fi >= 0) frontSlots.splice(fi, 1);
    // 球面配置：お宝は外側・表面寄り、銀コインは内側に層状に張り付く
    var u = magnetDir(treasure, takenDirs);
    takenDirs.push(u);
    var d = (treasure
      ? (b.kind === "ball" ? 0.90 : b.isCrystal ? 0.92 : 0.88) + Math.random() * 0.04
      : 0.58 + Math.random() * 0.22) * scale;
    var ry = b.kind === "ball" ? 0.62
      : b.isCrystal ? 0.46
      : b.kind === "box" ? 0.48 + (idx % 2) * 0.20
      : 0.10 + (idx % 4) * 0.18 + slot.rad * 0.06;
    b.magnetMember = true;
    b.shelfDrop = 0; b.dropKind = null; b.dropping = false;
    b.taipanFlyUntil = 0; b.taipanQ = null;
    if (b.openingFall) delete b.openingFall;
    if (b.initialUpper) delete b.initialUpper;
    var member = {
      b: b, u: u, d: d, tq: magnetQuat(u),
      rx: slot.dx, rz: slot.dz, ry: ry,
      releaseQ: qFromAxisAngle(0, 1, 0,
        treasure ? (Math.random() - 0.5) * 0.5 : Math.random() * Math.PI * 2),
      sx: b.p[0], sy: b.p[1], sz: b.p[2], sq: b.q.slice(), dist: 0
    };
    var pose = magnetMemberPose(core, member);
    member.dist = Math.hypot(b.p[0] - pose.p[0], b.p[2] - pose.p[2]);
    core.members.push(member);
  });
  state.magnetCore = core;
  pinMagnetMembers(core, 0);
  if (magnetFx) magnetFx.group.visible = true;
  return { count: core.members.length, cap: cap };
}
function releaseMagnetCore(collect) {
  var core = state.magnetCore;
  if (!core) return 0;
  state.magnetCore = null;
  if (magnetFx) magnetFx.group.visible = false;
  core.members.forEach(function (m) {
    var b = m.b;
    delete b.magnetMember;
    b.asleep = false; b.sleepT = 0;
    b.taipanFlyUntil = 0; b.taipanQ = null;
    b.shelfDrop = 0; b.dropKind = null; b.dropping = false;
    // 回転した球面姿勢のまま落とさず、解除用スロット姿勢で安全に返す
    var pose = magnetReleasePose(core, m, collect);
    b.p[0] = pose.p[0]; b.p[1] = pose.p[1]; b.p[2] = pose.p[2];
    if (collect && b.kind === "ball") b.p[2] = Math.max(b.p[2], FLOOR_FRONT + 0.44);
    b.q = pose.q;
    b.v = pose.v;
    b.w = collect
      ? [(Math.random() - 0.5) * 0.6, 0, (Math.random() - 0.5) * 0.6]
      : [0, 0, 0];
  });
  return core.members.length;
}
function clearMagnetCore() {
  var core = state.magnetCore;
  if (!core) return;
  core.members.forEach(function (m) { delete m.b.magnetMember; });
  state.magnetCore = null;
  if (magnetFx) magnetFx.group.visible = false;
}
function magnetRemain() {
  return state.magnetCore
    ? Math.max(0, state.magnetCore.until - state.simTime) : -1;
}
function shiftMagnetDeadlines(d) {
  var core = state.magnetCore;
  if (!core || d <= 0) return;
  core.startAt += d; core.attractUntil += d; core.until += d;
}

/* お宝ポン！跳躍（Ver.2026-12-26-34）：珠・BOX・結晶を山の摩擦と
   周囲コインの重みに負けず1〜2枚分手前へ跳ねさせる。純粋な
   インパルスでは接触ソルバに速度を吸収されて不発になるため、
   約0.55秒の短い跳躍モーション（simTime基準・接触除外）で
   放物線を描いて前進し、着地後は通常物理へ戻す。確定物理
   パラメータは不変。メニュー一時停止中はsimTimeが止まり凍結、
   スリープ保存では現在座標の個別アイテムとして保存される */
function startPonHop(b, dz, awk) {
  if (!b || b.magnetMember || b.counted || b.sideFallen) return false;
  var targetZ = Math.min(b.p[2] + dz,
    b.p[2] > 0.72 ? FLOOR_FRONT + 0.16 : 1.32);
  targetZ = Math.max(targetZ, b.p[2] + 0.55);
  b.ponHop = {
    t0: state.simTime, dur: awk ? 0.62 : 0.55,
    from: [b.p[0], b.p[1], b.p[2]],
    to: [Math.max(-1.95, Math.min(1.95, b.p[0] * 0.78)), b.p[1], targetZ],
    height: awk ? 0.72 : 0.56
  };
  b.asleep = false; b.sleepT = 0;
  b.v = [0, 0, 0]; b.w = [0, 0, 0];
  return true;
}
function updatePonHops() {
  bodies.forEach(function (b) {
    if (!b.ponHop) return;
    var h = b.ponHop;
    var t = (state.simTime - h.t0) / h.dur;
    if (t >= 1) {
      b.p[0] = h.to[0]; b.p[1] = h.to[1]; b.p[2] = h.to[2];
      delete b.ponHop;
      b.v = [0, 0, 1.15]; b.w = [0, 0, 0];
      b.asleep = false; b.sleepT = 0;
      return;
    }
    var e = t * t * (3 - 2 * t);
    b.p[0] = h.from[0] + (h.to[0] - h.from[0]) * e;
    b.p[1] = h.from[1] + Math.sin(Math.PI * t) * h.height;
    b.p[2] = h.from[2] + (h.to[2] - h.from[2]) * e;
    b.v = [0, 0, (h.to[2] - h.from[2]) / h.dur];
  });
}
function updateMagnetCore(dt) {
  var core = state.magnetCore;
  if (!core) return;
  if (state.simTime >= core.until) { releaseMagnetCore(false); return; }
  if (state.simTime < core.attractUntil) {
    pinMagnetMembers(core,
      Math.max(0, Math.min(1, (state.simTime - core.startAt) / core.attractDur)));
    return;
  }
  var front = pusherFrontZ(), pv = pusherVel(), oldZ = core.z;
  // 後続コインの圧力：プッシャー前面とコア後縁の間にある下段アイテム数
  var rear = 0;
  bodies.forEach(function (b) {
    if ((b.magnetMember || b.ponHop) || b.counted || b.sideFallen || b.dropping) return;
    if (b.p[1] > 1.05 || Math.abs(b.p[0]) > core.radius + 0.55) return;
    if (b.p[2] >= front - 0.55 && b.p[2] <= core.z - core.radius + 0.60) {
      rear += b.kind === "coin" ? 1 : 1.5;
    }
  });
  if (pv > 0.05) {
    /* プッシャー前進に連動して着実に進む（磁力場が後続コインの山ごと
       塊を押し出す。後続が多いほど伝達率が上がり、1往復で約1.0〜1.4
       前進して通常は2往復以内に手前へ落ちる） */
    var k = Math.min(0.85, 0.58 + rear * 0.03);
    core.vz = Math.max(core.vz, pv * k);
  } else {
    core.vz *= Math.exp(-1.8 * dt); // 摩擦で止まり、後退はしない
  }
  // プッシャー前面が直接届いたら塊ごと押し出す（神威衝・終焉衝と相性良し）
  if (front > core.z - core.radius + 0.10) {
    core.z = Math.max(core.z, front + core.radius - 0.10);
    if (pv > 0) core.vz = Math.max(core.vz, pv * 0.9);
  }
  core.z += Math.max(0, core.vz) * dt;
  core.z = Math.min(core.z, FLOOR_FRONT + 0.35);
  // 手前への移動量に連動して塊全体がゴロゴロ転がる（X軸回転）。
  // simTime停止中はupdate自体が止まるため回転も完全停止する
  if (core.z > oldZ) core.roll += (core.z - oldZ) / core.radius;
  // 塊が山をかき分ける：非メンバーをコア円柱の外へ穏やかに押しのける
  bodies.forEach(function (b) {
    if ((b.magnetMember || b.ponHop) || b.counted || b.sideFallen || b.dropping ||
        b.shelfDrop) return;
    if (b.p[1] > 1.10 || b.p[2] > FLOOR_FRONT + 0.20) return;
    var dx = b.p[0] - core.x, dz = b.p[2] - core.z;
    var rr = core.radius + b.boundR * 0.55;
    var d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr || d2 < 1e-6) return;
    var d = Math.sqrt(d2), push = Math.min(rr - d, 2.4 * dt);
    b.p[0] += dx / d * push;
    b.p[2] += dz / d * push;
    b.p[0] = Math.max(-2.80, Math.min(2.80, b.p[0]));
    b.asleep = false; b.sleepT = 0;
  });
  pinMagnetMembers(core, 1);
  if (core.z >= FLOOR_FRONT - core.radius * 0.45) {
    releaseMagnetCore(true); // 手前エッジを越えたら一斉回収へ
  }
}

/* 上段初期コインの無操作慣性落下ガード：
   プレイヤーがまだ1枚も投入していない間（!battleInserted）は、上段
   （プッシャー上面）の初期配置コインをプッシャーと一体で往復させる。
   開始位相は引っ込み切った静止点（phase=-π/2・オフセット-0.30）で、
   初期コインは中心z=-3.96の1列（前縁-3.46）に収容するが、それでも
   加減速の慣性で微小に滑って前縁からこぼれる経路を完全ゼロにする
   ための決定打。1枚目の投入（battleInserted／spawnDroppedCoin）か、
   上段へ新規コインが着地・衝突した瞬間に解除され、以降は通常の
   物理・落下トリガーへ完全に切り替わる（投入後の押し出し手触りは
   一切変えない）。確定物理値・歯車スライダーは不変 */
function upperGuardActive() {
  return !state.upperGuardReleased && !hooks.battleInserted;
}
function releaseUpperGuard() {
  if (state.upperGuardReleased) return;
  state.upperGuardReleased = true;
  bodies.forEach(function (b) {
    if (b.initialUpper) { b.asleep = false; b.sleepT = 0; }
  });
}
function pinInitialUpper() {
  if (!upperGuardActive()) return;
  bodies.forEach(function (b) {
    if (!b.initialUpper || b.counted || b.sideFallen) return;
    b.p[0] = b.upperHomeX;
    b.p[1] = b.upperHomeY;
    b.p[2] = b.upperHomeRelZ + state.pusherOff;
    b.q = b.upperHomeQ.slice();
    b.v = [0, 0, state.pusherVelCur];
    b.w = [0, 0, 0];
    b.asleep = false; b.sleepT = 0;
    b.wasOnPusher = true;
    b.lastOnPusher = state.simTime;
  });
}
/* 開幕セットアップ（ROUND 1/3開幕とリトライ時のみ、約1.0〜1.15秒の整列演出中は
   操作ロック＋物理・プッシャーも凍結し、落としたコインを配置位置で静止させる）と
   スキルカットイン一時停止（2.0秒。物理・プッシャー・敵カウントを止め、
   終了と同時に効果発動。カットイン中の別スキルは操作ロックで受け付けない） */

function godStroke() {
  // 出切った前面が、通常の出切り位置から落下口までの距離の半分まで来る往復幅
  var normalMaxFront = PLATFORM_FRONT - 0.30 + P.stroke;
  var godMaxFront = normalMaxFront + (FLOOR_FRONT - normalMaxFront) / 2;
  return godMaxFront - (PLATFORM_FRONT - 0.30);
}
function strokeEff() { return P.stroke + state.godBlend * (godStroke() - P.stroke); }
function smooth01(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
function smooth01Deriv(t) { t = Math.max(0, Math.min(1, t)); return 6 * t - 6 * t * t; }
var END_FRONT_Z = FLOOR_FRONT - 0.12; // 終焉衝が貫く先（落下口の手前ギリギリまで）
/* 終焉衝（通常スキル、Ver.-76で2往復化）：発動した瞬間の位置と
   速度をそのまま引き継ぎ、
   通常往復の最高速度の約0.8倍を上限に、加速度を通常往復の最大加速度
   程度に抑えて一番奥（前面が奥壁と平面になる位置）までシームレスに
   引き込まれる。手前へ動いている最中でも急に止まらず、滑らかに減速
   して向きを変える。一番奥に着いたら一拍置かず、そのまま現行の勢いで
   一番手前ギリギリ（前面z=落下口の0.12手前）まで一気に押し出す。
   1往復目の押し出し完了後は通常へ戻らず endState を維持したまま
   （押し出し補助の無効も継続）2往復目の引き込み→押し出しを行い、
   その後に return で通常の出切り位置まで戻って往復を再開する。
   2往復目は冗長にならないよう時間倍率で高速化する：引き込みは
   距離が長い（手前ギリギリ→一番奥）ため倍率4.5、押し出し・戻りは
   1往復目の速いスピード感を保ちつつ倍率1.5に抑える（押し出しを
   引き込みと同じ倍率にするとピーク速度が過大になるため）。
   神威衝（godPusherUntil）が有効な場合は1往復目から同じ高速
   テンポで2往復する。天雷降臨（godUntilのみ）では高速化しない。
   倍率は fastBlend（0→1を約0.4秒で滑らかに遷移）で出し入れし、
   引き込みは速度上限・加速度を倍率換算（vCap×m／a×m²）して
   実速度と env 速度を一致させる dt 時間ワープ相当の方式で、
   位置が跳ぶことはない。引き込み中も上面摩擦は
   強いままなので、上面のコインは摩擦で付いて奥へ戻り隙間はできない。
   クリア後の盤面一掃はこのスキルとは別制御（startFinishSweep）で、
   高速化は一掃モードだけに効く。 */
function startEndPusher(power) {
  var from = state.pusherOff;
  var minOff = BACK_WALL_Z - PLATFORM_FRONT; // 前面が奥壁と平面になる位置
  var target = END_FRONT_Z - PLATFORM_FRONT;
  var omega = Math.PI * 2 / PUSH_PERIOD * P.pusherSpeed;
  var peakVel = P.stroke / 2 * omega;        // 通常往復の最高速度
  var v0 = state.pusherVelCur;                     // 発動瞬間の速度を引き継ぐ
  var aRetract = P.stroke / 2 * omega * omega *
    Math.max(1, Math.min(4, peakVel > 0 ? Math.abs(v0) / peakVel : 1));
  var godFast = state.simTime < state.godPusherUntil;
  state.endState = {
    phase: "retract", t: 0, from: from, off: from, vel: v0,
    minOff: minOff, target: target,
    resumeOff: -0.30 + strokeEff(),
    vCap: 0.8 * peakVel, aRetract: aRetract,
    thrustDur: (0.45 + 0.21 * (target - minOff)) / (power || 1),
    returnDur: 0.95,
    stroke: 1, power: power || 1,
    /* 神威衝発動中なら最初から高速側へ寄せる（godBlend連動で
       発動直後のブレンド途中でも滑らかに立ち上がる） */
    fastBlend: godFast ? Math.max(0, Math.min(1, state.godBlend)) : 0
  };
  /* プッシャー先端の発光を2往復目の押し出し終わりまで続けるための
     所要時間の目安（ms、Ver.-76）。2往復目引き込みは全距離
     （target-minOff）を倍率4.5換算、押し出し・戻りは倍率1.5換算。
     神威衝同時発動時は1往復目も高速換算する */
  var estRetract = Math.max(0, from - minOff) / Math.max(state.endState.vCap, 0.01) +
    state.endState.vCap / aRetract + Math.max(0, v0) / aRetract + 0.35;
  if (godFast) estRetract /= 3;
  var estRetract2 = (target - minOff) /
      Math.max(state.endState.vCap * 4.5, 0.01) + 0.25;
  var estThrust = state.endState.thrustDur * (godFast ? 1 / 1.5 : 1);
  return (estRetract + estThrust + estRetract2 +
    state.endState.thrustDur / 1.5 +
    state.endState.returnDur / 1.5) * 1000;
}
/* クリア後「盤面一掃」専用の高速プッシャー制御。シャドウドラゴンの
   終焉衝スキル（endState）とは内部フラグを完全に分離し、
   一掃中に左上の「エンド 発動中」ピルやカードの「発動中！」は出ない。
   動きは一掃だけ大幅高速化する：引き込みは通常往復最高速度の約5.6倍
   （上限6.0/秒）で一番奥までスパッと戻り、一拍置かず0.68秒で手前
   ギリギリ（前面z=落下口の0.12手前）まで押し切り、戻りも0.38秒で
   出切り位置へ戻る。引き込みと戻りの間は上面摩擦を弱め、上面の
   コイン・ボールを下の台へ落としてから前面で掃き出す。押し出し中は
   stepPhysics 側で盤面残存物へ手前方向の加速補正も与える。 */
function startFinishSweep() {
  state.sweepState = {
    phase: "retract", t: 0, off: state.pusherOff, vel: state.pusherVelCur,
    minOff: BACK_WALL_Z - PLATFORM_FRONT, // 前面が奥壁と平面になる位置
    target: END_FRONT_Z - PLATFORM_FRONT, // 手前ギリギリまで押し切る
    resumeOff: -0.30 + strokeEff(),
    vCap: 6.0, aRetract: 42,
    thrustDur: 0.68, returnDur: 0.38
  };
}
/* 緊急CLEAR演出専用：盤面残骸を消し、プッシャーを前面が奥壁と
   平面になる最奥位置へ滑らかに引いて固定する。位置は必ず
   syncPusherEnv 経由で更新し、物理コライダーと描画メッシュを
   同期させる（5.24）。通常・塔・PVでは開始されず、盤面再構築と
   明示解除で必ずnullへ戻すため通常往復へ副作用を残さない。 */
function clearPusherRearOffset() {
  return BACK_WALL_Z - PLATFORM_FRONT;
}
function startClearPusherHold() {
  var target = clearPusherRearOffset();
  if (state.clearPusherHold &&
      state.clearPusherHold.phase !== "release") {
    return state.clearPusherHold.duration || 0.32;
  }
  var from = state.pusherOff;
  var dist = Math.abs(from - target);
  var duration = Math.max(0.25, Math.min(0.40, 0.25 + dist * 0.075));
  state.clearPusherHold = {
    phase: "retract", t: 0, from: from, target: target,
    vel0: Math.max(-1.20, Math.min(0.80, state.pusherVelCur || 0)),
    duration: duration
  };
  state.seaQuake = null;
  state.endState = null; state.endQueued = 0;
  state.sweepState = null;
  platformTopEnv.muScaleZ = 1.90;
  return duration;
}
function releaseClearPusherHold(immediate) {
  if (!state.clearPusherHold) return false;
  if (immediate) {
    state.clearPusherHold = null;
    state.pusherPhase = -Math.PI / 2;
    syncPusherEnv(-0.30, 0);
    return true;
  }
  if (state.clearPusherHold.phase === "release") return true;
  state.clearPusherHold = {
    phase: "release", t: 0, from: state.pusherOff, target: -0.30,
    vel0: 0, duration: 0.35
  };
  return true;
}
function clearPusherHoldActive() {
  return !!state.clearPusherHold;
}
/* 可動壁・幻影壁の3Dメッシュと物理コライダー（sideWallEnvs）を
   現在状態へ即時同期する（DEV_RULES 5.24：リセット直後・開幕演出中の残留防止） */
function syncWallVisuals() {
  var lAnim = state.leftWallAnim || 0;
  var rAnim = state.rightWallAnim || 0;
  var lOff = typeof state.leftWallOffCur === "number" ? state.leftWallOffCur : WALL_DOWN_OFF;
  var rOff = typeof state.rightWallOffCur === "number" ? state.rightWallOffCur : WALL_DOWN_OFF;
  if (wallGroupL) {
    wallGroupL.position.y = lOff;
    wallGroupL.visible = lAnim > 0.01;
  }
  if (wallGroupR) {
    wallGroupR.position.y = rOff;
    wallGroupR.visible = rAnim > 0.01;
  }
  if (sideWallEnvs) {
    sideWallEnvs.forEach(function (env) {
      var left = env.side < 0;
      var off = left ? lOff : rOff;
      var anim = left ? lAnim : rAnim;
      env.c[1] = env.baseY + off;
      if (env.mode === "slope") env.slopeBaseY = SLOPE_BASE_Y + off;
      env.disabled = anim <= 0.01;
    });
  }
  var pa = state.phantomAnim || 0;
  [phantomWallL, phantomWallR].forEach(function (pw, i) {
    if (!pw) return;
    pw.group.visible = pa > 0.01;
    if (pa <= 0.01) {
      pw.mat.opacity = 0;
      pw.matEdge.opacity = 0;
    } else {
      var pulse = 0.5 + 0.5 * Math.sin(state.simTime * 6 + i * 2.1);
      pw.mat.opacity = pa * (0.20 + 0.13 * pulse);
      pw.matEdge.opacity = pa * (0.45 + 0.35 * pulse);
    }
  });
}
function clearPusherSkills() {
  clearMagnetCore(); // 盤面再構築では塊も必ず解除する
  state.clearPusherHold = null; // CLEAR演出固定を次盤面へ持ち越さない
  state.seaQuake = null; // 大海震のプッシャー停止も解除する
  state.godUntil = -1; state.godPusherUntil = -1; state.godBlend = 0; state.stopUntil = -1;
  // 左壁・右壁・幻影壁・スリップも盤面再構築で必ず解除する
  state.leftWallUntil = 0; state.rightWallUntil = 0;
  state.phantomWallUntil = 0; state.slipUntil = 0;
  state.critBuffUntil = 0; state.critBuffBonus = 0;
  state.comboBoostUntil = 0; state.doubleCountUntil = 0;
  state.allLaneUntil = 0;
  state.vineMuScale = 1; state.vineReliefUntil = 0; state.tailwindUntil = 0;
  state.gravityScale = 1;
  state.leftWallAnim = 0; state.rightWallAnim = 0; state.phantomAnim = 0;
  state.leftWallOffCur = WALL_DOWN_OFF; state.rightWallOffCur = WALL_DOWN_OFF;
  state.leftWallWasActive = false; state.rightWallWasActive = false;
  state.endState = null; state.endQueued = 0; state.taipanUntil = -1; state.taipanNextShock = -1;
  state.barrelPushStart = -1;
  state.sweepState = null; // 盤面一掃制御も解除する
  state.skyGaleActive = false; state.skyGaleDir = 1; state.skyGaleDrift = 0;
  state.rootSurgeFx.active = false; state.rootSurgeFx.phase = 0; state.rootSurgeFx.pulse = 0; state.rootSurgeFx.relief = false;
  state.snowBankFx.active = false; state.snowBankFx.phase = 0; state.snowBankFx.burst = 0; state.snowDragActive = false; snowBankEnv.disabled = true;
  state.quicksandFx.active = false; state.quicksandFx.phase = 0; state.quicksandFx.pulse = 0;
  state.darkMagnetFx.active = false; state.darkMagnetFx.side = -1; state.darkMagnetFx.blocked = false; state.darkMagnetFx.phase = 0;
  clearDarkMagnetClamped();
  platformTopEnv.muScaleZ = 1.90; // 一掃用に弱めた上面摩擦を通常へ戻す
  syncWallVisuals(); // 可動壁・幻影壁メッシュと物理コライダーを即時収納同期
}
function updatePusher(dt) {
  /* 緊急CLEAR演出固定：開始位置・速度を引き継ぐエルミート補間で
     最奥へ引き、到達後は速度0で静止する。解除時は通常の引き込み
     位置へ戻してから位相を静止点へ接続する。 */
  if (state.clearPusherHold) {
    var hold = state.clearPusherHold;
    platformTopEnv.muScaleZ = 1.90;
    if (state.godBlend > 0) {
      state.godBlend = Math.max(0, state.godBlend - dt / 0.6);
    }
    if (hold.phase === "hold") {
      syncPusherEnv(hold.target, 0);
      return;
    }
    hold.t += dt;
    var hu = Math.max(0, Math.min(1, hold.t / hold.duration));
    var hu2 = hu * hu, hu3 = hu2 * hu;
    var h00 = 2 * hu3 - 3 * hu2 + 1;
    var h10 = hu3 - 2 * hu2 + hu;
    var h01 = -2 * hu3 + 3 * hu2;
    var off = h00 * hold.from +
      h10 * hold.duration * hold.vel0 + h01 * hold.target;
    var vel = ((6 * hu2 - 6 * hu) * hold.from +
      (3 * hu2 - 4 * hu + 1) * hold.duration * hold.vel0 +
      (-6 * hu2 + 6 * hu) * hold.target) / hold.duration;
    if (hold.phase === "retract") {
      if (off < hold.target) { off = hold.target; vel = 0; }
    } else if (off > hold.target) {
      off = hold.target; vel = 0;
    }
    if (hu >= 1) {
      if (hold.phase === "retract") {
        hold.phase = "hold";
        syncPusherEnv(hold.target, 0);
      } else {
        state.clearPusherHold = null;
        state.pusherPhase = -Math.PI / 2;
        syncPusherEnv(-0.30, 0);
      }
    } else {
      syncPusherEnv(off, vel);
    }
    return;
  }
  /* 大海震中は専用状態でプッシャーを現在位置に停止する。位相・
     神威衝ブレンド・終焉衝／一掃の進行も凍結し、終了でそのまま
     続きから再開する（時間凍結 stopUntil には触れないため併用でも
     誤解除しない。バレル前進の経過もずらして位置の跳びを防ぐ） */
  if (seaQuakeActive()) {
    if (state.barrelPushStart >= 0) state.barrelPushStart += dt;
    syncPusherEnv(state.pusherOff, 0);
    return;
  }
  // 時間凍結中もプッシャーは通常通り動く（止まるのは敵のカウントだけ）
  if (state.sweepState) {
    // 盤面一掃（高速・スキル表示なし）。神威衝の効き具合は裏で戻すだけ
    var ss = state.sweepState;
    state.godBlend = Math.max(0, state.godBlend - dt / 0.3);
    // 引き込みと戻りの間は上面摩擦を弱め、上面のコイン・ボールを
    // 下の台へ落としてから前面で掃き出せるようにする
    platformTopEnv.muScaleZ = ss.phase !== "thrust" ? 0.22 : 1.90;
    ss.t += dt;
    var soff, svel;
    if (ss.phase === "retract") {
      // 高速引き込み：一番奥でちょうど止まれる制動速度と上限6.0/秒の
      // 小さい方へ、強い加速度で追従させる（発動瞬間の速度も引き継ぐ）
      var sdist = Math.max(0, ss.off - ss.minOff);
      var svDes = -Math.min(ss.vCap, Math.sqrt(2 * 0.85 * ss.aRetract * sdist));
      ss.vel += Math.max(-ss.aRetract * dt,
        Math.min(ss.aRetract * dt, svDes - ss.vel));
      ss.off += ss.vel * dt;
      if (ss.off <= ss.minOff && ss.vel < 0) {
        ss.off = ss.minOff; ss.vel = 0;
        ss.phase = "thrust"; ss.t = 0; // 一拍置かず一気に押し出す
      }
      soff = ss.off; svel = ss.vel;
    } else if (ss.phase === "thrust") {
      if (ss.t >= ss.thrustDur) {
        ss.phase = "return"; ss.t -= ss.thrustDur;
        ss.resumeOff = -0.30 + strokeEff();
        soff = ss.target; svel = 0;
      } else {
        var su2 = ss.t / ss.thrustDur;
        soff = ss.minOff + (ss.target - ss.minOff) * smooth01(su2);
        svel = (ss.target - ss.minOff) * smooth01Deriv(su2) / ss.thrustDur;
      }
    } else if (ss.t >= ss.returnDur) {
      // 高速で戻り切った。残っていれば updateStageClearFinish が
      // 次の高速サイクルを開始する（上限タイムアウトまで）
      soff = ss.resumeOff; svel = 0;
      state.sweepState = null;
      state.pusherPhase = Math.PI / 2;
    } else {
      var su3 = ss.t / ss.returnDur;
      soff = ss.target + (ss.resumeOff - ss.target) * smooth01(su3);
      svel = (ss.resumeOff - ss.target) * smooth01Deriv(su3) / ss.returnDur;
    }
    syncPusherEnv(soff, svel);
    return;
  }
  if (state.endState) {
    var es = state.endState;
    // 引き込みが長くなっても神威衝の効き具合は裏で出し入れし続ける。
    // 戻り先は戻り開始時に決め直すので、途中で神威衝が切れても
    // 往復再開の瞬間に位置が跳ばない。
    var godTarget = state.simTime < state.godUntil ? 1 : 0, godRate = dt / 0.6;
    if (state.godBlend < godTarget) state.godBlend = Math.min(godTarget, state.godBlend + godRate);
    else if (state.godBlend > godTarget) state.godBlend = Math.max(godTarget, state.godBlend - godRate);
    // 通常エンドは引き込み中も上面摩擦は強いまま：上面のコインが
    // 摩擦で付いて奥へ戻り、隙間ができない
    platformTopEnv.muScaleZ = 1.90;
    /* Ver.-76 高速化倍率：2往復目、または神威衝（godPusherUntil）
       有効中は fastBlend を1へ、そうでなければ0へ約0.4秒で滑らかに
       遷移させる（天雷降臨は godUntil のみ更新するため対象外）。
       倍率は引き込み4.5／押し出し・戻り1.5を上限とし、smooth01で
       出し入れする。歯車メニュー・スリープ中は simTime／dt 自体が
       止まるため倍率・位相とも凍結し、再開で続きから進む */
    if (typeof es.stroke !== "number") es.stroke = 1; // 旧スリープ保存互換
    if (typeof es.fastBlend !== "number") es.fastBlend = 0;
    var fastTarget = (es.stroke >= 2 ||
      state.simTime < state.godPusherUntil) ? 1 : 0;
    var fastRate = dt / 0.4;
    if (es.fastBlend < fastTarget) {
      es.fastBlend = Math.min(fastTarget, es.fastBlend + fastRate);
    } else if (es.fastBlend > fastTarget) {
      es.fastBlend = Math.max(fastTarget, es.fastBlend - fastRate);
    }
    var fastK = smooth01(es.fastBlend);
    var retractMult = 1 + 3.5 * fastK; // 最大4.5
    var thrustMult = 1 + 0.5 * fastK;  // 最大1.5
    var off, vel;
    if (es.phase === "retract") {
      // 速度制御で引き込む：目標速度は「通常往復の最高速度の0.8倍」と
      // 「一番奥でちょうど止まれる制動速度」の小さい方。加速度を
      // 抑えるので、発動瞬間の速度から途切れず滑らかに向きを変え、
      // 一番奥では速度ほぼ0で押し出しへそのままつながる。
      // 高速時は dt 時間ワープ相当として速度上限×m・加速度×m²へ
      // 換算し、実速度（env vz）と位置変化を一致させる。
      var dist = Math.max(0, es.off - es.minOff);
      var vCapEff = es.vCap * retractMult;
      var aEff = es.aRetract * retractMult * retractMult;
      var vDes = -Math.min(vCapEff, Math.sqrt(2 * 0.85 * aEff * dist));
      es.vel += Math.max(-aEff * dt,
        Math.min(aEff * dt, vDes - es.vel));
      es.off += es.vel * dt;
      es.t += dt * retractMult;
      if (es.off <= es.minOff && es.vel < 0) {
        es.off = es.minOff; es.vel = 0;
        es.phase = "thrust"; es.t = 0; // 一拍置かず一気に押し出す
      }
      off = es.off; vel = es.vel;
    } else if (es.phase === "thrust") {
      es.t += dt * thrustMult;
      if (es.t >= es.thrustDur) {
        if (es.stroke < 2) {
          /* 1往復目押し出し完了：通常へ戻らず endState 維持のまま
             2往復目の引き込みへ（速度0の位置から始まるため跳ばない。
             fastBlend はここから約0.4秒で1へ立ち上がる） */
          es.stroke = 2;
          es.phase = "retract"; es.t = 0;
          es.off = es.target; es.vel = 0;
          off = es.target; vel = 0;
        } else {
          es.phase = "return"; es.t -= es.thrustDur;
          es.resumeOff = -0.30 + strokeEff(); // 戻り先は戻り開始時に決め直す（神威衝が切れても跳ばない）
          off = es.target; vel = 0;
        }
      } else {
        var u2 = es.t / es.thrustDur;
        off = es.minOff + (es.target - es.minOff) * smooth01(u2);
        vel = (es.target - es.minOff) * smooth01Deriv(u2) /
          es.thrustDur * thrustMult;
      }
    } else if ((es.t += dt * thrustMult) >= es.returnDur) {
      // 貫通完了：通常の出切り位置から往復へ戻る
      off = es.resumeOff; vel = 0;
      state.endState = null;
      state.pusherPhase = Math.PI / 2;
      if (state.endQueued > 0) { state.endQueued--; syncPusherEnv(off, 0);
        startEndPusher(state.endQueuedPower); state.endQueuedPower = 1; return; }
    } else {
      var u3 = es.t / es.returnDur;
      off = es.target + (es.resumeOff - es.target) * smooth01(u3);
      vel = (es.resumeOff - es.target) * smooth01Deriv(u3) /
        es.returnDur * thrustMult;
    }
    syncPusherEnv(off, vel);
    return;
  }
  platformTopEnv.muScaleZ = 1.90; // 通常往復では上面コインが摩擦で付いていく
  // 神威衝の効き具合を約0.6秒かけて出し入れする
  // （発動・終了の瞬間にプッシャーが跳ばないように）
  var target = state.simTime < state.godUntil ? 1 : 0;
  var oldBlend = state.godBlend, rate = dt / 0.6;
  if (state.godBlend < target) state.godBlend = Math.min(target, state.godBlend + rate);
  else if (state.godBlend > target) state.godBlend = Math.max(target, state.godBlend - rate);
  var blendVel = dt > 0 ? (state.godBlend - oldBlend) / dt : 0;
  var phaseVel = (Math.PI * 2 / PUSH_PERIOD) * P.pusherSpeed * (1 + state.godBlend); // 神威衝中は2倍
  state.pusherPhase += phaseVel * dt;
  var S = strokeEff();
  var dS = (godStroke() - P.stroke) * blendVel;
  var sinP = Math.sin(state.pusherPhase), cosP = Math.cos(state.pusherPhase);
  var baseOff = -0.30 + (S / 2) * (1 + sinP);
  var baseVel = (dS / 2) * (1 + sinP) + (S / 2) * cosP * phaseVel;
  /* バレルタックル：約0.9秒かけて sin^2 の山で最大0.38だけ余分に
     前進して戻る（開始・終了で速度が跳ばない）。通常往復に重ねるだけ
     なので、エンド／一掃制御とは干渉しない */
  if (state.barrelPushStart >= 0) {
    var bt = (state.simTime - state.barrelPushStart) / 0.9;
    if (bt >= 1) state.barrelPushStart = -1;
    else if (bt > 0) {
      var bs = Math.sin(Math.PI * bt);
      baseOff += state.barrelPushAmp * bs * bs;
      baseVel += state.barrelPushAmp * (Math.PI / 0.9) * Math.sin(2 * Math.PI * bt);
    }
  }
  syncPusherEnv(baseOff, baseVel);
}
// 投下位置は一番奥で固定で、引っ込み切った時に残る1.2枚分の上面の中央に落ちる。
// 前進で上面が広がり、引っ込む時に残ったスペースより手前へ出たコインは下の台へ落ちて、
// 次の前進で前面に手前へ押される。プッシャーや壁の中に埋まることはない。
function dropZ() { return DROP_Z; }

/* ================= 接触とソルバ =================
   めり込みと震えへの対策の核：
   - 押し戻しを「本物の速度」と「位置補正用の疑似速度」に分ける
     （スプリットインパルス）。めり込みを直す動きが運動エネルギーに
     ならないので、押し戻しては跳ね返るプルプル震えが起きない。
   - 接触は候補から「深い順・離れた場所順」に絞る。同じ面に十数個の
     冗長な接触が並ぶと互いに押し合って震えとめり込みの原因になる。
   - 眠った同士の深い重なりも定期的に監査して起こす（傾いた同士が
     重なったまま固まらない）。 */
var contacts = [];
var contactPool = [];
/* ウォームスタート：前ステップの接触力（法線・摩擦）を引き継ぐ。
   山の重さを支える力が毎ステップ0から組み直されると、反復が足りずに
   山が沈んでめり込み、押し戻しと釣り合って震える。引き継ぐことで
   少ない反復でも山全体へ力が伝わる。 */
var warmMapPrev = new Map(), warmMapCur = new Map();
var warmPoolPrev = [], warmPoolCur = [];
function warmKey(aId, bId, sub) { return (aId * 100000 + bId) * 2048 + sub; }
var simStep = 0;
var _wpStride = 40 * 3;
var _wpAll = new Float64Array(256 * _wpStride); // 全体のサンプル点の世界座標（使い回し）
var hitBuf = [0,0,0,0];
var impactQueue = [];

function pointVel(b, rx, ry, rz, out) {
  out[0] = b.v[0] + b.w[1]*rz - b.w[2]*ry;
  out[1] = b.v[1] + b.w[2]*rx - b.w[0]*rz;
  out[2] = b.v[2] + b.w[0]*ry - b.w[1]*rx;
}
function updateInvIWorld(b) {
  var x=b.q[0], y=b.q[1], z=b.q[2], w=b.q[3];
  var r00=1-2*(y*y+z*z), r01=2*(x*y-z*w),   r02=2*(x*z+y*w);
  var r10=2*(x*y+z*w),   r11=1-2*(x*x+z*z), r12=2*(y*z-x*w);
  var r20=2*(x*z-y*w),   r21=2*(y*z+x*w),   r22=1-2*(x*x+y*y);
  var d0=b.invI[0], d1=b.invI[1], d2=b.invI[2];
  b.iw = [
    r00*r00*d0 + r01*r01*d1 + r02*r02*d2,
    r00*r10*d0 + r01*r11*d1 + r02*r12*d2,
    r00*r20*d0 + r01*r21*d1 + r02*r22*d2,
    r10*r10*d0 + r11*r11*d1 + r12*r12*d2,
    r10*r20*d0 + r11*r21*d1 + r12*r22*d2,
    r20*r20*d0 + r21*r21*d1 + r22*r22*d2
  ]; // 対称行列 [00,01,02,11,12,22]
}
function applyImpulse(b, jx, jy, jz, rx, ry, rz, sign, pseudo) {
  var s = sign * b.invMass;
  var v = pseudo ? b.pv : b.v, w = pseudo ? b.pw : b.w;
  v[0] += jx*s; v[1] += jy*s; v[2] += jz*s;
  var tx = (ry*jz - rz*jy)*sign, ty = (rz*jx - rx*jz)*sign, tz = (rx*jy - ry*jx)*sign;
  var m = b.iw;
  w[0] += m[0]*tx + m[1]*ty + m[2]*tz;
  w[1] += m[1]*tx + m[3]*ty + m[4]*tz;
  w[2] += m[2]*tx + m[4]*ty + m[5]*tz;
}
function effMass(b, rx, ry, rz, dx, dy, dz) {
  var cx = ry*dz - rz*dy, cy = rz*dx - rx*dz, cz = rx*dy - ry*dx;
  var m = b.iw;
  var ex = m[0]*cx + m[1]*cy + m[2]*cz;
  var ey = m[1]*cx + m[3]*cy + m[4]*cz;
  var ez = m[2]*cx + m[4]*cy + m[5]*cz;
  return b.invMass + dx*(ey*rz-ez*ry) + dy*(ez*rx-ex*rz) + dz*(ex*ry-ey*rx);
}
function effMassAwake(bo, rx, ry, rz, dx, dy, dz) {
  // 眠っている側は動かないものとして有効質量を計算する（押し戻しが半分に
  // 弱まって、起きているコインが眠った山へめり込むのを防ぐ）
  return (bo && !bo.asleep) ? effMass(bo, rx, ry, rz, dx, dy, dz) : 0;
}
function recomputeContactMass(c) {
  c.kn  = effMassAwake(c.a, c.rax,c.ray,c.raz, c.nx,c.ny,c.nz) +
          effMassAwake(c.b, c.rbx,c.rby,c.rbz, c.nx,c.ny,c.nz);
  c.kt1 = effMassAwake(c.a, c.rax,c.ray,c.raz, c.t1x,c.t1y,c.t1z) +
          effMassAwake(c.b, c.rbx,c.rby,c.rbz, c.t1x,c.t1y,c.t1z);
  c.kt2 = effMassAwake(c.a, c.rax,c.ray,c.raz, c.t2x,c.t2y,c.t2z) +
          effMassAwake(c.b, c.rbx,c.rby,c.rbz, c.t2x,c.t2y,c.t2z);
}
/* 摩擦の実効係数（表示の摩擦1.10に掛ける倍率）。
   コイン同士は強く食いつかせて山を安定させる。台は前後と横で変えられる。 */
function contactMu(a, b, env, ny, tx, ty, tz) {
  /* エリア4凍結中は盤面摩擦を通常の約50%へ（freezeMuScale）。
     スリップ（slipUntil、simTime期限）中はさらに約0.60倍へ。
     確定物理値 P.friction 自体は書き換えず乗算係数だけで滑らせ、
     凍結と重なっても下限0.28でクランプして物理を破綻させない。
     プッシャー上面だけはコイン供給が崩れないよう両方とも除外する */
  if (env && env.snowBank) return state.simTime < state.slipUntil ? 0.08 : 0.18;
  var slipScale = state.simTime < state.slipUntil ? 0.60 : 1;
  /* 大海震の引き潮中だけの一時摩擦補正（確定摩擦1.10自体は不変）。
     プッシャー上面にも効かせ、上段も引き潮で滑り出せるようにする */
  var seaScale = (state.seaQuake &&
    state.simTime >= state.seaQuake.waveUntil &&
    state.simTime < state.seaQuake.until) ? 0.35 : 1;
  /* エリア5ツタ中は摩擦一時倍率約1.45倍（vineMuScale。モスリン
     軽減中は battle 側で1へ戻す）。プッシャー上面は凍結・スリップと
     同じく除外し、コイン供給を崩さない。確定摩擦1.10自体は不変 */
  var fz = (env && env.pusherTop) ? seaScale
    : Math.max(0.20, state.freezeMuScale * slipScale * seaScale *
        (state.vineMuScale || 1));
  /* エリア8「暗黒の引力」発動中（物理壁非ブロック時）の対象2列盤面コインのみ
     一時摩擦0（確定物理値 P.friction = 1.10 は完全不変・プッシャー上面は除外） */
  if (!(env && env.pusherTop) && state.darkMagnetFx && state.darkMagnetFx.active &&
      !state.darkMagnetFx.blocked) {
    var dmSide = state.darkMagnetFx.side >= 0 ? 1 : -1;
    var aInMag = a && a.kind === "coin" && !a.counted && !a.sideFallen &&
      !a.dropping && !a.shelfDrop &&
      (dmSide < 0 ? a.p[0] <= -0.55 : a.p[0] >= 0.55);
    var bInMag = b && b.kind === "coin" && !b.counted && !b.sideFallen &&
      !b.dropping && !b.shelfDrop &&
      (dmSide < 0 ? b.p[0] <= -0.55 : b.p[0] >= 0.55);
    if (aInMag || bInMag) return 0;
  }
  /* スキルBOX単体の低摩擦化：コイン・床との摩擦を大幅に下げ、
     押し出し圧でズルズル前へ滑るようにする（防波堤化の解消。
     銀コイン同士・ボム等の摩擦は従来通り） */
  if (a.skillBox || a.isCrystal || (b && (b.skillBox || b.isCrystal))) {
    if (b) return 0.28 * fz;
    if (env && env.muScale !== undefined) return env.muScale * 0.40 * fz;
    return 0.30 * fz;
  }
  if (b) {
    if (a.kind === "ball" || b.kind === "ball") return 0.38 * fz; // 球は滑らず転がる程度の食いつき
    /* Ver.-53：コイン同士のみ0.52→0.63へ控えめに引き上げ（床摩擦
       1.10・質量・プッシャー速度等の確定値は不変）。中心が少し
       ズレて押されても縁同士が横へツルッと滑り逃げにくく噛み合い、
       前へ押しやすくなる。面同士は従来通り0.35倍で控えめ */
    return ((a.kind === "coin" && b.kind === "coin") ? 0.63 : 0.70) * fz;
  }
  if (a.kind === "ball" && env) {
    if (env.mode === "slope") return env.muScale * fz; // 斜面では滑って台へ戻る
    if (env.pusherTop) return 0.85; // 上面ではプッシャーに運ばれる（滑り落ち続けない）
    return 0.35 * fz; // 台の上は転がりやすく、止まる時は摩擦で止まる
  }
  if (env && env.muScaleX !== undefined && Math.abs(ny) > 0.7) {
    var mz = env.muScaleZ !== undefined ? env.muScaleZ : env.muScale;
    return Math.sqrt(Math.pow(env.muScaleX*tx, 2) + Math.pow(mz*tz, 2) +
                     Math.pow(mz*ty, 2)) * fz;
  }
  if (env && env.muScale !== undefined) return env.muScale * fz;
  return (a.kind === "box" ? 0.95 : 0.80) * fz;
}
/* 着地の止まり方（調整バー landSlide、初期値0＝ピタッと止まる従来通り）。
   落下コインは着地の瞬間に水平速度を0にしているため、摩擦を下げるだけでは
   滑り出さない。そこでバーを右へ動かした時だけ、着地時に小さな水平の
   残り速度を与え、短い間だけそのコインの接触摩擦を弱めて、水平速度が
   減衰しながら少し滑って止まるようにする。滑る向きは基本は手前で、
   下のコインの中心からずれて乗った分と横の傾斜（中央が高く端が低い）で
   横成分が付く。初期値0では残り速度も摩擦の弱化も一切起きない。 */
function landSlideKOf(b) {
  return (b && b.kind === "coin" && state.simTime < b.landSlideUntil) ? b.landSlideK : 0;
}
function applyLandingSlide(b, supBody, impact) {
  b.landSlideK = 0; b.landSlideUntil = 0;
  if (b.kind !== "coin" || P.landSlide <= 0) return;
  var k = P.landSlide;
  var offX = 0, offZ = 0, offset = 0;
  if (supBody) {
    offX = b.p[0] - supBody.p[0];
    offZ = b.p[2] - supBody.p[2];
    offset = Math.hypot(offX, offZ);
  }
  var downhillX = (b.p[0] >= 0 ? 1 : -1) * Math.min(1, Math.abs(b.p[0]) / 2.5);
  var vx = offX * 0.90 + downhillX * 0.22;
  var vz = 0.75 + offZ * 0.55; // 基本は手前へ。奥寄りに乗るほど弱まる
  var len = Math.hypot(vx, vz);
  if (len < 1e-4) { vx = 0; vz = 1; len = 1; }
  var impactF = Math.max(0.60, Math.min(1.10, impact / 7.5));
  var offsetF = supBody ? 0.55 + 0.45 * Math.min(1, offset / 0.70) : 0.80;
  var speed = 0.95 * Math.sqrt(k) * impactF * offsetF;
  b.v[0] = vx / len * speed;
  b.v[2] = vz / len * speed;
  b.w = [0, b.v[0] * 0.8, 0]; // 横へ滑る分だけ、わずかに向きが回る
  b.landSlideK = k;
  b.landSlideUntil = state.simTime + 0.30 + 0.35 * k;
}
function addContact(a, b, px, py, pz, nx, ny, nz, pen, surfVz, env, key) {
  // 法線 n は b から a へ向く。env は台側の形状（摩擦係数を持つ）か null。
  // 接触オブジェクトは使い回して、密集時の確保コストとGCを抑える
  var c = contactPool[contacts.length];
  if (!c) { c = {}; contactPool[contacts.length] = c; }
  c.a=a; c.b=b; c.px=px; c.py=py; c.pz=pz; c.nx=nx; c.ny=ny; c.nz=nz; c.pen=pen;
  c.rax=px-a.p[0]; c.ray=py-a.p[1]; c.raz=pz-a.p[2];
  c.rbx= b ? px-b.p[0] : 0; c.rby= b ? py-b.p[1] : 0; c.rbz= b ? pz-b.p[2] : 0;
  c.surfVz=surfVz || 0; c.jn=0; c.jt1=0; c.jt2=0; c.jp=0; c.warmEntry=null;
  if (key) {
    var prevWarm = warmMapPrev.get(key);
    if (prevWarm) { c.jn=prevWarm.jn; c.jt1=prevWarm.jt1*0.5; c.jt2=prevWarm.jt2*0.5; }
    var entry = warmPoolCur[warmMapCur.size];
    if (!entry) { entry = {jn:0,jt1:0,jt2:0}; warmPoolCur[warmMapCur.size] = entry; }
    warmMapCur.set(key, entry);
    c.warmEntry = entry;
  }
  c.side=false; c.face=false; c.env=env || null;
  // 接線基底
  var ax = Math.abs(ny) < 0.9 ? 0 : 1, ay = Math.abs(ny) < 0.9 ? 1 : 0;
  var t1x = ay*nz, t1y = -ax*nz, t1z = ax*ny - ay*nx;
  var l = Math.hypot(t1x,t1y,t1z) || 1;
  c.t1x=t1x/l; c.t1y=t1y/l; c.t1z=t1z/l;
  c.t2x=ny*c.t1z-nz*c.t1y; c.t2y=nz*c.t1x-nx*c.t1z; c.t2z=nx*c.t1y-ny*c.t1x;
  c.muScale1 = contactMu(a, b, env, ny, c.t1x, c.t1y, c.t1z);
  c.muScale2 = contactMu(a, b, env, ny, c.t2x, c.t2y, c.t2z);
  recomputeContactMass(c);
  if (pen > -0.005) { // 支えの記録（スリープ・減衰判定用）
    if (ny > 0.55) a._supported = true;
    if (b && ny < -0.55) b._supported = true;
    if (env && env.pusherFront) a._pushedByFront = true;
    /* Ver.-53：前後方向に押し合うコイン同士の接触を記録する。
       プッシャー前進中の弱い前方補助／横抑制の対象判定用 */
    if (b && a.kind === "coin" && b.kind === "coin" && Math.abs(nz) > 0.45) {
      a._coinPressed = true; b._coinPressed = true;
    }
  }
  if (pen > 0) { // 重なりの記録（重なったまま眠って固まらないように）
    if (pen > a._overlap) a._overlap = pen;
    if (b && pen > b._overlap) b._overlap = pen;
  }
  contacts.push(c);
  return c;
}
/* 接触候補の絞り込み。候補を全部ソルバへ渡すと、同じ面に並んだ
   十数個の接触が互いに押し合って震え・めり込み・遅さの原因になる。
   深い順に、既に選んだ点から離れているものだけを残す。 */
var candPool = [], candCount = 0, keptCands = [], candBlockers = [];
function addCandidate(a, b, px, py, pz, nx, ny, nz, pen, surfVz, env, key) {
  var c = candPool[candCount];
  if (!c) { c = {}; candPool[candCount] = c; }
  candCount++;
  c.a=a; c.b=b; c.px=px; c.py=py; c.pz=pz; c.nx=nx; c.ny=ny; c.nz=nz;
  c.pen=pen; c.surfVz=surfVz || 0; c.env=env || null; c.key=key || 0;
}
function flushCandidates(maxKeep) {
  keptCands.length = 0;
  for (var i = 0; i < candCount; i++) {
    var bc = candPool[i];
    // 既に選んだ点の近くで法線も似ている候補は冗長。ただし自分より
    // 浅い相手だけが邪魔している場合は、そちらを外して深い方を残す
    candBlockers.length = 0;
    var redundant = false;
    for (var k = 0; k < keptCands.length; k++) {
      var kc = keptCands[k];
      var dx=bc.px-kc.px, dy=bc.py-kc.py, dz=bc.pz-kc.pz;
      if (dx*dx+dy*dy+dz*dz < 0.09 &&
          bc.nx*kc.nx + bc.ny*kc.ny + bc.nz*kc.nz > 0.85) {
        if (kc.pen >= bc.pen) { redundant = true; break; }
        candBlockers.push(kc);
      }
    }
    if (redundant) continue;
    for (var m = 0; m < candBlockers.length; m++) {
      var at = keptCands.indexOf(candBlockers[m]);
      if (at >= 0) keptCands.splice(at, 1);
    }
    if (keptCands.length < maxKeep) {
      keptCands.push(bc);
    } else {
      var minIdx = 0;
      for (var n = 1; n < keptCands.length; n++)
        if (keptCands[n].pen < keptCands[minIdx].pen) minIdx = n;
      if (bc.pen > keptCands[minIdx].pen) keptCands[minIdx] = bc;
    }
  }
  for (var f = 0; f < keptCands.length; f++) {
    var fc = keptCands[f];
    addContact(fc.a, fc.b, fc.px, fc.py, fc.pz, fc.nx, fc.ny, fc.nz,
               fc.pen, fc.surfVz, fc.env, fc.key);
  }
  candCount = 0;
  keptCands.length = 0;
}
var _va=[0,0,0], _vb=[0,0,0];
function relVel(c, out) {
  pointVel(c.a, c.rax, c.ray, c.raz, _va);
  if (c.b) pointVel(c.b, c.rbx, c.rby, c.rbz, _vb); else { _vb[0]=0; _vb[1]=0; _vb[2]=c.surfVz; }
  out[0]=_va[0]-_vb[0]; out[1]=_va[1]-_vb[1]; out[2]=_va[2]-_vb[2];
  return out;
}
function relPseudoVel(c, out) {
  var a=c.a, b=c.b;
  out[0] = a.pv[0] + a.pw[1]*c.raz - a.pw[2]*c.ray;
  out[1] = a.pv[1] + a.pw[2]*c.rax - a.pw[0]*c.raz;
  out[2] = a.pv[2] + a.pw[0]*c.ray - a.pw[1]*c.rax;
  if (b) {
    out[0] -= b.pv[0] + b.pw[1]*c.rbz - b.pw[2]*c.rby;
    out[1] -= b.pv[1] + b.pw[2]*c.rbx - b.pw[0]*c.rbz;
    out[2] -= b.pv[2] + b.pw[0]*c.rby - b.pw[1]*c.rbx;
  }
  return out;
}
var _rv=[0,0,0];
function speed2(b) { return b.v[0]*b.v[0]+b.v[1]*b.v[1]+b.v[2]*b.v[2]; }
var _maxPen = 0;

/* 近傍探索（コイン同士）。全ペア総当たりを避けて、浮いた計算量を
   ソルバの反復に回す。箱は数が少ないので総当たりで相手を探す。 */
var gridMap = new Map(), gridUsed = [], GRID_CELL = 1.05;
function gridKey(ix, iy, iz) { return (ix+32)*4096 + (iy+32)*64 + (iz+32); }

/* 相手形状の回転行列を一度だけ用意して、点の符号付き距離を高速に測る
   （sdfHit と同じ計算。密集時に何万回も呼ぶため関数呼び出しを減らす） */
var _sdfM = new Float64Array(9);
var _sdfPen = 0, _sdfNx = 0, _sdfNy = 0, _sdfNz = 0;
function setupSdf(b) {
  var x=b.q[0], y=b.q[1], z=b.q[2], w=b.q[3];
  _sdfM[0]=1-2*(y*y+z*z); _sdfM[1]=2*(x*y-z*w);   _sdfM[2]=2*(x*z+y*w);
  _sdfM[3]=2*(x*y+z*w);   _sdfM[4]=1-2*(x*x+z*z); _sdfM[5]=2*(y*z-x*w);
  _sdfM[6]=2*(x*z-y*w);   _sdfM[7]=2*(y*z+x*w);   _sdfM[8]=1-2*(x*x+y*y);
}
function sdfFast(b, wx, wy, wz) {
  var dx=wx-b.p[0], dy=wy-b.p[1], dz=wz-b.p[2];
  if (b.kind === "ball") { // 球：中心からの距離だけ（回転によらない）
    var bd2 = Math.sqrt(dx*dx + dy*dy + dz*dz);
    _sdfPen = BALL_R - bd2;
    if (_sdfPen < -SDF_MARGIN) return false;
    if (bd2 < 1e-6) { _sdfNx=0; _sdfNy=1; _sdfNz=0; }
    else { _sdfNx=dx/bd2; _sdfNy=dy/bd2; _sdfNz=dz/bd2; }
    return true;
  }
  var lx=_sdfM[0]*dx+_sdfM[3]*dy+_sdfM[6]*dz;
  var ly=_sdfM[1]*dx+_sdfM[4]*dy+_sdfM[7]*dz;
  var lz=_sdfM[2]*dx+_sdfM[5]*dy+_sdfM[8]*dz;
  var nx, ny, nz, pen;
  if (b.kind === "coin") {
    var r = Math.hypot(lx, lz), dr = r - COIN_R, dyy = Math.abs(ly) - b.half[1];
    if (dr > 0 || dyy > 0) {
      var ox = Math.max(dr, 0), oy = Math.max(dyy, 0);
      var dist = Math.hypot(ox, oy);
      if (dist > SDF_MARGIN) return false;
      pen = -dist;
      var ir = r > 1e-6 ? 1/r : 0, sy = ly >= 0 ? 1 : -1;
      if (dr > 0 && dyy > 0) { nx=lx*ir*dr/dist; ny=sy*dyy/dist; nz=lz*ir*dr/dist; }
      else if (dr > 0)       { nx=lx*ir; ny=0; nz=lz*ir; }
      else                   { nx=0; ny=sy; nz=0; }
    } else if (dr > dyy) { pen = -dr; var inv = r > 1e-6 ? 1/r : 0; nx=lx*inv; ny=0; nz=lz*inv; }
    else { pen = -dyy; nx=0; ny = ly >= 0 ? 1 : -1; nz=0; }
  } else {
    var ddx = Math.abs(lx)-b.half[0], ddy = Math.abs(ly)-b.half[1], ddz = Math.abs(lz)-b.half[2];
    if (ddx > 0 || ddy > 0 || ddz > 0) {
      var bx = Math.max(ddx, 0), by = Math.max(ddy, 0), bz = Math.max(ddz, 0);
      var bd = Math.hypot(bx, by, bz);
      if (bd > SDF_MARGIN) return false;
      pen = -bd;
      nx = (lx >= 0 ? 1 : -1) * bx / bd;
      ny = (ly >= 0 ? 1 : -1) * by / bd;
      nz = (lz >= 0 ? 1 : -1) * bz / bd;
    }
    else if (ddx >= ddy && ddx >= ddz) { pen=-ddx; nx=lx>=0?1:-1; ny=0; nz=0; }
    else if (ddy >= ddz)          { pen=-ddy; nx=0; ny=ly>=0?1:-1; nz=0; }
    else                          { pen=-ddz; nx=0; ny=0; nz=lz>=0?1:-1; }
  }
  _sdfPen = pen;
  _sdfNx = _sdfM[0]*nx + _sdfM[1]*ny + _sdfM[2]*nz;
  _sdfNy = _sdfM[3]*nx + _sdfM[4]*ny + _sdfM[5]*nz;
  _sdfNz = _sdfM[6]*nx + _sdfM[7]*ny + _sdfM[8]*nz;
  return true;
}

/* ボール（球）と台形状の解析接触。サンプル点だけだと接触点が点の並びに
   引っかかって転がりがカクつき、台へ少し沈んで見えるため、中心から
   面までの距離で正確に接触を作る。中心が面の範囲内にある時だけ
   こちらで処理し（true）、縁の外ではサンプル点接触に任せる（false）。
   （Ver.-91：手前仕切り板は物理・描画とも撤廃済み） */
function ballEnvContact(a, e, envIdx) {
  var cx = a.p[0], cy = a.p[1], cz = a.p[2], pen;
  function add(px, py, pz, nx, ny, nz) {
    addCandidate(a, null, px, py, pz, nx, ny, nz, pen, e.vz, e,
                 warmKey(a.id, 0, 200 + envIdx * 64 + 39));
  }
  if (e.mode === "y") {
    var tHw = (cz - BACK_WALL_Z) / 6.00;
    tHw = tHw < 0 ? 0 : tHw > 1 ? 1 : tHw;
    var hwAt = 2.50 + 0.25 * tHw;
    var hwE = e.trap ? hwAt : e.half[0];
    if (Math.abs(cx) > hwE || Math.abs(cz - e.c[2]) > e.half[2]) return false;
    var sScale = e.slopeScale !== undefined ? e.slopeScale : 1;
    var dropY = 0;
    if (e.sloped) {
      var uS = Math.abs(cx) / hwAt; if (uS > 1) uS = 1;
      dropY = P.slope * uS * uS * uS * sScale;
    }
    var topY = e.c[1] + e.half[1] - dropY;
    pen = topY - (cy - BALL_R);
    if (pen > 0.45) return false; // 深く潜っている時はサンプル点に任せる
    if (pen > -0.015) {
      var nx = 0, ny = 1;
      if (e.sloped) {
        var deriv = -P.slope * sScale * 3 * cx * Math.abs(cx) / (hwAt * hwAt * hwAt);
        var nl = Math.hypot(deriv, 1);
        nx = -deriv / nl; ny = 1 / nl;
      }
      add(cx, topY, cz, nx, ny, 0);
    }
    return true;
  }
  if (e.mode === "z+") { // プッシャー前面・奥壁：前面で真っ直ぐ手前へ押される
    if (Math.abs(cx - e.c[0]) > e.half[0] || Math.abs(cy - e.c[1]) > e.half[1]) return false;
    var front = e.c[2] + e.half[2];
    pen = front - (cz - BALL_R);
    if (pen > -0.015 && pen < 0.5) add(cx, cy, front, 0, 0, 1);
    return true;
  }
  if (e.mode === "z-") { // 手前雪山：奥側の面でせき止める（珠は高さで乗り越え可）
    if (Math.abs(cx - e.c[0]) > e.half[0] || Math.abs(cy - e.c[1]) > e.half[1]) return false;
    var faceZ = e.c[2] - e.half[2];
    pen = (cz + BALL_R) - faceZ;
    if (pen > -0.015 && pen < 0.5) add(cx, cy, faceZ, 0, 0, -1);
    return true;
  }
  if (e.mode === "x+" || e.mode === "x-") { // 内壁・ガードフィン・ポケット両脇
    if (Math.abs(cy - e.c[1]) > e.half[1] || Math.abs(cz - e.c[2]) > e.half[2]) return false;
    if (e.mode === "x+") {
      var faceP = e.c[0] + e.half[0];
      pen = faceP - (cx - BALL_R);
      if (pen > -0.015 && pen < 0.45) add(faceP, cy, cz, 1, 0, 0);
    } else {
      var faceM = e.c[0] - e.half[0];
      pen = (cx + BALL_R) - faceM;
      if (pen > -0.015 && pen < 0.45) add(faceM, cy, cz, -1, 0, 0);
    }
    return true;
  }
  if (e.mode === "slope") { // 45度バンク／両壁の斜面：面に沿って転がって台へ戻る
    var sgn = e.side;
    var relX = cx - sgn * SLOPE_BASE_X, relY = cy - e.slopeBaseY;
    var along = relX * sgn * SLOPE_COS + relY * SLOPE_SIN;
    var distN = relX * (-sgn * SLOPE_SIN) + relY * SLOPE_COS;
    if (along < -0.10 || along > SLOPE_LEN + 0.10 ||
        Math.abs(cz - e.c[2]) > e.half[2]) return false;
    pen = BALL_R - distN;
    var snx = -sgn * SLOPE_SIN, sny = SLOPE_COS;
    if (pen > -0.015 && pen < 0.45) {
      add(cx - snx * distN, cy - sny * distN, cz, snx, sny, 0);
    }
    return true;
  }
  return false;
}

function generateContacts() {
  contacts.length = 0;
  var tmpMap = warmMapPrev; warmMapPrev = warmMapCur; warmMapCur = tmpMap;
  warmMapCur.clear();
  var tmpPool = warmPoolPrev; warmPoolPrev = warmPoolCur; warmPoolCur = tmpPool;
  var i, j, k, a, b;
  for (i = 0; i < gridUsed.length; i++) gridUsed[i].length = 0;
  gridUsed.length = 0;
  for (i = 0; i < bodies.length; i++) {
    var sb = bodies[i];
    /* Ver.-95：回収確定（counted）ボディはゴースト化し、接触生成・
       支え・障害物・多体衝突の対象から即座に除外する。受け皿で
       後続をせき止めるダム化・山積み・密集処理落ちの根治。見た目は
       syncMeshes の軽量重力落下＋沈み込みのみ（物理位置は凍結） */
    if (sb.counted) { sb._supported = false; sb._overlap = 0; sb._pushedByFront = false; sb._coinPressed = false; continue; }
    sb._supported = false;
    sb._overlap = 0;
    sb._pushedByFront = false;
    sb._coinPressed = false;
    var qx=sb.q[0], qy=sb.q[1], qz=sb.q[2], qw=sb.q[3];
    var r00=1-2*(qy*qy+qz*qz), r01=2*(qx*qy-qz*qw),   r02=2*(qx*qz+qy*qw);
    var r10=2*(qx*qy+qz*qw),   r11=1-2*(qx*qx+qz*qz), r12=2*(qy*qz-qx*qw);
    var r20=2*(qx*qz-qy*qw),   r21=2*(qy*qz+qx*qw),   r22=1-2*(qx*qx+qy*qy);
    var base = i * _wpStride;
    for (k = 0; k < sb.points.length; k++) {
      var lx=sb.points[k][0], ly=sb.points[k][1], lz=sb.points[k][2];
      _wpAll[base+k*3]   = sb.p[0] + r00*lx + r01*ly + r02*lz;
      _wpAll[base+k*3+1] = sb.p[1] + r10*lx + r11*ly + r12*lz;
      _wpAll[base+k*3+2] = sb.p[2] + r20*lx + r21*ly + r22*lz;
    }
    if (sb.kind === "coin" && !sb.dropping && !sb.shelfDrop && !(sb.magnetMember || sb.ponHop)) {
      sb._cx = Math.floor(sb.p[0] / GRID_CELL);
      sb._cy = Math.floor(sb.p[1] / GRID_CELL);
      sb._cz = Math.floor(sb.p[2] / GRID_CELL);
      var key = gridKey(sb._cx, sb._cy, sb._cz);
      var arr = gridMap.get(key);
      if (!arr) { arr = []; gridMap.set(key, arr); }
      if (arr.length === 0) gridUsed.push(arr);
      arr.push(i);
    }
  }
  // 台との接触
  for (i = 0; i < bodies.length; i++) {
    a = bodies[i];
    if (a.counted) continue; // Ver.-95：ゴーストは台・受け皿とも接触しない
    if (a.dropping || a.shelfDrop || (a.magnetMember || a.ponHop) || a.magnetClamped) continue; // 落下中・磁力吸着中・暗黒引力へばりつき中は接触を作らない
    if (a.asleep) {
      if (a.sideFallen) continue; // 横落ちして着地したコインは回収までそのまま
      // プッシャーの動きで起こすのは、プッシャーの上に乗っているものと、
      // 前面が実際に届く位置にあるものだけ。手前の山全体を毎回起こすと
      // 無操作でも山が少しずつ手前へずれてしまう。
      var frontZ = pusherFrontZ();
      var onPusher = isOnPusher(a);
      // 前面が届くのは上面より下にあるコインと箱だけ（段差が直径分のため）
      var inReach = a.p[2] - a.boundR < frontZ - 0.02 &&
        (a.kind === "coin" ? a.p[1] < shelfTop() : a.p[1] - a.half[1] < shelfTop());
      if ((onPusher || inReach) && Math.abs(pusherVel()) > 0.12) { a.asleep = false; a.sleepT = 0; updateInvIWorld(a); }
      else continue;
    }
    // 遠い台形状は丸ごと飛ばす
    for (j = 0; j < envBoxes.length; j++) {
      var e = envBoxes[j];
      if (e.disabled) continue;
      // 上面は上の層だけを支え、前面は下の層だけを押す（isOnPusher参照）
      if (e.pusherTop && !isOnPusher(a)) continue;
      if (e.pusherFront && isOnPusher(a)) continue;
      var ex = Math.max(Math.abs(a.p[0]-e.c[0]) - e.half[0], 0);
      var ey = Math.max(Math.abs(a.p[1]-e.c[1]) - e.half[1], 0);
      var ez = Math.max(Math.abs(a.p[2]-e.c[2]) - e.half[2], 0);
      if (ex*ex + ey*ey + ez*ez > a.boundR*a.boundR) continue;
      if (a.kind === "ball" && ballEnvContact(a, e, j)) { flushCandidates(4); continue; }
      for (k = 0; k < a.points.length; k++) {
        var wpb = i*_wpStride + k*3;
        var wx=_wpAll[wpb], wy=_wpAll[wpb+1], wz=_wpAll[wpb+2];
        // 面の外側にある点は接触にならないので早く捨てる
        if (e.mode === "y" && wy >= e.c[1] + e.half[1]) continue;
        if (e.mode === "z+" && wz >= e.c[2] + e.half[2]) continue;
        if (e.mode === "z-" && wz <= e.c[2] - e.half[2]) continue;
        if (e.mode === "x+" && wx >= e.c[0] + e.half[0]) continue;
        if (e.mode === "x-" && wx <= e.c[0] - e.half[0]) continue;
        var dx = wx-e.c[0], dy = wy-e.c[1], dz = wz-e.c[2];
        var nx=0, ny=0, nz=0, pen = -1;
        if (e.mode === "y") {
          // halfWAt / slopeDrop のインライン版（点ごとに何度も呼ぶため）
          var tHw = (wz - BACK_WALL_Z) / 6.00;
          tHw = tHw < 0 ? 0 : tHw > 1 ? 1 : tHw;
          var hwAt = 2.50 + 0.25 * tHw;
          var hwE = e.trap ? hwAt : e.half[0];
          var sScale = e.slopeScale !== undefined ? e.slopeScale : 1;
          var dropY = 0;
          if (e.sloped) {
            var uS = Math.abs(wx) / hwAt; if (uS > 1) uS = 1;
            dropY = P.slope * uS * uS * uS * sScale;
          }
          pen = e.c[1] + e.half[1] - dropY - wy;
          if (Math.abs(dx) <= hwE && Math.abs(dz) <= e.half[2] && pen > 0 && pen < 0.45) {
            if (e.sloped) { // 傾斜面の法線（外側へ傾くのでコインが横にも流れる）
              var deriv = -P.slope * sScale * 3 * wx * Math.abs(wx) / (hwAt*hwAt*hwAt);
              var nl = Math.hypot(deriv, 1);
              nx = -deriv / nl; ny = 1 / nl;
            } else ny = 1;
          } else pen = -1;
        } else if (e.mode === "z+") {
          pen = (e.c[2]+e.half[2]) - wz;
          if (Math.abs(dx) <= e.half[0] && Math.abs(dy) <= e.half[1] && pen > 0 && pen < 0.5) nz = 1; else pen = -1;
        } else if (e.mode === "z-") {
          pen = wz - (e.c[2]-e.half[2]);
          if (Math.abs(dx) <= e.half[0] && Math.abs(dy) <= e.half[1] && pen > 0 && pen < 0.5) nz = -1; else pen = -1;
        } else if (e.mode === "x+") {
          pen = (e.c[0]+e.half[0]) - wx;
          if (Math.abs(dy) <= e.half[1] && Math.abs(dz) <= e.half[2] && pen > 0 && pen < 0.45) nx = 1; else pen = -1;
        } else if (e.mode === "slope") {
          // 傾斜壁の斜面：点が面より下（壁の中）に入ったら、面の法線方向へ
          // 押し戻す。法線は内向き・上向きなので、コインは中央へ寄りながら
          // 面に沿って滑り落ちる。跳ね返りはソルバ側でほぼ付けない。
          var sgn = e.side;
          var relX = wx - sgn * SLOPE_BASE_X, relY = wy - e.slopeBaseY; // 両壁の斜面は上下する
          var along = relX * sgn * SLOPE_COS + relY * SLOPE_SIN;   // 斜面に沿った位置
          var distN = relX * (-sgn * SLOPE_SIN) + relY * SLOPE_COS; // 面からの距離（外が正）
          pen = -distN;
          if (along >= -0.06 && along <= SLOPE_LEN + 0.06 &&
              Math.abs(dz) <= e.half[2] && pen > 0 && pen < 0.45) {
            nx = -sgn * SLOPE_SIN; ny = SLOPE_COS; nz = 0;
          } else pen = -1;
        } else { // x-（Ver.-91：旧 divider 仕切り板の接触分岐は撤廃済み）
          pen = wx - (e.c[0]-e.half[0]);
          if (Math.abs(dy) <= e.half[1] && Math.abs(dz) <= e.half[2] && pen > 0 && pen < 0.45) nx = -1; else pen = -1;
        }
        if (pen > 0) addCandidate(a, null, wx, wy, wz, nx, ny, nz, pen, e.vz, e,
                                warmKey(a.id, 0, 200 + j*64 + k));
      }
      // 同じ台形状への接触は、支えとして効く数点だけ残す
      flushCandidates((e.pusherTop || e.pusherFront || e.mode === "y") ? 4 : 3);
    }
  }
  // コイン同士（近傍グリッド）
  for (i = 0; i < bodies.length; i++) {
    a = bodies[i];
    if (a.kind !== "coin" || a.counted || a.dropping || a.shelfDrop) continue;
    for (var gx = -1; gx <= 1; gx++)
    for (var gy = -1; gy <= 1; gy++)
    for (var gz = -1; gz <= 1; gz++) {
      var cell = gridMap.get(gridKey(a._cx+gx, a._cy+gy, a._cz+gz));
      if (!cell) continue;
      for (k = 0; k < cell.length; k++) {
        j = cell[k];
        if (j > i) processPair(i, j);
      }
    }
  }
  // 箱が相手のペア（箱は最大5個なので総当たり）
  for (i = 0; i < bodies.length; i++) {
    a = bodies[i];
    if (a.kind !== "box" || a.counted || a.dropping || a.shelfDrop) continue;
    for (j = 0; j < bodies.length; j++) {
      if (j === i) continue;
      b = bodies[j];
      if (b.kind === "box" && j < i) continue;
      processPair(i, j);
    }
  }
  // ボールが相手のペア（最大でも数個なので総当たり。箱とのペアは上の
  // 箱ループで処理済みのため除く）。球面サンプル点×相手形状と、
  // 相手のサンプル点×球の両方向で接触を作り、山に押されて転がる
  for (i = 0; i < bodies.length; i++) {
    a = bodies[i];
    if (a.kind !== "ball" || a.counted || a.dropping || a.shelfDrop) continue;
    for (j = 0; j < bodies.length; j++) {
      if (j === i) continue;
      b = bodies[j];
      if (b.kind === "box") continue;
      if (b.kind === "ball" && j < i) continue;
      processPair(i, j);
    }
  }
}
function wakeBody(b) { b.asleep = false; b.sleepT = 0; updateInvIWorld(b); }
/* 眠った同士の重なり具合を測る（接触は作らない）。
   傾いた同士は解析接触の対象外なので、サンプル点で測る。 */
function measurePairPen(a, b, ai, bi) {
  var maxPen = 0, k;
  var baseA = ai * _wpStride, baseB = bi * _wpStride;
  setupSdf(b);
  for (k = 0; k < a.points.length; k++) {
    if (sdfFast(b, _wpAll[baseA+k*3], _wpAll[baseA+k*3+1], _wpAll[baseA+k*3+2]) &&
        _sdfPen > maxPen) {
      maxPen = _sdfPen;
      if (maxPen > 0.04) return maxPen;
    }
  }
  setupSdf(a);
  for (k = 0; k < b.points.length; k++) {
    if (sdfFast(a, _wpAll[baseB+k*3], _wpAll[baseB+k*3+1], _wpAll[baseB+k*3+2]) &&
        _sdfPen > maxPen) {
      maxPen = _sdfPen;
      if (maxPen > 0.04) return maxPen;
    }
  }
  return maxPen;
}
function processPair(i, j) {
  var a = bodies[i], b = bodies[j];
  if (a.counted || b.counted) return; // Ver.-95：ゴーストは押し合いも支えもしない
  if (a.dropping || b.dropping || a.shelfDrop || b.shelfDrop ||
      (a.magnetMember || a.ponHop) || (b.magnetMember || b.ponHop) ||
      a.magnetClamped || b.magnetClamped) return; // 落下中・磁力吸着中・暗黒引力へばりつき中は押し合いもしない
  var ddx=a.p[0]-b.p[0], ddy=a.p[1]-b.p[1], ddz=a.p[2]-b.p[2];
  var dist2 = ddx*ddx+ddy*ddy+ddz*ddz;
  var rr = a.boundR + b.boundR;
  if (dist2 > rr*rr) return;
  if (a.asleep && b.asleep) {
    // 眠った同士でも、深く重なっていたら起こして離す
    // （重なったまま固まると、並んだコインが重なって刺さって見える）。
    // 毎ステップ全ペア測ると重いので、ペアごとに時期をずらして監査する
    if (dist2 < 1.04 && ((simStep + ((a.id*31 + b.id*17) % 24)) % 24 === 0) &&
        measurePairPen(a, b, i, j) > 0.025) {
      if (!a.sideFallen) wakeBody(a);
      if (!b.sideFallen) wakeBody(b);
    }
    return;
  }
  // 勢いのある相手がぶつかる時は先に起こす（接触の有効質量を正しくするため）。
  // 軽く触れているだけでは起こさない。眠った山は静止した支えとして働き、
  // 起きている側が疑似速度で押し出されてめり込みが解消する。
  var woke = false;
  if (a.asleep && !a.sideFallen && speed2(b) > 0.04) { wakeBody(a); woke = true; }
  if (b.asleep && !b.sideFallen && speed2(a) > 0.04) { wakeBody(b); woke = true; }
  var startIdx = contacts.length;
  _maxPen = 0;
  var made = 0;
  if (a.kind === "coin" && b.kind === "coin") made += coinSideContact(a, b);
  pointsVsBody(a, b, i);
  pointsVsBody(b, a, j);
  flushCandidates(made ? 4 : 6);
  /* 上段初期コインへ新規の物（投入・ボーナス・ボム等）が衝突したら
     無操作ガードを解除し、通常物理へ切り替える */
  if (_maxPen > 0.004 && upperGuardActive() &&
      ((a.initialUpper && !b.initialUpper) || (b.initialUpper && !a.initialUpper))) {
    releaseUpperGuard();
  }
  // しっかり押し込まれた時だけ、眠っている側も起こして一緒に離す
  if (_maxPen > 0.02) {
    if (a.asleep && !a.sideFallen) { wakeBody(a); woke = true; }
    if (b.asleep && !b.sideFallen) { wakeBody(b); woke = true; }
  }
  if (woke) {
    for (var k = startIdx; k < contacts.length; k++) recomputeContactMass(contacts[k]);
  }
}
/* ほぼ平行な2枚のコイン同士の解析的な接触（縁同士／面同士）。
   中心の差を軸方向と半径方向に分ける。
   - 横並びで重なった時：半径方向へ押し戻す（サンプル点方式では
     一番近い出口が上下になって横へ押せず、めり込んだままになる）
   - ほぼ真上に重なって沈み込んだ時：軸方向へ押し戻す
   どちらも触れる少し手前から作り、落下のすり抜けを防ぐ。 */
var _na=[0,0,0], _nb=[0,0,0];
function coinSideContact(a, b) {
  var aq=a.q, bq=b.q;
  _na[0]=2*(aq[0]*aq[1]-aq[2]*aq[3]); _na[1]=1-2*(aq[0]*aq[0]+aq[2]*aq[2]); _na[2]=2*(aq[1]*aq[2]+aq[0]*aq[3]);
  _nb[0]=2*(bq[0]*bq[1]-bq[2]*bq[3]); _nb[1]=1-2*(bq[0]*bq[0]+bq[2]*bq[2]); _nb[2]=2*(bq[1]*bq[2]+bq[0]*bq[3]);
  var dot = _na[0]*_nb[0] + _na[1]*_nb[1] + _na[2]*_nb[2];
  if (dot < 0) { _nb[0]=-_nb[0]; _nb[1]=-_nb[1]; _nb[2]=-_nb[2]; dot = -dot; }
  if (dot < 0.65) return 0; // 大きく傾いた同士はサンプル点接触に任せる
  var nx=_na[0]+_nb[0], ny=_na[1]+_nb[1], nz=_na[2]+_nb[2];
  var nl = Math.hypot(nx,ny,nz) || 1; nx/=nl; ny/=nl; nz/=nl;
  if (ny < 0) { nx=-nx; ny=-ny; nz=-nz; } // 軸は上向きにそろえる
  var dx=a.p[0]-b.p[0], dy=a.p[1]-b.p[1], dz=a.p[2]-b.p[2];
  var axial = dx*nx + dy*ny + dz*nz;
  var rx=dx-nx*axial, ry=dy-ny*axial, rz=dz-nz*axial;
  var rd = Math.hypot(rx,ry,rz);
  var penR = COIN_R*2 - rd;                 // 横の重なり（負なら隙間）
  var penA = P.thick - Math.abs(axial);     // 上下の重なり（負なら隙間）
  var cpx = b.p[0] + rx/2 + nx*axial/2;
  var cpy = b.p[1] + ry/2 + ny*axial/2;
  var cpz = b.p[2] + rz/2 + nz*axial/2;
  var inFace = dot > 0.8 && rd < 0.82 && penA > -0.05;
  var inSide = rd >= 0.25 && penR > -0.03 && Math.abs(axial) < P.thick*0.98 &&
               !(Math.abs(axial) > P.thick*0.75 && penR >= penA);
  var c = null;
  if (inFace && (rd < 0.72 || penA < penR*0.65)) {
    // 面同士：軸方向へ離す。中心がほぼ同じ高さなら、古い方を上へ逃がす
    var sgn = axial < -0.008 ? -1 : 1;
    c = addContact(a, b, cpx, cpy, cpz, nx*sgn, ny*sgn, nz*sgn, penA, 0, null,
                   warmKey(a.id, b.id, 100));
    c.muScale1 *= 0.35; c.muScale2 *= 0.35; // 面の中央の摩擦は控えめに
    c.face = true;
    if (penA > _maxPen) _maxPen = penA;
    c.side = true;
    return 2;
  } else if (inSide) {
    var ux=rx/rd, uy=ry/rd, uz=rz/rd;
    c = addContact(a, b, cpx, cpy, cpz, ux, uy, uz, penR, 0, null,
                   warmKey(a.id, b.id, 101));
    if (penR > _maxPen) _maxPen = penR;
  } else if (inFace) {
    var sgn2 = axial < -0.008 ? -1 : 1;
    c = addContact(a, b, cpx, cpy, cpz, nx*sgn2, ny*sgn2, nz*sgn2, penA, 0, null,
                   warmKey(a.id, b.id, 100));
    c.muScale1 *= 0.35; c.muScale2 *= 0.35;
    c.face = true;
    if (penA > _maxPen) _maxPen = penA;
    c.side = true;
    return 2;
  }
  if (!c) return 0;
  c.side = true; // 解析接触（疑似速度の補正をやや強くする）
  return 1;
}
function pointsVsBody(src, dst, srcIdx) {
  var reach = dst.boundR + SDF_MARGIN;
  var base = srcIdx * _wpStride;
  // 法線は dst の外向き = dst から src へ。
  // 深さほぼ0の接触（横並びで上面が触れるだけ等）は、上下方向の
  // 余計な押し上げや摩擦を生むので捨てる
  setupSdf(dst);
  for (var k = 0; k < src.points.length; k++) {
    var wx=_wpAll[base+k*3], wy=_wpAll[base+k*3+1], wz=_wpAll[base+k*3+2];
    var ddx=wx-dst.p[0], ddy=wy-dst.p[1], ddz=wz-dst.p[2];
    if (ddx*ddx+ddy*ddy+ddz*ddz > reach*reach) continue;
    if (sdfFast(dst, wx, wy, wz) && (_sdfPen > 0.0015 || _sdfPen < -0.001)) {
      addCandidate(src, dst, wx, wy, wz, _sdfNx, _sdfNy, _sdfNz, _sdfPen, 0, null,
                   warmKey(src.id, dst.id, k));
      if (_sdfPen > _maxPen) _maxPen = _sdfPen;
    }
  }
}
function solveContacts(dt) {
  var ITER_V = 7, ITER_P = 3, i, it, c; // 1/180秒ステップ前提の反復数
  // 重さバー：重いほど跳ね返りが小さく、軽いほど少し弾む（×1.00で従来通り）
  var restScale = Math.pow(P.coinWeight, -0.5);
  // 速度の目標と、めり込み補正（疑似速度）の目標を先に決める。
  // 本物の速度にはめり込み補正を混ぜない（混ぜると押し戻しのたびに
  // 跳ね返る速度が付いてプルプル震える）。
  for (i = 0; i < contacts.length; i++) {
    c = contacts[i];
    relVel(c, _rv);
    var vn = _rv[0]*c.nx + _rv[1]*c.ny + _rv[2]*c.nz;
    if (c.pen > 0) {
      var rest = (c.a.kind === "ball" && (!c.b || c.b.kind === "ball")) ? 0.06 : 0.06 * restScale;
      c.targetV = vn < -1.8 ? -vn * rest : 0; // 強い衝突だけわずかに跳ねる
      var beta = c.face ? 0.55 : c.side ? 0.50 : 0.42;
      // 許容めり込み0.002を残して、深さに比例して静かに離す（上限付き）
      c.biasP = Math.min(3.2, Math.max(0, c.pen - 0.002) * beta / dt);
      if (vn < -2.2) impactQueue.push(-vn);
    } else {
      c.targetV = c.pen / dt; // すり抜け防止：隙間が閉じる速さまでに制限
      c.biasP = 0;
    }
  }
  // ウォームスタート：前ステップの接触力を先に掛けておく
  for (i = 0; i < contacts.length; i++) {
    c = contacts[i];
    if (c.pen <= -0.005 || (c.jn === 0 && c.jt1 === 0 && c.jt2 === 0)) continue;
    if (c.a.asleep && (!c.b || c.b.asleep)) continue;
    var wjx = c.nx*c.jn + c.t1x*c.jt1 + c.t2x*c.jt2;
    var wjy = c.ny*c.jn + c.t1y*c.jt1 + c.t2y*c.jt2;
    var wjz = c.nz*c.jn + c.t1z*c.jt1 + c.t2z*c.jt2;
    if (!c.a.asleep) applyImpulse(c.a, wjx, wjy, wjz, c.rax,c.ray,c.raz, 1, false);
    if (c.b && !c.b.asleep) applyImpulse(c.b, wjx, wjy, wjz, c.rbx,c.rby,c.rbz, -1, false);
  }
  for (it = 0; it < ITER_V; it++) {
    for (i = 0; i < contacts.length; i++) {
      c = contacts[i];
      if (c.a.asleep && (!c.b || c.b.asleep)) continue;
      var aAwake = !c.a.asleep, bAwake = c.b && !c.b.asleep;
      relVel(c, _rv);
      var vn2 = _rv[0]*c.nx + _rv[1]*c.ny + _rv[2]*c.nz;
      var lambda = (c.targetV - vn2) / (c.kn || 1);
      var newJn = Math.max(0, c.jn + lambda);
      lambda = newJn - c.jn; c.jn = newJn;
      if (lambda !== 0) {
        if (aAwake) applyImpulse(c.a, c.nx*lambda, c.ny*lambda, c.nz*lambda, c.rax,c.ray,c.raz, 1, false);
        if (bAwake) applyImpulse(c.b, c.nx*lambda, c.ny*lambda, c.nz*lambda, c.rbx,c.rby,c.rbz, -1, false);
      }
      if (c.jn <= 0 && c.jt1 === 0 && c.jt2 === 0) continue;
      // 摩擦（2方向、方向ごとに上限が違う）。着地直後の滑り中だけ、
      // そのコインの摩擦を弱めて残り速度で少し滑れるようにする
      var slideMu = (landSlideKOf(c.a) > 0 || landSlideKOf(c.b) > 0 ||
        (c.a.ponHop) ||
        (c.b && c.b.ponHop)) ? 0.03 : 1; // お宝ポン！跳ね上げ中は摩擦を弱める（確定摩擦値自体は不変）
      var maxF1 = P.friction * c.muScale1 * c.jn * slideMu;
      var maxF2 = P.friction * c.muScale2 * c.jn * slideMu;
      relVel(c, _rv);
      var vt1 = _rv[0]*c.t1x + _rv[1]*c.t1y + _rv[2]*c.t1z;
      var l1 = -vt1 / (c.kt1 || 1);
      var nj1 = Math.max(-maxF1, Math.min(maxF1, c.jt1 + l1));
      l1 = nj1 - c.jt1; c.jt1 = nj1;
      if (l1 !== 0) {
        if (aAwake) applyImpulse(c.a, c.t1x*l1, c.t1y*l1, c.t1z*l1, c.rax,c.ray,c.raz, 1, false);
        if (bAwake) applyImpulse(c.b, c.t1x*l1, c.t1y*l1, c.t1z*l1, c.rbx,c.rby,c.rbz, -1, false);
      }
      relVel(c, _rv);
      var vt2 = _rv[0]*c.t2x + _rv[1]*c.t2y + _rv[2]*c.t2z;
      var l2 = -vt2 / (c.kt2 || 1);
      var nj2 = Math.max(-maxF2, Math.min(maxF2, c.jt2 + l2));
      l2 = nj2 - c.jt2; c.jt2 = nj2;
      if (l2 !== 0) {
        if (aAwake) applyImpulse(c.a, c.t2x*l2, c.t2y*l2, c.t2z*l2, c.rax,c.ray,c.raz, 1, false);
        if (bAwake) applyImpulse(c.b, c.t2x*l2, c.t2y*l2, c.t2z*l2, c.rbx,c.rby,c.rbz, -1, false);
      }
    }
  }
  // めり込み補正は疑似速度だけで行う。位置だけが静かに離れ、
  // 本物の速度には何も足されないので、震えや弾けが起きない
  for (it = 0; it < ITER_P; it++) {
    for (i = 0; i < contacts.length; i++) {
      c = contacts[i];
      if (c.biasP <= 0) continue;
      if (c.a.asleep && (!c.b || c.b.asleep)) continue;
      var aAwake2 = !c.a.asleep, bAwake2 = c.b && !c.b.asleep;
      relPseudoVel(c, _rv);
      var vnP = _rv[0]*c.nx + _rv[1]*c.ny + _rv[2]*c.nz;
      var lambdaP = (c.biasP - vnP) / (c.kn || 1);
      var newJp = Math.max(0, c.jp + lambdaP);
      lambdaP = newJp - c.jp; c.jp = newJp;
      if (lambdaP !== 0) {
        if (aAwake2) applyImpulse(c.a, c.nx*lambdaP, c.ny*lambdaP, c.nz*lambdaP, c.rax,c.ray,c.raz, 1, true);
        if (bAwake2) applyImpulse(c.b, c.nx*lambdaP, c.ny*lambdaP, c.nz*lambdaP, c.rbx,c.rby,c.rbz, -1, true);
      }
    }
  }
  // 次ステップへ接触力を引き継ぐ
  for (i = 0; i < contacts.length; i++) {
    c = contacts[i];
    if (c.warmEntry) {
      c.warmEntry.jn = c.jn; c.warmEntry.jt1 = c.jt1; c.warmEntry.jt2 = c.jt2;
    }
  }
}
/* 横並び・面同士の解析接触だけ、位置を直接少し離す。
   同じ層で横に重なったコインは、疑似速度だけでは山の中で
   打ち消し合って重なりが残りやすい。速度には触れず、1ステップで
   動かす量に上限を付けて静かに離す。 */
function projectSideFace() {
  var i, c;
  for (i = 0; i < bodies.length; i++) bodies[i]._projCorr = 0;
  for (i = 0; i < contacts.length; i++) {
    c = contacts[i];
    if (!c.side || c.pen <= 0.006) continue;
    var a = c.a, b = c.b;
    if (!b) continue;
    var ima = (a.asleep || a.counted || a.sideFallen) ? 0 : a.invMass;
    var imb = (b.asleep || b.counted || b.sideFallen) ? 0 : b.invMass;
    var tot = ima + imb;
    if (tot <= 0) continue;
    var corr = c.face
      ? Math.min(c.pen - 0.003, 0.014) * 0.6
      : Math.min(c.pen - 0.003, 0.020) * 0.7;
    var moveA = corr * ima / tot, moveB = corr * imb / tot;
    var scale = 1;
    if (moveA > 0) scale = Math.min(scale, Math.max(0, 0.03 - a._projCorr) / moveA);
    if (moveB > 0) scale = Math.min(scale, Math.max(0, 0.03 - b._projCorr) / moveB);
    if (scale <= 0) continue;
    moveA *= scale; moveB *= scale;
    a.p[0] += c.nx*moveA; a.p[1] += c.ny*moveA; a.p[2] += c.nz*moveA;
    a._projCorr += moveA;
    b.p[0] -= c.nx*moveB; b.p[1] -= c.ny*moveB; b.p[2] -= c.nz*moveB;
    b._projCorr += moveB;
  }
}

/* 投下コインの着地判定。落下中は水平な姿勢のまま真下に落ち、
   プッシャーの前後や山との押し合いに影響されない。支え（プッシャー上面・
   下の台・既にあるコインや箱の上面）に届いた瞬間に平らに着地し、
   そこから初めて通常の物理（摩擦で運ばれる・押し合う）を受ける。 */
function bodyTopY(o) {
  if (o.kind === "ball") return o.p[1] + BALL_R;
  if (o.kind === "coin") {
    qRot(o.q, 0, 1, 0, _t3);
    var ay = Math.abs(_t3[1]);
    return o.p[1] + ay * (P.thick/2) + Math.sqrt(Math.max(0, 1 - ay*ay)) * COIN_R;
  }
  var ext = 0, axes = [[1,0,0],[0,1,0],[0,0,1]];
  for (var i = 0; i < 3; i++) {
    qRot(o.q, axes[i][0], axes[i][1], axes[i][2], _t3);
    ext += Math.abs(_t3[1]) * o.half[i];
  }
  return o.p[1] + ext;
}
function dropSupport(b) {
  var best = -Infinity, bestBody = null, front = pusherFrontZ();
  if (b.p[2] >= BACK_WALL_Z && b.p[2] <= front && Math.abs(b.p[0]) <= halfWAt(b.p[2])) {
    best = shelfTop() - slopeDrop(b.p[0], b.p[2]) * 0.35; // プッシャー上面（下の台から直径分）
  } else if (b.p[2] > front && b.p[2] <= FLOOR_FRONT && Math.abs(b.p[0]) <= halfWAt(b.p[2])) {
    best = -slopeDrop(b.p[0], b.p[2]);                   // 下の台
  }
  for (var i = 0; i < bodies.length; i++) {
    var o = bodies[i];
    if (o === b || o.counted || (o.magnetMember || o.ponHop)) continue; // Ver.-95：ゴーストは支えにならない
    var dx = b.p[0] - o.p[0], dz = b.p[2] - o.p[2];
    var limit = o.kind === "coin" ? 0.98 : o.kind === "ball" ? 1.05 : 0.88;
    if (dx*dx + dz*dz > limit*limit) continue;
    var top = bodyTopY(o);
    // 落下物の上面より上にある山は支えにしない。逆に、1ステップで
    // 隣のコインの中心の高さまで沈み込んでも、その上面に乗って着地し、
    // 同じ層で重なったままにならないようにする
    var dropHalf = b.kind === "coin" ? P.thick/2 : b.half[1];
    if (top > b.p[1] + dropHalf + 0.02) continue;
    if (top > best) { best = top; bestBody = o; }
  }
  return { y: best, body: bestBody };
}
function landDropping(b, dt) {
  // エリア7 天空の突風：投入直後の空中落下中コイン（b.dropping）のみ横方向へ流す（着地済みコインには非干渉）
  if (state.skyGaleActive && b.kind === "coin" && !b.counted && !b.sideFallen) {
    var galeTarget = (state.skyGaleDir || 1) * (state.skyGaleDrift || 0);
    var galePrev = b.galeDrifted || 0;
    var galeRem = galeTarget - galePrev;
    if (Math.abs(galeRem) > 0.0005) {
      var supGale = dropSupport(b), hGale = P.thick / 2;
      var remH = Math.max(0.01, b.p[1] - hGale - supGale.y);
      var vyGale = Math.max(1.5, -b.v[1]);
      var stepDt = dt || (1 / 180);
      var remT = Math.max(stepDt, remH / vyGale);
      var stepDx = galeRem * Math.min(1, stepDt / Math.max(0.012, remT));
      var nextDropX = Math.max(-2.48, Math.min(2.48, b.dropX + stepDx));
      b.galeDrifted = galePrev + (nextDropX - b.dropX);
      b.dropX = nextDropX;
    }
  }
  // 位置・姿勢を投下時のまま固定し、支えに届いたら平らに着地させる
  b.p[0] = b.dropX; b.p[2] = b.dropZ;
  b.v[0] = 0; b.v[2] = 0; b.w = [0,0,0];
  b.q = b.dropQ.slice();
  var sup = dropSupport(b), h = b.kind === "coin" ? P.thick/2 : b.half[1];
  /* 傾斜壁の上に落とした場合：コインの外側の縁が斜面に触れた時点で
     通常の物理へ渡す。落下の勢いは斜面に沿った滑り速度に変換し
     （跳ねて飛ばない程度に抑える）、あとは斜面の接触と摩擦の
     物理演算で、面に沿って滑り落ちて台の上に戻る。 */
  // 常設バンクの範囲に加え、両壁が上がり切っている間は両壁の斜面
  // （バンクの手前端から手前エッジまで）へ落としたコインも同じ扱い
  var onBankZone = b.p[2] >= SLOPE_Z0 && b.p[2] <= SLOPE_Z1;
  // 壁は左右独立：落とした側の壁が上がり切っている時だけ斜面扱い
  var wallOffSide = b.p[0] < 0 ? state.leftWallOffCur : state.rightWallOffCur;
  var onWallZone = !onBankZone && wallOffSide > -0.05 && b.p[2] > WALL_Z0 && b.p[2] <= WALL_Z1;
  if ((onBankZone || onWallZone) && b.v[1] <= 0) {
    var outerX = Math.abs(b.p[0]) + (b.kind === "ball" ? BALL_R : COIN_R);
    if (outerX > SLOPE_BASE_X + 0.02) {
      var slopeY = slopeSurfaceY(outerX, SLOPE_BASE_Y + (onWallZone ? wallOffSide : 0));
      if (slopeY > sup.y + 0.01 && b.p[1] - h <= slopeY + 0.004) {
        var sgn = b.p[0] >= 0 ? 1 : -1;
        var impactS = -b.v[1];
        var slide = Math.max(1.5, Math.min(2.5, impactS * 0.24));
        b.p[1] = slopeY + h + 0.004;
        b.dropping = false;
        b.landSlideK = 0; b.landSlideUntil = 0; // 斜面は従来通り滑り落ちる
        b.v = [-sgn * SLOPE_COS * slide, -SLOPE_SIN * slide, 0];
        b.w = [0, 0, sgn * 0.4]; // 斜面に沿う向きへ少し倒れ込む回転
        b.asleep = false; b.sleepT = 0;
        if (impactS > 1.2) impactQueue.push(Math.min(impactS, 3.2));
        for (var wi = 0; wi < bodies.length; wi++) {
          var wo = bodies[wi];
          if (wo === b || wo.counted || wo.dropping) continue; // Ver.-95：ゴーストは起こさない
          var wdx = b.p[0]-wo.p[0], wdy = b.p[1]-wo.p[1], wdz = b.p[2]-wo.p[2];
          if (wdx*wdx + wdy*wdy + wdz*wdz < 1.7) { wo.asleep = false; wo.sleepT = 0; }
        }
        return;
      }
    }
  }
  if (b.v[1] > 0 || b.p[1] - h > sup.y + 0.004) return;
  var impact = -b.v[1];
  b.p[1] = sup.y + h;
  if (sup.body && sup.body.dropping) {
    // 下のコインもまだ落下中なら、その上に乗ったまま一緒に落ちる
    b.v[1] = Math.min(b.v[1], sup.body.v[1]);
    return;
  }
  if (state.skyGaleActive && b.kind === "coin" && !b.counted && !b.sideFallen) {
    var galeTargetEnd = (state.skyGaleDir || 1) * (state.skyGaleDrift || 0);
    var galeRemEnd = galeTargetEnd - (b.galeDrifted || 0);
    if (Math.abs(galeRemEnd) > 0.001) {
      var finalDropX = Math.max(-2.48, Math.min(2.48, b.dropX + galeRemEnd));
      b.dropX = finalDropX; b.p[0] = finalDropX;
      b.galeDrifted = galeTargetEnd;
    }
  }
  b.dropping = false;
  b.v = [0,0,0];
  /* 緊急CLEAR翠龍貨／決戦ボーナス銀だけ、生成時に指定した
     微角速度を着地瞬間へ渡す。通常投入・通常ボーナス・塔・PVは
     dropLandW未指定のため従来どおり角速度0で平らに着地する */
  b.w = Array.isArray(b.dropLandW) ? b.dropLandW.slice() : [0,0,0];
  b.asleep = false; b.sleepT = 0;
  if (sup.body && sup.body.initialUpper) releaseUpperGuard(); // 上段初期コインへの着地で解除
  applyLandingSlide(b, sup.body, impact); // 初期値0ではピタッと止まる従来通り
  if (impact > 1.2) impactQueue.push(impact); // 着地の「チャリン」
  for (var i = 0; i < bodies.length; i++) {   // 着地の衝撃で周りの山を起こす
    var o = bodies[i];
    if (o === b || o.counted || o.dropping) continue; // Ver.-95：ゴーストは起こさない
    var dx = b.p[0]-o.p[0], dy = b.p[1]-o.p[1], dz = b.p[2]-o.p[2];
    if (dx*dx + dy*dy + dz*dz < 1.7) { o.asleep = false; o.sleepT = 0; }
  }
}

/* プッシャー（2段目）から下の台へ落ちるコインの扱い。
   縁を越えたコインをそのまま物理に任せると、前側だけ支えを失って傾き始め、
   さらにプッシャー前面がコインの下側を手前へ押し続けるため、落ちる瞬間に
   一回転してしまう。そこで、上面に平らに乗っていたコインが前縁を離れる
   時だけ専用の動きに切り替える：軌道は従来通り前へ抜けて真下へ落ちるが、
   姿勢だけ縁を離れる向きへ少し（最大約13度）斜めに傾け、落ちる途中で
   増えすぎないよう抑えて、着地までに平らへ戻す。一回転はしない。
   山の中で傾いたり転がったりするコインや、上面で大きく傾いた
   コインには適用しない（自然な崩れ方はそのまま残す）。 */
function coinAxisY(b) { return 1 - 2 * (b.q[0]*b.q[0] + b.q[2]*b.q[2]); }
function flatQuat(b) {
  // 表裏はそのままに、傾きだけを水平へ戻した姿勢（向きの回転は保つ）
  var axisY = coinAxisY(b);
  qRot(b.q, 1, 0, 0, _t2);
  var yaw = Math.atan2(-_t2[2], _t2[0]);
  var q = qFromAxisAngle(0, 1, 0, yaw);
  if (axisY < 0) q = qMul(q, qFromAxisAngle(1, 0, 0, Math.PI));
  var dot = q[0]*b.q[0] + q[1]*b.q[1] + q[2]*b.q[2] + q[3]*b.q[3];
  if (dot < 0) q = [-q[0], -q[1], -q[2], -q[3]];
  return q;
}
function shelfSupport(b) {
  // 横から落ちたコインの支え：土台の上か地面
  if (b.dropKind === "sideL" || b.dropKind === "sideR") {
    return (Math.abs(b.p[0]) <= 2.8 && b.p[2] >= -4.95 && b.p[2] <= 3.65) ? -1.90 : -2.42;
  }
  // 落下先の支え：下の台・受け皿・手前の山の上面（プッシャー上面は含めない）
  var best = -1.41, front = pusherFrontZ(); // 受け皿の上面
  if (b.p[2] <= FLOOR_FRONT && Math.abs(b.p[0]) <= halfWAt(Math.max(b.p[2], BACK_WALL_Z)) + 0.15) {
    best = -slopeDrop(b.p[0], Math.min(b.p[2], FLOOR_FRONT));
  }
  for (var i = 0; i < bodies.length; i++) {
    var o = bodies[i];
    if (o === b || o.counted || (o.magnetMember || o.ponHop) || o.dropping || o.shelfDrop) continue; // Ver.-95：ゴーストは支え・障害物にならない
    if (o.p[2] < front + 0.05 && o.p[1] > shelfTop() - 0.30) continue; // プッシャー上のもの
    var dx = b.p[0] - o.p[0], dz = b.p[2] - o.p[2];
    var limit = o.kind === "coin" ? 0.98 : o.kind === "ball" ? 1.05 : 0.88;
    if (dx*dx + dz*dz > limit*limit) continue;
    var top = bodyTopY(o);
    if (top > shelfTop() + 0.30 || top > b.p[1] + P.thick/2 + 0.02) continue;
    if (top > best) best = top;
  }
  return best;
}
function highSupportAhead(b) {
  // 前方にコインの底より高く突き出た山がある時だけ、専用落下にしない
  // （平らに抜ける途中で山をすり抜けてしまうため）。底とほぼ同じ高さの
  // 山なら、その上に平らに着地する形で専用落下のまま乗り移れる。
  var front = pusherFrontZ();
  for (var i = 0; i < bodies.length; i++) {
    var o = bodies[i];
    if (o === b || o.counted || (o.magnetMember || o.ponHop) || o.dropping || o.shelfDrop) continue; // Ver.-95：ゴーストは支え・障害物にならない
    if (o.p[2] < front + 0.05 && o.p[1] > shelfTop() - 0.30) continue; // プッシャー上のもの
    var dx = b.p[0] - o.p[0], dz = (b.p[2] + 0.35) - o.p[2];
    var limit = o.kind === "coin" ? 0.98 : o.kind === "ball" ? 1.05 : 0.88;
    if (dx*dx + dz*dz > limit*limit) continue;
    var top = bodyTopY(o);
    if (top > b.p[1] - P.thick/2 + 0.07 && top < b.p[1] + 0.45) return true;
  }
  return false;
}
function updateShelfDropTriggers() {
  var front = pusherFrontZ();
  for (var i = 0; i < bodies.length; i++) {
    var b = bodies[i];
    if (b.kind !== "coin" || b.counted || b.dropping || b.shelfDrop || (b.magnetMember || b.ponHop)) continue;
    if (b.initialUpper && upperGuardActive()) continue; // 無操作中は上段初期コインを落下遷移させない
    if (state.simTime < b.taipanFlyUntil) continue; // 台パンで放物線を描いている間は専用落下に切り替えない
    var flat = Math.abs(coinAxisY(b)) > 0.72;
    if (flat && isOnPusher(b) && b.p[1] < shelfTop() + 0.85) {
      b.wasOnPusher = true;
      b.lastOnPusher = state.simTime;
    }
    if (!b.wasOnPusher) continue;
    if (b.p[1] < shelfTop() - 0.45) { b.wasOnPusher = false; continue; } // 下の台へ移った
    if (b.asleep || Math.abs(coinAxisY(b)) <= 0.78) continue;
    if (state.simTime - b.lastOnPusher > 0.75) continue; // 上面を離れて久しいものは対象外
    if (b.p[2] < front - 0.18 || b.p[2] > front + 0.55) continue; // 前縁付近だけ
    // 前縁を離れようとしているか：山に押されて前へ出る／引っ込む前面から
    // 置いていかれる／中心が縁を越えた／傾き始めた／すでに落ち始めた。
    // 支えの偏りで傾きが付く前に切り替えるため、縁の少し手前から判定する。
    // プッシャーと一緒に往復しているだけのコインは対象にしない。
    var relVz = b.v[2] - pusherVel();
    var leaving = relVz > 0.12 || b.p[2] >= front + 0.12 ||
                  b.w[0] > 0.8 || (b.v[1] < -0.9 && b.p[2] >= front - 0.10);
    if (!leaving || highSupportAhead(b)) continue;
    b.shelfDrop = 1; // 1=少し傾きながら前へ抜ける、2=真下へ落ちる
    b.dropKind = "pusher";
    b.shelfT = 0;
    b.shelfY = b.p[1];
    b.shelfVz = Math.min(Math.max(b.v[2], 0), 3.2);
    b.flatQ = flatQuat(b);
    b.w = [0, 0, 0];
    b.asleep = false; b.sleepT = 0;
  }
}
/* 一番手前（下の台の前縁から5レーンの受け口へ落ちる時）も同じ扱いにする。
   平らに乗っていたコインが前縁を離れようとしたら、軌道は従来通り前へ
   抜けて真下へ落ち、姿勢だけ手前へ少し斜めに傾いてから平らに戻って
   レーンに収まる（一回転しない）。
   山の中で傾いたり転がったりするコインや、横から落ちるコインには
   適用しない（自然な崩れ方はそのまま残す）。落ちる途中では、レーン判定が安定するよう
   レーンの中央へ少しずつ寄せる（Ver.-91仕切り撤廃後も維持）。 */
function frontObstructed(b) {
  // すぐ前（同じ層・箱）に物がある間は専用落下にしない
  // （平らに抜ける途中で前のコインや箱をすり抜けてしまうため）。
  // 上に乗っているコインは邪魔に数えないので、上の層から先に落ちる。
  var h = P.thick/2;
  for (var i = 0; i < bodies.length; i++) {
    var o = bodies[i];
    if (o === b || o.counted || (o.magnetMember || o.ponHop) || o.dropping || o.shelfDrop) continue; // 先に落ちているもの・ゴーストは邪魔にならない（Ver.-95）
    // コインは、はっきり前にいる場合だけ邪魔とみなす（横に並んだコインや
    // 上に乗ったコインで止めると、縁で傾き始めて一回転してしまう）。
    // 箱は大きいので、横に並んでいても進路を塞ぐものとして扱う。
    if (o.kind === "coin" && o.p[2] < b.p[2] + 0.12) continue;
    if (o.p[2] < b.p[2] - 0.20 || o.p[2] > FLOOR_FRONT + 0.70) continue;
    if (Math.abs(o.p[0] - b.p[0]) > 0.85) continue;
    if (bodyTopY(o) > b.p[1] - h + 0.10 && o.p[1] - o.boundR < b.p[1] + h) return true;
  }
  return false;
}
function updateFrontDropTriggers() {
  for (var i = 0; i < bodies.length; i++) {
    var b = bodies[i];
    if (b.kind !== "coin" || b.dropping || b.shelfDrop || b.asleep || b.counted || (b.magnetMember || b.ponHop)) continue;
    if (state.simTime < b.taipanFlyUntil) continue; // 放物線の途中では平ら抜けに切り替えない
    if (Math.abs(coinAxisY(b)) <= 0.82) continue; // 平らに乗っていたコインだけ
    if (b.p[2] < FLOOR_FRONT - 0.30 || b.p[2] > FLOOR_FRONT + 0.55) continue; // 前縁付近だけ
    if (b.p[1] < -0.20 || b.p[1] > 0.95) continue; // 下の台・山・箱の上の層だけ
    if (Math.abs(b.p[0]) > 2.60) continue; // 横から落ちるコインは対象外
    if (b.v[1] < -2.2) continue; // すでに速く落ちているものは自然に任せる
    // 前縁を離れようとしているか：手前へ動いている／中心が縁を越えた／
    // 前へ傾き始めた／すでに落ち始めた。台の上で止まっているだけの
    // コイン（半分はみ出して山に支えられている等）は対象にしない。
    var leaving = (b.p[2] >= FLOOR_FRONT - 0.18 && b.v[2] > 0.18) ||
                  (b.p[2] >= FLOOR_FRONT - 0.30 && b.v[2] > 0.35) ||
                  b.p[2] >= FLOOR_FRONT + 0.02 ||
                  (b.w[0] > 0.35 && b.p[2] >= FLOOR_FRONT - 0.30) ||
                  (b.v[1] < -0.9 && b.p[2] >= FLOOR_FRONT - 0.15);
    if (!leaving || frontObstructed(b)) continue;
    b.shelfDrop = 1; // 1=少し傾きながら前へ抜ける、2=真下へ落ちる
    b.dropKind = "front";
    b.shelfT = 0;
    b.shelfY = b.p[1];
    b.shelfVz = Math.min(Math.max(b.v[2], 0), 3.2);
    b.laneX = LANE_LEFT + LANE_W * (laneIndexAt(b.p[0]) + 0.5); // 落ちるレーンの中央
    b.flatQ = flatQuat(b);
    b.w = [0, 0, 0];
    b.asleep = false; b.sleepT = 0;
  }
}
/* 横から落ちる時も一回転しない。平らに乗っていたコインが下の台の
   横の縁を離れようとしたら、軌道は従来通り横へ抜けて真下へ落ち、
   姿勢だけ横へ少し斜めに傾いてから平らに戻る。横落ちはカウントしない。
   山の中で傾いたり転がったりするコインには適用しない。 */
function sideObstructed(b, sgn) {
  for (var i = 0; i < bodies.length; i++) {
    var o = bodies[i];
    if (o === b || o.counted || (o.magnetMember || o.ponHop) || o.dropping || o.shelfDrop) continue; // Ver.-95：ゴーストは障害物にならない
    if (o.kind === "coin" && (o.p[0] - b.p[0]) * sgn < 0.12) continue;
    if ((o.p[0] - b.p[0]) * sgn < -0.20) continue;
    if (Math.abs(o.p[2] - b.p[2]) > 0.85) continue;
    if (bodyTopY(o) > b.p[1] - P.thick/2 + 0.10 && o.p[1] - o.boundR < b.p[1] + P.thick/2) return true;
  }
  return false;
}
function updateSideDropTriggers() {
  var dm = state.darkMagnetFx;
  var dmActive = !!(dm && dm.active && !dm.blocked);
  var dmSide = dmActive ? (dm.side >= 0 ? 1 : -1) : 0;
  for (var i = 0; i < bodies.length; i++) {
    var b = bodies[i];
    if (b.kind !== "coin" || b.dropping || b.shelfDrop || b.asleep || b.counted || (b.magnetMember || b.ponHop) || b.magnetClamped) continue;
    if (dmActive && (dmSide < 0 ? b.p[0] <= -0.55 : b.p[0] >= 0.55) &&
        b.p[2] > SLOPE_Z1 && b.p[2] <= 1.15) continue; // 暗黒の引力吸引中は吸着ラインまでそのまま飛ばす
    if (state.simTime < b.taipanFlyUntil) continue; // 放物線の途中では横落ち扱いにしない
    if (Math.abs(coinAxisY(b)) <= 0.82) continue; // 平らに乗っていたコインだけ
    if (b.p[2] < SLOPE_Z1 + 0.03 || b.p[2] > FLOOR_FRONT - 0.05) continue; // 45度バンクより手前の下の台の横だけ（奥・両脇はバンクが塞ぐ）
    var sgn = b.p[0] >= 0 ? 1 : -1;
    // その側の物理壁が上がっている間は横落ちにしない（内壁が塞ぐ）。
    // 反対側だけの壁・幻影壁では横落ち判定は通常通り進み、幻影壁
    // 発動中は collectFallen 側でワープ還元される（物理壁優先）
    if ((sgn < 0 ? state.leftWallOffCur : state.rightWallOffCur) > -0.90) continue;
    if (b.p[1] < -0.20 || b.p[1] > 0.95) continue;
    if (b.v[1] < -2.2) continue;
    var edge = halfWAt(b.p[2]);
    if (Math.abs(b.p[0]) < edge - 0.32) continue; // 横の縁付近だけ
    var leaving = (Math.abs(b.p[0]) >= edge - 0.18 && b.v[0] * sgn > 0.15) ||
                  (Math.abs(b.p[0]) >= edge - 0.32 && b.v[0] * sgn > 0.35) ||
                  Math.abs(b.p[0]) >= edge + 0.10 ||
                  (b.w[2] * sgn < -0.35 && Math.abs(b.p[0]) >= edge - 0.30) ||
                  (b.v[1] < -0.9 && Math.abs(b.p[0]) >= edge - 0.15);
    if (!leaving || sideObstructed(b, sgn)) continue;
    b.shelfDrop = 1;
    b.dropKind = sgn > 0 ? "sideR" : "sideL";
    b.sideFallen = true; // 横落ちはカウントしない
    b.shelfT = 0;
    b.shelfY = b.p[1];
    b.shelfVx = Math.min(Math.max(b.v[0] * sgn, 0), 3.2);
    b.flatQ = flatQuat(b);
    b.w = [0, 0, 0];
    b.asleep = false; b.sleepT = 0;
  }
}
/* 縁から落ちる時の傾き（プッシャー前縁・手前・横の全部の縁で共通）：
   軌道（位置・速度）とレーン判定・カウントは従来の専用落下のまま、
   姿勢だけを縁を離れる向きへ最大約13度まで斜めにする。抜ける間に傾きが
   付き、落ち始めで最大になって、その後は着地までに平らへ戻る。
   角度は上限で頭打ちなので、落ちる途中で増え続けて一回転することはない。 */
var EDGE_TILT_MAX = 0.23; // 約13度
function edgeTiltQuat(b, ang) {
  if (!ang) return b.flatQ;
  var tq;
  if (b.dropKind === "sideL") tq = qFromAxisAngle(0, 0, 1, ang);       // 左の縁が下がる
  else if (b.dropKind === "sideR") tq = qFromAxisAngle(0, 0, 1, -ang); // 右の縁が下がる
  else tq = qFromAxisAngle(1, 0, 0, ang);                              // 手前（+z）の縁が下がる
  return qMul(tq, b.flatQ); // 表裏によらず、世界座標で離れる向きへ傾ける
}
function approachQuat(b, targetQ, dt, rate) {
  var k = Math.min(1, dt * rate), q = b.q, i;
  for (i = 0; i < 4; i++) q[i] += (targetQ[i] - q[i]) * k;
  var l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  q[0] /= l; q[1] /= l; q[2] /= l; q[3] /= l;
}
function advanceShelfDrop(b, dt) {
  var h = P.thick/2;
  b.w = [0, 0, 0];
  if (b.shelfDrop === 1) {
    b.shelfT += dt;
    b.p[1] = b.shelfY; // 高さは保ったまま抜ける（軌道は従来通り）
    // 抜けるにつれて離れる向きへ少しずつ傾く（約0.24秒で最大約13度）
    b.edgeTilt = EDGE_TILT_MAX * smooth01(b.shelfT / 0.24);
    approachQuat(b, edgeTiltQuat(b, b.edgeTilt), dt, 14);
    if (b.dropKind === "front" && b.p[2] >= FLOOR_FRONT - 0.05) {
      // 台を離れたらレーンの中央へ寄せる（判定Xをレーン内に安定させる）
      var dxLane = b.laneX - b.p[0], maxShift = 2.2 * dt;
      b.p[0] += Math.max(-maxShift, Math.min(maxShift, dxLane));
    }
    var exited;
    if (b.dropKind === "sideL" || b.dropKind === "sideR") {
      var sgn2 = b.dropKind === "sideR" ? 1 : -1;
      exited = b.p[0] * sgn2 >= halfWAt(b.p[2]) + COIN_R + 0.04;
    } else {
      var exitZ = (b.dropKind === "front" ? FLOOR_FRONT : pusherFrontZ()) + COIN_R + 0.04;
      exited = b.p[2] >= exitZ;
    }
    if (exited || b.shelfT > 0.85) {
      b.shelfDrop = 2;
      b.dropX = b.p[0]; b.dropZ = b.p[2];
      b.v = [0, 0, 0];
      b.tiltExit = b.edgeTilt; // 抜け切った時点の傾き（落下中の傾きの起点）
      b.dropFallH = Math.max(0.15, b.p[1] - h - shelfSupport(b)); // 着地までの高さ
    }
    return;
  }
  // 真下へ落ちる：横位置は固定（軌道・判定は従来通り）。姿勢は落ち始めに
  // 最大約13度まで傾き、その後は着地までに平らへ戻る（一回転しない）
  b.p[0] = b.dropX; b.p[2] = b.dropZ;
  b.v[0] = 0; b.v[2] = 0;
  var sup = shelfSupport(b);
  var fallF = Math.max(0, Math.min(1, 1 - ((b.p[1] - h) - sup) / (b.dropFallH || 0.15)));
  b.edgeTilt = fallF < 0.30
    ? b.tiltExit + (EDGE_TILT_MAX - b.tiltExit) * smooth01(fallF / 0.30)
    : EDGE_TILT_MAX * (1 - smooth01((fallF - 0.30) / 0.70));
  approachQuat(b, edgeTiltQuat(b, b.edgeTilt), dt, 16);
  if (b.v[1] > 0 || b.p[1] - h > sup + 0.004) return;
  var impact = -b.v[1];
  var wasSide = (b.dropKind === "sideL" || b.dropKind === "sideR");
  var wasPusherDrop = b.dropKind === "pusher"; // 下の台への着地だけ滑りの対象（手前ポケット・横落ちは従来通り）
  b.p[1] = sup + h;
  b.shelfDrop = 0;
  b.dropKind = null;
  b.q = b.flatQ.slice(); // 着地したら平らに戻す（手触りは従来通り）
  b.edgeTilt = 0;
  if (wasSide) { b.removeAt = performance.now() + 900; b.asleep = true; } // 横落ちは平らに着地して数えずに回収
  b.wasOnPusher = false;
  b.v = [0, 0, 0]; b.w = [0, 0, 0]; b.asleep = wasSide; b.sleepT = 0;
  if (wasPusherDrop) applyLandingSlide(b, null, impact);
  else { b.landSlideK = 0; b.landSlideUntil = 0; }
  if (impact > 1.2) impactQueue.push(impact); // 着地の「チャリン」
  for (var j = 0; j < bodies.length; j++) {   // 着地の衝撃で周りの山を起こす
    var o = bodies[j];
    if (o === b || o.counted || o.dropping || o.shelfDrop) continue; // Ver.-95：ゴーストは起こさない
    var dx = b.p[0]-o.p[0], dy = b.p[1]-o.p[1], dz = b.p[2]-o.p[2];
    if (dx*dx + dy*dy + dz*dz < 1.7) { o.asleep = false; o.sleepT = 0; }
  }
}

/* エリア8「暗黒の引力」：盤面端(2.75)のすぐ外側かつ左右フレーム内際に収まる空間吸着ライン */
var DARK_MAGNET_CLAMP_X = 2.86;
function releaseDarkMagnetClamped() {
  for (var i = 0; i < bodies.length; i++) {
    var b = bodies[i];
    if (b.magnetClamped && !(b.magnetReleaseDelay > 0)) {
      b.magnetReleaseDelay = 0.001 + Math.random() * 0.349;
    }
  }
}
function clearDarkMagnetClamped() {
  for (var i = 0; i < bodies.length; i++) {
    var b = bodies[i];
    if (b.magnetClamped || b.magnetReleaseDelay > 0) {
      b.magnetClamped = 0;
      b.magnetReleaseDelay = 0;
      b.asleep = false;
      b.sleepT = 0;
    }
  }
}
function updateDarkMagnetCling(dt) {
  for (var i = 0; i < bodies.length; i++) {
    var b = bodies[i];
    if (!b.magnetClamped) continue;
    if (b.magnetReleaseDelay > 0) {
      b.magnetReleaseDelay -= dt;
      if (b.magnetReleaseDelay <= 0) {
        var relSide = b.magnetClamped > 0 ? 1 : -1;
        b.magnetClamped = 0;
        b.magnetReleaseDelay = 0;
        b.v[0] = relSide * 0.55; b.v[1] = -0.45; b.v[2] = 0;
        b.w[0] = 0; b.w[1] = 0; b.w[2] = 0;
        b.asleep = false; b.sleepT = 0;
        b.shelfDrop = 0;
        b.sideFallen = true;
        b.dropKind = relSide > 0 ? "sideR" : "sideL";
        b.removeAt = performance.now() + 900;
        continue;
      }
    }
    var side = b.magnetClamped > 0 ? 1 : -1;
    var jigX = Math.sin(state.simTime * 34 + b.id * 1.7) * 0.016;
    var jigY = Math.cos(state.simTime * 29 + b.id * 2.3) * 0.018;
    b.p[0] = side * (DARK_MAGNET_CLAMP_X + (b.magnetOffX || 0)) + jigX;
    b.p[1] = (b.magnetHoldY || 0.35) + jigY;
    b.p[2] = b.magnetHoldZ;
    b.v[0] = 0; b.v[1] = 0; b.v[2] = 0;
    b.w[0] = 0; b.w[1] = 0; b.w[2] = 0;
    approachQuat(b, qFromAxisAngle(0, 0, 1, side * 1.18), dt, 18);
  }
}

function stepPhysics(dt) {
  state.simTime += dt;
  simStep++;
  updateSeaQuake(dt); // 大海震の大波・引き潮（simTime基準、終了でプッシャー再開）
  updatePusher(dt);
  updateMagnetCore(dt); // 磁力コアの吸着・一体プッシュ・解除（simTime基準）
  updatePonHops(); // お宝ポン！跳躍（simTime基準）
  updateDarkMagnetCling(dt); // エリア8 暗黒の引力：空間へばりつき保持＆ランダム遅延落下
  if (hooks.battleInserted) releaseUpperGuard(); // 1枚目の投入で通常物理へ
  pinInitialUpper(); // 無操作中は上段初期コインをプッシャーと一体往復させる
  updateShelfDropTriggers();
  updateFrontDropTriggers();
  updateSideDropTriggers();
  var i, b;
  /* 重さバー（×1.00で従来通り）：質量だけを一律に変えても、重力も摩擦も
     質量に比例して動きが変わらないため、重み感として落下の効きと
     静止へ沈む速さも連動させる。重いほど速く落ちて早く収まり、
     軽いほどふわりと落ちて少し弾む。ボールは対象外 */
  var weightG = Math.pow(P.coinWeight, 0.22);
  var weightDamp = Math.pow(P.coinWeight, 0.35);
  for (i = 0; i < bodies.length; i++) {
    b = bodies[i];
    b.pv[0]=0; b.pv[1]=0; b.pv[2]=0; b.pw[0]=0; b.pw[1]=0; b.pw[2]=0;
    if (b.counted) continue; // Ver.-95：ゴーストは重力・慣性も受けず物理位置を凍結（見た目落下はsyncMeshes）
    if ((b.magnetMember || b.ponHop) || b.magnetClamped) continue; // 磁力吸着・暗黒引力へばりつき中は個別物理を止める
    if (b.initialUpper && upperGuardActive()) { updateInvIWorld(b); continue; } // ガード中は重力・慣性を効かせない
    // 盤面一掃の押し出し中は眠った残存物も起こして加速補正を効かせる
    if (b.asleep && state.sweepState && state.sweepState.phase === "thrust" &&
        !b.counted && !b.sideFallen && b.p[1] > -0.15 &&
        b.p[2] < FLOOR_FRONT + 0.20) {
      b.asleep = false; b.sleepT = 0;
    }
    if (b.asleep) continue;
    updateInvIWorld(b);
    // 重力だけ。手前へ常時押すような力は入れない（入れると無操作でも
    // 山とBoxがじわじわ手前へ流れて勝手に落ちてしまう）
    b.v[1] += GRAV * (state.gravityScale || 1) * dt * (b.kind === "ball" ? 1 : weightG);
    // 台パンで跳ね上がったコインは、放物線を描いている間だけ回転を抑えて
    // ほぼ平らな姿勢を保つ（一回転せず、着地後は通常の物理に戻る）。
    // 引き寄せる力は入れない。飛ぶ向きと高さは発動時の初速だけで決まる。
    if (state.simTime < b.taipanFlyUntil && !b.dropping && !b.shelfDrop) {
      var wd = Math.max(0, 1 - 10 * dt);
      b.w[0] *= wd; b.w[1] *= wd; b.w[2] *= wd;
      if (b.taipanQ) {
        var kq = Math.min(1, dt * 7), qq = b.q, tq = b.taipanQ, qi;
        for (qi = 0; qi < 4; qi++) qq[qi] += (tq[qi] - qq[qi]) * kq;
        var ql = Math.hypot(qq[0], qq[1], qq[2], qq[3]) || 1;
        qq[0] /= ql; qq[1] /= ql; qq[2] /= ql; qq[3] /= ql;
      }
    }
    /* 盤面一掃の押し出し中だけ、盤面に残っているコイン・ボール・Boxへ
       手前方向の加速補正を与える。端や角に1枚だけ引っかかって
       落ち切らない間延びを防ぎ、高速プッシャーと合わせて一気に
       落とし切る（通常プレイ・通常エンドでは一切効かない）。
       横は端に寄り過ぎた分だけ中央へ戻す向きに弱く効かせる */
    if (state.sweepState && state.sweepState.phase === "thrust" &&
        !b.counted && !b.sideFallen && !b.dropping && !b.shelfDrop &&
        b.p[1] > -0.15 && b.p[2] < FLOOR_FRONT + 0.20) {
      var assistCap = b.kind === "ball" ? 6.5 : 5.5;
      if (b.v[2] < assistCap) {
        b.v[2] = Math.min(assistCap, b.v[2] + 14 * dt);
      }
      var edgeOver = Math.abs(b.p[0]) - 1.60;
      if (edgeOver > 0) {
        b.v[0] -= Math.sign(b.p[0]) * Math.min(2.2, edgeOver * 3.0) * dt;
      }
    }
    if (b.dropping) { b.v[0] = 0; b.v[2] = 0; b.w = [0,0,0]; } // 真下にだけ落ちる
    if (b.shelfDrop === 1) {
      // 抜ける間：回転速度なし・高さ維持（傾きは姿勢だけ advanceShelfDrop で付ける）
      b.v[1] = 0; b.w = [0,0,0];
      if (b.dropKind === "sideL" || b.dropKind === "sideR") {
        var sgn3 = b.dropKind === "sideR" ? 1 : -1;
        b.v[0] = sgn3 * Math.max(2.0, b.shelfVx || 0); b.v[2] = 0;
      } else {
        b.v[0] = 0;
        b.v[2] = b.dropKind === "front"
          ? Math.max(2.0, b.shelfVz || 0)
          : Math.min(4.2, Math.max(2.1, pusherVel() + 2.0, b.shelfVz || 0)); // スキルの高速時も飛ばし過ぎない
      }
    } else if (b.shelfDrop === 2) {
      b.v[0] = 0; b.v[2] = 0; b.w = [0,0,0]; // 真下にだけ落ちる
    }
    /* Ver.-53：ボールのみ直線減衰0.08→0.42／回転減衰0.35→1.90へ
       強め、転がりすぎを抑える（落下中は従来通り。床の横傾斜0.03・
       盤面形状・コイン側の確定値は不変） */
    var ballDamp = b.kind === "ball" && !b.dropping && !b.shelfDrop;
    var ld = Math.max(0, 1 - (ballDamp ? 0.42 : 0.08)*dt);
    var ad = Math.max(0, 1 - (ballDamp ? 1.90 : 0.35)*dt);
    b.v[0]*=ld; b.v[1]*=ld; b.v[2]*=ld;
    b.w[0]*=ad; b.w[1]*=ad; b.w[2]*=ad;
  }
  snowBankEnv.disabled = true; // Ver.-135：雪山の物理壁は常時無効
  generateContacts();
  solveContacts(dt);
  pinInitialUpper(); // ソルバの押し戻しでもガード中の上段初期コインは動かさない
  for (i = 0; i < bodies.length; i++) {
    b = bodies[i];
    if (b.counted) continue; // Ver.-95：ゴーストは位置・姿勢・スリープ判定とも凍結
    if (b.initialUpper && upperGuardActive()) continue; // 位置はプッシャーと一体（pinInitialUpper）
    if ((b.magnetMember || b.ponHop) || b.magnetClamped) continue; // 位置は磁力コアまたは暗黒引力吸着ラインに固定
    if (b.asleep) continue;
    /* Ver.-53 ボールの横暴走抑制：支えられている間だけ、横速度へ
       専用減衰（1.55/秒）＋穏やかな上限1.10を掛ける。横傾斜や斜め
       接触だけで一直線に横穴へ暴走しにくく、コインに押された分だけ
       重厚にじわじわ動く。端で強く押され続ければ横へ落ちる余地は
       残し、壁系スキルの価値も損なわない。転がりと矛盾しないよう
       横転がりの角速度（w[2]）も同じ率で落とす */
    if (b.kind === "ball" && b._supported && !b.dropping && !b.shelfDrop &&
        !b.counted && !b.sideFallen) {
      var ballXK = Math.exp(-1.55 * dt);
      b.v[0] *= ballXK; b.w[2] *= ballXK;
      if (Math.abs(b.v[0]) > 1.10) {
        var ballXCap = 1.10 / Math.abs(b.v[0]);
        b.v[0] *= ballXCap; b.w[2] *= ballXCap;
      }
    }
    /* Ver.-53 重なりコインの押し出し補助：通常プッシャーが前進中で、
       前後方向に押し合うコインに限り、ごく弱い前方（+Z）加速
       0.45/秒（上限はプッシャー速度+0.30）と横流れ抑制（1.40/秒）を
       加える。投入前（開幕無操作）・神威衝／終焉衝／大海震／一掃中・
       高速移動中（スキル雪崩）には効かせず、開幕無操作0枚と
       スキルの爽快感を守る */
    if (b.kind === "coin" && b._coinPressed && b._supported &&
        hooks.battleInserted && pusherVel() > 0.18 &&
        state.godBlend <= 0.05 && !state.endState && !state.sweepState &&
        !state.seaQuake && !b.dropping && !b.shelfDrop &&
        !b.counted && !b.sideFallen && speed2(b) < 2.25) {
      var assistCapVz = pusherVel() + 0.30;
      if (b.v[2] < assistCapVz) {
        b.v[2] = Math.min(assistCapVz, b.v[2] + 0.45 * dt);
      }
      b.v[0] *= Math.exp(-1.40 * dt);
    }
    // 前縁付近で平らに乗っているコインは、支えの偏りで傾き始める回転を
    // 強く抑える（縁を離れる時に回転が付いて一回転するのを防ぐ下ごしらえ）。
    // プッシャーの前縁と、一番手前の台の前縁の両方に効かせる。
    if (b.kind === "coin" && !b.dropping && !b.shelfDrop &&
        Math.abs(coinAxisY(b)) > 0.80 &&
        ((b.wasOnPusher && state.simTime - b.lastOnPusher < 0.75 &&
          b.p[2] > pusherFrontZ() - 0.60 && b.p[1] > shelfTop() - 0.30) ||
         (b.p[2] > FLOOR_FRONT - 0.45 && b.p[1] > -0.20 && b.p[1] < 0.95) ||
         (b.p[2] >= SLOPE_Z1 && b.p[2] <= FLOOR_FRONT && b.p[1] > -0.20 && b.p[1] < 0.95 &&
          Math.abs(b.p[0]) > halfWAt(b.p[2]) - 0.45))) {
      var tipDamp = Math.max(0, 1 - 24*dt);
      b.w[0] *= tipDamp; b.w[2] *= tipDamp;
    }
    /* 支えられていて動きが小さいコインは、穏やかに平らな姿勢へ戻す。
       傾いたまま噛み合うと縁が相手の面に刺さってめり込みと震えの
       原因になるため、山の中では平らに積もる方向へ寄せる。
       速く動いている時・台パンの飛行中・縁から落ちる直前は効かせない。 */
    if (b.kind === "coin" && b._supported && !b.dropping && !b.shelfDrop &&
        state.simTime >= b.taipanFlyUntil && speed2(b) < 0.12) {
      var axisYNow = coinAxisY(b);
      if (Math.abs(axisYNow) > 0.35 && Math.abs(axisYNow) < 0.995) {
        var fq = flatQuat(b), kFlat = Math.min(1, dt * 1.2), fi;
        for (fi = 0; fi < 4; fi++) b.q[fi] += (fq[fi] - b.q[fi]) * kFlat;
        var fl = Math.hypot(b.q[0], b.q[1], b.q[2], b.q[3]) || 1;
        b.q[0]/=fl; b.q[1]/=fl; b.q[2]/=fl; b.q[3]/=fl;
      }
    }
    /* 着地後の滑り：水平速度を穏やかに減衰させて、少し滑ってから止まる。
       プッシャーの上ではプッシャーと一緒に動く速度へ寄せるので、
       滑り終われば往復に付いていく。バーが右ほど減衰が弱く長く滑る */
    var slideK = landSlideKOf(b);
    if (slideK > 0 && !b.dropping && !b.shelfDrop) {
      var slideDecay = Math.exp(-(5.0 - 3.0 * slideK) * dt);
      var slideTargetVz = isOnPusher(b) ? pusherVel() : 0;
      b.v[0] *= slideDecay;
      b.v[2] = slideTargetVz + (b.v[2] - slideTargetVz) * slideDecay;
    }
    /* Ver.-135 雪の抵抗帯：通常エリア4の雪山中のみ、手前ゾーンの
       下段コインの前進速度だけを指数減衰させる。壁ではないため
       強い押し圧では押し切れる。counted／当たり玉／珠／BOX等の
       非コイン・落下中は対象外。ツララコslip中はkを約37%へ弱める */
    if (state.snowDragActive && b.kind === "coin" && !b.counted &&
        !b.isTreasureOrb && !b.monsterBall && !b.isCrystal &&
        !b.sideFallen && !b.dropping && !b.shelfDrop &&
        b.p[2] >= 1.05 && b.p[2] <= 1.65 && b.p[1] > -0.15 && b.p[1] < 0.45 &&
        b.v[2] > 0) {
      var snowDragK = state.simTime < state.slipUntil ? 22.0 : 65.0; // Ver.-137：当初10倍（slipは通常の約33.8%）
      b.v[2] *= Math.exp(-snowDragK * dt);
    }
    /* 静止に近いコインの微振動を消す。支えられていて速度が小さい時は
       強めに減衰させ、ごく小さい速度は0に吸着させる（プッシャーの上では
       プッシャーと一緒に動く速度へ吸着させるので、往復には付いていく）。
       前縁・横縁の近くや、前面に押されている最中は対象外にして、
       雪崩や落下のきっかけは止めない。 */
    if (b._supported && !b.dropping && !b.shelfDrop && !b._pushedByFront &&
        state.simTime >= b.taipanFlyUntil) {
      var onPusherNow = isOnPusher(b);
      var targetVz = onPusherNow ? pusherVel() : 0;
      var rvx=b.v[0], rvy=b.v[1], rvz=b.v[2]-targetVz;
      var rs2 = rvx*rvx + rvy*rvy + rvz*rvz;
      var ang2 = b.w[0]*b.w[0] + b.w[1]*b.w[1] + b.w[2]*b.w[2];
      var nearEdge =
        (b.p[2] > FLOOR_FRONT - 0.45 && b.p[1] > -0.20 && b.p[1] < 0.95) ||
        (b.p[2] >= SLOPE_Z1 && b.p[2] <= FLOOR_FRONT && b.p[1] > -0.20 && b.p[1] < 0.95 &&
         Math.abs(b.p[0]) > halfWAt(b.p[2]) - 0.45) ||
        (b.wasOnPusher && state.simTime - b.lastOnPusher < 0.75 &&
         b.p[2] > pusherFrontZ() - 0.45 && b.p[1] > shelfTop() - 0.30);
      if (rs2 < 0.02 && !nearEdge) {
        var damp = Math.max(0, 1 - 2.5 * weightDamp * dt); // 重いほど早く収まる
        b.v[0] *= damp; b.v[1] *= damp;
        b.v[2] = targetVz + (b.v[2] - targetVz) * damp;
        if (ang2 < 1.44) {
          var wdamp = Math.max(0, 1 - 9 * weightDamp * dt);
          b.w[0] *= wdamp; b.w[1] *= wdamp; b.w[2] *= wdamp;
        }
        if (rs2 < 0.0016 && ang2 < 0.01) {
          b.v[0]=0; b.v[1]=0; b.v[2]=targetVz;
          b.w[0]=0; b.w[1]=0; b.w[2]=0;
        }
      }
    }
    // 暴走防止の速度上限（台パンの初速より少し上）
    var sp2 = speed2(b);
    if (sp2 > 100) {
      var sc = 10 / Math.sqrt(sp2);
      b.v[0]*=sc; b.v[1]*=sc; b.v[2]*=sc;
    }
    var aw2 = b.w[0]*b.w[0] + b.w[1]*b.w[1] + b.w[2]*b.w[2];
    if (aw2 > 900) {
      var asc = 30 / Math.sqrt(aw2);
      b.w[0]*=asc; b.w[1]*=asc; b.w[2]*=asc;
    }
    /* Ver.-137 pv抵抗：速度抵抗と同一判定のコインのみ、積分直前に
       めり込み補正の前進成分pv[2]>0を減衰（pw・pv[0]/[1]不変） */
    if (state.snowDragActive && b.kind === "coin" && !b.counted &&
        !b.isTreasureOrb && !b.monsterBall && !b.isCrystal &&
        !b.sideFallen && !b.dropping && !b.shelfDrop &&
        b.p[2] >= 1.05 && b.p[2] <= 1.65 && b.p[1] > -0.15 && b.p[1] < 0.45 &&
        b.pv[2] > 0) {
      var snowPvK = state.simTime < state.slipUntil ? 7.0 : 20.0;
      b.pv[2] *= Math.exp(-snowPvK * dt);
    }
    // 位置は本物の速度＋めり込み補正の疑似速度で進める。
    // 疑似速度はこのステップ限りで捨てるので、補正が跳ね返りにならない
    b.p[0] += (b.v[0]+b.pv[0])*dt;
    b.p[1] += (b.v[1]+b.pv[1])*dt;
    b.p[2] += (b.v[2]+b.pv[2])*dt;
    /* エリア8「暗黒の引力」フェーズ1→2：吸着ライン到達で空間へばりつき保持へ移行 */
    var dmFx = state.darkMagnetFx;
    if (dmFx && dmFx.active && !dmFx.blocked &&
        b.kind === "coin" && !b.counted && !b.sideFallen &&
        !b.dropping && !b.shelfDrop && !b.magnetClamped &&
        b.p[2] > SLOPE_Z1 && b.p[2] <= 1.15) {
      var dmS = dmFx.side >= 0 ? 1 : -1;
      if (dmS * b.p[0] >= DARK_MAGNET_CLAMP_X - 0.06) {
        b.magnetClamped = dmS;
        b.magnetReleaseDelay = 0;
        b.magnetOffX = ((b.id % 5) - 2) * 0.017;
        b.magnetHoldY = Math.max(0.24, Math.min(0.95, b.p[1] + ((b.id % 3) * 0.07)));
        b.magnetHoldZ = Math.max(SLOPE_Z1 + 0.05, Math.min(1.15, b.p[2]));
        b.p[0] = dmS * (DARK_MAGNET_CLAMP_X + b.magnetOffX);
        b.p[1] = b.magnetHoldY;
        b.p[2] = b.magnetHoldZ;
        b.v[0] = 0; b.v[1] = 0; b.v[2] = 0;
        b.w[0] = 0; b.w[1] = 0; b.w[2] = 0;
        b.asleep = false; b.sleepT = 0;
        continue;
      }
    }
    // クォータニオン積分（回転も疑似角速度込み）
    var wx=b.w[0], wy=b.w[1], wz=b.w[2];
    var tx=wx+b.pw[0], ty=wy+b.pw[1], tz=wz+b.pw[2];
    var q=b.q;
    var dqw = 0.5*(-tx*q[0]-ty*q[1]-tz*q[2]);
    var dqx = 0.5*( tx*q[3]+ty*q[2]-tz*q[1]);
    var dqy = 0.5*(-tx*q[2]+ty*q[3]+tz*q[0]);
    var dqz = 0.5*( tx*q[1]-ty*q[0]+tz*q[3]);
    q[0]+=dqx*dt; q[1]+=dqy*dt; q[2]+=dqz*dt; q[3]+=dqw*dt;
    var l = Math.hypot(q[0],q[1],q[2],q[3]) || 1;
    q[0]/=l; q[1]/=l; q[2]/=l; q[3]/=l;
    if (b.dropping) { landDropping(b, dt); continue; } // 着地までは姿勢・横位置を固定
    if (b.shelfDrop) { advanceShelfDrop(b, dt); continue; } // 縁から少し傾いて抜け、真下へ落ちて平らに着地する
    // スリープ判定。プッシャーの上（奥の高い場所）では眠らせない：
    // 往復に付いていく必要があり、眠るとその場に固まってしまう。
    // 速度・回転・重なりが十分小さい状態が続いた時だけ眠らせ、
    // 眠ったり起きたりの繰り返し（震え）にならないようにする
    var onPusherZone = isOnPusher(b);
    if (!onPusherZone && state.simTime >= b.landSlideUntil && b._supported && !(b._overlap > 0.02) && speed2(b) < 0.006 &&
        (wx*wx+wy*wy+wz*wz) < 0.06 && b.p[1] < 2.2) {
      b.sleepT += dt;
      if (b.sleepT > 0.40) { b.asleep = true; b.v=[0,0,0]; b.w=[0,0,0]; }
    } else b.sleepT = 0;
  }
  projectSideFace();
  pinInitialUpper();
}

/* ================= 見た目 ================= */
var container = document.getElementById("scene");
var renderer = new THREE.WebGLRenderer({ antialias:true, alpha:true, powerPreference:"high-performance" });
renderer.setClearColor(0x000000, 0); // 背景透過：バトルエリアへ重ねた上端から敵・背景が透けて見える
renderer.setPixelRatio(hooks.rendererPixelRatio()); // DPR上限 通常1.5／省電力1.0
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
if (THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

var scene = new THREE.Scene();
scene.background = null; // 透過。台エリアの地色はCSSグラデーション、重なり部はバトル背景が見える
scene.fog = new THREE.Fog(0x1a2745, 20, 38);

var camera = new THREE.PerspectiveCamera(25, 1, 0.1, 60); // 狭い画角（望遠寄り）で台を画面幅いっぱいに拡大する

var hemi = new THREE.HemisphereLight(0xfff6e0, 0x2a3a5f, 0.95);
scene.add(hemi);
var sun = new THREE.DirectionalLight(0xfff0d0, 2.3);
sun.position.set(4.5, 9, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(1536, 1536);
sun.shadow.camera.left=-6; sun.shadow.camera.right=6;
sun.shadow.camera.top=7; sun.shadow.camera.bottom=-7;
sun.shadow.camera.near=2; sun.shadow.camera.far=24;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.03; // 平らなコイン上面の自己影（影アクネで面が黒く沈む）を防ぐ
scene.add(sun);
var fill = new THREE.DirectionalLight(0x9fdcff, 0.55);
fill.position.set(-5, 4, 6); scene.add(fill);
// 筐体のネオン発光（左右からシアン／マゼンタの色光）
var neonL = new THREE.PointLight(0x37e6ff, 14, 11, 1.8); neonL.position.set(-4.4, 1.6, 0.6); scene.add(neonL);
var neonR = new THREE.PointLight(0xff4fd8, 14, 11, 1.8); neonR.position.set(4.4, 1.6, 0.6); scene.add(neonR);

function canvasTex(w, h, draw) {
  var cv = document.createElement("canvas"); cv.width=w; cv.height=h;
  draw(cv.getContext("2d"), w, h);
  var t = new THREE.CanvasTexture(cv);
  if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
var parchmentTex = canvasTex(512, 512, function (g, w, h) {
  // 光沢感のあるダークネイビーの床。銀コインがくっきり映える
  var grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "#28385c"); grad.addColorStop(0.55, "#1d2944"); grad.addColorStop(1, "#243355");
  g.fillStyle = grad; g.fillRect(0,0,w,h);
  // ダイヤ格子の薄い模様
  g.strokeStyle = "rgba(120,170,255,0.13)"; g.lineWidth = 2;
  for (var d = -h; d < w + h; d += 64) {
    g.beginPath(); g.moveTo(d, 0); g.lineTo(d + h, h); g.stroke();
    g.beginPath(); g.moveTo(d + h, 0); g.lineTo(d, h); g.stroke();
  }
  // ツヤのハイライト帯
  var sheen = g.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0, "rgba(255,255,255,0.10)"); sheen.addColorStop(0.4, "rgba(255,255,255,0)");
  sheen.addColorStop(0.75, "rgba(140,200,255,0.07)"); sheen.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = sheen; g.fillRect(0,0,w,h);
  // シャンパンゴールドの縁取りと紋章
  g.strokeStyle = "rgba(242,201,76,0.75)"; g.lineWidth = 4;
  g.strokeRect(16,16,w-32,h-32);
  g.strokeStyle = "rgba(242,201,76,0.4)"; g.lineWidth = 2;
  g.beginPath(); g.arc(w/2,h/2,150,0,Math.PI*2); g.stroke();
  g.beginPath(); g.arc(w/2,h/2,118,0,Math.PI*2); g.stroke();
  for (var k=0;k<12;k++) {
    var a=k/12*Math.PI*2;
    g.save(); g.translate(w/2+Math.cos(a)*134, h/2+Math.sin(a)*134); g.rotate(a+Math.PI/2);
    g.fillStyle="rgba(242,201,76,0.6)";
    g.beginPath(); g.moveTo(0,-9); g.lineTo(6,7); g.lineTo(-6,7); g.closePath(); g.fill(); g.restore();
  }
});
var woodTex = canvasTex(512, 256, function (g, w, h) {
  // 明るいシャンパンゴールドのツヤ金属パネル
  var grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, "#f7dc8a"); grad.addColorStop(0.35, "#f2c94c");
  grad.addColorStop(0.7, "#d4a024"); grad.addColorStop(1, "#eec25e");
  g.fillStyle = grad; g.fillRect(0,0,w,h);
  for (var y=0;y<h;y+=3) { // ヘアライン
    g.fillStyle = "rgba(255,244,200,"+(0.05+0.05*Math.abs(Math.sin(y*0.4)))+")";
    g.fillRect(0,y,w,1.4);
  }
  g.strokeStyle = "rgba(140,95,10,0.5)"; g.lineWidth = 3;
  g.strokeRect(10,10,w-20,h-20);
  g.fillStyle = "rgba(255,248,214,0.9)";
  [[26,26],[w-26,26],[26,h-26],[w-26,h-26]].forEach(function (pt) {
    g.beginPath(); g.arc(pt[0], pt[1], 6, 0, Math.PI*2); g.fill();
  });
});
woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;
/* エリア2用：背景イラストの甲板（ライトブラウン〜オークの板張り）に
   寄せた木目。銀コイン・「？」ボール・時限ボムが埋もれないよう、
   甲板より一段深い色＋濃い板の継ぎ目でコントラストを保つ。
   板は手前方向（奥行き）に走らせ、背景の甲板と向きを揃える */
var deckTex = canvasTex(512, 512, function (g, w, h) {
  var plankCols = ["#c99a5f", "#bd8c52", "#d2a76a", "#c29258", "#cda165"];
  var pw = w / 10;
  for (var i = 0; i < 10; i++) {
    g.fillStyle = plankCols[i % plankCols.length];
    g.fillRect(i * pw, 0, pw + 1, h);
    // 木目（縦の細い筋）
    for (var s = 0; s < 7; s++) {
      var gx = i * pw + 5 + ((i * 37 + s * 23) % (pw - 10));
      g.strokeStyle = s % 2 ? "rgba(122,78,36,0.20)" : "rgba(255,226,170,0.16)";
      g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(gx, 0);
      g.bezierCurveTo(gx + 3, h * 0.33, gx - 3, h * 0.66, gx + 2, h); g.stroke();
    }
    // 板の継ぎ目（縦）と、ずらした横の継ぎ目＋釘
    g.fillStyle = "rgba(66,40,16,0.62)"; g.fillRect(i * pw - 1.5, 0, 3, h);
    var jy = (i % 3) * (h / 3) + h / 6;
    g.fillRect(i * pw, jy - 1.5, pw, 3);
    g.fillStyle = "rgba(52,32,14,0.75)";
    [[i * pw + 8, jy - 10], [i * pw + pw - 8, jy - 10],
     [i * pw + 8, jy + 10], [i * pw + pw - 8, jy + 10]].forEach(function (pt) {
      g.beginPath(); g.arc(pt[0], pt[1], 2.6, 0, Math.PI * 2); g.fill();
    });
  }
  var shade = g.createLinearGradient(0, 0, 0, h); // 奥を少し明るく、手前を締める
  shade.addColorStop(0, "rgba(255,240,200,0.10)");
  shade.addColorStop(1, "rgba(70,42,16,0.14)");
  g.fillStyle = shade; g.fillRect(0, 0, w, h);
});
deckTex.wrapS = deckTex.wrapT = THREE.RepeatWrapping;
var deckTopTex = deckTex.clone(); // プッシャー天板用（奥行き分だけ繰り返す）
deckTopTex.wrapS = deckTopTex.wrapT = THREE.RepeatWrapping;
deckTopTex.needsUpdate = true;

/* エリア3用：背景イラストの石床（大きな長方形の石板を互い違いに
   積んだレンガ調）に合わせた床・プッシャー用テクスチャ。灰茶色の
   石板＋濃い目地＋面取りの陰影＋石の斑点で、目地やひびにだけ
   溶岩が細く光る。銀コイン・「？」ボール・マグマ玉が埋もれない
   よう石板は中暗色に抑え、発光は控えめにする。横128×縦64の
   レンガを段ごとに半分ずらす柄は上下左右へ継ぎ目なく繰り返せる */
var obsidianTex = canvasTex(512, 512, function (g, w, h) {
  g.fillStyle = "#1f1611"; g.fillRect(0, 0, w, h); // 目地（濃い焦げ茶）
  var bw = 128, bh = 64;
  function rnd(seed) { // 決定的な擬似乱数（継ぎ目の両側で同じ柄になる）
    var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  for (var r = 0; r < h / bh; r++) {
    for (var c = -1; c <= w / bw; c++) {
      var cc = ((c % 4) + 4) % 4;
      var seed = r * 17 + cc * 31;
      var x = c * bw + (r % 2 ? bw / 2 : 0), y = r * bh;
      var hue = 24 + rnd(seed) * 10;              // 灰茶〜赤茶
      var li = 35 + rnd(seed + 1) * 10;           // 背景の石床に近い明るい灰茶色
      var grad = g.createLinearGradient(x, y, x + bw * 0.3, y + bh);
      grad.addColorStop(0, "hsl(" + hue + ",11%," + (li + 7) + "%)");
      grad.addColorStop(0.55, "hsl(" + hue + ",10%," + li + "%)");
      grad.addColorStop(1, "hsl(" + hue + ",12%," + (li - 6) + "%)");
      g.fillStyle = grad;
      g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      // 面取り：上・左に光、下・右に影（石板の厚みが読める）
      g.fillStyle = "rgba(255,232,205,0.30)"; g.fillRect(x + 3, y + 3, bw - 6, 4);
      g.fillStyle = "rgba(255,226,196,0.10)"; g.fillRect(x + 3, y + 3, 4, bh - 6);
      g.fillStyle = "rgba(0,0,0,0.42)"; g.fillRect(x + 3, y + bh - 8, bw - 6, 5);
      g.fillStyle = "rgba(0,0,0,0.30)"; g.fillRect(x + bw - 8, y + 3, 5, bh - 6);
      // 石の斑点と細かい傷
      for (var i = 0; i < 26; i++) {
        var px = x + 8 + rnd(seed + 10 + i) * (bw - 16);
        var py = y + 7 + rnd(seed + 60 + i) * (bh - 14);
        g.fillStyle = i % 3 ? "rgba(0,0,0,0.20)" : "rgba(255,232,205,0.13)";
        g.fillRect(px, py, 2 + rnd(seed + 90 + i) * 4, 1.6);
      }
      // 一部の石板だけ、ひびに溶岩がにじむ
      if (rnd(seed + 3) < 0.34) {
        var sx = x + 18 + rnd(seed + 4) * (bw - 44), sy = y + 8;
        g.strokeStyle = "rgba(255,110,24,0.9)"; g.lineWidth = 2.4;
        g.shadowColor = "rgba(255,80,0,0.9)"; g.shadowBlur = 5;
        g.beginPath(); g.moveTo(sx, sy);
        g.lineTo(sx + 14 - rnd(seed + 5) * 20, sy + bh * 0.38);
        g.lineTo(sx + 4 - rnd(seed + 6) * 14, sy + bh * 0.68);
        g.lineTo(sx + 16 - rnd(seed + 7) * 22, sy + bh - 9);
        g.stroke(); g.shadowBlur = 0;
      }
    }
  }
  // 目地の溶岩ラインは途切れ途切れに（全面が光ってコインを消さない）
  g.strokeStyle = "rgba(255,96,16,0.65)"; g.lineWidth = 2.4;
  g.shadowColor = "rgba(255,80,0,0.8)"; g.shadowBlur = 4;
  for (var r2 = 0; r2 <= h / bh; r2++) {
    for (var c2 = 0; c2 < 4; c2++) {
      if (rnd(r2 * 41 + c2 * 13) < 0.45) continue;
      var gx = c2 * bw + rnd(r2 * 7 + c2) * 40;
      g.beginPath(); g.moveTo(gx, r2 * bh);
      g.lineTo(gx + 46 + rnd(r2 + c2 * 3) * 50, r2 * bh); g.stroke();
    }
  }
  g.shadowBlur = 0;
  var shade = g.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "rgba(255,150,80,0.07)");
  shade.addColorStop(1, "rgba(0,0,0,0.14)");
  g.fillStyle = shade; g.fillRect(0, 0, w, h);
});
obsidianTex.wrapS = obsidianTex.wrapT = THREE.RepeatWrapping;
var obsidianTopTex = obsidianTex.clone(); // プッシャー天板用
obsidianTopTex.wrapS = obsidianTopTex.wrapT = THREE.RepeatWrapping;
obsidianTopTex.needsUpdate = true;
var obsidianFrontTex = obsidianTex.clone(); // プッシャー前面用（2段だけ見せる）
obsidianFrontTex.wrapS = obsidianFrontTex.wrapT = THREE.RepeatWrapping;
obsidianFrontTex.repeat.set(1, 0.25);
obsidianFrontTex.needsUpdate = true;
var obsidianWallTex = obsidianTex.clone(); // 奥壁用（レンガの大きさを床と揃える）
obsidianWallTex.wrapS = obsidianWallTex.wrapT = THREE.RepeatWrapping;
obsidianWallTex.repeat.set(2, 0.55);
obsidianWallTex.needsUpdate = true;
/* エリア4用：氷と雪に覆われた石造り盤面。青灰色の石板＋雪の冠
   （上縁の白い積雪）＋氷晶のきらめき＋細い氷のひび。銀コイン・
   「？」ボール・スキルBOXが埋もれないよう石板は中暗色に抑える。
   レンガ柄はエリア3と同じく継ぎ目なく繰り返せる */
var snowTex = canvasTex(512, 512, function (g, w, h) {
  g.fillStyle = "#14263e"; g.fillRect(0, 0, w, h); // 目地（月夜の紺）
  var bw = 128, bh = 64;
  function rnd(seed) {
    var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  for (var r = 0; r < h / bh; r++) {
    for (var c = -1; c <= w / bw; c++) {
      var cc = ((c % 4) + 4) % 4;
      var seed = r * 23 + cc * 37;
      var x = c * bw + (r % 2 ? bw / 2 : 0), y = r * bh;
      var hue = 208 + rnd(seed) * 14;             // 青灰〜氷晶ブルー
      var li = 34 + rnd(seed + 1) * 11;
      var grad = g.createLinearGradient(x, y, x + bw * 0.3, y + bh);
      grad.addColorStop(0, "hsl(" + hue + ",38%," + (li + 8) + "%)");
      grad.addColorStop(0.55, "hsl(" + hue + ",34%," + li + "%)");
      grad.addColorStop(1, "hsl(" + hue + ",36%," + (li - 6) + "%)");
      g.fillStyle = grad;
      g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      // 面取り＋上縁の積雪（白い冠）
      g.fillStyle = "rgba(240,250,255,0.92)";
      g.fillRect(x + 3, y + 3, bw - 6, 5 + rnd(seed + 2) * 4);
      g.fillStyle = "rgba(210,240,255,0.28)";
      g.fillRect(x + 3, y + 3, 4, bh - 6);
      g.fillStyle = "rgba(4,16,34,0.45)";
      g.fillRect(x + 3, y + bh - 8, bw - 6, 5);
      g.fillStyle = "rgba(4,16,34,0.32)";
      g.fillRect(x + bw - 8, y + 3, 5, bh - 6);
      // 雪の斑点と氷晶のきらめき
      for (var i = 0; i < 22; i++) {
        var px = x + 8 + rnd(seed + 10 + i) * (bw - 16);
        var py = y + 10 + rnd(seed + 60 + i) * (bh - 18);
        g.fillStyle = i % 3 ? "rgba(235,248,255,0.20)" : "rgba(120,220,255,0.30)";
        g.fillRect(px, py, 2 + rnd(seed + 90 + i) * 4, 1.6);
      }
      // 一部の石板だけ、氷のひびが細く光る
      if (rnd(seed + 3) < 0.30) {
        var sx = x + 18 + rnd(seed + 4) * (bw - 44), sy = y + 10;
        g.strokeStyle = "rgba(150,230,255,0.85)"; g.lineWidth = 2;
        g.shadowColor = "rgba(84,216,255,0.9)"; g.shadowBlur = 5;
        g.beginPath(); g.moveTo(sx, sy);
        g.lineTo(sx + 14 - rnd(seed + 5) * 20, sy + bh * 0.36);
        g.lineTo(sx + 4 - rnd(seed + 6) * 14, sy + bh * 0.64);
        g.lineTo(sx + 16 - rnd(seed + 7) * 22, sy + bh - 11);
        g.stroke(); g.shadowBlur = 0;
      }
    }
  }
  var shade = g.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "rgba(170,225,255,0.08)");
  shade.addColorStop(1, "rgba(2,10,24,0.16)");
  g.fillStyle = shade; g.fillRect(0, 0, w, h);
});
snowTex.wrapS = snowTex.wrapT = THREE.RepeatWrapping;
var snowTopTex = snowTex.clone(); // プッシャー天板用
snowTopTex.wrapS = snowTopTex.wrapT = THREE.RepeatWrapping;
snowTopTex.needsUpdate = true;
var snowFrontTex = snowTex.clone(); // プッシャー前面用（2段だけ見せる）
snowFrontTex.wrapS = snowFrontTex.wrapT = THREE.RepeatWrapping;
snowFrontTex.repeat.set(1, 0.25);
snowFrontTex.needsUpdate = true;
var snowWallTex = snowTex.clone(); // 奥壁用（レンガの大きさを床と揃える）
snowWallTex.wrapS = snowWallTex.wrapT = THREE.RepeatWrapping;
snowWallTex.repeat.set(2, 0.55);
snowWallTex.needsUpdate = true;
/* エリア5用：苔むした石板床。深緑の石板＋苔のパッチ＋エメラルドの
   きらめき。銀コイン・珠・胞子ポッドが埋もれないよう中暗色に抑える */
var mossTex = canvasTex(512, 512, function (g, w, h) {
  g.fillStyle = "#10231a"; g.fillRect(0, 0, w, h);
  var bw = 128, bh = 64;
  function rnd(seed) {
    var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  for (var r = 0; r < h / bh; r++) {
    for (var c = -1; c <= w / bw; c++) {
      var cc = ((c % 4) + 4) % 4;
      var seed = r * 29 + cc * 41;
      var x = c * bw + (r % 2 ? bw / 2 : 0), y = r * bh;
      var hue = 138 + rnd(seed) * 22;
      var li = 30 + rnd(seed + 1) * 10;
      var grad = g.createLinearGradient(x, y, x + bw * 0.3, y + bh);
      grad.addColorStop(0, "hsl(" + hue + ",34%," + (li + 7) + "%)");
      grad.addColorStop(0.55, "hsl(" + hue + ",30%," + li + "%)");
      grad.addColorStop(1, "hsl(" + hue + ",32%," + (li - 6) + "%)");
      g.fillStyle = grad;
      g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      g.fillStyle = "rgba(220,255,225,0.22)"; g.fillRect(x + 3, y + 3, bw - 6, 4);
      g.fillStyle = "rgba(2,18,10,0.45)"; g.fillRect(x + 3, y + bh - 8, bw - 6, 5);
      // 苔のパッチ（丸い斑点の集合）
      for (var i = 0; i < 14; i++) {
        var px = x + 10 + rnd(seed + 10 + i) * (bw - 20);
        var py = y + 8 + rnd(seed + 60 + i) * (bh - 16);
        g.fillStyle = i % 3 ? "rgba(64,190,110,0.30)" : "rgba(150,255,180,0.22)";
        g.beginPath();
        g.arc(px, py, 3 + rnd(seed + 90 + i) * 7, 0, Math.PI * 2);
        g.fill();
      }
      if (rnd(seed + 3) < 0.28) { // エメラルドの細い光筋
        var sx = x + 18 + rnd(seed + 4) * (bw - 44), sy = y + 10;
        g.strokeStyle = "rgba(90,255,190,0.75)"; g.lineWidth = 2;
        g.shadowColor = "rgba(42,255,168,0.9)"; g.shadowBlur = 5;
        g.beginPath(); g.moveTo(sx, sy);
        g.lineTo(sx + 14 - rnd(seed + 5) * 20, sy + bh * 0.4);
        g.lineTo(sx + 4 - rnd(seed + 6) * 14, sy + bh - 11);
        g.stroke(); g.shadowBlur = 0;
      }
    }
  }
  var shade = g.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "rgba(170,255,205,0.07)");
  shade.addColorStop(1, "rgba(2,16,8,0.16)");
  g.fillStyle = shade; g.fillRect(0, 0, w, h);
});
mossTex.wrapS = mossTex.wrapT = THREE.RepeatWrapping;
var mossTopTex = mossTex.clone();
mossTopTex.wrapS = mossTopTex.wrapT = THREE.RepeatWrapping;
mossTopTex.needsUpdate = true;
var mossFrontTex = mossTex.clone();
mossFrontTex.wrapS = mossFrontTex.wrapT = THREE.RepeatWrapping;
mossFrontTex.repeat.set(1, 0.25);
mossFrontTex.needsUpdate = true;
var mossWallTex = mossTex.clone();
mossWallTex.wrapS = mossWallTex.wrapT = THREE.RepeatWrapping;
mossWallTex.repeat.set(2, 0.55);
mossWallTex.needsUpdate = true;
/* エリア6用：砂岩床。暖色の石板＋砂の粒＋金の細い光筋。
   銀コイン・珠・スカラベ玉が埋もれないよう明度を抑える */
var sandTex = canvasTex(512, 512, function (g, w, h) {
  g.fillStyle = "#2a1c0c"; g.fillRect(0, 0, w, h);
  var bw = 128, bh = 64;
  function rnd(seed) {
    var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  for (var r = 0; r < h / bh; r++) {
    for (var c = -1; c <= w / bw; c++) {
      var cc = ((c % 4) + 4) % 4;
      var seed = r * 31 + cc * 43;
      var x = c * bw + (r % 2 ? bw / 2 : 0), y = r * bh;
      var hue = 36 + rnd(seed) * 10;
      var li = 36 + rnd(seed + 1) * 10;
      var grad = g.createLinearGradient(x, y, x + bw * 0.3, y + bh);
      grad.addColorStop(0, "hsl(" + hue + ",46%," + (li + 7) + "%)");
      grad.addColorStop(0.55, "hsl(" + hue + ",42%," + li + "%)");
      grad.addColorStop(1, "hsl(" + hue + ",44%," + (li - 6) + "%)");
      g.fillStyle = grad;
      g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      g.fillStyle = "rgba(255,240,200,0.30)"; g.fillRect(x + 3, y + 3, bw - 6, 4);
      g.fillStyle = "rgba(40,24,4,0.42)"; g.fillRect(x + 3, y + bh - 8, bw - 6, 5);
      // 砂の粒と風紋
      for (var i = 0; i < 24; i++) {
        var px = x + 8 + rnd(seed + 10 + i) * (bw - 16);
        var py = y + 8 + rnd(seed + 60 + i) * (bh - 16);
        g.fillStyle = i % 3 ? "rgba(90,58,18,0.22)" : "rgba(255,236,180,0.20)";
        g.fillRect(px, py, 2 + rnd(seed + 90 + i) * 4, 1.6);
      }
      g.strokeStyle = "rgba(255,220,150,0.18)"; g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x + 8, y + bh * (0.35 + rnd(seed + 8) * 0.3));
      g.bezierCurveTo(x + bw * 0.35, y + bh * 0.3, x + bw * 0.65,
        y + bh * 0.7, x + bw - 8, y + bh * (0.4 + rnd(seed + 9) * 0.25));
      g.stroke();
      if (rnd(seed + 3) < 0.26) { // 金の細い光筋
        var sx2 = x + 18 + rnd(seed + 4) * (bw - 44), sy2 = y + 10;
        g.strokeStyle = "rgba(255,205,80,0.85)"; g.lineWidth = 2;
        g.shadowColor = "rgba(255,180,40,0.9)"; g.shadowBlur = 5;
        g.beginPath(); g.moveTo(sx2, sy2);
        g.lineTo(sx2 + 14 - rnd(seed + 5) * 20, sy2 + bh * 0.4);
        g.lineTo(sx2 + 4 - rnd(seed + 6) * 14, sy2 + bh - 11);
        g.stroke(); g.shadowBlur = 0;
      }
    }
  }
  var shade2 = g.createLinearGradient(0, 0, 0, h);
  shade2.addColorStop(0, "rgba(255,225,160,0.08)");
  shade2.addColorStop(1, "rgba(30,18,2,0.16)");
  g.fillStyle = shade2; g.fillRect(0, 0, w, h);
});
sandTex.wrapS = sandTex.wrapT = THREE.RepeatWrapping;
var sandTopTex = sandTex.clone();
sandTopTex.wrapS = sandTopTex.wrapT = THREE.RepeatWrapping;
sandTopTex.needsUpdate = true;
var sandFrontTex = sandTex.clone();
sandFrontTex.wrapS = sandFrontTex.wrapT = THREE.RepeatWrapping;
sandFrontTex.repeat.set(1, 0.25);
sandFrontTex.needsUpdate = true;
var sandWallTex = sandTex.clone();
sandWallTex.wrapS = sandWallTex.wrapT = THREE.RepeatWrapping;
sandWallTex.repeat.set(2, 0.55);
sandWallTex.needsUpdate = true;
/* エリア7用：白大理石床。明るい石板＋青灰の脈＋ライトニング
   ブルーの細い光筋。銀コインが埋もれないよう中明度に抑える */
var marbleTex = canvasTex(512, 512, function (g, w, h) {
  g.fillStyle = "#26324a"; g.fillRect(0, 0, w, h);
  var bw = 128, bh = 64;
  function rnd(seed) {
    var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  for (var r = 0; r < h / bh; r++) {
    for (var c = -1; c <= w / bw; c++) {
      var cc = ((c % 4) + 4) % 4;
      var seed = r * 37 + cc * 47;
      var x = c * bw + (r % 2 ? bw / 2 : 0), y = r * bh;
      var li = 58 + rnd(seed + 1) * 12;
      var grad = g.createLinearGradient(x, y, x + bw * 0.3, y + bh);
      grad.addColorStop(0, "hsl(214,32%," + (li + 8) + "%)");
      grad.addColorStop(0.55, "hsl(216,28%," + li + "%)");
      grad.addColorStop(1, "hsl(218,30%," + (li - 8) + "%)");
      g.fillStyle = grad;
      g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      g.fillStyle = "rgba(255,255,255,0.55)"; g.fillRect(x + 3, y + 3, bw - 6, 4);
      g.fillStyle = "rgba(24,38,66,0.40)"; g.fillRect(x + 3, y + bh - 8, bw - 6, 5);
      for (var i = 0; i < 4; i++) { // 大理石の脈
        g.strokeStyle = i % 2 ? "rgba(90,120,170,0.35)" : "rgba(240,248,255,0.45)";
        g.lineWidth = 1.4;
        var vx = x + 10 + rnd(seed + 10 + i) * (bw - 30);
        g.beginPath(); g.moveTo(vx, y + 6);
        g.bezierCurveTo(vx + 18 - rnd(seed + 20 + i) * 30, y + bh * 0.35,
          vx + 8 - rnd(seed + 30 + i) * 22, y + bh * 0.65,
          vx + 16 - rnd(seed + 40 + i) * 26, y + bh - 7);
        g.stroke();
      }
      if (rnd(seed + 3) < 0.30) { // 稲妻の光筋
        var sx = x + 18 + rnd(seed + 4) * (bw - 44), sy = y + 9;
        g.strokeStyle = "rgba(120,220,255,0.95)"; g.lineWidth = 2.2;
        g.shadowColor = "rgba(64,190,255,0.95)"; g.shadowBlur = 6;
        g.beginPath(); g.moveTo(sx, sy);
        g.lineTo(sx + 12, sy + bh * 0.38); g.lineTo(sx + 2, sy + bh * 0.42);
        g.lineTo(sx + 14, sy + bh - 10);
        g.stroke(); g.shadowBlur = 0;
      }
    }
  }
  var shade3 = g.createLinearGradient(0, 0, 0, h);
  shade3.addColorStop(0, "rgba(210,240,255,0.08)");
  shade3.addColorStop(1, "rgba(16,28,52,0.18)");
  g.fillStyle = shade3; g.fillRect(0, 0, w, h);
});
marbleTex.wrapS = marbleTex.wrapT = THREE.RepeatWrapping;
var marbleTopTex = marbleTex.clone();
marbleTopTex.wrapS = marbleTopTex.wrapT = THREE.RepeatWrapping;
marbleTopTex.needsUpdate = true;
var marbleFrontTex = marbleTex.clone();
marbleFrontTex.wrapS = marbleFrontTex.wrapT = THREE.RepeatWrapping;
marbleFrontTex.repeat.set(1, 0.25);
marbleFrontTex.needsUpdate = true;
var marbleWallTex = marbleTex.clone();
marbleWallTex.wrapS = marbleWallTex.wrapT = THREE.RepeatWrapping;
marbleWallTex.repeat.set(2, 0.55);
marbleWallTex.needsUpdate = true;
/* エリア8用：黒石床。暗い石板＋紫の亀裂光。銀コイン・暗黒
   オーブが埋もれないよう輪郭の明度差を付ける */
var blackTex = canvasTex(512, 512, function (g, w, h) {
  g.fillStyle = "#0a0616"; g.fillRect(0, 0, w, h);
  var bw = 128, bh = 64;
  function rnd(seed) {
    var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  for (var r = 0; r < h / bh; r++) {
    for (var c = -1; c <= w / bw; c++) {
      var cc = ((c % 4) + 4) % 4;
      var seed = r * 41 + cc * 53;
      var x = c * bw + (r % 2 ? bw / 2 : 0), y = r * bh;
      var li = 17 + rnd(seed + 1) * 8;
      var grad = g.createLinearGradient(x, y, x + bw * 0.3, y + bh);
      grad.addColorStop(0, "hsl(262,34%," + (li + 6) + "%)");
      grad.addColorStop(0.55, "hsl(264,30%," + li + "%)");
      grad.addColorStop(1, "hsl(266,32%," + Math.max(8, li - 5) + "%)");
      g.fillStyle = grad;
      g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      g.fillStyle = "rgba(210,180,255,0.30)"; g.fillRect(x + 3, y + 3, bw - 6, 4);
      g.fillStyle = "rgba(0,0,0,0.55)"; g.fillRect(x + 3, y + bh - 8, bw - 6, 5);
      for (var i = 0; i < 16; i++) {
        var px = x + 8 + rnd(seed + 10 + i) * (bw - 16);
        var py = y + 8 + rnd(seed + 60 + i) * (bh - 16);
        g.fillStyle = i % 3 ? "rgba(0,0,0,0.28)" : "rgba(190,150,255,0.16)";
        g.fillRect(px, py, 2 + rnd(seed + 90 + i) * 4, 1.6);
      }
      if (rnd(seed + 3) < 0.32) { // 紫の亀裂光
        var sx2 = x + 16 + rnd(seed + 4) * (bw - 40), sy2 = y + 9;
        g.strokeStyle = "rgba(196,130,255,0.92)"; g.lineWidth = 2;
        g.shadowColor = "rgba(150,70,255,0.95)"; g.shadowBlur = 6;
        g.beginPath(); g.moveTo(sx2, sy2);
        g.lineTo(sx2 + 14 - rnd(seed + 5) * 20, sy2 + bh * 0.4);
        g.lineTo(sx2 + 4 - rnd(seed + 6) * 14, sy2 + bh - 10);
        g.stroke(); g.shadowBlur = 0;
      }
    }
  }
  var shade4 = g.createLinearGradient(0, 0, 0, h);
  shade4.addColorStop(0, "rgba(190,150,255,0.07)");
  shade4.addColorStop(1, "rgba(2,0,10,0.20)");
  g.fillStyle = shade4; g.fillRect(0, 0, w, h);
});
blackTex.wrapS = blackTex.wrapT = THREE.RepeatWrapping;
var blackTopTex = blackTex.clone();
blackTopTex.wrapS = blackTopTex.wrapT = THREE.RepeatWrapping;
blackTopTex.needsUpdate = true;
var blackFrontTex = blackTex.clone();
blackFrontTex.wrapS = blackFrontTex.wrapT = THREE.RepeatWrapping;
blackFrontTex.repeat.set(1, 0.25);
blackFrontTex.needsUpdate = true;
var blackWallTex = blackTex.clone();
blackWallTex.wrapS = blackWallTex.wrapT = THREE.RepeatWrapping;
blackWallTex.repeat.set(2, 0.55);
blackWallTex.needsUpdate = true;
var matParchment = new THREE.MeshStandardMaterial({ map:parchmentTex, roughness:0.32, metalness:0.25 });
var matWood = new THREE.MeshStandardMaterial({ map:woodTex, roughness:0.34, metalness:0.55 });
var matWoodDark = new THREE.MeshStandardMaterial({ color:0x22335c, roughness:0.45, metalness:0.35 });
var matBrass = new THREE.MeshStandardMaterial({ color:0xf2c94c, roughness:0.26, metalness:0.7, emissive:0x4a3205, emissiveIntensity:0.35 });
// プッシャー先端の発光帯（テーマ連動＋神威衝／終焉衝発動時に高輝度発光）
var matPusherTrim = new THREE.MeshStandardMaterial({ color:0xffe082, roughness:0.25, metalness:0.6, emissive:0xffb03a, emissiveIntensity:0.25 });
// 左右フレーム内側のネオンLEDライン
var matNeon = new THREE.MeshStandardMaterial({ color:0xbffcff, roughness:0.3, metalness:0, emissive:0x37e6ff, emissiveIntensity:1.6 });
var matNeonPink = new THREE.MeshStandardMaterial({ color:0xffd6f4, roughness:0.3, metalness:0, emissive:0xff4fd8, emissiveIntensity:1.4 });

/* バンク／壁面の素材テクスチャ（石材・木目・鍛鉄・大理石）を遅延キャッシュ生成し、
   matSlopeInner / matSlopeFace / matSlopeWall のベタ塗りを廃止する */
var bankTexCache = {};
function getBankTex(kind) {
  var key = kind || "stone";
  if (bankTexCache[key]) return bankTexCache[key];
  var tex = canvasTex(256, 256, function (g, w, h) {
    function rnd(seed) {
      var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    }
    if (key === "wood") {
      var cols = ["#c49a6c", "#b88d60", "#cca274", "#bd9266"];
      var ph = h / 4;
      for (var r = 0; r < 4; r++) {
        g.fillStyle = cols[r % cols.length];
        g.fillRect(0, r * ph, w, ph + 1);
        for (var s = 0; s < 10; s++) {
          var gy = r * ph + 4 + rnd(r * 19 + s * 7) * (ph - 8);
          g.strokeStyle = s % 2 ? "rgba(70,40,14,0.22)" : "rgba(255,232,192,0.18)";
          g.lineWidth = 1.4;
          g.beginPath(); g.moveTo(0, gy);
          g.bezierCurveTo(w * 0.33, gy + 2, w * 0.66, gy - 2, w, gy);
          g.stroke();
        }
        g.fillStyle = "rgba(42,24,10,0.58)"; g.fillRect(0, r * ph, w, 2.5);
        g.fillStyle = "rgba(255,236,200,0.20)"; g.fillRect(0, r * ph + 2.5, w, 1.5);
        var jx = ((r % 2) * 0.5 + 0.25) * w;
        g.fillStyle = "rgba(42,24,10,0.55)"; g.fillRect(jx - 1, r * ph, 2, ph);
        g.fillStyle = "rgba(32,18,8,0.72)";
        [jx - 8, jx + 8].forEach(function (rx) {
          g.beginPath(); g.arc(rx, r * ph + 11, 2.2, 0, Math.PI * 2); g.fill();
          g.beginPath(); g.arc(rx, r * ph + ph - 11, 2.2, 0, Math.PI * 2); g.fill();
        });
      }
    } else if (key === "iron") {
      g.fillStyle = "#b8bec8"; g.fillRect(0, 0, w, h);
      for (var y = 0; y < h; y += 2) {
        var a = 0.05 + 0.06 * Math.abs(Math.sin(y * 0.35));
        g.fillStyle = y % 4 ? "rgba(255,255,255," + a + ")" : "rgba(10,14,22," + a + ")";
        g.fillRect(0, y, w, 1.2);
      }
      for (var n = 0; n < 48; n++) {
        var hx = rnd(n * 13 + 1) * w, hy = rnd(n * 17 + 3) * h;
        var hr = 6 + rnd(n * 23 + 5) * 14;
        g.fillStyle = n % 2 ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.08)";
        g.beginPath(); g.arc(hx, hy, hr, 0, Math.PI * 2); g.fill();
      }
      var pw = 128, ph2 = 128;
      for (var r2 = 0; r2 < 2; r2++) {
        for (var c2 = 0; c2 < 2; c2++) {
          var px = c2 * pw, py = r2 * ph2;
          g.strokeStyle = "rgba(18,22,30,0.52)"; g.lineWidth = 3;
          g.strokeRect(px + 2, py + 2, pw - 4, ph2 - 4);
          g.strokeStyle = "rgba(255,255,255,0.22)"; g.lineWidth = 1.5;
          g.strokeRect(px + 5, py + 5, pw - 10, ph2 - 10);
          [[px + 13, py + 13], [px + pw - 13, py + 13],
           [px + 13, py + ph2 - 13], [px + pw - 13, py + ph2 - 13]].forEach(function (pt) {
            g.fillStyle = "rgba(20,24,32,0.58)";
            g.beginPath(); g.arc(pt[0] + 1, pt[1] + 1, 3.2, 0, Math.PI * 2); g.fill();
            g.fillStyle = "rgba(245,250,255,0.68)";
            g.beginPath(); g.arc(pt[0], pt[1], 2.6, 0, Math.PI * 2); g.fill();
          });
        }
      }
    } else if (key === "marble") {
      g.fillStyle = "#c8d0dc"; g.fillRect(0, 0, w, h);
      var mbw = 128, mbh = 64;
      for (var mr = 0; mr < 4; mr++) {
        for (var mc = -1; mc <= 2; mc++) {
          var mseed = mr * 31 + ((mc % 2 + 2) % 2) * 19;
          var mx = mc * mbw + (mr % 2 ? mbw / 2 : 0), my = mr * mbh;
          var mli = 76 + rnd(mseed) * 10;
          g.fillStyle = "hsl(214,14%," + mli + "%)";
          g.fillRect(mx + 2, my + 2, mbw - 4, mbh - 4);
          g.fillStyle = "rgba(255,255,255,0.42)"; g.fillRect(mx + 2, my + 2, mbw - 4, 3);
          g.fillStyle = "rgba(35,50,78,0.28)"; g.fillRect(mx + 2, my + mbh - 5, mbw - 4, 3);
          for (var mv = 0; mv < 3; mv++) {
            g.strokeStyle = mv % 2 ? "rgba(95,120,160,0.30)" : "rgba(255,255,255,0.48)";
            g.lineWidth = 1.3;
            var vx = mx + 10 + rnd(mseed + mv * 9) * (mbw - 20);
            g.beginPath(); g.moveTo(vx, my + 4);
            g.bezierCurveTo(vx + 16 - rnd(mseed + mv * 13) * 28, my + mbh * 0.4,
              vx - 10 + rnd(mseed + mv * 17) * 22, my + mbh * 0.75,
              vx + 10 - rnd(mseed + mv * 21) * 20, my + mbh - 4);
            g.stroke();
          }
        }
      }
    } else {
      g.fillStyle = "#52565e"; g.fillRect(0, 0, w, h);
      var sbw = 128, sbh = 64;
      for (var sr = 0; sr < 4; sr++) {
        for (var sc = -1; sc <= 2; sc++) {
          var sseed = sr * 29 + ((sc % 2 + 2) % 2) * 37;
          var sx = sc * sbw + (sr % 2 ? sbw / 2 : 0), sy = sr * sbh;
          var sli = 62 + rnd(sseed) * 14;
          g.fillStyle = "hsl(215,6%," + sli + "%)";
          g.fillRect(sx + 2.5, sy + 2.5, sbw - 5, sbh - 5);
          g.fillStyle = "rgba(255,255,255,0.28)"; g.fillRect(sx + 2.5, sy + 2.5, sbw - 5, 3.5);
          g.fillStyle = "rgba(0,0,0,0.34)"; g.fillRect(sx + 2.5, sy + sbh - 6, sbw - 5, 3.5);
          for (var sp = 0; sp < 16; sp++) {
            var px2 = sx + 6 + rnd(sseed + sp * 5) * (sbw - 12);
            var py2 = sy + 6 + rnd(sseed + sp * 11) * (sbh - 12);
            g.fillStyle = sp % 2 ? "rgba(0,0,0,0.16)" : "rgba(255,255,255,0.14)";
            g.fillRect(px2, py2, 2 + rnd(sseed + sp * 13) * 3.5, 1.5);
          }
        }
      }
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  bankTexCache[key] = tex;
  return tex;
}

/* 古龍の塔（"ptm"）／緊急ミッション（"emergency"）専用床・天板・前面・奥壁テクスチャ（遅延キャッシュ生成） */
var specialTexCache = {};
function getSpecialTexSet(kind) {
  if (specialTexCache[kind]) return specialTexCache[kind];
  var base = canvasTex(512, 512, function (g, w, h) {
    function rnd(seed) {
      var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    }
    var isEm = kind === "emergency";
    g.fillStyle = isEm ? "#0c0406" : "#120c1e";
    g.fillRect(0, 0, w, h);
    var bw = 128, bh = 64;
    for (var r = 0; r < h / bh; r++) {
      for (var c = -1; c <= w / bw; c++) {
        var cc = ((c % 4) + 4) % 4;
        var seed = r * (isEm ? 47 : 43) + cc * (isEm ? 59 : 53);
        var x = c * bw + (r % 2 ? bw / 2 : 0), y = r * bh;
        var hue = isEm ? (350 + rnd(seed) * 14) : (258 + rnd(seed) * 14);
        var sat = isEm ? 18 : 24;
        var li = (isEm ? 16 : 22) + rnd(seed + 1) * 8;
        var grad = g.createLinearGradient(x, y, x + bw * 0.3, y + bh);
        grad.addColorStop(0, "hsl(" + hue + "," + sat + "%," + (li + 6) + "%)");
        grad.addColorStop(0.55, "hsl(" + hue + "," + sat + "%," + li + "%)");
        grad.addColorStop(1, "hsl(" + hue + "," + sat + "%," + Math.max(7, li - 5) + "%)");
        g.fillStyle = grad;
        g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
        g.fillStyle = isEm ? "rgba(255,160,130,0.20)" : "rgba(220,196,255,0.24)";
        g.fillRect(x + 3, y + 3, bw - 6, 4);
        g.fillStyle = "rgba(0,0,0,0.52)";
        g.fillRect(x + 3, y + bh - 8, bw - 6, 5);
        for (var i = 0; i < 16; i++) {
          var px = x + 8 + rnd(seed + 10 + i) * (bw - 16);
          var py = y + 8 + rnd(seed + 60 + i) * (bh - 16);
          g.fillStyle = i % 3 ? "rgba(0,0,0,0.26)"
            : (isEm ? "rgba(255,110,80,0.16)" : "rgba(218,184,110,0.16)");
          g.fillRect(px, py, 2 + rnd(seed + 90 + i) * 4, 1.6);
        }
        if (isEm) {
          g.fillStyle = "rgba(20,6,8,0.62)";
          [[x + 11, y + 11], [x + bw - 11, y + 11],
           [x + 11, y + bh - 11], [x + bw - 11, y + bh - 11]].forEach(function (pt) {
            g.beginPath(); g.arc(pt[0], pt[1], 2.4, 0, Math.PI * 2); g.fill();
          });
        }
        if (rnd(seed + 3) < 0.30) {
          var sx = x + 16 + rnd(seed + 4) * (bw - 40), sy = y + 9;
          g.strokeStyle = isEm ? "rgba(255,72,42,0.88)" : "rgba(180,125,255,0.78)";
          g.lineWidth = 2;
          g.shadowColor = isEm ? "rgba(255,32,16,0.92)" : "rgba(140,82,255,0.85)";
          g.shadowBlur = 5;
          g.beginPath(); g.moveTo(sx, sy);
          g.lineTo(sx + 14 - rnd(seed + 5) * 20, sy + bh * 0.42);
          g.lineTo(sx + 4 - rnd(seed + 6) * 14, sy + bh - 10);
          g.stroke(); g.shadowBlur = 0;
        }
      }
    }
  });
  base.wrapS = base.wrapT = THREE.RepeatWrapping;
  var topTex = base.clone();
  topTex.wrapS = topTex.wrapT = THREE.RepeatWrapping;
  topTex.repeat.set(1, PLATFORM_TOP_HALF_Z * 2 / 6.0);
  topTex.needsUpdate = true;
  var frontTex = base.clone();
  frontTex.wrapS = frontTex.wrapT = THREE.RepeatWrapping;
  frontTex.repeat.set(1, 0.25);
  frontTex.needsUpdate = true;
  var wallTex = base.clone();
  wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
  wallTex.repeat.set(2, 0.55);
  wallTex.needsUpdate = true;
  var set = { floor: base, top: topTex, front: frontTex, wall: wallTex };
  specialTexCache[kind] = set;
  return set;
}

function addBox(cx,cy,cz,sx,sy,sz,mat,parent) {
  var m = new THREE.Mesh(new THREE.BoxGeometry(sx,sy,sz), mat);
  m.position.set(cx,cy,cz);
  m.castShadow = true; m.receiveShadow = true;
  (parent||scene).add(m);
  return m;
}
/* 台の造形（物理と寸法を合わせる）。横幅コイン5枚分・手前に広がる台形・
   中央が高く左右へ下がる傾斜面。両端は通常なしで横が開いている */
function slabGeometry(halfW, height, depth, centerZ, slopeScale) {
  var geo = new THREE.BoxGeometry(halfW*2, height, depth, 28, 1, 6);
  var pos = geo.attributes.position;
  for (var i = 0; i < pos.count; i++) {
    var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i) + centerZ;
    var nx = x * halfWAt(z) / halfW;
    pos.setX(i, nx);
    if (y > 0) pos.setY(i, y - slopeDrop(nx, z) * (slopeScale === undefined ? 1 : slopeScale)); // 上面だけ傾斜させる
  }
  geo.computeVertexNormals();
  return geo;
}
/* プッシャー極薄サイドスカート形状（非コライダー。伸縮天板の側面形状に密着） */
function pusherSkirtGeometry(side) {
  var zBack = -6.60, zMid = -6.00, zFront = PLATFORM_FRONT;
  var wBack = halfWAt(-4.50), wFront = halfWAt(-1.50);
  var thick = 0.016;
  var yBot = 0.015, yTop = Math.max(0.10, shelfTop() - P.slope * 0.35 - 0.015);
  var verts = [], norms = [], uvs = [], idx = [];
  function quad(a, b, c, d, nx, ny, nz) {
    var base = verts.length / 3;
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    for (var k = 0; k < 4; k++) norms.push(nx, ny, nz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    var e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    var e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    var cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
    if (cx * nx + cy * ny + cz * nz >= 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  var segs = [
    [zBack, wBack, zMid, wBack],
    [zMid, wBack, zFront, wFront]
  ];
  segs.forEach(function (s) {
    var z0 = s[0], x0In = side * s[1], x0Out = side * (s[1] + thick);
    var z1 = s[2], x1In = side * s[3], x1Out = side * (s[3] + thick);
    quad([x0Out, yTop, z0], [x0Out, yBot, z0], [x1Out, yBot, z1], [x1Out, yTop, z1], side, 0, 0);
    quad([x0In, yTop, z0], [x0Out, yTop, z0], [x1Out, yTop, z1], [x1In, yTop, z1], 0, 1, 0);
  });
  var geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norms, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}
var floorMesh = new THREE.Mesh(slabGeometry(2.75, 0.5, 6.00, -1.50), matParchment);
floorMesh.position.set(0, -0.25, -1.50);
floorMesh.castShadow = true; floorMesh.receiveShadow = true; scene.add(floorMesh);
function rebuildSlabs() {
  if (floorMesh.geometry) floorMesh.geometry.dispose();
  floorMesh.geometry = slabGeometry(2.75, 0.5, 6.00, -1.50);
  if (platformMesh.geometry) platformMesh.geometry.dispose();
  // 伸縮天板：奥行き7.2。前の3.0だけ台形に絞り、奥の天板は幅5.0のまま
  // 奥壁の開口部へ伸びる（神威衝／終焉衝で手前へ出ても奥に隙間が開かない）
  platformMesh.geometry = slabGeometry(2.625, shelfTop(), PLATFORM_TOP_HALF_Z * 2, -5.10, 0.35);
  platformMesh.position.y = shelfTop() / 2;
  platformMesh.position.z = PLATFORM_BASE_Z + PLATFORM_TOP_CENTER_OFF;
  // プッシャーの高さ＝コインを立てた1枚分を、物理の上面・前面にも反映する
  platformTopEnv.c[1] = shelfTop() / 2;   platformTopEnv.half[1] = shelfTop() / 2;
  platformFrontEnv.c[1] = shelfTop() / 2 - 0.02;
  platformFrontEnv.half[1] = shelfTop() / 2 + 0.02;
  railGroup.position.y = Math.min(-0.025, -P.slope); // 薄型レール上面 worldY <= -0.025 厳守
  if (typeof gapBridgeGroup !== "undefined" && gapBridgeGroup) {
    gapBridgeGroup.position.y = -P.slope;
  }
  if (typeof pusherTrim !== "undefined" && pusherTrim) pusherTrim.position.y = shelfTop() - 0.025;
  if (typeof pusherFrontMid !== "undefined" && pusherFrontMid) pusherFrontMid.position.y = shelfTop() * 0.50;
  if (typeof pusherFrameL !== "undefined" && pusherFrameL) {
    pusherFrameL.scale.y = shelfTop();
    pusherFrameL.position.y = shelfTop() / 2;
  }
  if (typeof pusherFrameR !== "undefined" && pusherFrameR) {
    pusherFrameR.scale.y = shelfTop();
    pusherFrameR.position.y = shelfTop() / 2;
  }
  if (typeof pusherSkirtL !== "undefined" && pusherSkirtL) {
    if (pusherSkirtL.geometry) pusherSkirtL.geometry.dispose();
    pusherSkirtL.geometry = pusherSkirtGeometry(-1);
  }
  if (typeof pusherSkirtR !== "undefined" && pusherSkirtR) {
    if (pusherSkirtR.geometry) pusherSkirtR.geometry.dispose();
    pusherSkirtR.geometry = pusherSkirtGeometry(1);
  }
  if (typeof slotMesh !== "undefined" && slotMesh) {
    slotMesh.scale.y = shelfTop() + 0.02;
    slotMesh.position.y = (shelfTop() + 0.02) / 2;
    slotTrim.position.y = shelfTop() + 0.045;
  }
  if (typeof slotJambL !== "undefined" && slotJambL) {
    slotJambL.scale.y = shelfTop() + 0.06;
    slotJambL.position.y = (shelfTop() + 0.06) / 2;
  }
  if (typeof slotJambR !== "undefined" && slotJambR) {
    slotJambR.scale.y = shelfTop() + 0.06;
    slotJambR.position.y = (shelfTop() + 0.06) / 2;
  }
  if (typeof slotLintel !== "undefined" && slotLintel) {
    slotLintel.position.y = shelfTop() + 0.10;
  }
  if (typeof hooks.dropPlane !== "undefined" && hooks.dropPlane) hooks.dropPlane.constant = -shelfTop();
}
var stoneTex = canvasTex(512, 256, function (g, w, h) {
  g.fillStyle = "#33415e"; g.fillRect(0,0,w,h);
  var bh = 42, bw = 104;
  for (var row = 0; row * bh < h; row++) {
    for (var col = -1; col * bw < w + bw; col++) {
      var x = col * bw + (row % 2 ? bw / 2 : 0), y = row * bh;
      var l = 24 + ((row * 7 + col * 13) % 10);
      g.fillStyle = "hsl(222, 32%, " + l + "%)";
      g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      g.fillStyle = "rgba(255,255,255,0.10)"; g.fillRect(x + 3, y + 3, bw - 6, 5);
      g.fillStyle = "rgba(0,0,0,0.28)"; g.fillRect(x + 3, y + bh - 9, bw - 6, 6);
    }
  }
});
stoneTex.wrapS = stoneTex.wrapT = THREE.RepeatWrapping;
var matStone = new THREE.MeshStandardMaterial({ map:stoneTex, roughness:0.85, metalness:0.05 });
stoneTex.repeat.set(1.7, 1);
// 描画基準の壁退避量（物理コライダー envBoxes / sideWallEnvs / backWallEnv は不変）
var VIS_WALL_OUT = 0.030;
// 奥壁本体（物理奥壁 backWallEnv は不変・前面 z=-4.555 <= -4.525）
addBox(0, 1.6, BACK_WALL_Z-0.355, 9.5, 3.2, 0.60, matStone);
// 奥壁フルスパンコーニス（前面 z=-4.540 <= -4.525）
addBox(0, 3.26, BACK_WALL_Z-0.36, 9.6, 0.10, 0.64, matBrass);
addBox(0, 3.17, BACK_WALL_Z-0.35, 9.56, 0.09, 0.62, matWoodDark);
// 奥壁中段フリース（前面 z=-4.533 / -4.528 <= -4.525）
addBox(0, 2.12, BACK_WALL_Z-0.045, 9.5, 0.14, 0.024, matWoodDark);
addBox(0, 2.20, BACK_WALL_Z-0.040, 9.52, 0.035, 0.024, matBrass);
addBox(0, 2.04, BACK_WALL_Z-0.040, 9.52, 0.035, 0.024, matBrass);
// 奥壁左右隅柱（バンク描画退避 +VIS_WALL_OUT に連動・前面 <= -4.525）
[-1, 1].forEach(function (side) {
  var cx = side * (SLOPE_TOP_X + VIS_WALL_OUT + 0.14);
  addBox(cx, 1.60, BACK_WALL_Z-0.16, 0.28, 3.24, 0.26, matWoodDark);
  addBox(cx, 3.12, BACK_WALL_Z-0.175, 0.34, 0.08, 0.30, matBrass);
  addBox(cx, 2.12, BACK_WALL_Z-0.165, 0.32, 0.07, 0.28, matBrass);
  addBox(cx, 0.10, BACK_WALL_Z-0.175, 0.34, 0.12, 0.30, matBrass);
});
/* プッシャーが出入りする開口部と開口ゲート枠（前面 <= BACK_WALL_Z - 0.025・非コライダー） */
var matSlot = new THREE.MeshStandardMaterial({ color:0x0d1526, roughness:0.9, metalness:0.1 });
var slotMesh = addBox(0, (shelfTop()+0.02)/2, BACK_WALL_Z-0.048, 5.30, 1, 0.020, matSlot);
slotMesh.scale.y = shelfTop() + 0.02;
var slotTrim = addBox(0, shelfTop()+0.045, BACK_WALL_Z-0.038, 5.44, 0.045, 0.024, matBrass);
var slotJambX = SLOPE_BASE_X + VIS_WALL_OUT + 0.05;
var slotJambL = addBox(-slotJambX, (shelfTop()+0.06)/2, BACK_WALL_Z-0.040, 0.10, 1, 0.028, matWoodDark);
slotJambL.scale.y = shelfTop() + 0.06;
var slotJambR = addBox(slotJambX, (shelfTop()+0.06)/2, BACK_WALL_Z-0.040, 0.10, 1, 0.028, matWoodDark);
slotJambR.scale.y = shelfTop() + 0.06;
var slotLintel = addBox(0, shelfTop()+0.10, BACK_WALL_Z-0.040, 5.58, 0.10, 0.028, matWoodDark);

/* バンク／壁面マテリアル（遅延キャッシュ生成テクスチャ付き・ベタ塗り廃止） */
var matSlopeWall = new THREE.MeshStandardMaterial({ map:getBankTex("iron"), color:0x324570, roughness:0.44, metalness:0.32 });
var matSlopeFace = new THREE.MeshStandardMaterial({ map:getBankTex("iron"), color:0xf2c94c, roughness:0.30, metalness:0.48, emissive:0x4a3206, emissiveIntensity:0.32 });
var matSlopeInner = new THREE.MeshStandardMaterial({ map:getBankTex("iron"), color:0x455d94, roughness:0.42, metalness:0.28 });

/* 奥側台形床と固定壁の隙間（z∈[-4.50,-1.60]）を塞ぐギャップブリッジ（非コライダー） */
var gapBridgeGroup = new THREE.Group(); scene.add(gapBridgeGroup);
function buildGapBridge(side) {
  var z0 = BACK_WALL_Z - 0.06, z1 = SLOPE_Z1;
  var xIn0 = side * (halfWAt(z0) - 0.01), xIn1 = side * (halfWAt(z1) - 0.01);
  var xOut = side * (SLOPE_BASE_X + 0.05);
  var yTop = -0.008, yBot = -0.46;
  var verts = [], norms = [], uvs = [], idx = [];
  function quad(a, b, c, d, nx, ny, nz) {
    var base = verts.length / 3;
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    for (var k = 0; k < 4; k++) norms.push(nx, ny, nz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    var e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    var e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    var cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
    if (cx * nx + cy * ny + cz * nz >= 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  quad([xIn0, yTop, z0], [xOut, yTop, z0], [xOut, yTop, z1], [xIn1, yTop, z1], 0, 1, 0);
  quad([xIn1, yBot, z1], [xOut, yBot, z1], [xOut, yTop, z1], [xIn1, yTop, z1], 0, 0, 1);
  var geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norms, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  var mesh = new THREE.Mesh(geo, matSlopeInner);
  mesh.receiveShadow = true;
  gapBridgeGroup.add(mesh);
}
[-1, 1].forEach(buildGapBridge);
gapBridgeGroup.position.y = -P.slope;

/* 手前区間レール（z∈[-1.60,+1.50]）：上面 worldY<=-0.025 の薄型モール＆側面スリムネオン。
   可動壁への埋もれ・幻影壁（x=±2.72）の視認阻害を解消（非コライダー） */
var railGroup = new THREE.Group(); scene.add(railGroup);
function makeRailStripMesh(side, z0, z1, xInOff, xOutOff, yBot, yTop, mat) {
  var xA0 = side * (halfWAt(z0) + xInOff), xA1 = side * (halfWAt(z0) + xOutOff);
  var xB0 = side * (halfWAt(z1) + xInOff), xB1 = side * (halfWAt(z1) + xOutOff);
  var verts = [], norms = [], uvs = [], idx = [];
  function quad(a, b, c, d, nx, ny, nz) {
    var base = verts.length / 3;
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    for (var k = 0; k < 4; k++) norms.push(nx, ny, nz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    var e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    var e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    var cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
    if (cx * nx + cy * ny + cz * nz >= 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  quad([xA0, yTop, z0], [xA1, yTop, z0], [xB1, yTop, z1], [xB0, yTop, z1], 0, 1, 0);
  quad([xA1, yTop, z0], [xA1, yBot, z0], [xB1, yBot, z1], [xB1, yTop, z1], side, 0, 0);
  quad([xA1, yBot, z0], [xA0, yBot, z0], [xB0, yBot, z1], [xB1, yBot, z1], 0, -1, 0);
  quad([xB0, yBot, z1], [xB1, yBot, z1], [xB1, yTop, z1], [xB0, yTop, z1], 0, 0, 1);
  var geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norms, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  var mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
function addRail(side, z0, z1, topY, parent) {
  var target = parent || railGroup;
  var baseTop = (topY || 0) - 0.002;
  target.add(makeRailStripMesh(side, z0, z1, -0.004, 0.022, baseTop - 0.030, baseTop, matBrass));
  target.add(makeRailStripMesh(side, z0, z1, 0.012, 0.028, baseTop - 0.062, baseTop - 0.036,
    side < 0 ? matNeon : matNeonPink));
}
[-1, 1].forEach(function (side) {
  addRail(side, SLOPE_Z1, FLOOR_FRONT, 0);
});
railGroup.position.y = Math.min(-0.025, -P.slope);
/* スキル発動時だけせり上がる両壁の見た目は、常設バンクと断面・高さ・
   素材を統一するため、バンクの造形（bankProfileMesh）で後段に作る */
/* 手前の回収ポケット（5レーン分の暗い落ちる隙間）。
   テーブルの手前エッジ（z=1.5）の先に開口をハッキリ確保し、コインや
   三日月BOXが縁で傾いて真下へ落ち、カードの上端へ吸い込まれる
   動きが途切れず見えるようにする。前板で落下口を塞がない。
   物理（受け皿）は従来通りで、見た目だけを暗く開く。Ver.-91で
   仕切りフィンは床面インレイ線へ置換（コライダーなし） */
var matPocket = new THREE.MeshStandardMaterial({ color:0x070c18, roughness:0.95, metalness:0.05 });
addBox(0,-0.73, 1.53, 5.5, 1.36, 0.06, matPocket);                  // ポケット奥の暗い壁（台の前縁の真下）
addBox(0,-0.025, 1.52, 5.56, 0.05, 0.10, matBrass);                 // 手前エッジのゴールド縁（縁で傾くのが読める）
addBox(0,-1.62, 3.58, 5.9, 0.42, 0.16, matWoodDark);                // ポケット手前の低い縁（カード上端に吸い込まれる口）
addBox(0,-1.40, 3.58, 5.9, 0.05, 0.18, matBrass);                   // その上端のゴールド縁
addBox(0,-1.5, 2.7, 5.9, 0.18, 2.4, matPocket);                     // 受け皿の底（暗く沈める）
[-1, 1].forEach(function (side) {                                    // ポケット両脇の側板（物理ガードと同じ位置）
  addBox(side*2.82, -0.55, 2.55, 0.14, 1.90, 2.10, matPocket);
  addBox(side*2.83, 0.42, 2.55, 0.16, 0.06, 2.14, matBrass);
});
/* 回収ポケット両脇の外側頬パネル＆斜め落としショルダー（非コライダー・落下口 |x|<=2.75 完全非干渉） */
function buildPocketCheek(side) {
  var xIn = side * 2.89, xOut = side * 3.54;
  var zBack = 1.505, zFront = 3.58;
  var yBot = -1.52;
  var yBackIn = 0.40, yBackOut = 0.16;
  var yFrontIn = -0.78, yFrontOut = -0.98;
  var verts = [], norms = [], uvs = [], idx = [];
  function quad(a, b, c, d, nx, ny, nz) {
    var base = verts.length / 3;
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    for (var k = 0; k < 4; k++) norms.push(nx, ny, nz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    var e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    var e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    var cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
    if (cx * nx + cy * ny + cz * nz >= 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  var ux = xOut - xIn, uy = yBackOut - yBackIn, uz = 0;
  var vx = 0, vy = yFrontIn - yBackIn, vz = zFront - zBack;
  var snx = uy * vz - uz * vy, sny = uz * vx - ux * vz, snz = ux * vy - uy * vx;
  if (sny < 0) { snx = -snx; sny = -sny; snz = -snz; }
  var sl = Math.hypot(snx, sny, snz) || 1;
  snx /= sl; sny /= sl; snz /= sl;
  quad([xIn, yBackIn, zBack], [xOut, yBackOut, zBack],
       [xOut, yFrontOut, zFront], [xIn, yFrontIn, zFront], snx, sny, snz);
  quad([xOut, yBackOut, zBack], [xOut, yBot, zBack],
       [xOut, yBot, zFront], [xOut, yFrontOut, zFront], side, 0, 0);
  quad([xIn, yBot, zBack], [xIn, yBackIn, zBack],
       [xIn, yFrontIn, zFront], [xIn, yBot, zFront], -side, 0, 0);
  quad([xIn, yBot, zFront], [xIn, yFrontIn, zFront],
       [xOut, yFrontOut, zFront], [xOut, yBot, zFront], 0, 0, 1);
  quad([xIn, yBackIn, zBack], [xIn, yBot, zBack],
       [xOut, yBot, zBack], [xOut, yBackOut, zBack], 0, 0, -1);
  var geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norms, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.addGroup(0, 6, 0);
  geo.addGroup(6, 24, 1);
  var mesh = new THREE.Mesh(geo, [matSlopeFace, matSlopeWall]);
  mesh.castShadow = true; mesh.receiveShadow = true;
  scene.add(mesh);
  var dz = zFront - zBack, dy = yFrontIn - yBackIn;
  var len = Math.hypot(dz, dy), ang = Math.atan2(dy, dz);
  var trim = addBox(side * 2.91, (yBackIn + yFrontIn) / 2 + 0.015, (zBack + zFront) / 2,
    0.06, 0.035, len, matBrass);
  trim.rotation.x = -ang;
  var neonTrim = addBox(side * 3.555, (yBackOut + yFrontOut) / 2 - 0.12, (zBack + zFront) / 2,
    0.025, 0.032, len * 0.92, side < 0 ? matNeon : matNeonPink);
  neonTrim.rotation.x = -ang;
}
[-1, 1].forEach(buildPocketCheek);
/* 5レーンの床と床面インレイ線（Ver.-91：仕切りフィン撤廃）。
   床は暗いポケットの中で属性色にほんのり光り、落ちたレーンが目で追える */
var LANE_COLORS = [0x2ecc71, 0x29b6f6, 0xffca28, 0xff5252, 0xab47bc];
var laneFloorMats = [], laneFlashUntil = [0,0,0,0,0];
for (var laneI = 0; laneI < LANE_COUNT; laneI++) {
  var laneCx = LANE_LEFT + LANE_W * (laneI + 0.5);
  var laneMat = new THREE.MeshStandardMaterial({ color:0x0d1526, roughness:0.5, metalness:0.15,
    emissive:LANE_COLORS[laneI], emissiveIntensity:0.34 });
  laneFloorMats.push(laneMat);
  addBox(laneCx, -1.40, 2.55, LANE_W - 0.06, 0.03, 2.10, laneMat);
  /* ポケット奥壁の属性色パネル：ポケットを約半分に圧縮しても、手前エッジの
     真下からカード上端まで5色の色分けが読めるようにする。
     落ちたレーンは床と同じ材質でフラッシュする（物理は従来通り） */
  addBox(laneCx, -0.44, 1.57, LANE_W - 0.07, 0.86, 0.03, laneMat);
}
/* Ver.-91：旧3D仕切りフィン（高さ1.30）＋真鍮天板を撤去し、トレイ
   床面とほぼフラッシュな真鍮／発光インレイ線へ置換。上面y=-1.381は
   5色レーン床上面（-1.385）のわずか上、コライダーは無くコイン・珠・
   BOX・ボム系が一切引っかからない。5レーンの区切り視認性だけ残す */
var matInlay = new THREE.MeshStandardMaterial({ color:0xf2c94c, roughness:0.28, metalness:0.65,
  emissive:0xffb300, emissiveIntensity:0.55 });
LANE_DIV_X.forEach(function (x) {
  addBox(x, -1.387, 2.55, 0.10, 0.012, 2.10, matInlay);             // 床面フラッシュな発光インレイ線
});
/* 脚と土台（横から落ちたコインが土台に乗らないよう台と同じ幅） */
addBox(0,-2.15,-0.65, 5.6, 0.5, 8.6, matWoodDark);
addBox(0,-1.88,-0.65, 5.66, 0.06, 8.66, matBrass); // 土台のゴールド縁
var ground = new THREE.Mesh(new THREE.CircleGeometry(16, 40),
  new THREE.MeshStandardMaterial({ color:0x16213d, roughness:0.9 }));
ground.rotation.x = -Math.PI/2; ground.position.y = -2.42;
ground.receiveShadow = true; scene.add(ground);

/* 2段目兼プッシャー（見た目）：枠線なし連続天板＋前面金属フレーム＋極薄サイドスカート。
   伸縮天板（奥行き7.2）が下の台の上を前後に滑り、奥壁の開口部から伸び縮みする。 */
var pusherGroup = new THREE.Group(); scene.add(pusherGroup);
var pusherTopTex = canvasTex(512, 512, function (g, w, h) {
  // 枠線なし連続天板：ダークネイビー地＋シームレスダイヤ格子＋微細ゴールド交点
  g.fillStyle = "#1f2d4c"; g.fillRect(0, 0, w, h);
  var band = g.createLinearGradient(0, 0, w, 0);
  band.addColorStop(0, "rgba(10,16,32,0.16)");
  band.addColorStop(0.5, "rgba(140,190,255,0.08)");
  band.addColorStop(1, "rgba(10,16,32,0.16)");
  g.fillStyle = band; g.fillRect(0, 0, w, h);
  g.strokeStyle = "rgba(120,170,255,0.14)"; g.lineWidth = 2;
  for (var d = -h; d < w + h; d += 64) {
    g.beginPath(); g.moveTo(d, 0); g.lineTo(d + h, h); g.stroke();
    g.beginPath(); g.moveTo(d + h, 0); g.lineTo(d, h); g.stroke();
  }
  g.fillStyle = "rgba(242,201,76,0.22)";
  for (var gy = 0; gy < h; gy += 64) {
    for (var gx = 0; gx < w; gx += 64) {
      g.beginPath(); g.arc(gx, gy, 2.2, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(gx + 32, gy + 32, 1.8, 0, Math.PI * 2); g.fill();
    }
  }
});
pusherTopTex.wrapS = pusherTopTex.wrapT = THREE.RepeatWrapping;
pusherTopTex.repeat.set(1, PLATFORM_TOP_HALF_Z * 2 / 3.0);
pusherTopTex.needsUpdate = true;
var matPusherTop = new THREE.MeshStandardMaterial({ map:pusherTopTex, roughness:0.32, metalness:0.25 });
/* プッシャー前面専用。エリア3〜8／PTM／緊急はテクスチャ、エリア1・2は単色 */
var matPusherFront = new THREE.MeshStandardMaterial({ color:0x22335c, roughness:0.45, metalness:0.35 });
var platformMesh = new THREE.Mesh(
  slabGeometry(2.625, shelfTop(), PLATFORM_TOP_HALF_Z * 2, -5.10, 0.35),
  [matWood, matWood, matPusherTop, matWoodDark, matPusherFront, matWood]);
platformMesh.position.set(0, shelfTop()/2, PLATFORM_BASE_Z + PLATFORM_TOP_CENTER_OFF);
platformMesh.castShadow = true; platformMesh.receiveShadow = true;
pusherGroup.add(platformMesh);
// 前面金属フレーム（前面 <= PLATFORM_FRONT+0.004、pusherTrim上面 <= shelfTop()）
var pusherTrim = addBox(0, shelfTop()-0.025, PLATFORM_FRONT-0.016, 5.24, 0.050, 0.040, matPusherTrim, pusherGroup);
var pusherFrontMid = addBox(0, shelfTop()*0.50, PLATFORM_FRONT-0.006, 5.14, 0.032, 0.020, matBrass, pusherGroup);
addBox(0, 0.028, PLATFORM_FRONT-0.008, 5.24, 0.045, 0.024, matBrass, pusherGroup);
var pusherFrameL = addBox(-2.59, shelfTop()/2, PLATFORM_FRONT-0.008, 0.065, 1, 0.024, matBrass, pusherGroup);
pusherFrameL.scale.y = shelfTop();
var pusherFrameR = addBox(2.59, shelfTop()/2, PLATFORM_FRONT-0.008, 0.065, 1, 0.024, matBrass, pusherGroup);
pusherFrameR.scale.y = shelfTop();
// 極薄サイドスカート（非コライダー・天板側面と密着）
var pusherSkirtL = new THREE.Mesh(pusherSkirtGeometry(-1), matWoodDark);
pusherSkirtL.castShadow = true; pusherSkirtL.receiveShadow = true;
pusherGroup.add(pusherSkirtL);
var pusherSkirtR = new THREE.Mesh(pusherSkirtGeometry(1), matWoodDark);
pusherSkirtR.castShadow = true; pusherSkirtR.receiveShadow = true;
pusherGroup.add(pusherSkirtR);

deckTopTex.repeat.set(1, PLATFORM_TOP_HALF_Z * 2 / 3.0);
obsidianTopTex.repeat.set(1, PLATFORM_TOP_HALF_Z * 2 / 6.0); // レンガの奥行きを床と揃える
snowTopTex.repeat.set(1, PLATFORM_TOP_HALF_Z * 2 / 6.0);
mossTopTex.repeat.set(1, PLATFORM_TOP_HALF_Z * 2 / 6.0);
sandTopTex.repeat.set(1, PLATFORM_TOP_HALF_Z * 2 / 6.0);
marbleTopTex.repeat.set(1, PLATFORM_TOP_HALF_Z * 2 / 6.0);
blackTopTex.repeat.set(1, PLATFORM_TOP_HALF_Z * 2 / 6.0);
/* 全10区分（エリア1〜8／古龍の塔 "ptm"／緊急ミッション "emergency"）の筐体配色切替。
   明るいエリア（2/4/6/7）の床・プッシャー天板へ視認性確保用の中暗ティントを適用し、
   他エリアでは 0xffffff へ確実復帰させる。物理・コライダーは完全不変 */
var currentBoardTheme = 1;
var themeNeonEmissiveL = 0x37e6ff, themeNeonEmissiveR = 0xff4fd8;
function getCurrentBoardTheme() { return currentBoardTheme; }
function syncThemeNeon() {
  matNeon.emissive.setHex(themeNeonEmissiveL);
  matNeonPink.emissive.setHex(themeNeonEmissiveR);
}
function applyAreaBoardTheme(area) {
  var key = (area === "ptm" || area === "emergency") ? area
    : (area >= 2 && area <= 8 ? area : 1);
  currentBoardTheme = key;
  var ptm = key === "ptm", emergency = key === "emergency";
  var area2 = key === 2, area3 = key === 3, area4 = key === 4,
      area5 = key === 5, area6 = key === 6,
      area7 = key === 7, area8 = key === 8;
  var spSet = ptm ? getSpecialTexSet("ptm")
    : emergency ? getSpecialTexSet("emergency") : null;
  var floorTex = spSet ? spSet.floor : area8 ? blackTex : area7 ? marbleTex :
    area6 ? sandTex : area5 ? mossTex : area4 ? snowTex :
    area3 ? obsidianTex : area2 ? deckTex : parchmentTex;
  var topTex = spSet ? spSet.top : area8 ? blackTopTex : area7 ? marbleTopTex :
    area6 ? sandTopTex : area5 ? mossTopTex : area4 ? snowTopTex :
    area3 ? obsidianTopTex : area2 ? deckTopTex : pusherTopTex;
  var frontTex = spSet ? spSet.front : area8 ? blackFrontTex : area7 ? marbleFrontTex :
    area6 ? sandFrontTex : area5 ? mossFrontTex :
    area4 ? snowFrontTex : area3 ? obsidianFrontTex : null;
  var wallTex = spSet ? spSet.wall : area8 ? blackWallTex : area7 ? marbleWallTex :
    area6 ? sandWallTex : area5 ? mossWallTex :
    area4 ? snowWallTex : area3 ? obsidianWallTex : area2 ? deckTex : stoneTex;
  var rough = emergency ? 0.44 : ptm ? 0.50 : area7 ? 0.38 :
    (area8 || area6 || area5) ? 0.52 : area4 ? 0.50 :
    area3 ? 0.66 : area2 ? 0.58 : 0.32;
  var metal = emergency ? 0.24 : ptm ? 0.14 : area7 ? 0.10 :
    (area8 || area6 || area5) ? 0.06 : area4 ? 0.08 :
    area3 ? 0.06 : area2 ? 0.05 : 0.25;
  // 明るいエリア（2/4/6/7）の床・プッシャー天板へ視認性確保用の中暗ティント、他は0xffffff復帰
  var floorTint = area7 ? 0xbccce0 : area4 ? 0xc4d6e8 :
    area6 ? 0xd4be9c : area2 ? 0xd8c8b4 : 0xffffff;
  matParchment.map = floorTex;
  matParchment.color.setHex(floorTint);
  matParchment.roughness = rough; matParchment.metalness = metal;
  matParchment.needsUpdate = true;
  matPusherTop.map = topTex;
  matPusherTop.color.setHex(floorTint);
  matPusherTop.roughness = rough; matPusherTop.metalness = metal;
  matPusherTop.needsUpdate = true;
  matWood.map = (spSet || area8 || area7 || area6 || area5 || area4 || area3 || area2) ? floorTex : woodTex;
  matWood.color.setHex(floorTint);
  matWood.roughness = emergency ? 0.44 : ptm ? 0.50 : area7 ? 0.38 :
    (area8 || area6 || area5 || area4) ? 0.52 : area3 ? 0.66 : area2 ? 0.60 : 0.34;
  matWood.metalness = emergency ? 0.24 : ptm ? 0.14 : area7 ? 0.10 :
    (area8 || area6 || area5) ? 0.06 : area4 ? 0.08 : area3 ? 0.06 : area2 ? 0.05 : 0.55;
  matWood.needsUpdate = true;
  matWoodDark.color.setHex(emergency ? 0x1a090c : ptm ? 0x221933 :
    area8 ? 0x1c1233 : area7 ? 0x33465f : area6 ? 0x4a3418 : area5 ? 0x1e3324 :
    area4 ? 0x1d3350 : area3 ? 0x2b211e : area2 ? 0x5f3d20 : 0x22335c);
  matPusherFront.map = frontTex;
  matPusherFront.color.setHex(frontTex ? 0xffffff : area2 ? 0x5f3d20 : 0x22335c);
  matPusherFront.roughness = frontTex ? 0.52 : 0.45;
  matPusherFront.metalness = frontTex ? (emergency ? 0.22 : 0.08) : 0.35;
  matPusherFront.needsUpdate = true;
  // バンク／壁面の素材テクスチャ（石材・木目・鍛鉄・大理石）を遅延キャッシュ適用
  var bankKind = area2 ? "wood" : area7 ? "marble" :
    (emergency || key === 1) ? "iron" : "stone";
  var bankTex = getBankTex(bankKind);
  var bankRough = bankKind === "iron" ? 0.36 : bankKind === "marble" ? 0.34 :
    bankKind === "wood" ? 0.56 : 0.54;
  var bankMetal = bankKind === "iron" ? 0.42 : bankKind === "marble" ? 0.16 :
    bankKind === "wood" ? 0.08 : 0.12;
  matSlopeInner.map = bankTex;
  matSlopeInner.color.setHex(emergency ? 0x38171c : ptm ? 0x3b2c54 :
    area8 ? 0x452d73 : area7 ? 0x5c7ca3 : area6 ? 0x805e2c : area5 ? 0x3b6e4f :
    area4 ? 0x45709e : area3 ? 0x5c483d : area2 ? 0x9c6e42 : 0x455d94);
  matSlopeInner.roughness = bankRough; matSlopeInner.metalness = bankMetal;
  matSlopeInner.needsUpdate = true;
  matSlopeFace.map = bankTex;
  matSlopeFace.color.setHex(emergency ? 0x8e3038 : ptm ? 0x7b63a8 :
    area8 ? 0x9b80e6 : area7 ? 0xc2e2ff : area6 ? 0xe6bc66 : area5 ? 0x8ad495 :
    area4 ? 0xaad8f5 : area3 ? 0x8a6d5c : area2 ? 0xd49c5a : 0xf2c94c);
  matSlopeFace.emissive.setHex(emergency ? 0x3a080c : ptm ? 0x24144a :
    area8 ? 0x2c1460 : area7 ? 0x144a7a : area6 ? 0x4a2e06 : area5 ? 0x123d24 :
    area4 ? 0x123a55 : area3 ? 0x2e1406 : area2 ? 0x38200a : 0x4a3206);
  matSlopeFace.roughness = Math.max(0.24, bankRough - 0.10);
  matSlopeFace.metalness = Math.min(0.60, bankMetal + 0.14);
  matSlopeFace.needsUpdate = true;
  matSlopeWall.map = bankTex;
  matSlopeWall.color.setHex(emergency ? 0x220c10 : ptm ? 0x291e3e :
    area8 ? 0x311f54 : area7 ? 0x456082 : area6 ? 0x664920 : area5 ? 0x2c4f3a :
    area4 ? 0x2f5075 : area3 ? 0x45352d : area2 ? 0x7a502c : 0x324570);
  matSlopeWall.roughness = bankRough; matSlopeWall.metalness = bankMetal;
  matSlopeWall.needsUpdate = true;
  matStone.map = wallTex;
  matStone.color.setHex(emergency ? 0xd8a8a8 : ptm ? 0xd4c2f0 :
    area8 ? 0xd8c2ff : area7 ? 0xeaf6ff : area6 ? 0xffe9bb : area5 ? 0xd6f2dc :
    area4 ? 0xcfe6ff : area3 ? 0xd8c6b4 : area2 ? 0xa87c50 : 0xffffff);
  matStone.needsUpdate = true;
  ground.material.color.setHex(emergency ? 0x120406 : ptm ? 0x0e0a1a :
    area8 ? 0x0d0620 : area7 ? 0x16283f : area6 ? 0x2a1c08 : area5 ? 0x0a2016 :
    area4 ? 0x0a1a30 : area3 ? 0x1c0d08 : area2 ? 0x0d3a52 : 0x16213d);
  matBrass.color.setHex(emergency ? 0xd88c4a : ptm ? 0xd4a84f :
    area8 ? 0xc4a8ff : area7 ? 0xd8f2ff : area5 ? 0x9fd8a8 : area4 ? 0xbfe3ff :
    area3 ? 0xc97a3a : 0xf2c94c);
  matBrass.emissive.setHex(emergency ? 0x521208 : ptm ? 0x4a3208 :
    area8 ? 0x341a66 : area7 ? 0x1c4a66 : area5 ? 0x1c4a2c : area4 ? 0x1c3d5c :
    area3 ? 0x3a1804 : area6 ? 0x5a3d06 : 0x4a3205);
  // プッシャー前面発光帯をテーマ連動化
  matPusherTrim.color.setHex(emergency ? 0xff9a6a : ptm ? 0xf5d68a :
    area8 ? 0xe4ccff : area7 ? 0xe6f8ff : area6 ? 0xfff0a8 : area5 ? 0xc8ffd8 :
    area4 ? 0xcff4ff : area3 ? 0xffc07a : area2 ? 0xffe296 : 0xffe082);
  matPusherTrim.emissive.setHex(emergency ? 0xff2e1f : ptm ? 0xb87cff :
    area8 ? 0x9a4dff : area7 ? 0x35c8ff : area6 ? 0xffc93a : area5 ? 0x2affa8 :
    area4 ? 0x54d8ff : area3 ? 0xff6a00 : area2 ? 0xffae34 : 0xffb03a);
  var neonEmL = emergency ? 0xff2a2a : ptm ? 0x8c52ff :
    area8 ? 0x9a4dff : area7 ? 0x35c8ff : area6 ? 0xffc93a : area5 ? 0x2affa8 :
    area4 ? 0x54d8ff : area3 ? 0xff6a00 : 0x37e6ff;
  var neonEmR = emergency ? 0xff7a1a : ptm ? 0xd49a35 :
    area8 ? 0xd04dff : area7 ? 0xffe95e : area6 ? 0xff8a2a : area5 ? 0x9dff57 :
    area4 ? 0x2affc4 : area3 ? 0xff3d00 : area2 ? 0xffb03a : 0xff4fd8;
  themeNeonEmissiveL = neonEmL;
  themeNeonEmissiveR = neonEmR;
  matNeon.color.setHex(emergency ? 0xffb8b0 : ptm ? 0xd9c2ff :
    area8 ? 0xe6d8ff : area7 ? 0xe2f7ff : area6 ? 0xffe9a8 : area5 ? 0xd8ffe9 :
    area4 ? 0xd8fbff : area3 ? 0xffc98a : 0xbffcff);
  matNeon.emissive.setHex(neonEmL);
  matNeonPink.color.setHex(emergency ? 0xffd09a : ptm ? 0xffe4a8 :
    area8 ? 0xf2d8ff : area7 ? 0xfff7c8 : area6 ? 0xffd9a8 : area5 ? 0xe9ffd8 :
    area4 ? 0xd2ffe9 : area3 ? 0xffb08a : area2 ? 0xffe4a8 : 0xffd6f4);
  matNeonPink.emissive.setHex(neonEmR);
  matPocket.color.setHex(emergency ? 0x0c0305 : ptm ? 0x0a0714 :
    area8 ? 0x0a0418 : area7 ? 0x0e1e33 : area6 ? 0x180f04 : area5 ? 0x07160e :
    area4 ? 0x081426 : area3 ? 0x140b08 : 0x070c18);
  matSlot.color.setHex(emergency ? 0x140507 : ptm ? 0x100b1e :
    area8 ? 0x120826 : area7 ? 0x14283f : area6 ? 0x201404 : area5 ? 0x0a2014 :
    area4 ? 0x0a1c33 : area3 ? 0x120806 : 0x0d1526);
  neonL.color.setHex(neonEmL);
  neonR.color.setHex(neonEmR);
}
/* 45度傾斜バンク／可動壁の共通造形：非共有頂点6クワッド＋ワールドz基準の連続UV＋
   厳密な外向き法線。Z方向はみ出しゼロ＆二重継ぎ目バー撤廃。斜面リブは薄型インレイモール */
function bankProfileMesh(side, zA, zB, parent) {
  var x0 = side * (SLOPE_BASE_X + VIS_WALL_OUT), x1 = side * (SLOPE_TOP_X + VIS_WALL_OUT);
  var p0 = [x0, -0.28], p1 = [x0, SLOPE_BASE_Y],
      p2 = [x1, SLOPE_TOP_Y], p3 = [x1, -0.28];
  var verts = [], norms = [], uvs = [], idx = [];
  var uA = (zA - SLOPE_Z0) / 2.4, uB = (zB - SLOPE_Z0) / 2.4;
  function pushQuad(a, b, c, d, uva, uvb, uvc, uvd, nx, ny, nz) {
    var base = verts.length / 3;
    verts.push(a[0], a[1], a[2], b[0], b[1], b[2],
               c[0], c[1], c[2], d[0], d[1], d[2]);
    for (var k = 0; k < 4; k++) norms.push(nx, ny, nz);
    uvs.push(uva[0], uva[1], uvb[0], uvb[1], uvc[0], uvc[1], uvd[0], uvd[1]);
    var e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    var e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    var cx = e1y * e2z - e1z * e2y;
    var cy = e1z * e2x - e1x * e2z;
    var cz = e1x * e2y - e1y * e2x;
    if (cx * nx + cy * ny + cz * nz >= 0) {
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }
  var hInner = (SLOPE_BASE_Y + 0.28) / 1.5;
  var hSlope = SLOPE_LEN / 1.5;
  var hOuter = (SLOPE_TOP_Y + 0.28) / 1.5;
  var wBot = Math.abs(x1 - x0) / 1.5;
  // Quad 0: 内側垂直面 (matSlopeInner)
  pushQuad([p0[0], p0[1], zA], [p1[0], p1[1], zA], [p1[0], p1[1], zB], [p0[0], p0[1], zB],
    [uA, 0], [uA, hInner], [uB, hInner], [uB, 0], -side, 0, 0);
  // Quad 1: 45度斜面 (matSlopeFace)
  pushQuad([p1[0], p1[1], zA], [p2[0], p2[1], zA], [p2[0], p2[1], zB], [p1[0], p1[1], zB],
    [uA, 0], [uA, hSlope], [uB, hSlope], [uB, 0], -side * SLOPE_SIN, SLOPE_COS, 0);
  // Quad 2: 外側垂直面 (matSlopeWall)
  pushQuad([p2[0], p2[1], zA], [p3[0], p3[1], zA], [p3[0], p3[1], zB], [p2[0], p2[1], zB],
    [uA, hOuter], [uA, 0], [uB, 0], [uB, hOuter], side, 0, 0);
  // Quad 3: 底面 (matSlopeWall)
  pushQuad([p3[0], p3[1], zA], [p0[0], p0[1], zA], [p0[0], p0[1], zB], [p3[0], p3[1], zB],
    [uA, wBot], [uA, 0], [uB, 0], [uB, wBot], 0, -1, 0);
  // Quad 4: 奥側端面 z=zA (matSlopeWall)
  pushQuad([p0[0], p0[1], zA], [p3[0], p3[1], zA], [p2[0], p2[1], zA], [p1[0], p1[1], zA],
    [0, 0], [wBot, 0], [wBot, hOuter], [0, hInner], 0, 0, -1);
  // Quad 5: 手前側端面 z=zB (matSlopeWall)
  pushQuad([p0[0], p0[1], zB], [p1[0], p1[1], zB], [p2[0], p2[1], zB], [p3[0], p3[1], zB],
    [0, 0], [0, hInner], [wBot, hOuter], [wBot, 0], 0, 0, 1);
  var geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norms, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.addGroup(0, 6, 0);
  geo.addGroup(6, 6, 1);
  geo.addGroup(12, 24, 2);
  var m = new THREE.Mesh(geo, [matSlopeInner, matSlopeFace, matSlopeWall]);
  m.castShadow = true; m.receiveShadow = true;
  (parent || scene).add(m);
  var zMid = (zA + zB) / 2, zLen = zB - zA;
  // 上端と斜面下端の真鍮縁取り（外寄せで内面突出ゼロ・Z方向はみ出しゼロ）
  addBox(side * (SLOPE_TOP_X + VIS_WALL_OUT + 0.055), SLOPE_TOP_Y + 0.015, zMid,
    0.11, 0.05, zLen, matBrass, parent);
  addBox(side * (SLOPE_BASE_X + VIS_WALL_OUT + 0.0225), SLOPE_BASE_Y - 0.010, zMid,
    0.045, 0.024, zLen, matBrass, parent);
  // 斜面上端のガードフィン（描画基準 +VIS_WALL_OUT・Zはみ出しゼロ）
  addBox(side * (SLOPE_TOP_X + VIS_WALL_OUT + 0.06), SLOPE_TOP_Y + 0.38, zMid,
    0.12, 0.84, zLen, matSlopeWall, parent);
  addBox(side * (SLOPE_TOP_X + VIS_WALL_OUT + 0.06), SLOPE_TOP_Y + 0.82, zMid,
    0.15, 0.06, zLen, matBrass, parent);
  // 45度斜面の薄型インレイモールリブ（法線突出+0.002以内・sy=0.006で外側へ埋設）
  var ribMidX = side * ((SLOPE_BASE_X + VIS_WALL_OUT) + (SLOPE_TOP_X + VIS_WALL_OUT)) / 2 + side * 0.001 * SLOPE_SIN;
  var ribMidY = (SLOPE_BASE_Y + SLOPE_TOP_Y) / 2 - 0.001 * SLOPE_COS;
  for (var rz = SLOPE_Z0 + 0.38; rz < zB - 0.14; rz += 0.76) {
    if (rz < zA + 0.14) continue;
    var rib = addBox(ribMidX, ribMidY, rz, SLOPE_LEN * 0.94, 0.006, 0.036, matBrass, parent);
    rib.rotation.z = side * SLOPE_ANG;
  }
  // フレーム内側のネオンLEDライン（最高点 y<=2.60<=2.65 厳守・Zはみ出しゼロ）
  addBox(side * (SLOPE_TOP_X + VIS_WALL_OUT + 0.06), SLOPE_TOP_Y + 0.868, zMid,
    0.045, 0.036, zLen, side < 0 ? matNeon : matNeonPink, parent);
}
// 常設バンク（z∈[-4.55,-1.60]）
bankProfileMesh(-1, SLOPE_Z0, SLOPE_Z1, scene);
bankProfileMesh(1, SLOPE_Z0, SLOPE_Z1, scene);
// 固定壁／可動壁の境界（z=-1.60）固定側ガイドピラー＆収納スリット意匠（非コライダー）
[-1, 1].forEach(function (side) {
  var pz = SLOPE_Z1 - 0.065;
  addBox(side * (SLOPE_TOP_X + VIS_WALL_OUT + 0.14), 1.15, pz, 0.14, 2.86, 0.11, matSlopeWall);
  addBox(side * (SLOPE_TOP_X + VIS_WALL_OUT + 0.14), 2.60, pz, 0.17, 0.05, 0.13, matBrass);
  addBox(side * (SLOPE_TOP_X + VIS_WALL_OUT + 0.14), SLOPE_TOP_Y + 0.015, pz, 0.16, 0.05, 0.12, matBrass);
  addBox(side * (SLOPE_TOP_X + VIS_WALL_OUT + 0.06), 1.24, SLOPE_Z1 - 0.006, 0.06, 2.64, 0.012, matSlot);
  addBox(side * (SLOPE_TOP_X + VIS_WALL_OUT + 0.12), 1.24, SLOPE_Z1 - 0.007, 0.025, 2.68, 0.014, matBrass);
});
/* スキル「両壁」でせり上がる壁：z∈[-1.597,+1.500]（固定壁 z=-1.60 とのZ干渉を回避）。
   最高点 y<=2.65 厳守（WALL_DOWN_OFF=-2.85 格納で床下完全収納） */
var WALL_VISUAL_Z0 = WALL_Z0 + 0.003;
function makeSideWall(side) {
  var g = new THREE.Group(); scene.add(g);
  bankProfileMesh(side, WALL_VISUAL_Z0, WALL_Z1, g);
  g.position.y = WALL_DOWN_OFF;
  g.visible = false; // 通常時は両端なし（壁は見えない）
  return g;
}
var wallGroupL = makeSideWall(-1), wallGroupR = makeSideWall(1);
/* 幻影壁（Ver.2026-12-26-31）：物理壁のように弾かず、横落ちした
   コイン・珠・BOX・結晶を上段へワープ還元する紫〜青白い半透明の
   揺らめくカーテン。当たり判定は持たない（envを作らない）ため、
   物理壁と重なった側は物理壁が優先して弾き、隙間から横落ちした
   分だけが幻影壁に救出される。表示・不透明度は updateWalls が
   phantomAnim／simTime で駆動し、ポーズ中は揺らめきも止まる */
function makePhantomWall(side) {
  var mat = new THREE.MeshBasicMaterial({ color: 0x8f7bff, transparent: true,
    opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  var matEdge = new THREE.MeshBasicMaterial({ color: 0xd8f4ff, transparent: true,
    opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  var g = new THREE.Group();
  var zMid = (WALL_Z0 + WALL_Z1) / 2, zLen = WALL_Z1 - WALL_Z0;
  var curtain = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.72, zLen), mat);
  curtain.position.set(side * 2.72, 0.78, zMid);
  curtain.renderOrder = 5;
  g.add(curtain);
  // 上下の青白い縁と縦のリブで「幻影の膜」を読ませる
  [-0.06, 1.62].forEach(function (y) {
    var edge = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.06, zLen), matEdge);
    edge.position.set(side * 2.72, y, zMid);
    edge.renderOrder = 6;
    g.add(edge);
  });
  for (var rz = WALL_Z0 + 0.28; rz < WALL_Z1; rz += 0.52) {
    var rib = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.72, 0.045), matEdge);
    rib.position.set(side * 2.72, 0.78, rz);
    rib.renderOrder = 6;
    g.add(rib);
  }
  g.visible = false;
  scene.add(g);
  return { group: g, mat: mat, matEdge: matEdge };
}
var phantomWallL = makePhantomWall(-1), phantomWallR = makePhantomWall(1);
/* エリア5「大樹の根の突上げ」／エリア8「暗黒の引力」共有フロアFX（非コライダー・castShadow/receiveShadow=false） */
function makeTaperedTubeGeo(curve, tubularSegs, rBase, rTip, radialSegs) {
  var frames = curve.computeFrenetFrames(tubularSegs, false);
  var pos = [], idx = [];
  var p = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3();
  var i, j, t, rad, ang, cs, sn, rowA, rowB;
  for (i = 0; i <= tubularSegs; i++) {
    t = i / tubularSegs;
    curve.getPointAt(t, p);
    n.copy(frames.normals[i]);
    b.copy(frames.binormals[i]);
    rad = rTip + (rBase - rTip) * Math.pow(1 - t, 0.85);
    for (j = 0; j < radialSegs; j++) {
      ang = (j / radialSegs) * Math.PI * 2;
      cs = Math.cos(ang); sn = Math.sin(ang);
      pos.push(
        p.x + rad * (cs * n.x + sn * b.x),
        p.y + rad * (cs * n.y + sn * b.y),
        p.z + rad * (cs * n.z + sn * b.z)
      );
    }
  }
  for (i = 0; i < tubularSegs; i++) {
    rowA = i * radialSegs;
    rowB = (i + 1) * radialSegs;
    for (j = 0; j < radialSegs; j++) {
      var jNext = (j + 1) % radialSegs;
      idx.push(rowA + j, rowB + j, rowB + jNext);
      idx.push(rowA + j, rowB + jNext, rowA + jNext);
    }
  }
  var tipPt = curve.getPointAt(1);
  var tipIdx = (tubularSegs + 1) * radialSegs;
  pos.push(tipPt.x, tipPt.y + rTip * 1.4, tipPt.z);
  rowA = tubularSegs * radialSegs;
  for (j = 0; j < radialSegs; j++) {
    idx.push(rowA + j, tipIdx, rowA + ((j + 1) % radialSegs));
  }
  var geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
function makeRootSurgeGroup() {
  var g = new THREE.Group();
  var barkMat = new THREE.MeshLambertMaterial({ color: 0x432714, emissive: 0x10240e });
  var twigMat = new THREE.MeshLambertMaterial({ color: 0x56341a, emissive: 0x153114 });
  var vineMat = new THREE.MeshBasicMaterial({ color: 0x34f59a, transparent: true,
    opacity: 0.88, depthWrite: false });
  var crackMat = new THREE.MeshBasicMaterial({ color: 0x26e885, transparent: true,
    opacity: 0.68, depthWrite: false, side: THREE.DoubleSide });
  var specs = [
    { x:  0.04, z: -1.35, r: 0.082, h: 1.90, sx:  0.26, sz: -0.14, ry: 0.2 },
    { x: -0.68, z: -2.45, r: 0.076, h: 1.82, sx: -0.32, sz:  0.16, ry: 1.1 },
    { x:  0.72, z: -2.15, r: 0.074, h: 1.84, sx:  0.30, sz: -0.18, ry: 2.0 },
    { x: -0.96, z: -0.55, r: 0.068, h: 1.72, sx: -0.28, sz:  0.14, ry: 2.8 },
    { x:  0.94, z: -0.40, r: 0.068, h: 1.74, sx:  0.29, sz: -0.12, ry: 3.7 },
    { x: -0.36, z:  0.52, r: 0.060, h: 1.60, sx: -0.22, sz:  0.15, ry: 4.5 },
    { x:  0.42, z:  0.42, r: 0.062, h: 1.64, sx:  0.24, sz:  0.12, ry: 5.3 },
    { x: -0.18, z: -3.18, r: 0.070, h: 1.76, sx: -0.20, sz: -0.16, ry: 0.8 }
  ];
  var roots = [];
  for (var i = 0; i < specs.length; i++) {
    var sp = specs[i];
    var rg = new THREE.Group();
    rg.position.set(sp.x, 0, sp.z);
    rg.rotation.y = sp.ry;
    /* S字にうねりしなる細長い主根曲線（脱タケノコ） */
    var curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(sp.sx * 0.45, sp.h * 0.26, sp.sz * 0.40),
      new THREE.Vector3(-sp.sx * 0.35, sp.h * 0.56, -sp.sz * 0.35),
      new THREE.Vector3(sp.sx * 0.72, sp.h * 0.82, sp.sz * 0.55),
      new THREE.Vector3(sp.sx * 0.95, sp.h, sp.sz * 0.30)
    ]);
    var mainGeo = makeTaperedTubeGeo(curve, 14, sp.r, sp.r * 0.14, 7);
    var mainMesh = new THREE.Mesh(mainGeo, barkMat);
    mainMesh.castShadow = false; mainMesh.receiveShadow = false; mainMesh.renderOrder = 5;
    rg.add(mainMesh);
    /* 分岐する細い小枝（1〜2本） */
    var bTs = (i % 2 === 0) ? [0.42, 0.70] : [0.54];
    for (var bi = 0; bi < bTs.length; bi++) {
      var bt = bTs[bi];
      var bp0 = curve.getPointAt(bt);
      var bDir = (bi % 2 === 0 ? 1 : -1) * (sp.sx >= 0 ? 1 : -1);
      var bCurve = new THREE.CatmullRomCurve3([
        bp0.clone(),
        new THREE.Vector3(bp0.x + bDir * 0.16, bp0.y + sp.h * 0.12, bp0.z + (bi ? -0.10 : 0.12)),
        new THREE.Vector3(bp0.x + bDir * 0.30, bp0.y + sp.h * 0.22, bp0.z + (bi ? -0.16 : 0.18))
      ]);
      var twigMesh = new THREE.Mesh(makeTaperedTubeGeo(bCurve, 6, sp.r * 0.42, 0.005, 5), twigMat);
      twigMesh.castShadow = false; twigMesh.receiveShadow = false; twigMesh.renderOrder = 5;
      rg.add(twigMesh);
    }
    /* 主根に螺旋状に巻き付く細いエメラルド発光ツタ（水平リング廃止） */
    var vinePts = [];
    var vFrames = curve.computeFrenetFrames(18, false);
    for (var vi = 0; vi <= 18; vi++) {
      var vt = vi / 18;
      var vp = curve.getPointAt(vt);
      var vRad = (sp.r * 0.18 + sp.r * 0.92 * Math.pow(1 - vt, 0.85)) + 0.015;
      var vAng = vt * Math.PI * 5.2 + i * 1.1;
      var vn = vFrames.normals[vi], vb = vFrames.binormals[vi];
      vinePts.push(new THREE.Vector3(
        vp.x + vRad * (Math.cos(vAng) * vn.x + Math.sin(vAng) * vb.x),
        vp.y + vRad * (Math.cos(vAng) * vn.y + Math.sin(vAng) * vb.y),
        vp.z + vRad * (Math.cos(vAng) * vn.z + Math.sin(vAng) * vb.z)
      ));
    }
    var vineGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(vinePts), 18, 0.013, 5, false);
    var vineMesh = new THREE.Mesh(vineGeo, vineMat);
    vineMesh.castShadow = false; vineMesh.receiveShadow = false; vineMesh.renderOrder = 6;
    rg.add(vineMesh);
    /* 根元床面の暗緑〜エメラルド亀裂発光リング */
    var crackMesh = new THREE.Mesh(new THREE.RingGeometry(sp.r * 0.85, sp.r * 2.5, 14), crackMat);
    crackMesh.rotation.x = -Math.PI / 2;
    crackMesh.position.set(sp.x, 0.022, sp.z);
    crackMesh.castShadow = false; crackMesh.receiveShadow = false; crackMesh.renderOrder = 4;
    g.add(crackMesh);
    g.add(rg);
    roots.push({ node: rg, crack: crackMesh, baseH: sp.h, baseRy: sp.ry, phaseOff: i * 1.05 });
  }
  g.visible = false;
  scene.add(g);
  return { group: g, roots: roots, vineMat: vineMat, crackMat: crackMat };
}
function makeQuicksandGroup() {
  var g = new THREE.Group();
  var ringSpecs = [
    { r: 1.48, tube: 0.055, y: 0.28, color: 0xd99b26, speed:  1.8, opacity: 0.72 },
    { r: 1.02, tube: 0.048, y: 0.36, color: 0xf4c44e, speed: -2.4, opacity: 0.80 },
    { r: 0.58, tube: 0.042, y: 0.44, color: 0xffe58f, speed:  3.1, opacity: 0.85 }
  ];
  var rings = [];
  for (var i = 0; i < ringSpecs.length; i++) {
    var rs = ringSpecs[i];
    var pivot = new THREE.Group();
    pivot.position.set(0, rs.y, -1.35);
    var baseMat = new THREE.MeshBasicMaterial({ color: rs.color, transparent: true,
      opacity: rs.opacity * 0.48, depthWrite: false, side: THREE.DoubleSide });
    var arcMat = new THREE.MeshBasicMaterial({ color: rs.color, transparent: true,
      opacity: rs.opacity, depthWrite: false, side: THREE.DoubleSide });
    var fullRing = new THREE.Mesh(new THREE.TorusGeometry(rs.r, rs.tube * 0.72, 6, 28), baseMat);
    fullRing.rotation.x = Math.PI / 2;
    fullRing.castShadow = false; fullRing.receiveShadow = false; fullRing.renderOrder = 5;
    var arc1 = new THREE.Mesh(new THREE.TorusGeometry(rs.r, rs.tube, 6, 14, Math.PI * 0.72), arcMat);
    arc1.rotation.x = Math.PI / 2;
    arc1.castShadow = false; arc1.receiveShadow = false; arc1.renderOrder = 6;
    var arc2 = new THREE.Mesh(new THREE.TorusGeometry(rs.r, rs.tube, 6, 14, Math.PI * 0.72), arcMat);
    arc2.rotation.x = Math.PI / 2;
    arc2.rotation.z = Math.PI;
    arc2.castShadow = false; arc2.receiveShadow = false; arc2.renderOrder = 6;
    pivot.add(fullRing); pivot.add(arc1); pivot.add(arc2);
    g.add(pivot);
    rings.push({ node: pivot, baseY: rs.y, speed: rs.speed, baseMat: baseMat, arcMat: arcMat, baseOp: rs.opacity });
  }
  var streamGeo = new THREE.PlaneGeometry(0.24, 1.35);
  var streamXs = [-1.45, -0.88, -0.30, 0.30, 0.88, 1.45];
  var streams = [];
  for (var j = 0; j < streamXs.length; j++) {
    var smat = new THREE.MeshBasicMaterial({
      color: (j % 2 === 0) ? 0xf6c453 : 0xd98a1c,
      transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide
    });
    var sm = new THREE.Mesh(streamGeo, smat);
    sm.rotation.x = -Math.PI / 2;
    var baseY = 0.27 + (j % 3) * 0.055;
    sm.position.set(streamXs[j], baseY, -1.1);
    sm.castShadow = false; sm.receiveShadow = false; sm.renderOrder = 5;
    g.add(sm);
    streams.push({ mesh: sm, mat: smat, baseY: baseY, phaseOff: j * 0.17, speed: 3.1 + (j % 3) * 0.45 });
  }
  g.visible = false;
  scene.add(g);
  return { group: g, rings: rings, streams: streams };
}
function makeSkyGaleGroup() {
  var g = new THREE.Group();
  var coreGeo = new THREE.BoxGeometry(1.55, 0.045, 0.13);
  var haloGeo = new THREE.BoxGeometry(2.15, 0.024, 0.28);
  var streakSpecs = [
    { y: 0.95, z: -2.40, speed:  8.4, off: 0.05 },
    { y: 1.18, z: -1.35, speed:  9.8, off: 0.22 },
    { y: 1.42, z: -0.35, speed:  8.8, off: 0.41 },
    { y: 1.65, z:  0.65, speed: 10.4, off: 0.58 },
    { y: 1.88, z: -2.05, speed:  9.2, off: 0.74 },
    { y: 2.12, z: -0.95, speed: 11.0, off: 0.89 },
    { y: 2.34, z:  0.25, speed:  8.6, off: 0.33 },
    { y: 2.50, z: -1.75, speed: 10.1, off: 0.66 }
  ];
  var streaks = [];
  for (var i = 0; i < streakSpecs.length; i++) {
    var ss = streakSpecs[i];
    var sg = new THREE.Group();
    sg.position.set(0, ss.y, ss.z);
    var cMat = new THREE.MeshBasicMaterial({ color: 0xe6fbff, transparent: true, opacity: 0.84, depthWrite: false });
    var hMat = new THREE.MeshBasicMaterial({ color: 0x5edfff, transparent: true, opacity: 0.48, depthWrite: false });
    var core = new THREE.Mesh(coreGeo, cMat);
    core.castShadow = false; core.receiveShadow = false; core.renderOrder = 7;
    var halo = new THREE.Mesh(haloGeo, hMat);
    halo.castShadow = false; halo.receiveShadow = false; halo.renderOrder = 6;
    sg.add(halo); sg.add(core);
    g.add(sg);
    streaks.push({ node: sg, cMat: cMat, hMat: hMat, baseY: ss.y, speed: ss.speed, off: ss.off });
  }
  g.visible = false;
  scene.add(g);
  return { group: g, streaks: streaks };
}
function makeDarkMagnetGroup() {
  var g = new THREE.Group();
  var stripMat = new THREE.MeshBasicMaterial({ color: 0x6a1fd0, transparent: true,
    opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  var edgeMat = new THREE.MeshBasicMaterial({ color: 0xd04dff, transparent: true,
    opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  var strip = new THREE.Mesh(new THREE.PlaneGeometry(2.20, 5.60), stripMat);
  strip.rotation.x = -Math.PI / 2;
  strip.position.set(-1.65, 0.015, -1.55);
  strip.castShadow = false; strip.receiveShadow = false; strip.renderOrder = 3;
  var edge = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 5.60), edgeMat);
  edge.rotation.x = -Math.PI / 2;
  edge.position.set(-2.60, 0.019, -1.55);
  edge.castShadow = false; edge.receiveShadow = false; edge.renderOrder = 4;
  g.add(strip); g.add(edge);
  g.visible = false;
  scene.add(g);
  return { group: g, strip: strip, edge: edge, stripMat: stripMat, edgeMat: edgeMat };
}
function makeSnowBankGroup() {
  var g = new THREE.Group();
  var snowMat = new THREE.MeshLambertMaterial({ color: 0xf4fbff, emissive: 0x2a4a66, transparent: true, opacity: 0.96 });
  var blueMat = new THREE.MeshLambertMaterial({ color: 0xcfeaff, emissive: 0x1c3a55, transparent: true, opacity: 0.92 });
  var mounds = [];
  for (var i = 0; i < 13; i++) {
    var x = -2.55 + i * 0.425;
    var r = 0.30 + ((i * 37) % 5) * 0.035;
    var m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), i % 2 ? blueMat : snowMat);
    m.position.set(x, 0.02, 1.38 + ((i * 29) % 3 - 1) * 0.035);
    m.scale.set(1.25, 0.52, 0.72);
    m.castShadow = false; m.receiveShadow = false; m.renderOrder = 5;
    g.add(m); mounds.push({ node: m, baseY: 0.52, phaseOff: i * 0.7 });
  }
  g.visible = false; scene.add(g);
  return { group: g, mounds: mounds, snowMat: snowMat, blueMat: blueMat };
}
var snowBankGroup = makeSnowBankGroup();
var rootSurgeGroup = makeRootSurgeGroup();
var quicksandGroup = makeQuicksandGroup();
var skyGaleGroup = makeSkyGaleGroup();
var darkMagnetGroup = makeDarkMagnetGroup();

/* コインの見た目 */
function coinFaceTex(base, ring, emblem) {
  return canvasTex(256, 256, function (g, w, h) {
    var grad = g.createRadialGradient(108,100,20,128,128,128);
    grad.addColorStop(0, base[0]); grad.addColorStop(0.75, base[1]); grad.addColorStop(1, base[2]);
    g.fillStyle = grad; g.fillRect(0,0,w,h);
    g.strokeStyle = ring; g.lineWidth = 7;
    g.beginPath(); g.arc(128,128,112,0,Math.PI*2); g.stroke();
    g.lineWidth = 3;
    g.beginPath(); g.arc(128,128,92,0,Math.PI*2); g.stroke();
    for (var i=0;i<24;i++) {
      var a=i/24*Math.PI*2;
      g.fillStyle = ring;
      g.beginPath(); g.arc(128+Math.cos(a)*102, 128+Math.sin(a)*102, 3.4, 0, Math.PI*2); g.fill();
    }
    g.fillStyle = emblem; g.strokeStyle = emblem;
    g.beginPath(); // 星型の紋章
    for (var k=0;k<10;k++) {
      var aa = -Math.PI/2 + k*Math.PI/5, rr = k%2 ? 30 : 62;
      var x = 128+Math.cos(aa)*rr, y = 128+Math.sin(aa)*rr;
      if (k===0) g.moveTo(x,y); else g.lineTo(x,y);
    }
    g.closePath(); g.fill();
    g.beginPath(); g.arc(128,128,15,0,Math.PI*2);
    g.fillStyle = base[1]; g.fill();
  });
}
function coinSideTex(color) {
  var t = canvasTex(128, 32, function (g, w, h) {
    g.fillStyle = color; g.fillRect(0,0,w,h);
    for (var x=0;x<w;x+=6) {
      g.fillStyle = "rgba(0,0,0,0.42)"; g.fillRect(x,0,2.4,h);
      g.fillStyle = "rgba(255,255,255,0.30)"; g.fillRect(x+3,0,1.4,h);
    }
    g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(0,0,w,3); g.fillRect(0,h-3,w,3);
  });
  t.wrapS = THREE.RepeatWrapping; t.repeat.set(4,1); // 全周で約85本のギザギザ
  return t;
}
/* 翠龍貨の仮面：銀貨画像の読み込み前／失敗時も星紋章にはせず、
   翡翠の金属地に彫刻風の弧・鱗・縁ハイライトを描く。画像が
   読めた場合は下の色変換で銀貨と同一の龍レリーフへ差し替える。 */
function emeraldCoinFaceTex() {
  return canvasTex(256, 256, function (g) {
    var grad = g.createRadialGradient(96, 84, 16, 128, 128, 132);
    grad.addColorStop(0, "#c9ffe0");
    grad.addColorStop(0.34, "#4ed69a");
    grad.addColorStop(0.68, "#0d9862");
    grad.addColorStop(1, "#045636");
    g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
    function ring(r, color, width) {
      g.strokeStyle = color; g.lineWidth = width;
      g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.stroke();
    }
    ring(116, "rgba(3,55,35,0.72)", 7);
    ring(111, "rgba(220,255,235,0.82)", 3);
    ring(94, "rgba(4,72,45,0.58)", 4);
    ring(90, "rgba(190,255,218,0.55)", 2);
    for (var i = 0; i < 36; i++) {
      var a = i / 36 * Math.PI * 2;
      var x = 128 + Math.cos(a) * 101, y = 128 + Math.sin(a) * 101;
      g.fillStyle = "rgba(4,66,41,0.72)";
      g.beginPath(); g.arc(x + 1, y + 1, 3.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(225,255,238,0.92)";
      g.beginPath(); g.arc(x, y, 2.7, 0, Math.PI * 2); g.fill();
    }
    g.lineCap = "round";
    for (var s = 0; s < 5; s++) {
      g.strokeStyle = "rgba(3,58,37,0.62)";
      g.lineWidth = 7 - s * 0.55;
      g.beginPath();
      g.arc(128, 140, 58 - s * 8,
        Math.PI * (0.18 + s * 0.05), Math.PI * (1.42 - s * 0.04));
      g.stroke();
      g.strokeStyle = "rgba(205,255,226,0.58)";
      g.lineWidth = 2.2;
      g.beginPath();
      g.arc(126, 137, 58 - s * 8,
        Math.PI * (0.20 + s * 0.05), Math.PI * (1.38 - s * 0.04));
      g.stroke();
    }
    g.strokeStyle = "rgba(3,58,37,0.66)"; g.lineWidth = 8;
    g.beginPath();
    g.moveTo(88, 164);
    g.bezierCurveTo(112, 96, 142, 82, 178, 72);
    g.bezierCurveTo(158, 104, 151, 128, 164, 166);
    g.stroke();
    g.strokeStyle = "rgba(215,255,232,0.72)"; g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(86, 160);
    g.bezierCurveTo(110, 94, 140, 79, 174, 69);
    g.stroke();
  });
}
function emeraldTextureFromSilver(img) {
  var w = img.naturalWidth || 256, h = img.naturalHeight || 256;
  var cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  var g = cv.getContext("2d");
  g.drawImage(img, 0, 0);
  var data = g.getImageData(0, 0, w, h);
  var px = data.data;
  var stops = [
    [0.00, 2, 43, 29], [0.24, 5, 84, 52],
    [0.46, 10, 132, 79], [0.66, 27, 181, 112],
    [0.82, 91, 226, 158], [0.94, 178, 250, 205],
    [1.00, 238, 255, 244]
  ];
  for (var i = 0; i < px.length; i += 4) {
    var lum = (0.2126 * px[i] + 0.7152 * px[i + 1] +
      0.0722 * px[i + 2]) / 255;
    lum = Math.pow(Math.max(0, Math.min(1, lum)), 0.92);
    var lo = stops[0], hi = stops[stops.length - 1];
    for (var s = 1; s < stops.length; s++) {
      if (lum <= stops[s][0]) { lo = stops[s - 1]; hi = stops[s]; break; }
    }
    var span = Math.max(0.0001, hi[0] - lo[0]);
    var t = Math.max(0, Math.min(1, (lum - lo[0]) / span));
    px[i] = lo[1] + (hi[1] - lo[1]) * t;
    px[i + 1] = lo[2] + (hi[2] - lo[2]) * t;
    px[i + 2] = lo[3] + (hi[3] - lo[3]) * t;
  }
  g.putImageData(data, 0, 0);
  var cx = w / 2, cy = h / 2, r = Math.min(w, h) / 2;
  g.strokeStyle = "rgba(224,255,238,0.62)";
  g.lineWidth = Math.max(2, r * 0.018);
  g.beginPath(); g.arc(cx, cy, r * 0.965, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = "rgba(3,58,37,0.42)";
  g.lineWidth = Math.max(1.5, r * 0.012);
  g.beginPath(); g.arc(cx, cy, r * 0.905, 0, Math.PI * 2); g.stroke();
  var sheen = g.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0, "rgba(255,255,255,0.16)");
  sheen.addColorStop(0.42, "rgba(255,255,255,0)");
  sheen.addColorStop(1, "rgba(0,45,28,0.14)");
  g.fillStyle = sheen; g.fillRect(0, 0, w, h);
  var tex = new THREE.CanvasTexture(cv);
  if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
var coinMats = {}, coinFaceMats = {};
function makeCoinMats(key, base, ring, emblem, side, tint) {
  var sideTex = coinSideTex(side);
  /* 表面（表裏の円面）はライティングに依存しない材質にする。
     PCブラウザの一部GPU/ドライバでは、写真テクスチャ＋標準材質の
     組み合わせで上面だけ真っ黒に沈む症状が、金属度低下・bump除去・
     emissive・影調整でも直らなかった（ふちの側面や台・Boxの
     canvasテクスチャは同じ環境で正常に映る）。浮き彫りの陰影は
     画像自体に焼き込まれているので、無照明でも銀のレリーフとして
     読める。側面は従来通り標準材質で陰影を付ける */
  var face = new THREE.MeshBasicMaterial({
    map: key === "emerald" ? emeraldCoinFaceTex() :
      coinFaceTex(base, ring, emblem),
    color:tint, fog:false });
  var sideM = new THREE.MeshStandardMaterial({ map:sideTex, bumpMap:sideTex,
    bumpScale:0.02, roughness:0.38, metalness:0.45 });
  coinMats[key] = [sideM, face, face];
  coinFaceMats[key] = face;
}
// 通常コインはすべて銀。翠龍貨は同じ龍レリーフを翡翠色へ変換する
makeCoinMats("silver", ["#f4f6f8","#c9d1d9","#8d99a6"], "#7e8b99", "#9fb0c0", "#b8c2cc", 0xffffff);
makeCoinMats("emerald", ["#c9ffe0","#25b878","#045636"], "#d7ffe4", "#064e32", "#0b7a4b", 0xffffff);
/* 銀ドラゴンの浮き彫り画像を読み込んで表裏に貼る。
   読み込み前／失敗時は上の描画テクスチャのまま表示される */
(function loadCoinFaces() {
  /* 写真をそのままテクスチャにせず、いったんcanvasへ描き写してから
     CanvasTextureにする。台・Box・コイン側面のcanvasテクスチャは
     症状の出るPCブラウザでも正常に映っており、同じ経路に揃える。
     自前ミップマップ（tex.mipmaps）も使わない：確保だけされて
     中身が転送されないと、真っ黒なまま「完成したテクスチャ」に
     なる経路を避ける。縮小は通常のミップマップ生成に任せる */
  var img = new Image();
  img.onload = function () {
    var cv = document.createElement("canvas");
    cv.width = img.naturalWidth || 512;
    cv.height = img.naturalHeight || 512;
    cv.getContext("2d").drawImage(img, 0, 0);
    var tex = new THREE.CanvasTexture(cv);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    coinFaceMats.silver.map = tex;
    coinFaceMats.silver.needsUpdate = true;
    coinFaceMats.emerald.map = emeraldTextureFromSilver(img);
    coinFaceMats.emerald.needsUpdate = true;
  };
  img.src = "assets/coin-silver.webp";
})();

var coinGeo = new THREE.CylinderGeometry(COIN_R, COIN_R, 1, 36);
/* 三日月マーク：外円から右上へずらした内円をくり抜いた形を、
   2つの円弧（外周を左回り＋内周を戻る）で1つの輪郭として描く */
function drawCrescent(g, cx, cy, r, cutDx, cutDy, cutR) {
  var ix = cx + cutDx, iy = cy + cutDy;
  var dx = ix - cx, dy = iy - cy, d = Math.hypot(dx, dy);
  var a = (r * r - cutR * cutR + d * d) / (2 * d);
  var h = Math.sqrt(Math.max(0, r * r - a * a));
  var px = cx + a * dx / d, py = cy + a * dy / d;
  var ax = px - h * dy / d, ay = py + h * dx / d; // 下側の交点
  var bx = px + h * dy / d, by = py - h * dx / d; // 上側の交点
  g.beginPath();
  g.arc(cx, cy, r, Math.atan2(ay - cy, ax - cx),
        Math.atan2(by - cy, bx - cx), false); // 外周（左側を通る）
  g.arc(ix, iy, cutR, Math.atan2(by - iy, bx - ix),
        Math.atan2(ay - iy, ax - ix), true);  // 内周（戻る）
  g.closePath(); g.fill(); g.stroke();
}
var boxTex = canvasTex(256, 256, function (g) {
  var grad = g.createLinearGradient(0,0,0,256);
  grad.addColorStop(0,"#ffb03a"); grad.addColorStop(1,"#e07b12");
  g.fillStyle = grad; g.fillRect(0,0,256,256);
  g.strokeStyle = "#ffd75e"; g.lineWidth = 12; g.strokeRect(12,12,232,232);
  g.strokeStyle = "#8a4d08"; g.lineWidth = 4; g.strokeRect(24,24,208,208);
  // 三日月
  g.fillStyle = "#ffe95e"; g.strokeStyle = "#8a4d08"; g.lineWidth = 6;
  g.lineJoin = "round";
  drawCrescent(g, 122, 128, 80, 40, -22, 66);
  // 四隅の鋲
  g.fillStyle = "#fff3cf";
  [[34,34],[222,34],[34,222],[222,222]].forEach(function (pt) {
    g.beginPath(); g.arc(pt[0], pt[1], 7, 0, Math.PI*2); g.fill();
  });
});
/* 上面は蓋デザインにする。全6面が同じ三日月面だと、俯瞰で上面と
   前面が並んで「BOXが2個縦積み」に見えてしまうため */
var boxTopTex = canvasTex(256, 256, function (g) {
  var grad = g.createLinearGradient(0,0,256,256);
  grad.addColorStop(0,"#c96a10"); grad.addColorStop(1,"#9a4d08");
  g.fillStyle = grad; g.fillRect(0,0,256,256);
  g.strokeStyle = "#ffd75e"; g.lineWidth = 14; g.strokeRect(14,14,228,228);
  g.strokeStyle = "#6e3806"; g.lineWidth = 5; g.strokeRect(34,34,188,188);
  g.fillStyle = "#8a4d08";
  g.beginPath(); g.arc(128,128,44,0,Math.PI*2); g.fill();
  g.strokeStyle = "#ffe95e"; g.lineWidth = 6;
  g.beginPath(); g.arc(128,128,44,0,Math.PI*2); g.stroke();
  g.fillStyle = "#ffe95e"; g.strokeStyle = "#8a4d08"; g.lineWidth = 3;
  g.lineJoin = "round";
  drawCrescent(g, 126, 128, 30, 15, -8, 25); // 蓋の中央に小さな三日月
});
var boxSideMat = new THREE.MeshStandardMaterial({ map:boxTex, roughness:0.55, metalness:0.1 });
var boxTopMat = new THREE.MeshStandardMaterial({ map:boxTopTex, roughness:0.6, metalness:0.1 });
/* 面順 +x,-x,+y(上面),-y,+z,-z */
var boxMat = [boxSideMat, boxSideMat, boxTopMat, boxTopMat, boxSideMat, boxSideMat];
var boxGeo = THREE.RoundedBoxGeometry
  ? new THREE.RoundedBoxGeometry(SKILL_BOX_SIZE,SKILL_BOX_SIZE,SKILL_BOX_SIZE,3,0.07)
  : new THREE.BoxGeometry(SKILL_BOX_SIZE,SKILL_BOX_SIZE,SKILL_BOX_SIZE);
  // 横幅・高さ・奥行きともコイン直径1.0よりほんの少し小さい0.92
/* 覚醒の結晶（ソロPTM専用・新規素材なし）：輝く多面体＋白い芯＋金の環。
   物理はBox扱い（kind:"box"＋isCrystal）でスキルBOX同等の軽量・低摩擦。
   見た目より少し小さい半幅で、コインの押し圧で素直に前へ滑る */
var CRYSTAL_HALF = [0.36, 0.44, 0.36];
var crystalGeo = new THREE.OctahedronGeometry(0.40, 0);
var crystalCoreGeo = new THREE.OctahedronGeometry(0.20, 0);
var crystalRingGeo = new THREE.TorusGeometry(0.47, 0.035, 10, 36);
var crystalMat = new THREE.MeshStandardMaterial({
  color: 0x7ce8ff, emissive: 0x1e9fd8, emissiveIntensity: 0.85,
  roughness: 0.15, metalness: 0.1, flatShading: true,
  transparent: true, opacity: 0.94 });
var crystalCoreMat = new THREE.MeshStandardMaterial({
  color: 0xffffff, emissive: 0xbdf3ff, emissiveIntensity: 1.4,
  roughness: 0.2, flatShading: true });
var crystalRingMat = new THREE.MeshStandardMaterial({
  color: 0xf2c94c, emissive: 0x8a5a08, emissiveIntensity: 0.55,
  roughness: 0.3, metalness: 0.75 });

/* ？珠の見た目：「？」の入った球体。蒼が通常、紅がレア、金は黄金光沢の激レア。
   他の3箇所（GET演出・ヘッダー・リザルト）とパレットを統一し、
   濃紺の輪郭（背面ハル）＋球体グラデーション＋内側リム光＋
   左上のツヤ（視点固定シェーダー）＋中央の太い白「？」（チューブ描画）
   で、コインの山の上でも一目で目を引くようにする。
   外殻は半透明で、中の「？」が透けて見える */
var ballGeo = new THREE.SphereGeometry(BALL_R, 44, 30);
function ballColorVec(hex) { // sRGB値をそのままシェーダーへ（CSSの色と揃える）
  return new THREE.Vector3(((hex >> 16) & 255) / 255,
    ((hex >> 8) & 255) / 255, (hex & 255) / 255);
}
function makeBallShellMat(pal) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      cEdge: { value: ballColorVec(pal.edge) },
      cMid: { value: ballColorVec(pal.mid) },
      cBody: { value: ballColorVec(pal.body) },
      cLight: { value: ballColorVec(pal.light) },
      cCore: { value: ballColorVec(pal.core) },
      cRim: { value: ballColorVec(pal.rim) }
    },
    vertexShader: [
      "varying vec3 vNormal; varying vec3 vViewDir;",
      "void main() {",
      "  vec4 mv = modelViewMatrix * vec4(position, 1.0);",
      "  vNormal = normalMatrix * normal;",
      "  vViewDir = -mv.xyz;",
      "  gl_Position = projectionMatrix * mv;",
      "}"
    ].join("\n"),
    fragmentShader: [
      "uniform vec3 cEdge; uniform vec3 cMid; uniform vec3 cBody;",
      "uniform vec3 cLight; uniform vec3 cCore; uniform vec3 cRim;",
      "varying vec3 vNormal; varying vec3 vViewDir;",
      "void main() {",
      "  vec3 N = normalize(vNormal);",
      "  vec3 V = normalize(vViewDir);",
      "  float ndv = clamp(dot(N, V), 0.0, 1.0);",
      "  float t = 1.0 - ndv; // 0=中央, 1=輪郭",
      // 球体グラデーション：淡いコア→本体→外縁の鮮やかな色
      "  vec3 col = mix(cLight, cCore, pow(ndv, 6.0) * 0.55);",
      "  col = mix(col, cBody, smoothstep(0.16, 0.55, t));",
      "  col = mix(col, cMid, smoothstep(0.52, 0.84, t));",
      "  col = mix(col, cEdge, smoothstep(0.82, 1.0, t));",
      // 輪郭のすぐ内側の逆光リム
      "  float rim = smoothstep(0.60, 0.86, t) * (1.0 - smoothstep(0.90, 1.0, t));",
      "  col += cRim * rim * 0.50;",
      // 上からの柔らかい光と下側の陰影
      "  col *= 0.93 + 0.10 * max(N.y, 0.0);",
      // 左上（10〜11時）のツヤハイライト：視点固定で常に同じ位置
      "  vec3 L = normalize(vec3(-0.48, 0.62, 0.72));",
      "  vec3 H = normalize(L + V);",
      "  float spec = pow(max(dot(N, H), 0.0), 90.0) * 1.05",
      "             + pow(max(dot(N, H), 0.0), 18.0) * 0.26;",
      "  col += vec3(1.0) * spec;",
      // 中央は透けて「？」が見え、輪郭ほど不透明でクッキリする
      "  float alpha = mix(0.40, 0.94, smoothstep(0.05, 0.95, t));",
      "  alpha = clamp(alpha + spec * 0.55, 0.0, 1.0);",
      "  gl_FragColor = vec4(col, alpha);",
      "}"
    ].join("\n")
  });
}
var BALL_PALETTES = D.BALL_PALETTES;
var ballMats = {};
["blue", "red", "gold"].forEach(function (color) {
  var pal = BALL_PALETTES[color];
  ballMats[color] = {
    shell: makeBallShellMat(pal),
    mark: new THREE.MeshStandardMaterial({
      color: pal.mark, emissive: pal.markGlow,
      emissiveIntensity: color === "gold" ? 1.2 : color === "red" ? 1.0 : 0.85, roughness: 0.3
    })
  };
});
/* 輪郭：少し大きい球の背面だけを濃紺で描く背面ハル。
   直径比で約2.75%の輪郭線になる */
var ballOutlineMat = new THREE.MeshBasicMaterial({
  color: 0x101a33, side: THREE.BackSide });
/* 中央の「？」：丸いチューブ＋点の球で描く太丸マーク。
   少しだけ（約-4°）傾けてポップにし、奥行きは平たく潰す */
var ballMarkGeos = (function () {
  var pts = [[-0.17,0.24],[-0.16,0.36],[-0.03,0.44],[0.12,0.42],
             [0.21,0.30],[0.19,0.15],[0.07,0.04],[0.0,-0.06],[0.0,-0.18]]
    .map(function (pt) { return new THREE.Vector3(pt[0], pt[1], 0); });
  var curve = new THREE.CatmullRomCurve3(pts);
  return {
    tube: new THREE.TubeGeometry(curve, 72, 0.088, 16, false),
    cap: new THREE.SphereGeometry(0.088, 20, 14),
    dot: new THREE.SphereGeometry(0.105, 22, 16),
    start: pts[0], end: pts[pts.length - 1]
  };
})();
function makeBallMark(color) {
  var mark = new THREE.Group();
  var tube = new THREE.Mesh(ballMarkGeos.tube, ballMats[color].mark);
  mark.add(tube);
  [ballMarkGeos.start, ballMarkGeos.end].forEach(function (pt) {
    var cap = new THREE.Mesh(ballMarkGeos.cap, ballMats[color].mark);
    cap.position.copy(pt);
    mark.add(cap);
  });
  var dot = new THREE.Mesh(ballMarkGeos.dot, ballMats[color].mark);
  dot.position.set(0, -0.37, 0);
  mark.add(dot);
  mark.scale.set(1, 1, 0.6);
  mark.rotation.z = -0.07; // 約-4°
  mark.renderOrder = 3;
  mark.traverse(function (o) { o.renderOrder = 3; });
  return mark;
}

/* 落下位置ガイド */
var guide = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 36),
  new THREE.MeshBasicMaterial({ color:0x7df9ff, transparent:true, opacity:0.9, side:THREE.DoubleSide, depthWrite:false }));
var guideInner = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.22, 24),
  new THREE.MeshBasicMaterial({ color:0xffe95e, transparent:true, opacity:0.9, side:THREE.DoubleSide, depthWrite:false }));
guide.add(guideInner); guideInner.position.set(0, 0, 0.01); // 親リングの面内に重ねる
guide.rotation.x = -Math.PI/2; guide.position.set(0, shelfTop()+0.03, DROP_Z);
guide.visible = false; scene.add(guide);

/* 獄炎引力・炎コアの見た目：赤・橙に燃える球殻＋渦リング＋中心コア。
   位置・転がり回転は syncMeshes がコア状態へ同期する（ポーズ中は凍結） */
(function buildMagnetFx() {
  var group = new THREE.Group();
  var disc = new THREE.Mesh(new THREE.SphereGeometry(0.92, 36, 24),
    new THREE.MeshBasicMaterial({ color: 0xff5722, transparent: true,
      opacity: 0.10, side: THREE.DoubleSide, depthWrite: false }));
  group.add(disc);
  var rings = [];
  [[0.55, 0xff7043, 1.15], [0.78, 0xff9800, 1.35], [0.94, 0xffcc80, 0.95]]
    .forEach(function (spec) {
      var ring = new THREE.Mesh(
        new THREE.TorusGeometry(spec[0], 0.026, 10, 56),
        new THREE.MeshBasicMaterial({ color: spec[1], transparent: true,
          opacity: 0.82, depthWrite: false }));
      ring.rotation.x = spec[2];
      group.add(ring); rings.push(ring);
    });
  var coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.30, 24, 18),
    new THREE.MeshBasicMaterial({ color: 0xd84315, transparent: true,
      opacity: 0.78, depthWrite: false }));
  group.add(coreMesh);
  var inner = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 14),
    new THREE.MeshBasicMaterial({ color: 0xffe082, transparent: true,
      opacity: 0.95, depthWrite: false }));
  group.add(inner);
  group.visible = false;
  scene.add(group);
  magnetFx = { group: group, rings: rings, core: coreMesh, inner: inner, disc: disc };
})();

/* ================= 配置・投入 ================= */
function spawnCoin(x, y, z, tilt, color) {
  var coinColor = color === "emerald" ? "emerald" : "silver";
  var mesh = new THREE.Mesh(coinGeo, coinMats[coinColor]);
  mesh.castShadow = true; mesh.receiveShadow = true;
  scene.add(mesh);
  var q = tilt
    ? qMul(qFromAxisAngle(1,0,0,(Math.random()-0.5)*tilt),
           qFromAxisAngle(0,0,1,(Math.random()-0.5)*tilt))
    : qFromAxisAngle(0,1,0, Math.random()*Math.PI*2);
  var b = makeBody("coin", x, y, z, q, mesh, coinColor);
  b.color = coinColor;
  return b;
}
function spawnBox(x, y, z) {
  var mesh = new THREE.Mesh(boxGeo, boxMat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  scene.add(mesh);
  return makeBody("box", x, y, z, qFromAxisAngle(0,1,0,(Math.random()-0.5)*0.12), mesh, "box");
}
function spawnCrystal(x, y, z) {
  var group = new THREE.Group();
  var outer = new THREE.Mesh(crystalGeo, crystalMat);
  outer.scale.set(1, 1.3, 1); // 縦長の多面体
  outer.castShadow = true;
  group.add(outer);
  var core = new THREE.Mesh(crystalCoreGeo, crystalCoreMat);
  core.scale.set(1, 1.35, 1);
  group.add(core);
  var ring = new THREE.Mesh(crystalRingGeo, crystalRingMat);
  ring.rotation.x = Math.PI / 2.35; // 斜めに巻く金の環
  ring.castShadow = true;
  group.add(ring);
  scene.add(group);
  var b = makeBody("box", x, y, z,
    qFromAxisAngle(0, 1, 0, (Math.random() - 0.5) * 0.5), group, "crystal");
  b.isCrystal = true;
  b.half = CRYSTAL_HALF.slice();
  refreshShape(b);
  return b;
}
function spawnBall(color, x, y, z) {
  if (!ballMats[color]) color = "blue"; // 旧セーブ等の未知色は蒼珠へ
  var group = new THREE.Group();
  var outline = new THREE.Mesh(ballGeo, ballOutlineMat);
  outline.scale.setScalar(1.055); // 直径の約2.75%の濃紺輪郭
  outline.renderOrder = 1;
  group.add(outline);
  group.add(makeBallMark(color));
  var shell = new THREE.Mesh(ballGeo, ballMats[color].shell);
  shell.renderOrder = 4;
  shell.castShadow = true; // 丸い影で台の上にあることが分かる
  group.add(shell);
  scene.add(group);
  // 出現時は「？」がカメラ側を向く姿勢（少し俯瞰に合わせて手前へ倒す）
  var b = makeBody("ball", x, y, z,
    qMul(qFromAxisAngle(1, 0, 0, -0.38), qFromAxisAngle(0, 0, 1, -0.07)),
    group, color);
  b.ballColor = color;
  return b;
}

function clearBodies() {
  clearMagnetCore();
  bodies.forEach(function (b) { scene.remove(b.mesh); });
  bodies.length = 0;
}
/* 緊急CLEAR開始時だけ、銀・BOX・珠・爆弾・結晶・回収ゴーストを
   含む盤面残骸を一掃する。通常クリア一掃や塔の回収には使わない。 */
function clearBoardBodiesForClear() {
  var removed = bodies.length;
  clearBodies();
  return removed;
}
/* 露出した下段盤面の中央〜やや奥へ、X・Zを広くランダム散布して
   翠龍貨を落とす。中心寄りの半径分布で自然なピラミッド山にし、
   手前縁（z=1.50）から十分離してポケット溢れを抑える。
   初期傾き±約11度と着地時の微角速度で、水平固定の垂直タワーや
   地面への垂直突き刺さりを防ぐ。物理値・ソルバ・MAX_COINS判定は
   既存経路のまま。 */
function spawnEmeraldRewardCoin(index, total) {
  var angle = Math.random() * Math.PI * 2;
  var radius = Math.pow(Math.random(), 0.72) * 1.72;
  var x = Math.max(-1.82, Math.min(1.82,
    Math.cos(angle) * radius * 1.05));
  var z = Math.max(-1.48, Math.min(0.12,
    -0.68 + Math.sin(angle) * radius * 0.62));
  var y = 3.05 + Math.random() * 0.55;
  var vy = -(1.65 + Math.random() * 0.55);
  var landW = [(Math.random() - 0.5) * 1.8,
    (Math.random() - 0.5) * 1.2,
    (Math.random() - 0.5) * 1.8];
  var b = spawnDroppedCoin(x, z, y, vy, "emerald", {
    tiltRad: 0.40, landAngularVelocity: landW
  });
  if (b) {
    b.rewardVisual = true;
    b.rewardSpawnX = x; b.rewardSpawnZ = z;
    b.rewardSpawnIndex = index; b.rewardSpawnTotal = total;
  }
  return b;
}
/* 初期配置（本家風・5レーン整列グリッド＋コイン束スタック）。
   千鳥・薄敷き配置を廃止し、上段・下段とも5レーン
   C5=[-2.04,-1.02,0,1.02,2.04] の左右対称グリッドへ、2〜5枚重ねの
   コイン束をビシッと整列させる。位置ズレ（jitter）0・初期傾き
   （tilt）0・束の間隔 P.thick+0.002 で積み、settlePile 後も
   円柱状に静止する。初期合計は35〜38枚（BOX・結晶除く。
   従来40〜50枚から約4割減の35〜42枚帯へ調整。MAX_COINS=160考慮）。
   手前列は1枚（空きレーンあり）の薄層にし、主役レーンには
   奥列→中列→手前列の押し出し導線を繋げる（開幕の最初の
   押し出しで手前列が一気に大量落下してWAVE 1の敵を瞬殺せず、
   投入で中列の束が押し出されて気持ちよく崩れる配分）。
   コインの確定物理値（厚み0.15・重さ×1.00・摩擦1.10・着地
   ピタッと0・速さ×0.60・前後1.70・横傾斜0.03）は一切変えず、
   初期配置の座標・束の高さだけの刷新。
   - 上段（プッシャー上面）：中心z=-3.96の1列整列
     （前縁-3.46。引っ込み時の前面エッジz=-3.30より十分奥）。
     計8〜9枚の左右対称束（フォーメーション別 UPPER_STACKS）。
     開始位相は引っ込み切った静止点
     （pusherPhase=-π/2・初速0・オフセット-0.30）で、無操作中は
     上段初期コインをプッシャーと一体往復させるガード
     （pinInitialUpper）により慣性落下を完全ゼロにする。
     前寄り配置（旧z=-3.56の2段目）は廃止
   - 下段：奥列・中列・手前列の3列×5レーン。最奥列中心z=-1.04
     （後縁z=-1.54＝プッシャー最大前進位置z=-1.60の手前で、
     無操作時に前面と干渉しない）。手前ライン frontZ は難易度・
     PTM階層別（初級1.00／中級0.94／上級0.88、PTMは深層ほど
     奥へ）。行間隔を0.93〜1.02に保ち、束同士が大きく重なって
     settleで崩れるのを防ぐ。無操作3往復（約15秒）で上段
     こぼれ・手前落下・横落ちすべて0枚、投入3〜6発前後
     （初級早め・上級／深層は手応えあり）で崩れて落ち始める
     位置へ、ヘッドレス物理検証でチューニングした
   - 束フォーメーション（奥列／中列／手前列・左右対称。
     手前列は1枚（空きレーンあり）の薄層、主役レーンは
     奥→中→手前の導線を繋げる。最外レーンは横傾斜の崩れ防止に
     最大3枚）：
     エリア1 王道スクエア（中列中央4枚・奥列全レーン3枚の土台・
     手前L2〜L4のみ1枚）／
     エリア2 V字（両翼L1・L5と中央L3が2〜3枚柱、L2・L4は
     薄め／空き）／
     エリア3 市松（2〜3枚束と1枚をチェッカー状に、手前は
     L1・L3・L5のみ1枚）／
     エリア4 雪晶（中列中央4枚＋L2・L4が2枚、端は控えめ・
     手前両端空き）／
     ソロPTMはフロアごとに上記4パターンをローテーションし、
     手前列は常に1枚（空きレーンあり）に抑える
   - スキルBOX初期（個数ルール厳守・ランダム回転なしで正面向き）：
     通常 初級2個（レーン2・4の中列）／
     中級1個（中央レーンの中列）／上級1個（中央レーンの中列。
     Ver.-73の3WAVE固定化で旧5WAVE→3WAVEへ短縮した分の補填。
     確定物理パラメータ・コイン配置は不変）。
     PTMは全階層・全部屋で1個（入室時にL1〜L5から抽選した
     ランダムレーンの中列。両端も束中心x=±2.04の内寄り配置で
     横穴へ即落ちしない）。
     BOXは手前列を圧迫しないよう中列の土台コイン（1〜2枚）の上に
     載せる。BOX・結晶が載るセルの束は2枚へ抑え、塔になって
     倒れるのを防ぐ。BOXは0.92角・軽量低摩擦（markSkillBox）のまま
   - PTM覚醒の結晶：盤面のど真ん中（中央レーン・中列）。
     BOXと重なればBOXの真上に載せ、2個は縦に積む */
/* 結晶の開幕配置座標：常に盤面のど真ん中（x=0・中列）。
   開幕のスキルBOX初期配置と場所が被る場合は、結晶をそのBOXの真上に
   載せる。2個（お宝盤面）は中央で縦に積む（左右へ散らさない） */
function ptmCrystalSpots(boxes, frontZ) {
  var layout = (typeof hooks.ptmRun !== "undefined" && hooks.ptmRun)
    ? hooks.ptmRun.crystalLayout : null;
  if (!layout || !layout.count) return [];
  var cx = 0, cz = (frontZ - 1.04) / 2; // 下段最奥z=-1.04と手前ラインの中央＝中列
  var onBox = null;
  (boxes || []).forEach(function (b) {
    if (Math.abs(b.x - cx) < SKILL_BOX_HALF + CRYSTAL_HALF[0] &&
        Math.abs(b.z - cz) < SKILL_BOX_HALF + CRYSTAL_HALF[2]) onBox = b;
  });
  if (onBox) { cx = onBox.x; cz = onBox.z; } // 被ったらBOXの真上へ
  var spots = [];
  for (var i = 0; i < layout.count; i++) {
    spots.push({ x: cx, z: cz, onBox: onBox, stack: i });
  }
  return spots;
}
function initialLayoutContext() {
  if (typeof hooks.ptmRun !== "undefined" && hooks.ptmRun && hooks.ptmRun.inBattle) {
    var floor = hooks.ptmRun.floor || 1;
    /* PTM専用の手前ライン（深いフロアほど奥へ下げて硬派な手応えに） */
    var ptmFrontZ = floor <= 2 ? 0.94 : floor <= 5 ? 0.90
      : floor <= 8 ? 0.86 : 0.82;
    var ptmMidZ = (ptmFrontZ - 1.04) / 2;
    /* Ver.-56：全階層で初期BOX 1個。レーンは入室時（ptmStartBattle）
       に抽選して run.boxLane へ固定し、再構築で変わらない。
       xは束中心（両端±2.04）で、盤面端±2.75より内寄り */
    var boxLane = Math.max(0, Math.min(4,
      Math.floor(hooks.ptmRun.boxLane == null ? 2 : hooks.ptmRun.boxLane)));
    var ptmBoxes = [{ x: [-2.04, -1.02, 0, 1.02, 2.04][boxLane],
                      z: ptmMidZ, row: 1, lane: boxLane }];
    return {
      ptm: true,
      formation: ["square", "v", "checker", "snowflake"][(floor - 1) % 4],
      tier: floor <= 2 ? "push" : floor <= 5 ? "standard"
        : floor <= 8 ? "back1" : "back15",
      frontZ: ptmFrontZ,
      boxes: ptmBoxes,
      /* 覚醒の結晶：入室時に抽選済み（ptmRollCrystalLayout）の個数を
         盤面のど真ん中へ開幕配置する（BOXと被ればBOXの真上） */
      crystals: ptmCrystalSpots(ptmBoxes, ptmFrontZ)
    };
  }
  var mission = (typeof hooks.MISSIONS !== "undefined" &&
    typeof hooks.currentMissionIndex !== "undefined")
    ? hooks.MISSIONS[hooks.currentMissionIndex] : null;
  var area = mission ? (mission.area || 1) : 1;
  var diffKey = mission ? String(mission.difficulty || "") : "middle";
  var tier = /beginner$/.test(diffKey) ? "push"
    : /upper$/.test(diffKey) ? "back1" : "standard";
  /* 手前ライン（難易度別）：初級は早めに崩れて落ち始め、上級は
     手応えがある位置。最奥列z=-1.04との行間隔0.96〜1.02を保つ */
  var frontZ = tier === "push" ? 1.00 : tier === "standard" ? 0.94 : 0.88;
  var midZ = (frontZ - 1.04) / 2;
  return {
    ptm: false,
    formation: area === 2 ? "v" : area === 3 ? "checker"
      : area === 4 ? "snowflake" : "square",
    tier: tier,
    frontZ: frontZ,
    /* BOXは中列の土台コイン（1〜2枚）の上に載せ、薄層化した
       手前列を圧迫しない（初級2個はレーン2・4の中列） */
    /* チュートリアルWAVE1はスキルBOXなし（Ver.2026-12-27-50）。
       コイン投入と攻撃に集中させ、BOXはWAVE2で教材として落とす。
       コイン配置・確定物理値は通常初級と同一 */
    boxes: (typeof hooks.tutorial !== "undefined" && hooks.tutorial) ? []
      : tier === "push"
      ? [{ x: -1.02, z: midZ, row: 1, lane: 1 },
         { x: 1.02, z: midZ, row: 1, lane: 3 }]
      : [{ x: 0, z: midZ, row: 1, lane: 2 }], // 中級・上級とも中央1個（上級はVer.-73補填）
    crystals: [] // 通常クエストでは結晶は出現しない（PTM専用）
  };
}
/* 束の高さマトリクス（奥列／中列／手前列 × L1〜L5・左右対称）。
   初期合計35〜42枚帯（BOX・結晶除く）へ約4割減。手前列（3行目）は
   1枚（空きレーンあり）の薄層化で開幕瞬殺を防ぎ、主役レーンには
   奥列→中列→手前列の押し出し導線を繋げる。最外レーンは最大3枚に
   抑える（横傾斜で端が崩れて横落ちしない）。BOX・結晶が載る中列
   セルは2枚へ抑えるため、中列中央が3〜4枚の型は中級／PTMで
   合計が2枚減る（それでも35枚帯を割らない配分にしてある）。
   - square（エリア1）：奥列全レーン3枚の土台、中列中央4枚・
     L2/L4と両端2枚、手前L2〜L4のみ1枚（下段30枚＋上段8枚）
   - v（エリア2）：両翼L1/L5と中央L3が奥3枚・中3枚の柱、
     L2/L4は奥2枚・中1枚・手前空き（下段27枚＋上段9枚）
   - checker（エリア3）：奥[2,3,3,3,2]・中[3,2,2,2,3]の市松、
     手前L1/L3/L5のみ1枚（下段28枚＋上段8枚）
   - snowflake（エリア4）：奥[2,3,3,3,2]、中列中央4枚・他2枚、
     手前L2〜L4のみ1枚で両端空き（下段28枚＋上段9枚）
   ソロPTMはこの4パターンをフロアごとにローテーションする */
/* Ver.-36：開幕合計25〜28枚へ削減（下段20〜22＋上段6〜7）。
   手前列1枚薄層・左右対称・BOXセル2枚以下は維持し、盤面を
   ややフラット寄りにした。確定物理値は不変 */
var INITIAL_STACKS = {
  square:    [[2, 2, 3, 2, 2], [1, 2, 2, 2, 1], [0, 1, 1, 1, 0]],
  v:         [[2, 1, 3, 1, 2], [2, 1, 2, 1, 2], [1, 0, 1, 0, 1]],
  checker:   [[1, 3, 2, 3, 1], [2, 1, 2, 1, 2], [1, 0, 1, 0, 1]],
  snowflake: [[2, 2, 3, 2, 2], [1, 2, 2, 2, 1], [0, 1, 1, 1, 0]]
};
/* 上段（z=-3.96の1列・左右対称・計8〜9枚）。配置位置と無操作
   ガードは不変で、束の高さだけ4割減に合わせて軽くした */
var UPPER_STACKS = {
  square:    [1, 1, 2, 1, 1],
  v:         [1, 1, 3, 1, 1],
  checker:   [1, 1, 2, 1, 1],
  snowflake: [1, 1, 2, 1, 1]
};
function collectInitialLayout() {
  var items = [];
  var h = P.thick / 2;
  var ctx = initialLayoutContext();
  /* BOX規定個数を厳密に守る：同一位置の重複を排除し上限2個まで */
  var seenBox = {};
  ctx.boxes = ctx.boxes.filter(function (b) {
    var key = b.x.toFixed(2) + "," + b.z.toFixed(2);
    if (seenBox[key]) return false;
    seenBox[key] = true;
    return true;
  }).slice(0, 2);
  var C5 = [-2.04, -1.02, 0, 1.02, 2.04];
  var BACK_Z = -1.04; // 最奥列中心（後縁z=-1.54＝最大前進位置z=-1.60の手前）
  var rows = [BACK_Z, (ctx.frontZ + BACK_Z) / 2, ctx.frontZ];
  var heights = INITIAL_STACKS[ctx.formation].map(function (r) { return r.slice(); });
  /* BOX・結晶が載るセルの束は2枚へ抑える（塔の倒壊防止） */
  ctx.boxes.forEach(function (b) {
    heights[b.row][b.lane] = Math.min(heights[b.row][b.lane], 2);
  });
  if (ctx.crystals.length) heights[1][2] = Math.min(heights[1][2], 2);
  function stackTopY(x, z, n) {
    // n枚束の上面（最上コイン中心＋半厚み）
    return P.thick + (n - 1) * (P.thick + 0.002) - slopeDrop(x, z);
  }
  /* 下段：3列×5レーンの束（jitter0・tilt0・間隔P.thick+0.002）。
     開幕演出用に openRow（手前列0・中列1・奥列2）と lane を付与する
     （rows は奥→中→手前の順なので openRow = 2 - rowIdx） */
  rows.forEach(function (z, rowIdx) {
    C5.forEach(function (x, laneIdx) {
      var n = heights[rowIdx][laneIdx];
      for (var s = 0; s < n; s++) {
        items.push({ kind: "coin", x: x,
          y: h + s * (P.thick + 0.002) - slopeDrop(x, z),
          z: z, tilt: 0, layer: s, stackIndex: s,
          openRow: 2 - rowIdx, lane: laneIdx });
      }
    });
  });
  /* スキルBOX（0.92角）：束の上に正面向きで真っ直ぐ載せる
     （ランダム回転なし・位置ズレなし）。開幕演出では載るセルの
     番で土台コインの直後に置く（stackIndex＝土台枚数） */
  ctx.boxes.forEach(function (b) {
    var n = heights[b.row][b.lane];
    items.push({ kind: "box", x: b.x,
      y: stackTopY(b.x, b.z, n) + SKILL_BOX_HALF + 0.002,
      z: b.z, roll: 0, layer: 5, stackIndex: n,
      openRow: 2 - b.row, lane: b.lane });
  });
  /* 覚醒の結晶（PTM開幕配置）：盤面中央。BOXと被ればBOXの上面に載せ、
     2個目は1個目の真上に積む。BOXが中央以外なら2枚束の上 */
  ctx.crystals.forEach(function (c) {
    var baseY = c.onBox
      ? stackTopY(c.onBox.x, c.onBox.z, heights[c.onBox.row][c.onBox.lane]) +
        SKILL_BOX_SIZE + 0.002
      : stackTopY(c.x, c.z, heights[1][2]);
    baseY += (c.stack || 0) * CRYSTAL_HALF[1] * 2;
    items.push({ kind: "crystal", x: c.x,
      y: baseY + CRYSTAL_HALF[1] + 0.002,
      z: c.z, roll: 0, layer: 5,
      stack: (c.onBox ? 1 : 0) + (c.stack || 0),
      /* 開幕演出：中列中央セルの番で、土台コイン→BOX→結晶の順 */
      stackIndex: heights[1][2] + (c.onBox ? 1 : 0) + (c.stack || 0),
      openRow: 1, lane: 2 });
  });
  /* 上段（プッシャー上面）：中心z=-3.96の1列整列（前縁-3.46）。
     無操作中はガードでプッシャーと一体往復し、慣性でこぼれない。
     開幕演出では最後（openRow=3）に左→右で置く */
  var upperStacks = UPPER_STACKS[ctx.formation] || UPPER_STACKS.square;
  C5.forEach(function (x, laneIdx) {
    var n = upperStacks[laneIdx];
    for (var s = 0; s < n; s++) {
      items.push({ kind: "coin", x: x,
        y: shelfTop() + h + s * (P.thick + 0.002) - slopeDrop(x, -3.96) * 0.35,
        z: -3.96, tilt: 0, layer: 6 + s, stackIndex: s, initialUpper: true,
        openRow: 3, lane: laneIdx });
    }
  });
  return items;
}
/* スキルBOX専用の軽量化：質量1.5＋低摩擦（contactMu）で、後ろから
   銀コイン数枚に押されるだけで前へ滑る（ボム・マグマ玉・黒曜石は
   従来通り。銀コイン本体の確定物理値は不変） */
function markSkillBox(b) {
  b.skillBox = true;
  b.half = [SKILL_BOX_HALF, SKILL_BOX_HALF, SKILL_BOX_HALF];
  refreshShape(b);
  return b;
}
function spawnInitialItem(it) {
  if (it.kind === "coin") {
    var b = spawnCoin(it.x, it.y, it.z, it.tilt);
    b.openingStack = it.stackIndex || 0; // 開幕演出で束の下から順に積む
    b.openRow = it.openRow; b.openLane = it.lane; // 本家準拠の配置順
    if (it.initialUpper) {
      /* 上段初期コイン：無操作ガードの対象。ホーム位置は
         settlePile 後に buildPile が確定させる */
      b.initialUpper = true;
      b.upperHomeX = it.x;
      b.upperHomeY = it.y;
      b.upperHomeRelZ = it.z - (-0.30);
      b.upperHomeQ = b.q.slice();
    }
    return b;
  }
  if (it.kind === "crystal") {
    var cb = spawnCrystal(it.x, it.y, it.z);
    /* 中央配置（BOX真上・縦積み）が崩れないよう向きは軸に揃える */
    cb.q = qFromAxisAngle(0, 0, 1, it.roll);
    cb.openingStack = it.stackIndex || 0; // 開幕演出で土台・BOXの直後に置く
    cb.openRow = it.openRow; cb.openLane = it.lane;
    return cb;
  }
  var bb = markSkillBox(spawnBox(it.x, it.y, it.z));
  bb.q = qFromAxisAngle(0, 0, 1, it.roll);
  bb.openingStack = it.stackIndex || 0;
  bb.openRow = it.openRow; bb.openLane = it.lane;
  return bb;
}
/* 落ち着かせる（プッシャーは引き切った位置で止めたまま、約1秒分） */
function settlePile() {
  /* 落ち着かせ中はプッシャーを引っ込み位置に固定する（開始位相が
     前進途中でも、上段コインが摩擦で引きずられて配置が崩れない） */
  var savedPhase = state.pusherPhase;
  for (var s2 = 0; s2 < 180; s2++) {
    state.pusherPhase = -Math.PI / 2;
    stepPhysics(1/180);
    state.pusherPhase = -Math.PI / 2;
    syncPusherEnv(-0.30, 0);
  }
  state.pusherPhase = savedPhase;
  impactQueue.length = 0;
  // 静止状態から開始する（残った微小な速度で山が流れ出さないように）
  bodies.forEach(function (b) {
    // 十分静止したものだけ眠らせる（動いている途中で凍らせると
    // 重なったまま固まったり、後で弾けたりする）
    if (speed2(b) < 0.02 && !(b._overlap > 0.02)) { b.asleep = true; b.v = [0,0,0]; b.w = [0,0,0]; }
  });
  syncMeshes();
  hooks.updateHud();
}
function buildPile() {
  /* 開始位相は引っ込み切った静止点（phase=-π/2・初速0・
     オフセット-0.30）へ戻す。開始直後の急加速・慣性ズレで上段
     初期コインが勝手に落ちる経路をなくす（旧phase=-0.4の前進
     途中開始は廃止）。速さ・往復幅などの確定物理値は不変 */
  state.pusherPhase = -Math.PI / 2;
  state.upperGuardReleased = false; // 無操作ガードを張り直す
  clearPusherSkills();
  syncPusherEnv(-0.30, 0);
  clearBodies();
  collectInitialLayout().forEach(spawnInitialItem);
  settlePile();
  /* ガードのホーム位置を落ち着かせ後の確定位置で固定する
     （演出完了直後に位置が跳ばないように） */
  bodies.forEach(function (b) {
    if (!b.initialUpper) return;
    b.upperHomeX = b.p[0];
    b.upperHomeY = b.p[1];
    b.upperHomeRelZ = b.p[2] - state.pusherOff;
    b.upperHomeQ = b.q.slice();
    b.v = [0, 0, 0]; b.w = [0, 0, 0];
  });
  syncPusherEnv(-0.30, 0);
  syncMeshes();
}
/* 開幕セットアップ（ROUND 1/3開幕と「もう一度遊ぶ」リトライ時のみ。
   ROUND 2/3・3/3への移行時は行わない）：
   物理配置は buildPile で確定状態（5レーン束整列・無操作無料
   コイン完全ゼロ）のまま即完了させ、見た目だけ「パラパラ／シャララッ」と
   手前列→奥列→上段へ各列左→右に約2.10〜2.30秒で並ぶ整列演出を重ねる（openingFall：定位置+2.6の上空から最終位置へ
   上空から落下する表示。演出中は物理・プッシャーを凍結するため、
   着地したコインは滑らず転がらず配置位置でピタッと静止し、
   演出完了と同時に確定盤面のまま通常物理へ移る）。
   演出中だけ操作ロックし、終わり次第 ROUND 1 / FIGHT!! と同時に
   即スタートする。動きを減らす設定では演出なしで即スタート */

var _rainVec = null;
function worldToScreen(x, y, z) {
  if (!_rainVec) _rainVec = new THREE.Vector3();
  camera.updateMatrixWorld();
  _rainVec.set(x, y, z).project(camera);
  var rect = renderer.domElement.getBoundingClientRect();
  return {
    x: rect.left + (_rainVec.x * 0.5 + 0.5) * rect.width,
    y: rect.top + (-_rainVec.y * 0.5 + 0.5) * rect.height
  };
}
function screenPointForWorld(jx, worldY, z) {
  var c = worldToScreen(jx, worldY, z);
  var e = worldToScreen(jx + COIN_R, worldY, z);
  return { x: c.x, y: c.y, worldY: worldY,
    diameter: Math.max(30, Math.min(92, Math.abs(e.x - c.x) * 2)) };
}
/* 物理スポーン高さ（撃破ボーナス用）：3Dコインが延長したキャンバス上端で
   切れない範囲でできるだけ高く。2Dコインの到達点はこの高さの投影位置に
   合わせ、切り替わりを途切れさせない */
function rainSpawnPoint(jx, z) {
  var canvasRect = renderer.domElement.getBoundingClientRect();
  for (var y = 3.05; y >= 1.30; y -= 0.15) {
    var pt = screenPointForWorld(jx, y, z);
    if (pt.y - pt.diameter * 0.24 >= canvasRect.top + 2 || y <= 1.45) return pt;
  }
  return screenPointForWorld(jx, 1.30, z);
}
/* 通常投入の着地点：上段プッシャー上面と、その真下にある山の上面から
   支えの高さを求め、着地直前（支えの少し上）を2D落下の終端にする。
   終端で3D物理コインへ切り替わり、勢いのまま平らに着地する */
function landingPoint(jx, z) {
  var support = shelfTop() - slopeDrop(jx, z) * 0.35; // プッシャー上面
  var outerX = Math.abs(jx) + COIN_R;
  if (outerX > SLOPE_BASE_X + 0.02) { // 傾斜壁の上へ落とす場合
    support = Math.max(support, slopeSurfaceY(outerX));
  }
  for (var i = 0; i < bodies.length; i++) {
    var o = bodies[i];
    if (o.counted || o.sideFallen) continue;
    var dx = jx - o.p[0], dz = z - o.p[2];
    var limit = o.kind === "coin" ? 0.98 : o.kind === "ball" ? 1.05 : 0.88;
    if (dx * dx + dz * dz > limit * limit) continue;
    var top = bodyTopY(o);
    if (top > support) support = top;
  }
  return screenPointForWorld(jx, support + P.thick / 2 + 0.38, z);
}
function spawnDroppedCoin(jx, z, worldY, vy, color, opts) {
  releaseUpperGuard(); // 新規コインが上段へ来たら通常物理へ切り替える
  var b2 = spawnCoin(jx, worldY, z, 0, color);
  /* 通常はごく微小な傾き揺らぎ（約2度）でタワー積みを崩す。
     緊急CLEAR翠龍貨／決戦ボーナス銀だけoptsで傾き範囲を広げ、
     着地時の微角速度も指定できる（確定物理・ソルバは不変） */
  var tiltRad = opts && typeof opts.tiltRad === "number" &&
      isFinite(opts.tiltRad)
    ? Math.max(0, Math.min(0.60, opts.tiltRad)) : 0.07;
  b2.q = qMul(qFromAxisAngle(1, 0, 0, (Math.random() - 0.5) * tiltRad),
              qMul(qFromAxisAngle(0, 0, 1,
                (Math.random() - 0.5) * tiltRad), b2.q));
  b2.v = [0, vy, 0];
  b2.w = [0, 0, 0];
  b2.dropTiltRad = tiltRad;
  if (opts && Array.isArray(opts.landAngularVelocity)) {
    b2.dropLandW = [0, 1, 2].map(function (i) {
      var v = Number(opts.landAngularVelocity[i]) || 0;
      return Math.max(-1.5, Math.min(1.5, v));
    });
  }
  b2.dropping = true; b2.dropX = jx; b2.dropZ = z; b2.dropQ = b2.q.slice();
  hooks.updateHud();
  return b2;
}

/* ================= カメラ・リサイズ ================= */
var camBaseX = 0, camBaseY = 0, camBaseZ = 0, shakeWasActive = false;
var camLookY = 0.12, camLookZ = -0.42; // 注視点（リサイズ時に画面比率で補正する）
function resize() {
  /* 3D台は中央エリアに描くが、キャンバス上端だけバトルエリア下部へ
     52px延長して重ねる（透過背景）。元のフレーミング（手前ポケットと
     下部カードの位置合わせ・横幅の迫力）を一切動かさず、上方へ
     視界だけを広げるため、画角を延長分だけ広げて射影の中心を
     下へずらす（ピクセル倍率は従来と同一） */
  var stageEl = container.parentElement;
  var w = stageEl.clientWidth || window.innerWidth;
  var hStage = stageEl.clientHeight || window.innerHeight;
  var overlap = Math.max(0, (container.clientHeight || hStage) - hStage);
  var h = hStage + overlap;
  renderer.setPixelRatio(hooks.rendererPixelRatio()); // DPR上限 通常1.5／省電力1.0
  renderer.setSize(w, h);
  camera.aspect = w / h;
  /* フレーミング（原作準拠・落ち口の可視化）：画角25°の望遠寄り＋
     俯瞰33°で、画面内に必ず3点を収める。
       1. 一番奥：上段プッシャーと上からコインが降ってくる空間
          （敵の足元から自然につながって見える。HPバーは最下端へ移動済み）
       2. 中央：下段テーブル全体（左右幅は画面の約95〜100%）
       3. 手前の落ち口：テーブル手前エッジの先の暗い回収ポケット。
          コインが縁で傾いて真下へ落ち、カード上端へ吸い込まれるまで見える
     この倍率では手前5レーンの中心・境界（x=±1.65）の横位置が
     下部5カードの中心・境界とほぼ一致する。画面比率が横長なほど
     注視点を手前へ寄せてポケットが下へ切れないよう補正する。
     タップ位置→投入位置はレイキャストで求めるため、カメラを動かしても
     対応はズレない（物理・レーン判定・カード位置合わせは不変） */
  var asp = w / hStage; // フレーミング基準は延長前の中央エリア比率
  /* 手前ポケットの圧縮：俯瞰角を33°→41°へ深くして台の縦の広がりを増やし
     （横幅は距離で約99%に固定するので台は小さくならない）、射影を下へ
     ずらして手前エッジ（金色ライン）を下部カードのすぐ上へ寄せる。
     エッジからカード上端までは従来の約半分（コイン1枚分強）になり、
     コインが縁で傾いてカードへ吸い込まれる動きはそのまま見える。
     ポケットの物理（受け皿・レーン判定）と5レーン／カードの
     X位置合わせは変えない。タップ→投入はレイキャスト、落下演出の
     着地点は投影で求めるため、カメラを動かしても対応はズレない */
  var elev = 41 * Math.PI / 180;
  camLookY = 0.12;
  camLookZ = -0.42 + Math.max(-0.30, Math.min(0.45, asp - 1.0));
  // 手前エッジの左右端（x=±2.75）が画面幅の約99%に届く距離を比率から決める
  var dist = 12.53 / asp + 1.45;
  /* フチなし全画面の超縦長比率（中央エリア比率aspが細い端末）だけ、
     カメラを少し引いて左右壁・横穴・5レーン全体が画面端へ張り付かず
     余裕を持って収まるようにする（393x852級で約6%引き＝台幅約93%）。
     通常比率（375x667級・asp約1.2）では係数1で従来フレーミング不変。
     カメラ描画のみの調整で、物理・初期配置・落下判定・プッシャー運動は不変 */
  var tallPull = asp < 1.08 ? Math.min(1.07, 1 + (1.08 - asp) * 0.55) : 1;
  dist *= tallPull;
  camBaseX = 0;
  camBaseY = camLookY + dist * Math.sin(elev);
  camBaseZ = camLookZ + dist * Math.cos(elev);
  camera.position.set(camBaseX, camBaseY, camBaseZ);
  camera.lookAt(0, camLookY, camLookZ);
  // 延長分だけ縦画角を広げ、射影中心を下へずらして元の絵を下部へ固定する。
  // これで山積みが境界線で切れず、ポケットとカードの位置合わせも不変
  camera.fov = 2 * Math.atan(Math.tan(25 * Math.PI / 360) * h / hStage) * 180 / Math.PI;
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[9] = overlap / h;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  // 手前エッジ（0,0,1.5）の画面位置を測り、カード上端からポケット高さ分
  // 上へ来るよう射影をさらに下へずらす（ポケット高さ＝中央エリアの約17.5%）
  var pocketH = Math.max(66, Math.min(100, hStage * 0.175));
  camera.updateMatrixWorld();
  var edgeV = new THREE.Vector3(0, 0, FLOOR_FRONT).project(camera);
  var edgeY = (-edgeV.y * 0.5 + 0.5) * h;          // キャンバス内のy
  var wantY = overlap + (hStage - pocketH);        // カード上端（中央エリア下端）から pocketH 上
  var shiftPx = wantY - edgeY;
  camera.projectionMatrix.elements[9] += 2 * shiftPx / h;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
function updateCameraShake(now) {
  var swellX = (typeof hooks.swellCamX !== "undefined") ? hooks.swellCamX : 0;
  if (now < state.shakeUntil) { // 台パンの衝撃で画面が揺れる
    var k = (state.shakeUntil - now) / 480;
    camera.position.set(
      camBaseX + swellX + (Math.random() - 0.5) * 2 * state.shakeAmp * k,
      camBaseY + (Math.random() - 0.5) * 2 * state.shakeAmp * k * 0.7,
      camBaseZ
    );
    camera.lookAt(0, camLookY, camLookZ);
    shakeWasActive = true;
  } else if (shakeWasActive || Math.abs(swellX) > 0.001) {
    camera.position.set(camBaseX + swellX, camBaseY, camBaseZ);
    camera.lookAt(0, camLookY, camLookZ);
    shakeWasActive = Math.abs(swellX) > 0.001;
  }
}
window.addEventListener("resize", resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe(container);
resize();

function syncMeshes(nowMs) {
  nowMs = nowMs || performance.now(); // カットイン中は停止時刻で凍結する
  for (var i = 0; i < bodies.length; i++) {
    var b = bodies[i];
    var sinkY = 0, ghostX = 0, ghostY = 0;
    if (b.counted && b.countedAt) {
      /* Ver.-95 ゴースト見た目：物理位置（b.p）は counted 瞬間で凍結し、
         mesh だけが他ボディと干渉しない軽量重力落下で受け皿上面
         （y=-1.41）へ落ち切り、そのまま沈み込んで消える。counted
         判定（銀コイン y<-0.2 等）は受け皿上面より上で発生するため
         空中停止させない。沈み込み開始は銀コイン等250ms／BOX300ms／
         珠350ms、沈み込み550/500/500msで removeAt（800/800/850ms）
         と一致させる。時刻は countedAt 基準のため歯車メニュー・
         カットイン・スリープの停止／再開ずらし（3点セット）で
         そのまま凍結・再開する。盤面上（フィニッシュ強制回収等、
         ポケット外）の counted は落下させず沈み込みのみ */
      var ageMs = Math.max(0, nowMs - b.countedAt);
      if (b.p[2] > FLOOR_FRONT - 0.20 && b.p[1] < 0.60) {
        var restY = -1.41 + (b.kind === "ball" ? BALL_R
          : b.kind === "box" ? b.half[1] : P.thick / 2);
        var dropH = Math.max(0, b.p[1] - restY);
        var v0 = Math.max(-6, Math.min(0, b.v[1] || 0)); // counted時の落下初速を引き継ぐ
        var tSec = ageMs / 1000;
        var fallen = Math.min(dropH, -v0 * tSec + 12 * tSec * tSec); // g=24の軽量重力
        ghostY = -fallen;
        if (b.kind === "coin") {
          /* 銀コインのみ微小横バラけ±0.15〜0.25（id由来の決定論的
             ハッシュ。レーン判定・報酬は確定済みで影響なし）。
             珠・BOX・結晶・ボムは対象外。両脇ガード内へクランプ */
          var hsh = (b.id * 1103515245 + 12345) >>> 0;
          var mag = 0.15 + ((hsh >>> 8) % 101) / 1000;
          var prog = dropH > 0.01 ? fallen / dropH : Math.min(1, ageMs / 250);
          var targetX = b.p[0] + ((hsh & 1) ? mag : -mag) * prog;
          ghostX = Math.max(-2.55, Math.min(2.55, targetX)) - b.p[0];
        }
      }
      var sinkDelay = b.kind === "ball" ? 350 : b.kind === "box" ? 300 : 250;
      var sinkDur = b.kind === "coin" ? 550 : 500;
      var sp = Math.min(1, Math.max(0, (ageMs - sinkDelay) / sinkDur));
      sinkY = -0.95 * sp * sp;
    }
    // 開幕セットアップ：最終位置へ上空から落下する見た目（物理は確定済み）
    var fallY = 0, fallP = -1;
    if (b.openingFall) {
      fallP = (nowMs - b.openingFall.startAt) / b.openingFall.dur;
      if (fallP < 0) b.mesh.visible = false;
      else {
        b.mesh.visible = true;
        if (fallP < 1) fallY = b.openingFall.dropH * (1 - fallP * fallP); // 重力落下
      }
    }
    b.mesh.position.set(b.p[0] + ghostX, b.p[1] + ghostY + sinkY + fallY, b.p[2]);
    b.mesh.quaternion.set(b.q[0], b.q[1], b.q[2], b.q[3]);
    if (fallP >= 0 && fallP < 1) { // 落下中だけ軽く揺れて、着地でピタッと整列する
      if (b.kind === "coin") b.mesh.rotateX(Math.sin(fallP * Math.PI * 2) * 0.16 * (1 - fallP));
      else b.mesh.rotateZ(Math.sin(fallP * Math.PI) * 0.05 * (1 - fallP));
    }
  }
  if (magnetFx) {
    var mc = state.magnetCore;
    magnetFx.group.visible = !!mc;
    if (mc) {
      var pulse = 1 + Math.sin(state.simTime * 6.0) * 0.06;
      magnetFx.group.position.set(mc.x, mc.y, mc.z);
      magnetFx.group.scale.setScalar(mc.radius / 0.90 * pulse);
      magnetFx.group.rotation.set(mc.roll, state.simTime * 0.6, 0);
      magnetFx.rings[0].rotation.z = state.simTime * 2.6;
      magnetFx.rings[1].rotation.z = -state.simTime * 2.0;
      magnetFx.rings[2].rotation.z = state.simTime * 1.4;
      magnetFx.core.scale.setScalar(1 + Math.sin(state.simTime * 7.0) * 0.10);
    }
  }
  if (snowBankGroup) {
    var sf = state.snowBankFx;
    var sfActive = !!(sf && (sf.active || sf.burst > 0));
    snowBankGroup.group.visible = sfActive;
    if (sfActive) {
      var rise = sf.active ? Math.min(1, sf.phase / 0.35) : Math.max(0, sf.burst / 0.35);
      var ease = rise * rise * (3 - 2 * rise);
      for (var si = 0; si < snowBankGroup.mounds.length; si++) {
        var sm = snowBankGroup.mounds[si];
        var breathe = 1 + 0.04 * Math.sin(state.simTime * 3.0 + sm.phaseOff);
        sm.node.scale.y = sm.baseY * ease * breathe;
        sm.node.position.y = 0.02 + (sf.active ? 0 : (0.35 - sf.burst) * 0.35);
      }
      snowBankGroup.snowMat.opacity = 0.96 * ease;
      snowBankGroup.blueMat.opacity = 0.92 * ease;
    }
  }
  if (rootSurgeGroup) {
    var rf = state.rootSurgeFx;
    var rfActive = !!(rf && rf.active);
    rootSurgeGroup.group.visible = rfActive;
    if (rfActive) {
      var rRelief = rf.relief ? 0.55 : 1;
      var rBeat = Math.max(rf.pulse || 0, 0.28 + 0.26 * Math.sin(rf.phase * 7.8));
      var rBaseScale = (0.38 + 0.62 * rBeat) * rRelief;
      for (var ri = 0; ri < rootSurgeGroup.roots.length; ri++) {
        var rt = rootSurgeGroup.roots[ri];
        var sway = Math.sin(rf.phase * 9.0 + rt.phaseOff);
        var sY = Math.max(0.20, rBaseScale * (0.95 + 0.06 * sway));
        var sXZ = 0.88 + 0.16 * rBeat;
        rt.node.scale.set(sXZ, sY, sXZ);
        rt.node.rotation.y = rt.baseRy + sway * 0.14 * rBeat;
        rt.node.rotation.z = sway * 0.075 * rBeat;
        if (rt.crack) {
          var cSc = 0.85 + 0.35 * rBeat;
          rt.crack.scale.set(cSc, cSc, 1);
        }
      }
      var rOpScale = rf.relief ? 0.48 : 1;
      rootSurgeGroup.vineMat.opacity = (0.55 + 0.40 * rBeat) * rOpScale;
      rootSurgeGroup.crackMat.opacity = (0.38 + 0.42 * rBeat) * rOpScale;
    }
  }
  if (quicksandGroup) {
    var qf = state.quicksandFx;
    var qfActive = !!(qf && qf.active);
    quicksandGroup.group.visible = qfActive;
    if (qfActive) {
      var qPhase = qf.phase || 0;
      var qPulse = qf.pulse || 0;
      for (var qi = 0; qi < quicksandGroup.rings.length; qi++) {
        var qr = quicksandGroup.rings[qi];
        qr.node.rotation.y = qPhase * qr.speed;
        qr.node.position.y = qr.baseY + 0.03 * Math.sin(qPhase * 5.2 + qi) + 0.035 * qPulse;
        var qScale = 0.94 + 0.08 * Math.sin(qPhase * 6.0 + qi * 1.4) + 0.06 * qPulse;
        qr.node.scale.set(qScale, 1, qScale);
        qr.arcMat.opacity = Math.min(0.95, qr.baseOp * (0.82 + 0.22 * qPulse));
      }
      for (var qj = 0; qj < quicksandGroup.streams.length; qj++) {
        var qs = quicksandGroup.streams[qj];
        var t = (qPhase * qs.speed * 0.22 + qs.phaseOff) % 1;
        qs.mesh.position.z = 1.20 - t * 4.60;
        qs.mesh.position.y = qs.baseY + 0.025 * qPulse;
        var fade = Math.sin(t * Math.PI);
        qs.mat.opacity = (0.28 + 0.44 * fade) * (0.85 + 0.25 * qPulse);
      }
    }
  }
  if (skyGaleGroup) {
    var sgActive = !!state.skyGaleActive;
    skyGaleGroup.group.visible = sgActive;
    if (sgActive) {
      var sgDir = state.skyGaleDir < 0 ? -1 : 1;
      var sgT = state.simTime || 0;
      for (var si = 0; si < skyGaleGroup.streaks.length; si++) {
        var sk = skyGaleGroup.streaks[si];
        var frac = (sgT * sk.speed * 0.19 + sk.off) % 1;
        var xPos = sgDir > 0 ? (-2.60 + frac * 5.20) : (2.60 - frac * 5.20);
        sk.node.position.x = xPos;
        sk.node.position.y = sk.baseY + 0.06 * Math.sin(sgT * 7.0 + si);
        var edgeFade = Math.max(0, Math.min(1, (2.65 - Math.abs(xPos)) / 0.65));
        sk.cMat.opacity = 0.84 * edgeFade;
        sk.hMat.opacity = 0.48 * edgeFade;
      }
    }
  }
  if (darkMagnetGroup) {
    var dm = state.darkMagnetFx;
    darkMagnetGroup.group.visible = !!(dm && dm.active);
    if (dm && dm.active) {
      var mSide = dm.side >= 0 ? 1 : -1;
      var mPulse = 0.5 + 0.5 * Math.sin(dm.phase * 8.0);
      darkMagnetGroup.strip.position.x = mSide * 1.65;
      darkMagnetGroup.edge.position.x = mSide * 2.60;
      if (dm.blocked) {
        darkMagnetGroup.stripMat.color.setHex(0x37e6ff);
        darkMagnetGroup.edgeMat.color.setHex(0xffe082);
        darkMagnetGroup.stripMat.opacity = 0.08 + 0.06 * mPulse;
        darkMagnetGroup.edgeMat.opacity = 0.22 + 0.14 * mPulse;
      } else {
        darkMagnetGroup.stripMat.color.setHex(0x6a1fd0);
        darkMagnetGroup.edgeMat.color.setHex(0xd04dff);
        darkMagnetGroup.stripMat.opacity = 0.20 + 0.14 * mPulse;
        darkMagnetGroup.edgeMat.opacity = 0.36 + 0.22 * mPulse;
      }
    }
  }
  pusherGroup.position.z = pusherOffset();
  guide.position.z = DROP_Z; // ガイドは一番奥、残った1.2枚分の上面で固定
  guide.position.y = Math.abs(guide.position.x) + COIN_R > SLOPE_BASE_X
    ? slopeSurfaceY(Math.abs(guide.position.x) + COIN_R) + 0.03 // 傾斜壁の上
    : shelfTop() + 0.03;
}

return {
    state: state,
    DEFAULTS: DEFAULTS,
    P: P,
    COIN_R: COIN_R,
    COIN_MASS: COIN_MASS,
    MAX_COINS: MAX_COINS,
    GRAV: GRAV,
    BALL_R: BALL_R,
    SKILL_BOX_SIZE: SKILL_BOX_SIZE,
    SKILL_BOX_HALF: SKILL_BOX_HALF,
    qRot: qRot,
    qRotInv: qRotInv,
    qFromAxisAngle: qFromAxisAngle,
    qMul: qMul,
    _t1: _t1,
    _t2: _t2,
    _t3: _t3,
    bodies: bodies,
    nextId: nextId,
    coinPoints: coinPoints,
    ballPoints: ballPoints,
    boxPoints: boxPoints,
    makeBody: makeBody,
    refreshShape: refreshShape,
    SDF_MARGIN: SDF_MARGIN,
    sdfHit: sdfHit,
    envBoxes: envBoxes,
    envBox: envBox,
    FLOOR_FRONT: FLOOR_FRONT,
    WALL_X: WALL_X,
    shelfTop: shelfTop,
    BACK_WALL_Z: BACK_WALL_Z,
    PLATFORM_BASE_Z: PLATFORM_BASE_Z,
    PLATFORM_FRONT: PLATFORM_FRONT,
    PLATFORM_TOP_HALF_Z: PLATFORM_TOP_HALF_Z,
    PLATFORM_TOP_CENTER_OFF: PLATFORM_TOP_CENTER_OFF,
    DROP_Z: DROP_Z,
    halfWAt: halfWAt,
    slopeDrop: slopeDrop,
    isOnPusher: isOnPusher,
    floorEnv: floorEnv,
    platformTopEnv: platformTopEnv,
    platformFrontEnv: platformFrontEnv,
    SLOPE_BASE_X: SLOPE_BASE_X,
    SLOPE_BASE_Y: SLOPE_BASE_Y,
    SLOPE_ANG: SLOPE_ANG,
    SLOPE_LEN: SLOPE_LEN,
    SLOPE_SIN: SLOPE_SIN,
    SLOPE_COS: SLOPE_COS,
    SLOPE_TAN: SLOPE_TAN,
    SLOPE_TOP_X: SLOPE_TOP_X,
    SLOPE_TOP_Y: SLOPE_TOP_Y,
    SLOPE_Z0: SLOPE_Z0,
    SLOPE_Z1: SLOPE_Z1,
    WALL_Z0: WALL_Z0,
    WALL_Z1: WALL_Z1,
    WALL_DOWN_OFF: WALL_DOWN_OFF,
    slopeSurfaceY: slopeSurfaceY,
    makeBankEnvs: makeBankEnvs,
    sideWallEnvs: sideWallEnvs,
    backWallEnv: backWallEnv,
    trayEnv: trayEnv,
    LANE_COUNT: LANE_COUNT,
    LANE_W: LANE_W,
    LANE_LEFT: LANE_LEFT,
    LANE_DIV_X: LANE_DIV_X,
    laneIndexAt: laneIndexAt,
    PUSH_PERIOD: PUSH_PERIOD,
    pusherOffset: pusherOffset,
    pusherVel: pusherVel,
    pusherFrontZ: pusherFrontZ,
    syncPusherEnv: syncPusherEnv,
    stopActive: stopActive,
    startSeaQuake: startSeaQuake,
    cancelSeaQuake: cancelSeaQuake,
    seaQuakeActive: seaQuakeActive,
    startMagnetCore: startMagnetCore,
    releaseMagnetCore: releaseMagnetCore,
    clearMagnetCore: clearMagnetCore,
    magnetRemain: magnetRemain,
    shiftMagnetDeadlines: shiftMagnetDeadlines,
    magnetSleepPose: magnetSleepPose,
    updateMagnetCore: updateMagnetCore,
    startPonHop: startPonHop,
    godStroke: godStroke,
    strokeEff: strokeEff,
    smooth01: smooth01,
    smooth01Deriv: smooth01Deriv,
    END_FRONT_Z: END_FRONT_Z,
    startEndPusher: startEndPusher,
    startFinishSweep: startFinishSweep,
    syncWallVisuals: syncWallVisuals,
    clearPusherSkills: clearPusherSkills,
    clearPusherRearOffset: clearPusherRearOffset,
    startClearPusherHold: startClearPusherHold,
    releaseClearPusherHold: releaseClearPusherHold,
    clearPusherHoldActive: clearPusherHoldActive,
    updatePusher: updatePusher,
    dropZ: dropZ,
    contacts: contacts,
    contactPool: contactPool,
    warmMapPrev: warmMapPrev,
    warmMapCur: warmMapCur,
    warmPoolPrev: warmPoolPrev,
    warmPoolCur: warmPoolCur,
    warmKey: warmKey,
    simStep: simStep,
    _wpStride: _wpStride,
    _wpAll: _wpAll,
    hitBuf: hitBuf,
    impactQueue: impactQueue,
    pointVel: pointVel,
    updateInvIWorld: updateInvIWorld,
    applyImpulse: applyImpulse,
    effMass: effMass,
    effMassAwake: effMassAwake,
    recomputeContactMass: recomputeContactMass,
    contactMu: contactMu,
    landSlideKOf: landSlideKOf,
    applyLandingSlide: applyLandingSlide,
    addContact: addContact,
    candPool: candPool,
    candCount: candCount,
    keptCands: keptCands,
    candBlockers: candBlockers,
    addCandidate: addCandidate,
    flushCandidates: flushCandidates,
    _va: _va,
    _vb: _vb,
    relVel: relVel,
    relPseudoVel: relPseudoVel,
    _rv: _rv,
    speed2: speed2,
    _maxPen: _maxPen,
    gridMap: gridMap,
    gridUsed: gridUsed,
    GRID_CELL: GRID_CELL,
    gridKey: gridKey,
    _sdfM: _sdfM,
    _sdfPen: _sdfPen,
    _sdfNx: _sdfNx,
    _sdfNy: _sdfNy,
    _sdfNz: _sdfNz,
    setupSdf: setupSdf,
    sdfFast: sdfFast,
    ballEnvContact: ballEnvContact,
    generateContacts: generateContacts,
    wakeBody: wakeBody,
    measurePairPen: measurePairPen,
    processPair: processPair,
    _na: _na,
    _nb: _nb,
    coinSideContact: coinSideContact,
    pointsVsBody: pointsVsBody,
    solveContacts: solveContacts,
    projectSideFace: projectSideFace,
    bodyTopY: bodyTopY,
    dropSupport: dropSupport,
    landDropping: landDropping,
    coinAxisY: coinAxisY,
    flatQuat: flatQuat,
    shelfSupport: shelfSupport,
    highSupportAhead: highSupportAhead,
    updateShelfDropTriggers: updateShelfDropTriggers,
    frontObstructed: frontObstructed,
    updateFrontDropTriggers: updateFrontDropTriggers,
    sideObstructed: sideObstructed,
    updateSideDropTriggers: updateSideDropTriggers,
    EDGE_TILT_MAX: EDGE_TILT_MAX,
    edgeTiltQuat: edgeTiltQuat,
    approachQuat: approachQuat,
    advanceShelfDrop: advanceShelfDrop,
    stepPhysics: stepPhysics,
    container: container,
    renderer: renderer,
    scene: scene,
    camera: camera,
    hemi: hemi,
    sun: sun,
    fill: fill,
    neonL: neonL,
    neonR: neonR,
    canvasTex: canvasTex,
    parchmentTex: parchmentTex,
    woodTex: woodTex,
    deckTex: deckTex,
    deckTopTex: deckTopTex,
    obsidianTex: obsidianTex,
    obsidianTopTex: obsidianTopTex,
    obsidianFrontTex: obsidianFrontTex,
    obsidianWallTex: obsidianWallTex,
    snowTex: snowTex,
    snowTopTex: snowTopTex,
    snowFrontTex: snowFrontTex,
    snowWallTex: snowWallTex,
    matParchment: matParchment,
    matWood: matWood,
    matWoodDark: matWoodDark,
    matBrass: matBrass,
    matPusherTrim: matPusherTrim,
    matNeon: matNeon,
    matNeonPink: matNeonPink,
    getBankTex: getBankTex,
    addBox: addBox,
    slabGeometry: slabGeometry,
    pusherSkirtGeometry: pusherSkirtGeometry,
    floorMesh: floorMesh,
    rebuildSlabs: rebuildSlabs,
    stoneTex: stoneTex,
    matStone: matStone,
    matSlot: matSlot,
    slotMesh: slotMesh,
    slotTrim: slotTrim,
    slotJambL: slotJambL,
    slotJambR: slotJambR,
    slotLintel: slotLintel,
    gapBridgeGroup: gapBridgeGroup,
    railGroup: railGroup,
    addRail: addRail,
    matPocket: matPocket,
    LANE_COLORS: LANE_COLORS,
    laneFloorMats: laneFloorMats,
    laneFlashUntil: laneFlashUntil,
    ground: ground,
    pusherGroup: pusherGroup,
    pusherTopTex: pusherTopTex,
    matPusherTop: matPusherTop,
    matPusherFront: matPusherFront,
    platformMesh: platformMesh,
    pusherTrim: pusherTrim,
    pusherFrontMid: pusherFrontMid,
    pusherFrameL: pusherFrameL,
    pusherFrameR: pusherFrameR,
    pusherSkirtL: pusherSkirtL,
    pusherSkirtR: pusherSkirtR,
    matSlopeWall: matSlopeWall,
    matSlopeFace: matSlopeFace,
    matSlopeInner: matSlopeInner,
    getCurrentBoardTheme: getCurrentBoardTheme,
    syncThemeNeon: syncThemeNeon,
    applyAreaBoardTheme: applyAreaBoardTheme,
    bankProfileMesh: bankProfileMesh,
    VIS_WALL_OUT: VIS_WALL_OUT,
    WALL_VISUAL_Z0: WALL_VISUAL_Z0,
    makeSideWall: makeSideWall,
    wallGroupL: wallGroupL,
    wallGroupR: wallGroupR,
    phantomWallL: phantomWallL,
    phantomWallR: phantomWallR,
    rootSurgeGroup: rootSurgeGroup,
    snowBankGroup: snowBankGroup,
    snowBankEnv: snowBankEnv,
    quicksandGroup: quicksandGroup,
    skyGaleGroup: skyGaleGroup,
    darkMagnetGroup: darkMagnetGroup,
    DARK_MAGNET_CLAMP_X: DARK_MAGNET_CLAMP_X,
    releaseDarkMagnetClamped: releaseDarkMagnetClamped,
    clearDarkMagnetClamped: clearDarkMagnetClamped,
    contactMu: contactMu,
    coinFaceTex: coinFaceTex,
    coinSideTex: coinSideTex,
    coinMats: coinMats,
    coinFaceMats: coinFaceMats,
    makeCoinMats: makeCoinMats,
    coinGeo: coinGeo,
    drawCrescent: drawCrescent,
    boxTex: boxTex,
    boxTopTex: boxTopTex,
    boxSideMat: boxSideMat,
    boxTopMat: boxTopMat,
    boxMat: boxMat,
    boxGeo: boxGeo,
    CRYSTAL_HALF: CRYSTAL_HALF,
    crystalGeo: crystalGeo,
    crystalCoreGeo: crystalCoreGeo,
    crystalRingGeo: crystalRingGeo,
    crystalMat: crystalMat,
    crystalCoreMat: crystalCoreMat,
    crystalRingMat: crystalRingMat,
    ballGeo: ballGeo,
    ballColorVec: ballColorVec,
    makeBallShellMat: makeBallShellMat,
    BALL_PALETTES: BALL_PALETTES,
    ballMats: ballMats,
    ballOutlineMat: ballOutlineMat,
    ballMarkGeos: ballMarkGeos,
    makeBallMark: makeBallMark,
    guide: guide,
    guideInner: guideInner,
    spawnCoin: spawnCoin,
    spawnBox: spawnBox,
    spawnCrystal: spawnCrystal,
    spawnBall: spawnBall,
    clearBodies: clearBodies,
    ptmCrystalSpots: ptmCrystalSpots,
    initialLayoutContext: initialLayoutContext,
    collectInitialLayout: collectInitialLayout,
    markSkillBox: markSkillBox,
    spawnInitialItem: spawnInitialItem,
    settlePile: settlePile,
    buildPile: buildPile,
    upperGuardActive: upperGuardActive,
    releaseUpperGuard: releaseUpperGuard,
    _rainVec: _rainVec,
    worldToScreen: worldToScreen,
    screenPointForWorld: screenPointForWorld,
    rainSpawnPoint: rainSpawnPoint,
    landingPoint: landingPoint,
    spawnDroppedCoin: spawnDroppedCoin,
    clearBoardBodiesForClear: clearBoardBodiesForClear,
    spawnEmeraldRewardCoin: spawnEmeraldRewardCoin,
    camBaseX: camBaseX,
    camBaseY: camBaseY,
    camBaseZ: camBaseZ,
    shakeWasActive: shakeWasActive,
    camLookY: camLookY,
    camLookZ: camLookZ,
    resize: resize,
    updateCameraShake: updateCameraShake,
    syncMeshes: syncMeshes
  };
};
