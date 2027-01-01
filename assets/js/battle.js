/* COIN PUSHER CHRONICLE バトル進行・戦闘計算・演出・ギミック・入力・スリープ保存・メインループ（Step 3分離）
   index.html 本体から移したHUD／コンボ／ゲージ／スキルストック、バトル進行・ダメージ・敵攻撃・
   WAVE遷移・クリア一掃、スキルカットイン＆全スキル・台パン・波動、
   コイン投入・開幕整列・ドロップボール・BOXドロップ、エリア2〜4全
   ギミック、盤面入力、スリープ保存復元、メインループ＆ウォッチドッグ。
   挙動・見た目・物理値・初期配置・バランス・ギミック・演出・音声・
   スリープ保存復元・セーブ互換性は分離前と完全同一。
   本体とは window.CPC.createBattle(ctx) で接続する。共通コンテキスト
   ctx（{ data, state, save, audio, phys, battle, ptm, ui }）は起動
   ブートストラップで生成され、createBattle / createPtm / createUi に
   同一の ctx が渡る。複数ファイルから読み書きするプリミティブ状態は
   ctx.state、セーブ・進行・覚醒計算・パーティ管理は ctx.save に集約し、
   本モジュールの関数は ctx.battle.* として登録する（コピーによる
   参照ズレ防止）。初期化（変数初期値・イベント結線）は ctx.battle.init()
   にまとめ、ブートストラップが battle → ptm → ui の順で呼ぶ。 */
window.CPC = window.CPC || {};
window.CPC.createBattle = function (ctx) {
"use strict";
var D = ctx.data;

/* ===== 大ボス raidMode 単一真実（Ver.1.2 Phase 2B・5.33） =====
   state.raidMode = null | "pv" | "emergency" が唯一の真実で、
   raidActive() / pvRaidActive() / emergencyRaidActive() は
   導出関数、書き換えは setRaidMode() 経由のみ。共通利用は
   大ボス描画（#raidBoss 3レイヤー・支点・fx・raid-dead・
   本体連動・敵3スロット骨格・bgm_13 ガード）だけに限定し、
   PV撮影スタジオ（カカシ・無限コイン・HUD隠し・1R完結
   ホーム復帰・セーブ遮断）と本番緊急ミッション（前哨・
   120秒・貢献・専用リザルト・active/lv 更新）は
   finishRaid(mode, result) で明確に分岐して相互不干渉にする。
   本戦セッション（貢献・タイマー・部位状態）はメモリのみで
   スリープ保存へは一切入れない */
ctx.state.raidMode = null;
ctx.state.emergencyRaid = null; // 本戦セッション（メモリのみ）
ctx.state.emergencyRaidPending = false; // initWave で本番大ボス化
ctx.battle.setRaidMode = function setRaidMode(mode) {
  ctx.state.raidMode =
    (mode === "pv" || mode === "emergency") ? mode : null;
  if (typeof document !== "undefined" && document.body) {
    document.body.classList.toggle("raid-emergency",
      ctx.state.raidMode === "emergency");
    document.body.classList.toggle("raid-pv",
      ctx.state.raidMode === "pv");
  }
  return ctx.state.raidMode;
};
ctx.battle.raidActive = function raidActive() {
  return ctx.state.raidMode === "pv" ||
    ctx.state.raidMode === "emergency";
};
ctx.battle.pvRaidActive = function pvRaidActive() {
  return ctx.state.raidMode === "pv";
};
ctx.battle.emergencyRaidActive = function emergencyRaidActive() {
  return ctx.state.raidMode === "emergency";
};
/* 緊急CLEAR確定後の通常回収・スキル点灯遮断。盤面一掃と合わせ、
   残存銀や遅延ボーナスが右上カウンター／SKILL!!へ接続する
   経路を二重に閉じる。翠龍貨だけは専用表示回収を許可する。 */
ctx.battle.emergencyClearCollectionBlocked =
function emergencyClearCollectionBlocked(session) {
  var s = session || ctx.state.emergencyRaid;
  return ctx.battle.emergencyRaidActive() && !!s &&
    s.finished && s.result === "win" &&
    !!s.clearCollectionBlocked;
};
/* 緊急討伐確定瞬間の残留ノイズ消去：●敵の攻撃中ピルと
   ダメージ数字ポップ（CRITICAL等）を、EMERGENCY CLEAR!見出し
   表示前に即時消す。バフピル・カード残秒は既存全クリア側 */
ctx.battle.clearEmergencyClearNoise =
function clearEmergencyClearNoise() {
  ctx.state.attackLockUiOn = false;
  if (typeof document === "undefined") return;
  if (document.body) {
    document.body.classList.remove("enemy-attack-lock");
  }
  var sign = document.getElementById("attackLockSign");
  if (sign) {
    sign.classList.remove("denied");
    sign.setAttribute("aria-hidden", "true");
  }
  var layer = document.getElementById("fxLayer");
  if (layer) {
    layer.querySelectorAll(".dmg").forEach(function (n) {
      n.remove();
    });
  }
  if (typeof ctx.battle.hideEmergencyPartBreakNotice ===
      "function") {
    ctx.battle.hideEmergencyPartBreakNotice();
  }
};
/* 緊急CLEAR演出の直列タイマー（Ver.-110）：シャワー開始から
   暗転開始まで3.30秒（着地した山積みを約1.4〜1.5秒鑑賞）→
   純黒フェードアウト0.48秒→黒100%ホールド0.25秒（裏で
   リザルトDOM準備・盤面掃除・プッシャー固定解除）→
   リザルト上の黒幕を0.28秒で明ける。 */
ctx.battle.EMERGENCY_CLEAR_TIMING = {
  rainToDarkMs: 3300,
  fadeOutMs: 480,
  blackHoldMs: 250,
  revealMs: 280
};
/* 緊急CLEAR完全暗転の解除：リザルト明け完了・次戦・リセット・
   ホーム復帰・リタイアの全経路で呼び、黒幕クラス・不透明度・
   pointer-eventsを残さない（フェイルセーフ） */
ctx.battle.clearEmergencyClearFade =
function clearEmergencyClearFade() {
  if (typeof document === "undefined") return;
  var fd = document.getElementById("finishDark");
  if (!fd) return;
  fd.classList.remove("show", "emergency-clear-fade",
    "emergency-clear-black", "emergency-clear-reveal");
  fd.style.opacity = "";
  fd.style.pointerEvents = "";
};
/* 大ボス数値（data.js EMERGENCY_RAID 一元管理・k=lv-1）。
   hpMult は検証タブ Phase 2B フック（メモリのみ・既定1） */
ctx.battle.emergencyRaidStats = function emergencyRaidStats(lv, hpMult) {
  var R = D.EMERGENCY_RAID || {};
  var level = Math.min(99, Math.max(1, Math.floor(lv) || 1));
  var k = level - 1;
  var mult = (typeof hpMult === "number" && hpMult > 0) ? hpMult : 1;
  var bodyHp = Math.max(1, Math.round(
    ((R.bodyHpBase || 25000) + (R.bodyHpPerLv || 2600) * k +
     (R.bodyHpQuad || 120) * k * k) * mult));
  var armHp = Math.max(1, Math.round(bodyHp * (R.armHpRate || 0.30)));
  var bodyAtk = Math.round((R.bodyAtkBase || 620) +
    (R.bodyAtkPerLv || 18) * k + (R.bodyAtkQuad || 0.05) * k * k);
  var armAtk = Math.round(bodyAtk * (R.armAtkRate || 0.75));
  return {
    lv: level, bodyHp: bodyHp, armHp: armHp,
    bodyAtk: bodyAtk, armAtk: armAtk,
    bodyFloor: Math.max(1, Math.ceil(
      bodyHp * (R.allyBodyFloorRate || 0.30))),
    timeLimitSec: R.timeLimitSec || 120
  };
};
/* 前哨1隊の生ダメージ：Σ(実覚醒のみ effAtk × 属性倍率) ×
   allyDamageRate × 検証倍率。空枠は0。atkOf(id) は実覚醒
   effAtk、multOf(id) は対ボス属性倍率を返す注入関数
   （Node ハーネスでも実コードのまま検証できる純粋計算） */
ctx.battle.emergencyAllyRawDamage =
function emergencyAllyRawDamage(teamIds, atkOf, multOf, rateMult) {
  var R = D.EMERGENCY_RAID || {};
  var sum = 0, filled = 0;
  (teamIds || []).forEach(function (id) {
    if (!id) return;
    filled++;
    sum += (atkOf(id) || 0) * (multOf(id) || 0);
  });
  var rate = (R.allyDamageRate || 2.4) *
    ((typeof rateMult === "number") ? rateMult : 1);
  return { damage: Math.floor(sum * rate), filled: filled };
};
/* 狙い部位文字列→敵スロット（0左腕／1本体／2右腕。不正は左腕） */
ctx.battle.emergencyTargetIndex = function emergencyTargetIndex(target) {
  return target === "body" ? 1 : target === "right" ? 2 : 0;
};
/* 決戦開始時の初期ターゲット：生存腕（左→右）優先、両腕破壊なら本体 */
ctx.battle.emergencyInitialTarget = function emergencyInitialTarget(parts) {
  var list = parts || ctx.state.enemies || [];
  if (list[0] && list[0].alive && list[0].hp > 0) return 0;
  if (list[2] && list[2].alive && list[2].hp > 0) return 2;
  if (list[1] && list[1].alive && list[1].hp > 0) return 1;
  return -1;
};
/* 前哨ダメージ適用（純粋計算・Ver.-105部位指定）：
   指定部位から削り、破壊・既破壊・本体30%下限到達時の余剰は
   生存腕→本体（本体指定時は生存腕 左→右）へ自動追い打ちして
   空振りゼロにする。腕キャップなし。本体は破壊腕数による
   被ダメ倍率（1.0／1.3／1.6）を適用し、生ダメージ消費と
   実減少量を分離する（貢献・予想は実減少量のみ）。
   parts は [{hp,maxHp,alive}×3] を直接書き換える */
ctx.battle.applyEmergencyAllyDamage =
function applyEmergencyAllyDamage(parts, rawDamage, bodyFloor, target) {
  var remain = Math.max(0, Math.floor(rawDamage) || 0);
  var initialRemain = remain;
  var applied = 0, broken = [];
  var targetIdx = (target === 0 || target === 1 || target === 2)
    ? target : ctx.battle.emergencyTargetIndex(target);
  var order = targetIdx === 1 ? [1, 0, 2]
    : targetIdx === 2 ? [2, 0, 1] : [0, 2, 1];
  order.forEach(function (idx) {
    if (remain <= 0) return;
    var part = parts[idx];
    if (!part || !part.alive || part.hp <= 0) return;
    if (idx === 1) {
      var floor = Math.max(1, bodyFloor || 1);
      var can = Math.max(0, part.hp - floor);
      if (can <= 0) return;
      var mult = ctx.battle.emergencyBodyDamageMult(parts);
      var dealtBody = Math.min(can, Math.floor(remain * mult));
      if (dealtBody <= 0) return;
      var consumed = dealtBody >= can
        ? Math.min(remain, Math.ceil(can / mult)) : remain;
      part.hp -= dealtBody;
      remain -= consumed;
      applied += dealtBody;
      return;
    }
    var dealt = Math.min(part.hp, remain);
    if (dealt <= 0) return;
    part.hp -= dealt;
    remain -= dealt;
    applied += dealt;
    if (part.hp <= 0) {
      part.hp = 0;
      part.alive = false;
      broken.push(idx);
    }
  });
  return { applied: applied, broken: broken,
           rawConsumed: initialRemain - remain, remain: remain };
};
/* 破壊腕数による本体被ダメージ倍率（中央1箇所の計算） */
ctx.battle.emergencyBodyDamageMult =
function emergencyBodyDamageMult(parts) {
  var R = D.EMERGENCY_RAID || {};
  var brokenCount = 0;
  [0, 2].forEach(function (idx) {
    var part = parts && parts[idx];
    if (part && !part.alive && !part.absent) brokenCount++;
  });
  return 1 + (R.partBreakBonusRate || 0.30) * brokenCount;
};
/* 決戦中の本体HP75%／50%／25%補充。各閾値は1回だけ銀6枚を
   isBonus相当で盤面上部へ降らせる。決戦開始時点で通過済みの
   閾値は全てスキップ済みにし、開幕盤面の飽和を防ぐ。 */
ctx.battle.emergencyBodyHpBonusThresholds =
function emergencyBodyHpBonusThresholds() {
  var R = D.EMERGENCY_RAID || {};
  return Array.isArray(R.bodyHpBonusThresholds) &&
    R.bodyHpBonusThresholds.length
    ? R.bodyHpBonusThresholds.slice() : [0.75, 0.50, 0.25];
};
ctx.battle.markEmergencyBodyHpBonusesSkipped =
function markEmergencyBodyHpBonusesSkipped(session, body) {
  var s = session || ctx.state.emergencyRaid;
  var b = body || (ctx.state.enemies && ctx.state.enemies[1]);
  if (!s || !b || !(b.maxHp > 0)) return [];
  var thresholds = ctx.battle.emergencyBodyHpBonusThresholds();
  if (!Array.isArray(s.bodyHpBonusGranted) ||
      s.bodyHpBonusGranted.length !== thresholds.length) {
    s.bodyHpBonusGranted = thresholds.map(function () { return false; });
  }
  var ratio = Math.max(0, b.hp) / b.maxHp;
  thresholds.forEach(function (threshold, i) {
    if (ratio <= threshold) s.bodyHpBonusGranted[i] = true;
  });
  return s.bodyHpBonusGranted.slice();
};
ctx.battle.maybeEmergencyBodyHpBonus =
function maybeEmergencyBodyHpBonus(idx) {
  var session = ctx.state.emergencyRaid;
  if (!ctx.battle.emergencyRaidActive() || idx !== 1 ||
      !session || session.phase !== "fight" || session.finished ||
      ctx.state.battleOver ||
      ctx.battle.emergencyClearCollectionBlocked(session)) return 0;
  var body = ctx.state.enemies && ctx.state.enemies[1];
  if (!body || !body.alive || body.hp <= 0 || !(body.maxHp > 0)) return 0;
  var thresholds = ctx.battle.emergencyBodyHpBonusThresholds();
  if (!Array.isArray(session.bodyHpBonusGranted) ||
      session.bodyHpBonusGranted.length !== thresholds.length) {
    ctx.battle.markEmergencyBodyHpBonusesSkipped(session, body);
  }
  var ratio = body.hp / body.maxHp;
  var granted = 0;
  thresholds.forEach(function (threshold, i) {
    if (session.bodyHpBonusGranted[i] || ratio >= threshold) return;
    session.bodyHpBonusGranted[i] = true; // 同時ヒットでも二重付与しない
    granted++;
    var R = D.EMERGENCY_RAID || {};
    ctx.battle.dropEnemyCoins(1,
      Math.max(0, Math.floor(R.bodyHpBonusCoins) || 6));
  });
  return granted;
};

/* 翠龍貨獲得式（data.js EMERGENCY_RAID一元管理）：
   Lv1〜10は30+10k、Lv11以降は120+5(lv-10)。部位ボーナスは
   前哨／決戦で実際に破壊した腕だけを数え、本体撃破に連動して
   自動撃破された腕は含めない */
ctx.battle.emergencyReward = function emergencyReward(lv, brokenCount) {
  var R = D.EMERGENCY_RAID || {};
  var level = Math.min(99, Math.max(1, Math.floor(lv) || 1));
  var base = level <= 10
    ? (R.rewardBaseLv1 || 30) +
      (R.rewardBasePerLv || 10) * (level - 1)
    : (R.rewardBaseLv10 || 120) +
      (R.rewardBaseAfterLv10PerLv || 5) * (level - 10);
  var arms = Math.min(2, Math.max(0, Math.floor(brokenCount) || 0));
  var part = arms * (R.rewardPartBreak || 5);
  return { base: base, part: part, total: base + part,
           brokenArms: arms };
};
ctx.battle.noteEmergencyBrokenArm =
function noteEmergencyBrokenArm(idx) {
  var session = ctx.state.emergencyRaid;
  if (!session || (idx !== 0 && idx !== 2)) return;
  if (!Array.isArray(session.brokenArms)) session.brokenArms = [];
  if (session.brokenArms.indexOf(idx) < 0) {
    session.brokenArms.push(idx);
  }
};
ctx.battle.emergencyBrokenArmCount =
function emergencyBrokenArmCount(session) {
  var seen = {};
  ((session && session.brokenArms) || []).forEach(function (idx) {
    if (idx === 0 || idx === 2) seen[idx] = true;
  });
  return (seen[0] ? 1 : 0) + (seen[2] ? 1 : 0);
};
/* 未回収翠龍貨の一括吸収：総数は勝利確定時に先に確定し、
   emergencyCoinsへの加算も結果1回ガード内で済ませる。ここでは
   残った緑コインをcountedゴースト化し、横落ち・残留・時間切れ・
   歯車・スキップ・遷移のどの経路でも表示総数と加算総数を
   100%一致させるための吸収済み状態だけを確定する */
ctx.battle.absorbEmergencyReward =
function absorbEmergencyReward(session) {
  if (!session || session.result !== "win" ||
      !(session.rewardTotal > 0)) return 0;
  if (session.rewardAbsorbedDone) {
    return session.rewardAbsorbed || 0;
  }
  var now = performance.now();
  ctx.phys.bodies.forEach(function (b) {
    if (b.kind === "coin" && b.color === "emerald" &&
        !b.counted && !b.sideFallen) {
      b.counted = true; b.countedAt = now;
      b.removeAt = now + 650; // counted即ゴースト化（5.28）
      b.asleep = false; b.sleepT = 0;
    }
  });
  session.rewardAbsorbed = Math.max(0,
    session.rewardTotal - (session.rewardVisualCollected || 0));
  session.rewardAbsorbedDone = true;
  return session.rewardAbsorbed;
};
/* EMERGENCY CLEAR!中の翠龍貨3D落下。表示総数は獲得70枚以下なら
   全枚、71枚以上なら70枚までとし、補充で上限を超えない。
   プッシャー最奥到達後、約0.8〜1.1秒かけて1枚ずつ時間分散し、
   X・Z広域ランダム散布＋初期傾き＋微角速度で自然な山積みに
   する。セーブ加算・リザルト表示は討伐時確定総数のまま100%
   一致させる。翠龍貨は通常銀カウンター・ゲージ・コンボ・
   通常ドロップへ一切接続しない。 */
ctx.battle.startEmergencyRewardRain =
function startEmergencyRewardRain(session, gen, delayMs) {
  if (!session || session.result !== "win" ||
      !(session.rewardTotal > 0)) return 0;
  var R = D.EMERGENCY_RAID || {};
  var visualCap = Math.min(70, Math.max(1,
    Math.floor(R.rewardVisualMax) || 70));
  var visualTotal = Math.min(visualCap, session.rewardTotal);
  session.rewardVisualTotal = visualTotal;
  session.rewardVisualSpawned = 0;
  var rainMs = visualTotal <= 1 ? 0
    : Math.round(800 + (Math.min(visualTotal, 70) - 1) / 69 * 300);
  session.rewardRainDurationMs = rainMs;
  var baseDelay = Math.max(0, Math.floor(delayMs) || 0);
  var spawnOne = function (index) {
    if (gen !== ctx.state.battleGeneration ||
        ctx.state.emergencyRaid !== session ||
        session.rewardAbsorbedDone) return;
    if ((session.rewardVisualSpawned || 0) !== index) return;
    var boardCoins = 0;
    ctx.phys.bodies.forEach(function (b) {
      if (b.kind === "coin" && !b.counted) boardCoins++;
    });
    if (boardCoins >= ctx.phys.MAX_COINS) {
      ctx.battle.battleLater(function () { spawnOne(index); },
        45, true);
      return;
    }
    ctx.phys.spawnEmeraldRewardCoin(index, visualTotal);
    session.rewardVisualSpawned = index + 1;
    session.rewardSpawned = (session.rewardSpawned || 0) + 1;
  };
  for (var i = 0; i < visualTotal; i++) {
    (function (index) {
      var at = baseDelay + (visualTotal <= 1 ? 0
        : Math.round(rainMs * index / (visualTotal - 1)));
      ctx.battle.battleLater(function () { spawnOne(index); },
        at, true);
    })(i);
  }
  return visualTotal;
};

// スリープ保存・再開待ち（進行完全停止）
/* ？珠出現の抽選。3色珠本番固定：各WAVE全滅時100%出現し、
   蒼珠88%／紅珠10%／金珠2%で色を決める（PTMでは出さない。
   Ver.-23で旧スライダー2本を削除し本番固定＋検証タブの
   珠ドロップ強制（メモリ保持のみ・再読み込みで通常）だけが
   色を上書きできる。ENABLE_DEV_TAB=false では強制も無効） */
ctx.battle.isExtremeBattle = function isExtremeBattle() {
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.inBattle) return false;
  if (ctx.battle.raidActive() || ctx.state.pvRaidPending || ctx.state.emergencyRaidPending) return false;
  var curM = ctx.save.MISSIONS[ctx.state.currentMissionIndex];
  return !!(curM && /_extreme$/.test(String(curM.difficulty || "")));
};

ctx.battle.enragedBossTurn = function enragedBossTurn(e) {
  if (!ctx.battle.isExtremeBattle()) return 14;
  return (e && e.moonrageCapable) ? 11 : 12;
};

ctx.battle.rollMonsterBall = function rollMonsterBall() {
  var forced = (ctx.data.ENABLE_DEV_TAB && ctx.state.ballForceColor) || "";
  if (forced === "blue" || forced === "red" || forced === "gold") return forced;
  if (ctx.battle.isExtremeBattle()) return "gold";
  var goldRate = ctx.save.BALL_DEFAULTS.goldRate;
  var redRate = ctx.save.BALL_DEFAULTS.redRate;
  var r = Math.random() * 100;
  return r < goldRate ? "gold" : r < goldRate + redRate ? "red" : "blue";
};

/* 検証タブ「盤面へ即テスト投下」：通常クエストのバトル中のみ。
   本番経路（dropMonsterBall）をそのまま使うため、金珠は黄金
   フラッシュ＋バナー＋キラキラSEも発火し、回収〜リザルト開封
   ＆コンプ判定まで本番どおり検証できる */
ctx.battle.devDropBall = function devDropBall(color) {
  if (!ctx.data.ENABLE_DEV_TAB) return false;
  if (color !== "blue" && color !== "red" && color !== "gold") return false;
  if (ctx.state.screen !== "battle" || ctx.state.battleOver ||
      ctx.state.finishPhase > 0) return false;
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun &&
      ctx.state.ptmRun.inBattle) return false; // PTM中は投下不可
  ctx.state.pendingBallColors.push(color); // スリープ保存でも落下待ちとして保持
  ctx.battle.dropMonsterBall(color, false);
  return true;
};

/* 金珠出現の黄金フラッシュ（非停止・操作不干渉。省エネ時は出さない） */
ctx.battle.showGoldBallFlash = function showGoldBallFlash() {
  if (ctx.state.prefersReduced) return;
  var layer = document.getElementById("fxLayer") || document.body;
  var flash = document.createElement("div");
  flash.className = "gold-ball-flash";
  layer.appendChild(flash);
  if (flash.animate) {
    flash.animate([
      { opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 0 }
    ], { duration: 720, easing: "ease-out" }).onfinish = function () { flash.remove(); };
  } else setTimeout(function () { flash.remove(); }, 720);
};

/* WAVEクリア時に抽選し、当たれば少し遅らせて台の上へ落とす。
   最終WAVEの抽選はクリア確定前に行い（allowDuringFinish）、ボールは
   盤面一掃中に落として両壁＋高速一掃で手前へ回収されればゲットになる。
   クリア確定後（finishPhase>0）は新規の出現判定を一切行わない */
ctx.battle.scheduleMonsterBall = function scheduleMonsterBall(delayMs, allowDuringFinish, dropX) {
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.inBattle) return; // PTM中はボールなし（宝箱が報酬）
  if (typeof ctx.state.finishPhase !== "undefined" && ctx.state.finishPhase > 0) return;
  var color = ctx.battle.rollMonsterBall();
  if (!color) return;
  ctx.state.pendingBallColors.push(color); // 落下待ちとして記録（スリープ復元で降らせ直す）
  ctx.battle.battleLater(function () { ctx.battle.dropMonsterBall(color, allowDuringFinish, dropX); }, delayMs);
};

/* 通常クエストの珠ドロップ（Ver.2026-12-29-78）：全エリア・全難易度
   （初級・中級・上級）とも1WAVEにつき1個（1ステージ計3個）へ統一。
   Ver.-73の珠補填（中級W2で2個・上級W2／W3で2個ずつ）は廃止。
   色抽選（蒼88/紅10/金2）は従来通り。チュートリアルは計1個、
   PTMは0個（scheduleMonsterBall側で抑止）のまま不変 */
ctx.battle.waveBallDropCount = function waveBallDropCount() {
  return 1;
};
/* WAVEクリア時の珠ドロップ一式（全難易度1WAVE1個） */
ctx.battle.scheduleWaveBalls = function scheduleWaveBalls(delayMs, allowDuringFinish) {
  if (ctx.battle.emergencyRaidActive()) return; // 本戦は通常珠を遮断
  var count = ctx.battle.waveBallDropCount();
  for (var i = 0; i < count; i++) {
    ctx.battle.scheduleMonsterBall(delayMs + i * 650, allowDuringFinish,
      i === 0 ? 0 : (ctx.state.wave % 2 ? -0.9 : 0.9));
  }
};

ctx.battle.dropMonsterBall = function dropMonsterBall(color, allowDuringFinish, dropX) {
  if (ctx.battle.emergencyRaidActive()) return; // 本戦は通常珠を遮断
  if (ctx.state.openingActive || ctx.state.cutinActive || ctx.state.enemyCutinActive) { // 一時停止中は終了後に落とす
    ctx.battle.battleLater(function () { ctx.battle.dropMonsterBall(color, allowDuringFinish, dropX); }, 350);
    return;
  }
  var pendingIdx = ctx.state.pendingBallColors.indexOf(color);
  if (pendingIdx >= 0) ctx.state.pendingBallColors.splice(pendingIdx, 1); // 落下確定／中止で記録を消す
  if (typeof ctx.state.finishPhase !== "undefined" && ctx.state.finishPhase >= 2) return; // 暗転後は出さない
  if (typeof ctx.state.finishSeMuted !== "undefined" && ctx.state.finishSeMuted) return;
  // クリア確定後の新規出現は停止（確定前に抽選済みの最終WAVE分だけ例外）
  if (typeof ctx.state.finishPhase !== "undefined" && ctx.state.finishPhase > 0 &&
      !allowDuringFinish) return;
  if (ctx.state.battleOver && ctx.state.finishPhase === 0) return; // ゲームオーバー後は出さない
  // 一番奥の真ん中の上部（コイン投下位置と同じ、奥壁前の残った
  // プッシャー上面の中央）から真下に落とす。プッシャー上面や
  // コインの山に着地して転がり始め、コインやプッシャーに押され
  // ながら手前か左右かへ落ちるのを待つ。最終WAVEの全回収中も同じ
  // 位置から落とし、両壁＋盤面一掃で手前へ回収されればゲットになる
  var bx = (typeof dropX === "number" && isFinite(dropX)) ? dropX : 0;
  var b = ctx.phys.spawnBall(color, bx, 3.25, ctx.phys.DROP_Z);
  b.v = [0, -1.0, 0];
  b.w = [0, 0, 0];
  b.dropping = true; b.dropX = bx; b.dropZ = ctx.phys.DROP_Z; b.dropQ = b.q.slice();
  // クリア確定後（一掃中）は出現通知バナーを出さない（GET!!のみ表示）
  if (!(typeof ctx.state.finishPhase !== "undefined" && ctx.state.finishPhase > 0)) {
    ctx.battle.showBallToast(color === "gold" ? "✦ 金珠 出現!! ✦"
      : color === "red" ? "紅珠 出現！レア！" : "蒼珠 出現！",
      color, color === "gold" ? 3200 : 2800);
  }
  if (color === "gold") ctx.battle.showGoldBallFlash(); // 出現の瞬間に黄金フラッシュ
  ctx.audio.ballAppearSound(color);
  ctx.battle.updateHud();
};

/* ゲットした珠の保持数表示（画面上部）。中身は開封まで不明なので
   蒼・紅・金の個数だけを示す */
ctx.battle.heldBallCounts = function heldBallCounts() {
  var blue = 0, red = 0, gold = 0;
  ctx.state.heldBallColors.forEach(function (c) {
    if (c === "gold") gold++; else if (c === "red") red++; else blue++;
  });
  return { blue: blue, red: red, gold: gold, total: ctx.state.heldBallColors.length };
};

ctx.battle.heldBallSummary = function heldBallSummary() {
  var c = ctx.battle.heldBallCounts(), parts = [];
  if (c.blue) parts.push("蒼珠×" + c.blue);
  if (c.red) parts.push("紅珠×" + c.red);
  if (c.gold) parts.push("金珠×" + c.gold);
  return parts.join("・");
};

ctx.battle.updateBallHud = function updateBallHud(pop) {
  var wrap = document.getElementById("ballHeld");
  if (!wrap) return;
  var c = ctx.battle.heldBallCounts();
  var blueEl = document.getElementById("ballHeldBlue");
  var redEl = document.getElementById("ballHeldRed");
  var goldEl = document.getElementById("ballHeldGold");
  blueEl.classList.toggle("show", c.blue > 0);
  blueEl.querySelector("b").textContent = c.blue;
  redEl.classList.toggle("show", c.red > 0);
  redEl.querySelector("b").textContent = c.red;
  if (goldEl) {
    goldEl.classList.toggle("show", c.gold > 0);
    goldEl.querySelector("b").textContent = c.gold;
  }
  wrap.classList.toggle("show", c.total > 0);
  // ヘッダー2段目（ボール所持数ピル）は保持がある時だけ開く
  var topbar = document.getElementById("topbar");
  if (topbar) topbar.classList.toggle("has-balls", c.total > 0);
  wrap.setAttribute("aria-label", "ゲットした珠" + c.total + "個" +
    (c.total ? "（" + ctx.battle.heldBallSummary() + "）" : ""));
  if (pop && c.total > 0) {
    wrap.classList.remove("pop"); void wrap.offsetWidth; wrap.classList.add("pop");
  }
};
 // WAVE移行・WARNING演出中に保留する通知バナー
ctx.battle.ballToastHeld = function ballToastHeld() {
  // クリア後の盤面一掃中（finishPhase>0）はバトル再開がないため保留しない
  if (typeof ctx.state.finishPhase !== "undefined" && ctx.state.finishPhase > 0) return false;
  return (typeof ctx.state.warnSeqActive !== "undefined" && ctx.state.warnSeqActive) ||
         (typeof ctx.state.waveTransition !== "undefined" && ctx.state.waveTransition);
};

/* 珠出現バナー等の通知タイマー（Ver.2026-12-25-24）。
   蒼珠・紅珠は2.8秒、金珠は3.2秒で自動フェードアウトする。
   歯車メニュー／スリープ中は残り時間を保持して止め、閉じた・
   復帰した瞬間に残りから再開する（裏で消え切らない／居座らない） */
ctx.battle.armBallToastTimer = function armBallToastTimer(ms, phase) {
  clearTimeout(ctx.state.ballToastTimer);
  ctx.state.ballToastPhase = phase;
  ctx.state.ballToastRemain = null;
  ctx.state.ballToastEndsAt = performance.now() + ms;
  ctx.state.ballToastTimer = setTimeout(function () {
    ctx.state.ballToastTimer = null;
    ctx.state.ballToastPhase = null;
    ctx.state.ballToastEndsAt = 0;
    if (phase === "flush") { ctx.battle.flushBallToastQueue(); return; }
    var el = document.getElementById("ballToast");
    if (el) el.classList.remove("show");
    // 保留分があれば少し間を置いて次を表示する
    if (ctx.state.ballToastQueue.length && !ctx.battle.ballToastHeld()) {
      ctx.battle.armBallToastTimer(280, "flush");
    }
  }, ms);
};
ctx.battle.pauseBallToastTimer = function pauseBallToastTimer() {
  if (!ctx.state.ballToastTimer) return;
  ctx.state.ballToastRemain = Math.max(0,
    (ctx.state.ballToastEndsAt || performance.now()) - performance.now());
  clearTimeout(ctx.state.ballToastTimer);
  ctx.state.ballToastTimer = null;
};
ctx.battle.resumeBallToastTimer = function resumeBallToastTimer() {
  if (ctx.state.ballToastRemain == null || !ctx.state.ballToastPhase) return;
  var remain = ctx.state.ballToastRemain;
  var phase = ctx.state.ballToastPhase;
  ctx.battle.armBallToastTimer(Math.max(60, remain), phase);
};
ctx.battle.clearBallToastTimerState = function clearBallToastTimerState() {
  clearTimeout(ctx.state.ballToastTimer);
  ctx.state.ballToastTimer = null;
  ctx.state.ballToastPhase = null;
  ctx.state.ballToastRemain = null;
  ctx.state.ballToastEndsAt = 0;
};

ctx.battle.showBallToastNow = function showBallToastNow(text, cls, ms) {
  var el = document.getElementById("ballToast");
  if (!el) return;
  el.textContent = text;
  el.className = cls || "blue";
  void el.offsetWidth;
  el.classList.add("show");
  ctx.battle.armBallToastTimer(ms || 2400, "show");
};

ctx.battle.showBallToast = function showBallToast(text, cls, ms) {
  // クリア確定後・盤面一掃中は出現／ゲット／失敗の通知バナーを一切
  // 出さず、既存ボールを落とした時の「GET!!」ポップだけを表示する
  if (typeof ctx.state.finishPhase !== "undefined" && ctx.state.finishPhase > 0) return;
  if (ctx.battle.ballToastHeld()) { // WARNING／FINAL ROUND等に被せない
    ctx.state.ballToastQueue.push({ text: text, cls: cls, ms: ms });
    return;
  }
  ctx.battle.showBallToastNow(text, cls, ms);
};

/* WAVE移行・ボス突入演出が終わりバトル再開したタイミングで保留分を表示 */
ctx.battle.flushBallToastQueue = function flushBallToastQueue() {
  if (typeof ctx.state.finishPhase !== "undefined" && ctx.state.finishPhase > 0) {
    ctx.battle.clearBallToastQueue(); // クリア後は保留分も表示しない
    return;
  }
  if (ctx.battle.ballToastHeld() || !ctx.state.ballToastQueue.length) return;
  var item = ctx.state.ballToastQueue.shift();
  ctx.battle.showBallToastNow(item.text, item.cls, item.ms);
};

/* 表示中の通知バナーを演出開始時に引っ込めて保留キュー先頭へ戻す */
ctx.battle.holdCurrentBallToast = function holdCurrentBallToast() {
  var el = document.getElementById("ballToast");
  if (!el || !el.classList.contains("show")) return;
  var cls = el.classList.contains("gold") ? "gold" :
            el.classList.contains("red") ? "red" :
            el.classList.contains("crystal") ? "crystal" :
            el.classList.contains("lost") ? "lost" : "blue";
  ctx.state.ballToastQueue.unshift({ text: el.textContent, cls: cls, ms: 2200 });
  ctx.battle.clearBallToastTimerState();
  el.classList.remove("show");
};

ctx.battle.clearBallToastQueue = function clearBallToastQueue() {
  ctx.state.ballToastQueue.length = 0;
  ctx.battle.clearBallToastTimerState();
  var el = document.getElementById("ballToast");
  if (el) el.classList.remove("show");
};

/* ===== ラウンド戦闘中フラグの一元管理（2026-12-25-18） =====
   ctx.state.roundActive が「現在ラウンドが正式に開始しており、手前へ
   落ちたコインを味方攻撃カウント（攻撃ドット laneAtkCount／スキル
   チャージ laneCharge）へ計上してよいか」の単一の真実。除外区間は
   ①敵全滅〜次WAVE登場完了 ②BOSS DANGER（WARNING〜FINAL ROUND）
   演出中〜ボス戦正式開始 ③開幕初期配置演出中 ④クリア確定後。
   OFFにするのは endRound()（beginWaveClear／startOpeningSetup／
   resetBattle／ゲームオーバー／PTMクリア確定）だけ、ONにするのは
   beginRound()（開幕配置完了／WAVE移行・FINAL ROUND・PTM次WAVEの
   各完了コールバック／スリープ復元の正規化先／ウォッチドッグ
   フェイルセーフ）だけに限定し、他所で直接書き換えない。
   roundSeq はラウンド世代番号で、endRound のたびに進む。飛行中の
   味方攻撃（shootLight）とカットイン繰延ヒット（hitEnemy）は発射
   時点の roundSeq を保持し、世代が変わっていたら次WAVEへ持ち越さず
   破棄する。除外区間中も銀コイン所持（fallenCount）・スキルBOX・
   覚醒の結晶の回収と手前落下チャリンSEは通常通り活かし、既存の
   攻撃ドット／チャージは減らさず維持する。敵行動カウント
   （onCoinInserted の turn 減算）も除外区間中は減らさない */
ctx.battle.roundCountingActive = function roundCountingActive() {
  return !!ctx.state.roundActive && ctx.state.screen === "battle" &&
    !ctx.state.battleOver &&
    !(typeof ctx.state.finishPhase !== "undefined" && ctx.state.finishPhase > 0) &&
    !ctx.state.waveTransition && !ctx.state.warnSeqActive &&
    !ctx.state.openingActive && !ctx.state.enemyCutinActive;
};

/* 次ラウンド正式開始の瞬間に呼ぶ。ここから落下コインの計上を再開 */
ctx.battle.beginRound = function beginRound() {
  ctx.state.roundActive = true;
};

/* 未消化の味方攻撃キュー／予約／遅延タイマーを次WAVEへ持ち越さない。
   飛行中ミニキャラの演出・タイマーも止めてカウンタを戻す */
ctx.battle.clearPendingAllyAttacks = function clearPendingAllyAttacks() {
  var queue = ctx.state.pendingAllyAttacks || [];
  queue.slice().forEach(function (shot) {
    if (shot && typeof shot.cancel === "function") shot.cancel();
  });
  queue.length = 0;
  if (typeof ctx.state.pendingSkillTimers !== "undefined") {
    ctx.state.pendingSkillTimers.forEach(function (t) { clearTimeout(t); });
    ctx.state.pendingSkillTimers.length = 0;
  }
};

/* ラウンド終了／除外区間突入。世代を進めて遅延ダメージを無効化し、
   未消化キューをクリアする（既存ドット／チャージ自体は維持） */
ctx.battle.endRound = function endRound() {
  ctx.state.roundActive = false;
  ctx.state.roundSeq = (ctx.state.roundSeq || 0) + 1;
  ctx.battle.clearPendingAllyAttacks();
};

/* フェイルセーフ：歯車一時停止・敵攻撃ロック・スリープ復元・遷移
   タイマー消失などで roundActive が OFF のまま固まらないよう、
   「明らかに通常バトル中（生存敵あり・移行／警告／開幕／クリア
   演出なし）」ならウォッチドッグから正式開始へ戻す。敵全滅中や
   開幕バナー表示中（openingBannerUntil 以前）は戻さない */
ctx.battle.syncRoundActiveFailsafe = function syncRoundActiveFailsafe(now) {
  if (ctx.state.roundActive) return;
  if (ctx.state.screen !== "battle" || ctx.state.battleOver ||
      ctx.state.finishPhase > 0 || ctx.state.waveTransition ||
      ctx.state.warnSeqActive || ctx.state.openingActive ||
      ctx.state.enemyCutinActive ||
      ctx.state.overlayScreenOpen || ctx.state.sleepPaused) return;
  if (ctx.state.openingBannerUntil && now < ctx.state.openingBannerUntil) return;
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun &&
      ctx.state.ptmRun.transitioning) return;
  var alive = ctx.state.enemies && ctx.state.enemies.some(function (e) {
    return e && !e.absent && e.alive;
  });
  if (alive) ctx.battle.beginRound();
};

/* PTM限定「お宝発見！！」ポップ：初期盤面に覚醒の結晶がある部屋
   だけ、1個目の結晶が降下して着地する瞬間に同期して盤面上部へ
   黒帯＋黄金文字でドンッと出し、約1.5秒見せてフェードアウト
   する（結晶なし部屋・通常クエストでは出さない）。開幕バナーや
   援護通知とは同時表示しない（startOpeningSetup側で直列化）。
   操作は一切邪魔しない（pointer-events:none）。タイマーはここで
   一元管理し、cancelOpeningSetup / resetBattle / ptmCleanupBattle /
   スリープ復元経由で必ず消えるようにする */
var treasureTimers = [];
/* 開幕・お宝発見タイマーは残り時間保持型エントリ
   {id, fn, remaining, startedAt, fired} で管理する（Ver.-23
   完全一時停止：歯車メニュー中は止め、閉じた瞬間に残り時間
   から再開する。スリープ凍結中も発火させない） */
function armPausableTimer(list, entry) {
  if (ctx.state.sleepPaused || ctx.state.ptmTutorialPause ||
      (typeof ctx.ui.isMenuModalOpen === "function" && ctx.ui.isMenuModalOpen())) {
    entry.id = null; return; // 再開まで発火させない
  }
  entry.startedAt = performance.now();
  entry.id = setTimeout(function () {
    entry.id = null; entry.fired = true;
    var i = list.indexOf(entry);
    if (i >= 0) list.splice(i, 1);
    entry.fn();
  }, Math.max(0, entry.remaining));
}
function schedulePausableTimer(list, fn, ms) {
  var entry = { id: null, fn: fn, remaining: ms, startedAt: 0, fired: false };
  list.push(entry);
  armPausableTimer(list, entry);
  return entry;
}
function pausePausableTimers(list) {
  var now = performance.now();
  list.forEach(function (t) {
    if (t.id) {
      clearTimeout(t.id); t.id = null;
      t.remaining = Math.max(0, t.remaining - (now - t.startedAt));
    }
  });
}
function resumePausableTimers(list) {
  list.slice().forEach(function (t) {
    if (!t.id && !t.fired) armPausableTimer(list, t);
  });
}
function clearPausableTimers(list) {
  list.forEach(function (t) { if (t.id) clearTimeout(t.id); t.fired = true; });
  list.length = 0;
}
ctx.battle.scheduleOpeningTimer = function scheduleOpeningTimer(fn, ms) {
  return schedulePausableTimer(ctx.state.openingTimers, fn, ms);
};
ctx.battle.clearOpeningTimers = function clearOpeningTimers() {
  clearPausableTimers(ctx.state.openingTimers);
};
ctx.battle.clearTreasurePop = function clearTreasurePop() {
  clearPausableTimers(treasureTimers);
  var el = document.getElementById("treasurePop");
  if (el) {
    el.classList.remove("show", "fade", "double");
    el.setAttribute("aria-hidden", "true");
  }
};
ctx.battle.showTreasurePop = function showTreasurePop(crystalCount) {
  var el = document.getElementById("treasurePop");
  if (!el || !(crystalCount >= 1)) return;
  ctx.battle.clearTreasurePop();
  var dbl = crystalCount >= 2;
  el.querySelector(".tp-main").textContent = dbl ? "超大当たり！！" : "お宝発見！！";
  el.querySelector(".tp-sub").textContent = dbl
    ? "覚醒の結晶 ×2 出現！" : "覚醒の結晶が出現！";
  el.classList.toggle("double", dbl);
  el.setAttribute("aria-hidden", "false");
  void el.offsetWidth; // 登場アニメを毎回最初から再生する
  el.classList.add("show");
  /* 専用SEは重ねない：結晶の着地クリスタル音（playOpeningLandSound
     "crystal"）がそのまま発見のアクセントになる */
  schedulePausableTimer(treasureTimers, function () {
    el.classList.add("fade"); // 約1.5秒表示→フェードアウト
  }, 1500);
  schedulePausableTimer(treasureTimers, function () {
    ctx.battle.clearTreasurePop(); // 約1.85秒で完全消去
  }, 1850);
};

/* 緊急限定 deferOpening：暗転〜前哨中は空盤面＆投入ロック。
   旧盤面コイン・BOX・珠を描画／物理から除去し、開幕SE予約も
   止める。FIGHT同時の startOpeningSetup が buildPile で
   28枚＋BOX1を再配置する（配置・物理・15秒0枚は不変） */
ctx.battle.clearEmergencyBoardForDefer =
function clearEmergencyBoardForDefer() {
  ctx.battle.endRound();
  ctx.battle.clearTreasurePop();
  ctx.battle.cancelCutin();
  ctx.battle.cancelCoinRain();
  if (typeof ctx.audio.cancelCoinClicks === "function") {
    ctx.audio.cancelCoinClicks();
  }
  ctx.state.openingToken++;
  ctx.battle.clearOpeningTimers();
  ctx.state.openingActive = true; // FIGHT開幕完了まで投入ロック
  ctx.state.openingBannerUntil = 0;
  ctx.state.activePointers = {};
  ctx.state.pendingRainCoins = 0;
  ctx.state.pendingBonusCoins = 0;
  if (ctx.phys.guide) ctx.phys.guide.visible = false;
  ctx.phys.bodies.forEach(function (b) {
    if (b.mesh && ctx.phys.scene) ctx.phys.scene.remove(b.mesh);
  });
  ctx.phys.bodies.length = 0;
  ctx.battle.hideBattleBanner();
};

ctx.battle.cancelOpeningSetup = function cancelOpeningSetup() {
  ctx.battle.clearTreasurePop();
  if (typeof ctx.audio.cancelCoinClicks === "function") {
    ctx.audio.cancelCoinClicks(); // スキップ・離脱時は予約／余韻SEも止める
  }
  ctx.state.openingToken++;
  ctx.battle.clearOpeningTimers();
  ctx.state.openingActive = false;
  ctx.state.openingBannerUntil = 0; // キャンセル後はフェイルセーフを待たせない
  if (ctx.state.extremeOpeningActive) {
    ctx.state.extremeOpeningActive = false;
    ctx.state.warnSeqActive = false;
    ctx.state.waveTransition = false;
    ctx.state.isWaveTransitioning = false;
    ctx.state.waveTransitionSince = 0;
    ctx.battle.hideWarningFx();
    if (ctx.state.comboEl) ctx.state.comboEl.classList.remove("warn-hidden");
  }
  ctx.phys.bodies.forEach(function (b) {
    if (b.openingFall) { delete b.openingFall; b.mesh.visible = true; }
  });
};

/* onOpeningDone は緊急ミッション deferOpening 専用の完了接続
   （通常・塔・PVは未指定で従来通り）。指定時は開幕完了まで
   beginRound せず、完了タイマーで1回だけコールバックする */
ctx.battle.startOpeningSetup = function startOpeningSetup(onOpeningDone) {
  ctx.battle.endRound(); // 開幕配置中は味方攻撃カウント除外（完了でbeginRound）
  ctx.battle.clearTreasurePop();
  ctx.battle.cancelCutin();
  var token = ++ctx.state.openingToken;
  ctx.state.openingStartedAt = performance.now();
  ctx.battle.clearOpeningTimers();
  if (typeof ctx.audio.beginOpeningCoinSequence === "function") {
    ctx.audio.beginOpeningCoinSequence();
  }
  ctx.state.activePointers = {};
  ctx.phys.guide.visible = false;
  ctx.battle.hideBattleBanner();
  ctx.battle.cancelCoinRain();
  ctx.phys.buildPile(); // 物理は即配置完了（5レーン束整列・無操作無料コイン完全ゼロ）
  /* 整列演出（本家準拠）：コイン・BOX・結晶を同一タイムラインで
     1つずつ置く。順序は第1優先＝列（下段手前列openRow0→中列1→
     奥列2→上段3）、第2優先＝列内左L1→右L5（openLane昇順）、
     第3優先＝同一マス内は底→上（openingStack昇順）で、BOX・
     結晶も後回しにせずそのマスの番で連続配置する。
     落下は定位置+2.6の上空から個別165msの重力加速（イーズイン）
     で「ストン」と着地し、全アイテムを52〜58msの完全等間隔で
     並べて全体（最初降下開始〜最後着地）を約2.10〜2.30秒に
     収める。同一マスでは下のアイテムが先に
     降下開始し全員同じ落下時間・高さのため、上のアイテムが下を
     追い越し・突き抜けることはない。物理位置は確定済みのため、
     並び終わりの盤面は確定状態と完全一致し、着地コインは滑らない */
  var OPEN_FALL_MS = 165, OPEN_DROP_H = 2.6, OPEN_TARGET_MS = 2200;
  var openingMs = 0;
  var order = ctx.phys.bodies.slice().sort(function (a, b) {
      var rd = (a.openRow == null ? 3 : a.openRow) -
        (b.openRow == null ? 3 : b.openRow);
      if (rd) return rd;
      var ld = (a.openLane == null ? a.p[0] : a.openLane) -
        (b.openLane == null ? b.p[0] : b.openLane);
      if (ld) return ld;
      var sd = (a.openingStack || 0) - (b.openingStack || 0);
      if (sd) return sd;
    return a.p[1] - b.p[1]; // 同一マスは y 昇順（底→上→BOX→結晶）
  });
  /* PTM限定お宝発見：初期盤面の結晶数と1個目の降下開始位置を数える。
     通常クエストは結晶0個のため表示されず、結晶なしPTM部屋も同様 */
  var isPtmBattle = typeof ctx.state.ptmRun !== "undefined" &&
    ctx.state.ptmRun && ctx.state.ptmRun.inBattle;
  var isExtremeOpening = !isPtmBattle && !ctx.battle.raidActive() &&
    !ctx.state.pvRaidPending && !ctx.state.emergencyRaidPending &&
    !ctx.state.pvIntroPending && !ctx.state.tutorial &&
    !onOpeningDone && ctx.battle.isExtremeBattle();
  ctx.state.extremeOpeningActive = isExtremeOpening;
  var crystalTotal = 0, firstCrystalIdx = -1;
  order.forEach(function (b, i) {
    if (b.isCrystal) {
      crystalTotal++;
      if (firstCrystalIdx < 0) firstCrystalIdx = i;
    }
  });
  var treasureDoneAt = 0; // お宝発見ポップが消え切る時刻（通知の直列化用）
  var treasurePopDelay = -1; // お宝発見ポップの表示遅延ms（門番バナー直列化用）
  if (!ctx.state.prefersReduced) {
    var now0 = performance.now();
    /* 目標2.20秒から逆算し、52〜58ms帯へ収める。現在の
       35〜40アイテムでは全体約2.14〜2.19秒になる。 */
    var OPEN_INTERVAL = order.length > 1
      ? Math.max(52, Math.min(58,
          (OPEN_TARGET_MS - OPEN_FALL_MS) / (order.length - 1)))
      : 0;
    openingMs = order.length > 1
      ? (order.length - 1) * OPEN_INTERVAL + OPEN_FALL_MS : OPEN_FALL_MS;
    order.forEach(function (b, i) {
      b.openingFall = {
        startAt: now0 + i * OPEN_INTERVAL,
        dur: OPEN_FALL_MS,
        dropH: OPEN_DROP_H // 定位置+2.6（盤面すぐ上）から降下
      };
      b.mesh.visible = false;
      /* 着地SE：左→右へ流れる配置リズムに合わせて1つずつ鳴らす
         （音割れ防止の最小間隔ガードは audio 側のみ） */
      ctx.battle.scheduleOpeningTimer(function () {
        if (token === ctx.state.openingToken && !ctx.state.battleOver &&
            typeof ctx.audio.playOpeningLandSound === "function") {
          ctx.audio.playOpeningLandSound(
            b.openLane == null ? 2 : b.openLane,
            b.isCrystal ? "crystal" : b.kind === "coin" ? "coin" : "box",
            b.openingStack || 0,
            { index: i, intervalMs: OPEN_INTERVAL,
              elapsedMs: i * OPEN_INTERVAL + OPEN_FALL_MS });
        }
      }, i * OPEN_INTERVAL + OPEN_FALL_MS);
    });
    if (isPtmBattle && crystalTotal >= 1 && firstCrystalIdx >= 0) {
      /* 1個目の結晶の着地の約70ms前にドンッと出す（降下〜着地に
         同期。手前列の開始時には出さないフライング防止） */
      var crystalDelay = Math.max(0,
        firstCrystalIdx * OPEN_INTERVAL + OPEN_FALL_MS - 70);
      treasureDoneAt = now0 + crystalDelay + 1850;
      ctx.state.treasureDoneAt = treasureDoneAt;
      treasurePopDelay = crystalDelay;
      ctx.battle.scheduleOpeningTimer(function () {
        if (token === ctx.state.openingToken && !ctx.state.battleOver) {
          ctx.battle.showTreasurePop(crystalTotal);
        }
      }, crystalDelay);
    }
  } else if (isPtmBattle && crystalTotal >= 1) {
    /* 動きを減らす設定では落下演出なしのため、その場で表示する */
    treasureDoneAt = performance.now() + 1850;
    ctx.state.treasureDoneAt = treasureDoneAt;
    treasurePopDelay = 0; // 即表示のため門番バナーは出さない
    ctx.battle.showTreasurePop(crystalTotal);
  }
  ctx.state.openingTotalMs = openingMs; // 実測・検証用（全体所要時間）
  ctx.state.openingItemCount = order.length;
  ctx.state.openingIntervalMs = order.length > 1 && !ctx.state.prefersReduced
    ? Math.max(52, Math.min(58,
        (OPEN_TARGET_MS - OPEN_FALL_MS) / (order.length - 1))) : 0;
  ctx.state.openingFallMs = ctx.state.prefersReduced ? 0 : OPEN_FALL_MS;
  ctx.state.openingDropH = ctx.state.prefersReduced ? 0 : OPEN_DROP_H;
  ctx.state.openingActive = openingMs > 0; // 整列中だけ操作ロック（約2.10〜2.30秒）
  ctx.state.openingBannerUntil = performance.now() + Math.max(900, openingMs);
  /* 動きを減らす設定では配置演出自体がないため即正式開始（従来挙動維持）。
     通常は下の完了タイマーで beginRound する（極上級1WAVEは専用演出終端で開始） */
  if (openingMs === 0 && !ctx.state.battleOver && !onOpeningDone && !isExtremeOpening) {
    ctx.battle.beginRound();
  }
  ctx.state.battleStartAt = performance.now(); // クリアタイムはROUND 1開始から数える
  ctx.battle.updateHud();
  if (isExtremeOpening) {
    /* 極上級1WAVE決戦（Ver.1.3.6）：開幕から BOSS WARNING（赤警報＋SE）→
       FINAL ROUND＋ボス曲（finalWaveBgmId）→ FIGHT!! → 正式開始。
       演出中は warnSeqActive＋waveTransition で投入・スキル・敵タイマーを完全保護 */
    var exBadge = document.getElementById("waveBadge");
    if (exBadge) exBadge.innerHTML = ctx.save.totalWaves() + "/" + ctx.save.totalWaves() + "&nbsp;FINAL";
    ctx.state.warnSeqActive = true;
    ctx.state.waveTransition = true;
    ctx.state.isWaveTransitioning = true;
    ctx.state.waveTransitionSince = performance.now();
    if (ctx.state.comboEl) ctx.state.comboEl.classList.add("warn-hidden");
    var warnEl = document.getElementById("warnFx");
    if (warnEl) warnEl.classList.remove("emergency-yellow");
    ctx.battle.showWarningFx();
    if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
    ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, 0.045);
    ctx.phys.state.shakeUntil = performance.now() + 650;
    var warnDur = openingMs > 0 ? openingMs : 1200;
    ctx.state.openingBannerUntil = performance.now() + warnDur + 1650;
    ctx.battle.scheduleOpeningTimer(function () {
      if (token !== ctx.state.openingToken || ctx.state.battleOver) return;
      ctx.state.openingActive = false;
      ctx.phys.bodies.forEach(function (b) {
        if (b.openingFall) { delete b.openingFall; b.mesh.visible = true; }
      });
      ctx.battle.hideWarningFx();
      if (typeof ctx.audio.bossLandSound === "function") ctx.audio.bossLandSound();
      ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, 0.07);
      ctx.phys.state.shakeUntil = performance.now() + 380;
      var boss = null;
      (ctx.state.enemies || []).forEach(function (e) { if (e && e.boss) boss = e; });
      ctx.battle.showBattleBanner("FINAL ROUND",
        boss ? boss.name + "が立ちはだかる！" : "", false, "bb-final");
      ctx.audio.setBgm(ctx.battle.finalWaveBgmId());
    }, warnDur);
    ctx.battle.scheduleOpeningTimer(function () {
      if (token !== ctx.state.openingToken || ctx.state.battleOver) return;
      ctx.battle.showBattleBanner("FIGHT!!", "", false, "bb-round");
    }, warnDur + 1000);
    ctx.battle.scheduleOpeningTimer(function () {
      if (token !== ctx.state.openingToken || ctx.state.battleOver) return;
      ctx.battle.hideBattleBanner();
      ctx.state.extremeOpeningActive = false;
      ctx.state.warnSeqActive = false;
      ctx.state.waveTransition = false;
      ctx.state.isWaveTransitioning = false;
      ctx.state.waveTransitionSince = 0;
      ctx.state.battleStartAt = performance.now();
      if (ctx.state.comboEl) ctx.state.comboEl.classList.remove("warn-hidden");
      ctx.battle.beginRound();
      ctx.battle.flushBallToastQueue();
    }, warnDur + 1650);
    return;
  }
  if (isPtmBattle) {
    /* 文字整理（1画面1メッセージ）：部屋名は左上HUDにあるため
       開幕バナーは門番戦の短文「門番戦！」のみ。結晶あり部屋
       （門番部屋は結晶確定）では、お宝発見ポップが出る直前に
       バナーを消して同時表示を避ける */
    var pb = ctx.ptm.ptmOpeningBanner();
    if (pb && treasurePopDelay !== 0) {
      ctx.battle.showBattleBanner(pb.title, pb.sub, false, "bb-round");
      if (treasurePopDelay > 0) {
        ctx.battle.scheduleOpeningTimer(function () {
          if (token === ctx.state.openingToken && !ctx.state.battleOver) {
            ctx.battle.hideBattleBanner();
          }
        }, Math.max(280, treasurePopDelay - 60));
      }
    }
  } else if (ctx.battle.raidActive() || ctx.state.pvRaidPending ||
             ctx.state.emergencyRaidPending) {
    /* Ver.-88：大ボス戦は1ラウンド専用表記（通常・PTM不変）。
       直前演出中（PV pvIntroPending／本番 emergency intro・
       vanguard）は黄色円形EMERGENCY!!を先に出すため開幕
       バナーは暗転解除時（FIGHT!!）まで出さない */
    if (!ctx.state.pvIntroPending &&
        !ctx.battle.emergencyRaidActive()) {
      ctx.battle.showBattleBanner("EMERGENCY!!",
        "紅蓮の古龍が立ちはだかる！", false, "bb-emergency");
    }
  } else if (!ctx.state.pvIntroPending) {
    /* Ver.-90二重防御：直前演出中はROUND 1を絶対に出さない */
    ctx.battle.showBattleBanner("ROUND 1", "FIGHT!!", false, "bb-round");
  }
  ctx.battle.scheduleOpeningTimer(function () {
    if (token !== ctx.state.openingToken) return;
    ctx.state.openingActive = false;
    ctx.phys.bodies.forEach(function (b) {
      if (b.openingFall) { delete b.openingFall; b.mesh.visible = true; }
    });
    if (!ctx.state.battleOver && onOpeningDone) {
      onOpeningDone(); // deferOpening：完了接続で正式開始（-105）
    } else if (!ctx.state.battleOver && !ctx.state.pvIntroBannerHold) {
      ctx.battle.hideBattleBanner();
      ctx.battle.beginRound(); // 開幕配置完了＝ラウンド正式開始、計上再開
    }
    /* Ver.-89直前演出中は FIGHT!! バナー保持と正式開始を
       pvRaidIntroSequence 終端（約2.6秒）へ委ねる */
    /* 開幕通知（援護・ギミック）と初回ガイドは、お宝発見ポップが
       消え切ってから出す（盤面〜敵エリアに案内を同時表示しない） */
    var notify = function () {
      if (token !== ctx.state.openingToken || ctx.state.battleOver) return;
      if (isPtmBattle && ctx.state.ptmRun && ctx.state.ptmRun.inBattle) {
        ctx.ptm.ptmOnOpeningDone();
      }
      /* Ver.-90：PVスタジオ中は操作ガイドを出さない（通常・PTM不変、
         guideHidden は書き換えない） */
      if (typeof ctx.state.guideHidden !== "undefined" && !ctx.state.guideHidden &&
          !ctx.battle.pvStudioActive() &&
          !ctx.battle.emergencyRaidActive() &&
          typeof ctx.state.toastEl !== "undefined" && ctx.state.toastEl) {
        ctx.state.toastEl.classList.add("show");
        setTimeout(ctx.ui.hideGuide, 1800);
      }
    };
    var notifyDelay = Math.max(0,
      Math.max(treasureDoneAt, ctx.state.treasureDoneAt || 0) - performance.now());
    if (notifyDelay > 30) {
      ctx.battle.scheduleOpeningTimer(notify, notifyDelay);
    } else {
      notify();
    }
    ctx.battle.refreshSkillDisplay();
  }, Math.max(900, openingMs));
  ctx.battle.refreshSkillDisplay();
};
     // リセット時に演出中コインをまとめて無効化する
ctx.battle.cancelCoinRain = function cancelCoinRain() {
  ctx.state.rainGeneration++;
  ctx.state.pendingRainCoins = 0;
  var layer = document.getElementById("coinRainLayer");
  if (layer) layer.textContent = "";
};

/* 2D銀コインを start（画面座標）から target（着地点の投影位置）へ降らせる。
   mode="tap"：通常投入。タップ位置の真上から回転しながら真下へ
     0.175秒で落下（連打テンポ維持。長押し連投は通常時封止のまま）。
   mode="bonus"：敵の座標から放射状に弾け飛び、放物線で台へ落下。
   終端では俯瞰の楕円（scaleY約0.42）に寄せ、3Dコインへ自然につなぐ */
ctx.battle.animateRainCoin = function animateRainCoin(start, target, mode, onArrive) {
  var layer = document.getElementById("coinRainLayer");
  var app = document.getElementById("app");
  if (!layer || !app || ctx.state.pendingRainCoins > 64) { onArrive(); return; }
  var appRect = app.getBoundingClientRect();
  var sx = start.x - appRect.left, sy = start.y - appRect.top;
  var tx = target.x - appRect.left, ty = target.y - appRect.top;
  var size = target.diameter;
  var el = document.createElement("div");
  el.className = "rain-coin";
  el.style.width = size + "px";
  el.style.height = size + "px";
  el.style.left = (sx - size / 2) + "px";
  el.style.top = (sy - size / 2) + "px";
  var img = document.createElement("img");
  img.src = "assets/coin-silver.webp";
  img.alt = "";
  img.draggable = false;
  el.appendChild(img);
  layer.appendChild(el);
  ctx.state.pendingRainCoins++;
  var generation = ctx.state.rainGeneration;
  var arrived = false;
  function arrive() {
    if (arrived) return;
    arrived = true;
    if (generation === ctx.state.rainGeneration) {
      ctx.state.pendingRainCoins = Math.max(0, ctx.state.pendingRainCoins - 1);
      onArrive();
    }
    el.remove();
  }
  var dx = tx - sx, dy = ty - sy;
  function tf(fx, fy, rot, scaleY, scale) {
    return "translate(" + (dx * fx) + "px," + (dy * fy) + "px) rotate(" + rot +
      "deg) scale(" + (scale || 1) + "," + scaleY + ")";
  }
  var frames, duration;
  if (mode === "tap") {
    // 真下への重力落下：後半ほど速く、回転しながら俯瞰の楕円へ寄せる
    frames = [
      { transform: tf(0, 0, -14, 0.92, 0.88), opacity: 1 },
      { transform: tf(0, 0.16, 10, 0.22, 0.94), opacity: 1, offset: 0.34 },
      { transform: tf(0, 0.46, -8, 0.96, 0.98), opacity: 1, offset: 0.60 },
      { transform: tf(0, 0.77, 5, 0.30, 1), opacity: 1, offset: 0.84 },
      { transform: tf(0, 1, 2, 0.42, 1), opacity: 1 }
    ];
    duration = 175; // 0.15〜0.20秒。着地直前で3D物理コインへ切り替わる
  } else if (mode === "bonus") {
    // 敵から「ジャラッ！」と弾け飛ぶ初速（主に上・外向き）→放物線で台へ
    var burstX = (Math.random() - 0.5) * appRect.width * 0.42;
    var burstY = -(34 + Math.random() * 62);
    burstX = Math.max(26 - sx, Math.min(appRect.width - 26 - sx, burstX));
    var midX = burstX + (dx - burstX) * 0.55;
    var midY = Math.min(burstY, dy) - 26 - Math.random() * 30;
    function tfAbs(px, py, rot, scaleY, scale) {
      return "translate(" + px + "px," + py + "px) rotate(" + rot +
        "deg) scale(" + (scale || 1) + "," + scaleY + ")";
    }
    frames = [
      { transform: tfAbs(0, 0, 0, 0.9, 0.55), opacity: 0 },
      { transform: tfAbs(burstX * 0.55, burstY * 0.8, -24, 0.30, 0.95), opacity: 1, offset: 0.16 },
      { transform: tfAbs(burstX, burstY, 18, 0.95, 1), opacity: 1, offset: 0.32 },
      { transform: tfAbs(midX, midY, -14, 0.26, 1), opacity: 1, offset: 0.52 },
      { transform: tfAbs(burstX + (dx - burstX) * 0.82, dy - Math.max(52, dy * 0.22), 10, 0.88, 1), opacity: 1, offset: 0.76 },
      { transform: tfAbs(dx, dy, 4, 0.42, 1), opacity: 1 }
    ];
    duration = 660 + Math.random() * 120;
  }
  if (el.animate) {
    var anim = el.animate(frames, { duration: duration, easing: "linear", fill: "forwards" });
    anim.onfinish = arrive;
    // アニメーションが止まっても物理コインが欠けないよう保険を掛ける
    setTimeout(arrive, duration + 240);
  } else {
    setTimeout(arrive, Math.min(duration, 240));
  }
};


/* 通常投入にクールダウンはない。マルチタップ連打した回数だけ降る
   （通常時の長押し連投は封止し、時間凍結中の0.5秒長押し自動連打だけ
   解禁する）。代わりに敵カウントが0になってから攻撃が着弾し終わる
   までの間だけ投入をロックする（下の enemyAttackLockActive）。
   スキル自動ドロップ・撃破ボーナス等のシステム側（isBonus）は
   ロック対象外で従来通り降る */
ctx.battle.dropCoin = function dropCoin(x, isBonus, origin, opts) {
  if (ctx.battle.emergencyClearCollectionBlocked()) return false;
  if (ctx.state.sleepPaused) return false; // スリープ再開待ち中は投入しない
  if (ctx.state.ptmTutorialPause) return false; // PTMチュートリアル案内中は完全停止（Ver.-54）
  if (!isBonus && ctx.state.tutorial && ctx.state.tutorial.inputLock) return false; // ガイド説明中は投入停止（Ver.-48）
  /* スイープ確定後は遅延ボーナスを降らせない（確定時に加算済み。
     リザルト表示後に数値が書き換わる事故を防ぐ） */
  if (isBonus && ctx.state.finishCollectionFinalized) return false;
  ctx.audio.ensureAudio();
  if (ctx.state.openingActive) return false; // 開幕セットアップ中は投入ロック
  /* WAVE間遷移中・ゲームオーバー後は通常投入だけを遮断する。
     撃破コイン等の自動投入（isBonus）・珠／BOXドロップ・物理・
     受け皿回収は従来通り通す */
  if (!isBonus && (ctx.state.waveTransition || ctx.state.battleOver)) return false;
  /* 本番緊急ミッション：決戦フェーズ以外（直前演出・前哨・
     FIGHT・終了後）は通常投入をロック（自動ボーナスは通す） */
  if (!isBonus && ctx.battle.emergencyRaidActive() &&
      (!ctx.state.emergencyRaid ||
       ctx.state.emergencyRaid.phase !== "fight")) return false;
  if (ctx.state.warnSeqActive && !isBonus) return false; // WARNING〜FINAL ROUND演出中も投入ロック
  if (ctx.state.cutinActive || ctx.state.enemyCutinActive) { // カットイン中は投入ロック。撃破ボーナスは終了後に降らせる
    if (isBonus) ctx.battle.battleLater(function () {
      ctx.battle.dropCoin(x, true, origin, opts);
    }, 250);
    return false;
  }
  /* 敵の攻撃モーション中（着弾まで）は盤面タップ／長押し投入と
     全スキル発動をロック。システム側のボーナス・スキル自動
     ドロップ（isBonus）は従来通り降る */
  if (!isBonus && ctx.battle.enemyAttackLockActive()) return false;
  /* Ver.-95：countedゴーストはMAX_COINS(160)枠を消費せず投入を妨げない */
  var coinCount = ctx.phys.bodies.filter(function (b) { return b.kind === "coin" && !b.counted; }).length;
  if (coinCount + ctx.state.pendingRainCoins >= ctx.phys.MAX_COINS) {
    // 上限：いちばん古くて眠っているコインを静かに回収
    var victim = null;
    for (var i = 0; i < ctx.phys.bodies.length; i++) {
      var b = ctx.phys.bodies[i];
      if (b.kind === "coin" && b.color !== "emerald" && !b.counted && !b.sideFallen && b.asleep && b.p[1] < 1.2) { victim = b; break; }
    }
    if (!victim) return false;
    ctx.phys.scene.remove(victim.mesh);
    ctx.phys.bodies.splice(ctx.phys.bodies.indexOf(victim), 1);
  }
  // 一番奥（残った1.2枚分の中央）に、ほぼ水平な姿勢で真下に落とす。
  // 奥中央でのタワー積みを抑えるため、落下位置と姿勢にごく微小な
  // ランダム揺らぎ（横±0.035・前後±0.025・傾き約2度）だけ入れて
  // 自然に散らばらせる。着地するまではプッシャーの前後にも山との
  // 押し合いにも影響されず、ほぼ平らに着地する（確定物理値は不変）。
  // 傾斜壁の上にも落とせる（滑って台に戻る）
  /* 緊急決戦ボーナス銀だけopts.zで上段内の前後位置を散らす。
     通常投入・通常ボーナス・塔・PVはopts未指定で従来座標のまま */
  var z = isBonus && opts && typeof opts.z === "number" &&
      isFinite(opts.z)
    ? Math.max(-4.05, Math.min(-3.35, opts.z))
    : ctx.phys.dropZ() + (isBonus ? 0 : (Math.random() - 0.5) * 0.05);
  var jx = Math.max(-2.75, Math.min(2.75,
    x + (isBonus ? 0 : (Math.random() - 0.5) * 0.07)));
  if (!isBonus) {
    // クールダウンなし：タップした回数だけ即座に投入が確定する。
    // 敵カウントは投入確定時（タップ時）に減る現行タイミングを維持し、
    // 上空落下の着地待ちで遅らせない。時間凍結中は減らない
    ctx.battle.onCoinInserted(); ctx.ui.hideGuide();
  }
  if (isBonus) {
    /* 敵撃破ボーナス銀コイン：撃破した敵の位置から弾け飛んで台へ落ちる */
    var bonusTarget = ctx.phys.rainSpawnPoint(jx, z);
    ctx.battle.animateRainCoin(origin || bonusTarget, bonusTarget, "bonus", function () {
      if (ctx.battle.emergencyClearCollectionBlocked()) return;
      /* 撃破報酬・スキル／ギミック／ボーナス降下の着地も確定硬貨
         クリック音へ統一（-17。大量時はaudio側で38ms・4声ガード） */
      if (typeof ctx.audio.playBoardCoinSound === "function") {
        ctx.audio.playBoardCoinSound();
      } else ctx.audio.playInsertSound();
      ctx.phys.spawnDroppedCoin(jx, z, bonusTarget.worldY,
        -(2.0 + Math.max(0, bonusTarget.worldY - 1) * 0.9),
        "silver", opts);
    });
    return true;
  }
  /* 通常投入（タップ／マルチタップ／時間凍結中自動連打すべて）：
     タップした横位置の真上、バトルエリアの中段〜下部付近から
     回転しながら真下へ0.175秒で落とし、上段プッシャーの着地点へ
     到達したタイミングで3D物理コインとしてスポーン・着地させる。
     山が高い時は着地点も高いので、落下距離を保てるよう開始位置を上げる */
  var target = ctx.phys.landingPoint(jx, z);
  var appRect = document.getElementById("app").getBoundingClientRect();
  var battleRect = document.querySelector(".battle").getBoundingClientRect();
  var startY = battleRect.top + battleRect.height * 0.60;
  if (target.y - startY < 110) startY = target.y - 110;
  startY = Math.max(appRect.top + 26, startY);
  ctx.battle.animateRainCoin({ x: target.x, y: startY }, target, "tap", function () {
    if (ctx.battle.emergencyClearCollectionBlocked()) return;
    ctx.audio.playInsertSound(); // 着地の瞬間の確定硬貨クリック音（タップ／マルチタップ連打／時間凍結中自動連打すべて）
    var spawnY = ctx.phys.state.skyGaleActive ? Math.max(target.worldY + 0.85, 2.35) : target.worldY;
    var spawnVy = ctx.phys.state.skyGaleActive ? -4.2 : -7.5;
    ctx.phys.spawnDroppedCoin(jx, z, spawnY, spawnVy);
  });
  return true;
};

ctx.battle.isSkillBoxBody = function isSkillBoxBody(b) {
  return b.kind === "box" && !b.isBomb && !b.isObsidian && !b.isCrystal && !b.isTreasureOrb;
};

ctx.battle.skillBoxCount = function skillBoxCount() {
  return ctx.phys.bodies.filter(function (b) {
    return ctx.battle.isSkillBoxBody(b) && !b.counted && !b.sideFallen;
  }).length;
};

ctx.battle.dropSkillBox = function dropSkillBox(x, z, tries) {
  if (ctx.battle.emergencyClearCollectionBlocked()) return;
  if (typeof ctx.state.battleOver !== "undefined" && ctx.state.battleOver) return;
  if (typeof ctx.state.finishPhase !== "undefined" && ctx.state.finishPhase > 0) return;
  if (ctx.state.openingActive || ctx.state.cutinActive || ctx.state.enemyCutinActive) { // 一時停止中は終了後に落とす
    ctx.battle.battleLater(function () { ctx.battle.dropSkillBox(x, z, tries || 0); }, 350);
    return;
  }
  if (ctx.battle.skillBoxCount() >= ctx.battle.SKILL_BOX_MAX) return; // 同時上限2個
  if (ctx.phys.pusherFrontZ() > z - 0.55 && (tries || 0) < 24) {
    /* 神威衝／終焉衝で前面が深く出ている間は、上面に乗って
       運ばれ去らないよう、前面が通常範囲へ戻るまで少し待ってから落とす */
    ctx.battle.battleLater(function () { ctx.battle.dropSkillBox(x, z, (tries || 0) + 1); }, 350);
    return;
  }
  var ptmDrop = !!(ctx.state.ptmRun && ctx.state.ptmRun.inBattle);
  var bx = Math.max(-1.95, Math.min(1.95, x));
  if (ptmDrop) bx = Math.max(-2.04, Math.min(2.04, x)); // 両端レーンも内寄り中心まで
  /* 既存のBOX・ボム等の真上に重ねて落とさない（縦積み防止）。
     近ければ横へずらし、それでも近ければ少し奥へ逃がす。
     PTMは抽選レーンを守るため、横ずらしは同じレーン内の
     内寄り範囲（中心±0.24、両端は内側のみ）＋奥逃がしに限る */
  for (var ci = 0; ci < 4; ci++) {
    var clash = ctx.phys.bodies.some(function (o) {
      return o.kind === "box" && !o.counted && !o.sideFallen &&
        Math.abs(o.p[0] - bx) < 1.12 && Math.abs(o.p[2] - z) < 1.12;
    });
    if (!clash) break;
    if (ptmDrop) {
      var laneC = [-2.04, -1.02, 0, 1.02, 2.04][ctx.phys.laneIndexAt(bx)];
      bx = laneC + (ci % 2 === 0 ? 0.24 : -0.24);
      if (laneC <= -2.04) bx = laneC + 0.24;       // L1は内側へだけ
      if (laneC >= 2.04) bx = laneC - 0.24;        // L5は内側へだけ
      if (ci >= 1) z = Math.max(-1.55, z - 0.55);
    } else {
      bx += bx <= 0 ? 1.02 : -1.02;
      bx = Math.max(-1.95, Math.min(1.95, bx));
      if (ci === 2) z = Math.max(-1.55, z - 0.55);
    }
  }
  var b = ctx.phys.markSkillBox(ctx.phys.spawnBox(bx, 3.35, z));
  b.v = [0, -1.2, 0];
  b.w = [0, 0, 0];
  b.dropping = true; b.dropX = bx; b.dropZ = z; b.dropQ = b.q.slice();
  /* 通常ステージではBOX説明・ガイドを一切出さない（PTMのみ案内表示） */
  if (ptmDrop) {
    ctx.battle.showBallToast("スキルBOXドロップ！手前に落とすと落ちたレーンの仲間がスキルOK！",
      "blue", 2200);
  }
  ctx.battle.updateHud();
};
 // BOXが出ていない連続撃破数（保証枠用）
ctx.battle.maybeDropSkillBoxOnKill = function maybeDropSkillBoxOnKill(enemy, allDown) {
  /* 本戦はBOXランダム抽選を遮断（初期1＋腕破壊確定のみ） */
  if (ctx.battle.emergencyRaidActive()) return;
  /* 回収不可能なタイミングでは落とさない除外ルール：ソロPTMはその
     部屋の最後の1体（門番含む、撃破で部屋が終了する敵）からは
     ドロップなし。通常クエストは最終WAVEのボス撃破時のみドロップ
     なし（道中WAVEや取り巻き撃破時は従来通り判定あり。次WAVEへ
     持ち越せる全滅時も落とす）。
     点検結果：エリア4だけ判定が抜けている箇所はなく、25%抽選の
     偏り（11体連続ハズレ約4%）と、WAVE末に落ちたBOXが消えていた
     ことが原因。対策として4体連続ハズレの次は保証ドロップにする
     （全エリア共通・同時上限2個と最終ボス非ドロップは維持） */
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.inBattle) {
    if (allDown) return;
  } else if (enemy && enemy.boss && ctx.save.isFinalWave()) {
    return;
  }
  /* チュートリアルWAVE1は撃破ドロップでもスキルBOXを出さない
     （Ver.-50。WAVE2から教材BOX＋通常ドロップ） */
  if (ctx.state.tutorial && ctx.state.wave < 2) return;
  if (ctx.battle.skillBoxCount() >= ctx.battle.SKILL_BOX_MAX) return;
  /* 3WAVE固定化のBOX補填（Ver.-73）：エリア2〜8中級・上級の
     W2中ボス（midboss）撃破ではスキルBOX確定ドロップ（同時上限2・
     最終ボス非ドロップは維持）。上級は初期BOXも0→1個へ補填済み
     （physics.js initialLayoutContext） */
  var chance = enemy && enemy.midboss ? 1
    : enemy && enemy.boss ? 0.50 : 0.25;
  if (ctx.state.skillBoxDryKills < 4 && Math.random() >= chance) {
    ctx.state.skillBoxDryKills++;
    return;
  }
  ctx.state.skillBoxDryKills = 0;
  var x, z = -0.95 + Math.random() * 0.85;      // 盤面奥〜中段（z=-0.95〜-0.10）
  if (ctx.state.ptmRun && ctx.state.ptmRun.inBattle) {
    /* PTMドロップもL1〜L5ランダムレーン（Ver.-56）。中心は束中心
       ±2.04の内寄りで、両端は内側へだけ小さくずらして横穴即落ちを防ぐ */
    var dropLane = Math.floor(Math.random() * 5);
    x = [-2.04, -1.02, 0, 1.02, 2.04][dropLane] +
      (dropLane === 0 ? Math.random() * 0.18
        : dropLane === 4 ? -Math.random() * 0.18
        : (Math.random() - 0.5) * 0.36);
  } else {
    x = -1.65 + Math.random() * 3.3;            // 通常は左右に分散（不変）
  }
  ctx.battle.battleLater(function () { ctx.battle.dropSkillBox(x, z, 0); }, 420);
};

ctx.battle.bombParams = function bombParams() {
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.inBattle) return ctx.ptm.ptmBombParams();
  var key = ctx.save.MISSIONS[ctx.state.currentMissionIndex] &&
    ctx.save.MISSIONS[ctx.state.currentMissionIndex].difficulty;
  return ctx.battle.BOMB_PARAMS[key] || ctx.battle.BOMB_PARAMS.sea_middle;
};

ctx.battle.magmaParams = function magmaParams() {
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.inBattle) return ctx.ptm.ptmMagmaParams();
  var key = ctx.save.MISSIONS[ctx.state.currentMissionIndex] &&
    ctx.save.MISSIONS[ctx.state.currentMissionIndex].difficulty;
  return ctx.battle.MAGMA_PARAMS[key] || ctx.battle.MAGMA_PARAMS.volcano_middle;
};

/* エリア5 胞子ポッド／エリア6 スカラベ玉の難易度別数値 */
ctx.battle.sporeParams = function sporeParams() {
  var key = ctx.save.MISSIONS[ctx.state.currentMissionIndex] &&
    ctx.save.MISSIONS[ctx.state.currentMissionIndex].difficulty;
  return ctx.battle.SPORE_PARAMS[key] || ctx.battle.SPORE_PARAMS.forest_middle;
};
ctx.battle.scarabParams = function scarabParams() {
  var key = ctx.save.MISSIONS[ctx.state.currentMissionIndex] &&
    ctx.save.MISSIONS[ctx.state.currentMissionIndex].difficulty;
  return ctx.battle.SCARAB_PARAMS[key] || ctx.battle.SCARAB_PARAMS.desert_middle;
};
ctx.battle.orbParams = function orbParams() {
  var key = ctx.save.MISSIONS[ctx.state.currentMissionIndex] &&
    ctx.save.MISSIONS[ctx.state.currentMissionIndex].difficulty;
  return ctx.battle.ORB_PARAMS[key] || ctx.battle.ORB_PARAMS.castle_middle;
};

/* 投下ギミック（エリア2ボム／エリア3マグマ玉）の共通パラメータ */
ctx.battle.throwParams = function throwParams() {
  if (ctx.save.isArea5()) return ctx.battle.sporeParams();
  if (ctx.save.isArea6()) return ctx.battle.scarabParams();
  if (ctx.save.isArea8()) return ctx.battle.orbParams();
  return ctx.ptm.gimmickMagmaActive() ? ctx.battle.magmaParams() : ctx.battle.bombParams();
};
 // 背景レイヤーの傾き（船のローリング、最大±3°）
ctx.battle.setSwellRot = function setSwellRot(deg) {
  if (Math.abs(deg - ctx.state.swellRotDeg) < 0.01) return;
  ctx.state.swellRotDeg = deg;
  var el = document.getElementById("battleBgPirate");
  if (el) el.style.setProperty("--swell-rot", deg.toFixed(2) + "deg");
  var ptmEl = document.getElementById("battleBgPtm");
  if (ptmEl) ptmEl.style.setProperty("--swell-rot", deg.toFixed(2) + "deg");
};

ctx.battle.showGimmickSign = function showGimmickSign(text, cls, ms) {
  var el = document.getElementById("gimmickSign");
  if (!el) return;
  if (el.textContent !== text) el.textContent = text;
  var cn = "show" + (cls ? " " + cls : "") +
    (text && text.indexOf("\n") >= 0 ? " two-line" : "");
  if (el.className !== cn) el.className = cn;
  el.setAttribute("aria-hidden", "false");
  ctx.state.gimmickSignUntil = performance.now() + (ms || 2600);
};

ctx.battle.hideGimmickSign = function hideGimmickSign() {
  var el = document.getElementById("gimmickSign");
  if (el) { el.className = ""; el.setAttribute("aria-hidden", "true"); }
  ctx.state.gimmickSignUntil = 0;
};

ctx.battle.activeBombs = function activeBombs() {
  var list = [];
  for (var i = 0; i < ctx.phys.bodies.length; i++) {
    if (ctx.phys.bodies[i].isBomb && !ctx.phys.bodies[i].counted && !ctx.phys.bodies[i].sideFallen) {
      list.push(ctx.phys.bodies[i]);
    }
  }
  return list;
};

ctx.battle.activeBomb = function activeBomb() {
  var list = ctx.battle.activeBombs();
  return list.length ? list[0] : null;
};

ctx.battle.clearBombs = function clearBombs() {
  // ボム・マグマ玉・黒曜石ブロック・黄金の宝玉はWAVE／クリア／一掃を跨がない
  for (var i = ctx.phys.bodies.length - 1; i >= 0; i--) {
    if (ctx.phys.bodies[i].isBomb || ctx.phys.bodies[i].isObsidian || ctx.phys.bodies[i].isTreasureOrb) {
      ctx.phys.scene.remove(ctx.phys.bodies[i].mesh); ctx.phys.bodies.splice(i, 1);
    }
  }
  ctx.battle.hideGimmickSign();
  document.body.classList.remove("swell-active", "tremor-warn");
  ctx.battle.setSwellRot(0);
  ctx.battle.endArea56Fx();
  ctx.battle.endArea78Fx();
  /* エリア4凍結もWAVE／クリアを跨がない。
     摩擦倍率はここで必ず通常（1）へ戻し、確定物理値へ正確に復帰 */
  ctx.battle.endFreezeFx();
};

ctx.battle.resetGimmicks = function resetGimmicks() {
  ctx.battle.clearBombs();
  ctx.state.swellT = 0; ctx.state.swellDir = 1; ctx.state.swellAnnouncedCycle = -1;
  ctx.state.tremorT = 0; ctx.state.tremorWarned = false;
  ctx.state.eruptionSignUntil = 0;
  ctx.state.gimmickLastClock = (typeof ctx.state.enemyAtkClock === "number") ? ctx.state.enemyAtkClock : null;
  ctx.state.battleInserted = false; ctx.state.swellCamX = 0;
  ctx.battle.resetSnowState();
  ctx.battle.resetArea56State();
  ctx.battle.resetArea78State();
};

ctx.battle.snowGimmickActive = function snowGimmickActive() {
  return ctx.save.isArea4() || ctx.ptm.ptmGimmickKind() === "snow";
};

ctx.battle.snowMoonEnabled = function snowMoonEnabled() {
  if (ctx.ptm.ptmGimmickKind() === "snow") return true;
  if (!ctx.save.isArea4()) return false;
  var key = ctx.save.MISSIONS[ctx.state.currentMissionIndex] &&
    ctx.save.MISSIONS[ctx.state.currentMissionIndex].difficulty;
  return key !== "snow_beginner" || ctx.state.wave >= 3; // 初級はW3のみ
};

ctx.battle.snowAvalancheEnabled = function snowAvalancheEnabled() {
  if (ctx.ptm.ptmGimmickKind() === "snow") return true;
  if (!ctx.save.isArea4()) return false;
  var key = ctx.save.MISSIONS[ctx.state.currentMissionIndex] &&
    ctx.save.MISSIONS[ctx.state.currentMissionIndex].difficulty;
  return key !== "snow_beginner"; // 中級・上級のみ
};

ctx.battle.snowCrashDamage = function snowCrashDamage() {
  if (ctx.ptm.ptmGimmickKind() === "snow") {
    var f = (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun) ? ctx.state.ptmRun.floor : 1;
    return Math.round(450 * Math.pow(1.22, Math.max(0, f - 1)));
  }
  var key = ctx.save.MISSIONS[ctx.state.currentMissionIndex] &&
    ctx.save.MISSIONS[ctx.state.currentMissionIndex].difficulty;
  return key === "snow_extreme" ? 1350
    : key === "snow_upper" ? 1050 : key === "snow_middle" ? 650 : 450;
};

ctx.battle.freshSnowState = function freshSnowState() {
  return {
    freezeNext: 15, freezeRemain: 0, freezeInserts: 0,
    moonT: 0, permMoon: false,
    avalancheNext: 28 + Math.random() * 7, avalancheWarn: 0,
    avalancheCount: 0,
    toastText: "", toastCls: "", toastUntil: 0,
    lastClock: (typeof ctx.state.enemyAtkClock === "number") ? ctx.state.enemyAtkClock : 0
  };
};

ctx.battle.resetSnowState = function resetSnowState() {
  ctx.state.snowState = ctx.battle.freshSnowState();
  ctx.battle.endFreezeFx();
  document.body.classList.remove("fullmoon", "avalanche-warn",
    "snow-gimmick");
};

/* WAVE開始ごとに周期を最初から（雪崩はWAVE開始基準のため）。
   永続満月もWAVEを跨がない */
ctx.battle.resetSnowForWave = function resetSnowForWave() {
  ctx.state.snowState = ctx.battle.freshSnowState();
  ctx.battle.endFreezeFx();
  document.body.classList.remove("fullmoon", "avalanche-warn");
  document.body.classList.toggle("snow-gimmick",
    ctx.battle.snowGimmickActive() && ctx.state.screen === "battle");
};

/* ===== 通常エリア5〜8 隔離ガード＆新ギミック（Ver.2026-12-31-113） =====
   古龍の塔（二重ガード）・緊急ミッション・PVスタジオ・チュートリアルでは
   絶対に発火させない。確定物理定数・envBoxes・friction・GRAVは完全不変 */
ctx.battle.normalArea58Number = function normalArea58Number() {
  if (typeof ctx.battle.raidActive === "function" && ctx.battle.raidActive()) return 0;
  if (ctx.ptm && typeof ctx.ptm.isInBattle === "function" && ctx.ptm.isInBattle()) return 0;
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.inBattle) return 0;
  if (ctx.state.tutorial) return 0;
  if (ctx.save.isArea5()) return 5;
  if (ctx.save.isArea6()) return 6;
  if (ctx.save.isArea7()) return 7;
  if (ctx.save.isArea8()) return 8;
  return 0;
};
ctx.battle.isNormalArea58 = function isNormalArea58() {
  return ctx.battle.normalArea58Number() > 0;
};
ctx.battle.area58Params = function area58Params(area, leader) {
  var m = ctx.save.MISSIONS[ctx.state.currentMissionIndex];
  var diffKey = (m && m.difficulty) || "";
  var isBeg = diffKey.indexOf("_beginner") >= 0;
  var isUp = diffKey.indexOf("_upper") >= 0;
  var mult = isBeg ? 0.85 : isUp ? 1.15 : 1.0;
  var bossBonus = (leader && leader.boss) ? 0.8 : 0;
  var enrageBonus = (leader && leader.enraged) ? 0.4 : 0;
  return {
    area: area,
    isBeginner: isBeg,
    isUpper: isUp,
    mult: mult,
    power: mult * ((leader && leader.enraged) ? 1.12 : 1),
    rootDur: 4.5 + bossBonus + enrageBonus,
    quicksandDur: 4.5 + bossBonus + enrageBonus,
    orbCap: isUp ? 2 : 1,
    orbDmg: isBeg ? 700 : isUp ? 1300 : 900,
    orbLife: isUp ? 16 : 14,
    galeDur: 5.5 + bossBonus + enrageBonus,
    galeDrift: isBeg ? 1.65 : isUp ? 2.45 : 2.05,
    magnetDur: 5.0 + bossBonus + enrageBonus
  };
};
/* WAVE開始時の敵リーダー決定（maxHp降順 → boss → midboss → slot昇順）。
   撃破後の再抽選・次点敵引き継ぎは行わない */
ctx.battle.assignWaveLeader = function assignWaveLeader(enemies, allowDead) {
  if (!Array.isArray(enemies)) return -1;
  var bestIdx = -1, bestScore = null;
  for (var i = 0; i < enemies.length; i++) {
    var e = enemies[i];
    if (e) e.isWaveLeader = false;
    if (!e || e.absent) continue;
    if (!allowDead && !e.alive) continue;
    var sc = [e.maxHp || 0, e.boss ? 1 : 0, e.midboss ? 1 : 0, -i];
    if (!bestScore ||
        sc[0] > bestScore[0] ||
        (sc[0] === bestScore[0] && sc[1] > bestScore[1]) ||
        (sc[0] === bestScore[0] && sc[1] === bestScore[1] && sc[2] > bestScore[2]) ||
        (sc[0] === bestScore[0] && sc[1] === bestScore[1] && sc[2] === bestScore[2] && sc[3] > bestScore[3])) {
      bestScore = sc;
      bestIdx = i;
    }
  }
  if (bestIdx >= 0 && enemies[bestIdx]) enemies[bestIdx].isWaveLeader = true;
  return bestIdx;
};

ctx.battle.freshArea56State = function freshArea56State() {
  return {
    rootSurgeRemain: 0, rootSurgeDur: 4.5, rootSurgePower: 1, rootSurgePhase: 0, rootSurgeNextBurst: 0.15, rootSurgePulse: 0, overgrowth: false,
    quicksandRemain: 0, quicksandDur: 4.5, quicksandPower: 1, quicksandPhase: 0, quicksandNextPulse: 0.15, quicksandPulse: 0, sandstorm: false,
    toastText: "", toastCls: "", toastUntil: 0
  };
};
ctx.battle.resetArea56State = function resetArea56State() {
  ctx.state.area56State = ctx.battle.freshArea56State();
  ctx.battle.endArea56Fx();
};
ctx.battle.resetArea56ForWave = function resetArea56ForWave() {
  ctx.state.area56State = ctx.battle.freshArea56State();
  ctx.battle.endArea56Fx();
};
ctx.battle.endArea56Fx = function endArea56Fx() {
  ctx.phys.state.vineMuScale = 1; // 確定物理の摩擦へ常に維持
  ctx.phys.state.rootSurgeFx = { active: false, phase: 0, pulse: 0, relief: false };
  ctx.phys.state.quicksandFx = { active: false, phase: 0, pulse: 0 };
  document.body.classList.remove("vine-active", "vine-relief",
    "sand-active", "sand-dir-left", "sand-dir-right", "sand-quicksand");
};
ctx.battle.area56Toast = function area56Toast(text, cls, ms) {
  if (!ctx.state.area56State) ctx.state.area56State = ctx.battle.freshArea56State();
  ctx.state.area56State.toastText = text;
  ctx.state.area56State.toastCls = cls || "vine";
  ctx.state.area56State.toastUntil = performance.now() + (ms || 2200);
  ctx.battle.showGimmickSign(text, ctx.state.area56State.toastCls, ms || 2200);
};
/* 大樹の根の突上げFX（mosslinのリーフヒールはvineReliefUntilで押し出し力0.35x） */
ctx.battle.syncVineFx = function syncVineFx() {
  ctx.phys.state.vineMuScale = 1; // 確定P.friction不変
  var st = ctx.state.area56State;
  var active = !!(ctx.battle.normalArea58Number() === 5 && st && st.rootSurgeRemain > 0);
  var relief = ctx.phys.state.simTime < ctx.phys.state.vineReliefUntil;
  ctx.phys.state.rootSurgeFx = {
    active: active,
    phase: st ? (st.rootSurgePhase || 0) : 0,
    pulse: st ? (st.rootSurgePulse || 0) : 0,
    relief: !!(active && relief)
  };
  document.body.classList.toggle("vine-active", active);
  document.body.classList.toggle("vine-relief", active && relief);
  return { active: active, relief: relief };
};
ctx.battle.updateVineGimmick = function updateVineGimmick(gdt, attackLocked) {
  if (!ctx.state.area56State) ctx.state.area56State = ctx.battle.freshArea56State();
  var st = ctx.state.area56State;
  if (!ctx.state.battleInserted) { ctx.battle.syncVineFx(); return; }
  if (st.rootSurgeRemain > 0) {
    if (!attackLocked && gdt > 0) {
      st.rootSurgeRemain = Math.max(0, st.rootSurgeRemain - gdt);
      st.rootSurgePhase = (st.rootSurgePhase || 0) + gdt;
      st.rootSurgePulse = Math.max(0, (st.rootSurgePulse || 0) - gdt * 2.6);
      var relief = ctx.phys.state.simTime < ctx.phys.state.vineReliefUntil;
      var pScale = (relief ? 0.35 : 1) * Math.min(1.3, st.rootSurgePower || 1);
      if (typeof st.rootSurgeNextBurst !== "number") st.rootSurgeNextBurst = 0.15;
      var burstFire = false;
      if (st.rootSurgePhase >= st.rootSurgeNextBurst) {
        burstFire = true;
        st.rootSurgeNextBurst += 0.75;
        st.rootSurgePulse = 1.0;
        if (!ctx.state.prefersReduced) {
          ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, relief ? 0.025 : 0.055);
          ctx.phys.state.shakeUntil = Math.max(ctx.phys.state.shakeUntil || 0, performance.now() + 200);
        }
      }
      var phaseSeed = Math.floor(st.rootSurgePhase * 10);
      ctx.phys.bodies.forEach(function (b) {
        if (b.kind !== "coin" || b.counted || b.sideFallen || b.dropping || b.shelfDrop) return;
        if (Math.abs(b.p[0]) > 1.35 || b.p[1] < -0.1 || b.p[2] > 1.15 || b.p[2] < -3.6) return;
        var outSide = b.p[0] > 0.08 ? 1 : b.p[0] < -0.08 ? -1 : (((b.id + phaseSeed) % 2) ? 1 : -1);
        b.asleep = false; b.sleepT = 0;
        if (burstFire) {
          b.v[1] = Math.min(3.1, Math.max(b.v[1], 2.15 * pScale));
          var burstVx = b.v[0] + outSide * 3.4 * pScale;
          b.v[0] = Math.max(-4.6, Math.min(4.6, burstVx));
        } else {
          var nextVx = b.v[0] + outSide * 1.45 * pScale * gdt;
          b.v[0] = Math.max(-3.2, Math.min(3.2, nextVx));
        }
      });
    }
    if (st.rootSurgeRemain <= 0) {
      st.rootSurgeRemain = 0;
      st.rootSurgePulse = 0;
      ctx.battle.area56Toast("🌿 根の突上げが収まった", "vine", 1500);
    }
  }
  var fx = ctx.battle.syncVineFx();
  var now = performance.now();
  if (now < st.toastUntil) {
    ctx.battle.showGimmickSign(st.toastText, st.toastCls, 400);
  } else if (fx.active) {
    ctx.battle.showGimmickSign(fx.relief
      ? "🌿根の突上げ 軽減中 残" + Math.ceil(st.rootSurgeRemain) + "秒"
      : "🌿大樹の根の突上げ！残" + Math.ceil(st.rootSurgeRemain) + "秒",
      "vine", 400);
  } else if (ctx.state.gimmickSignUntil && now > ctx.state.gimmickSignUntil) {
    ctx.battle.hideGimmickSign();
  }
};

/* エリア6「黄金の宝玉」（爆発なし・当たり玉・追加画像ゼロ） */
ctx.battle.activeTreasureOrbs = function activeTreasureOrbs() {
  return ctx.phys.bodies.filter(function (b) {
    return b.isTreasureOrb && !b.counted && !b.sideFallen;
  });
};
ctx.battle.spawnTreasureOrb = function spawnTreasureOrb(x, remainOpt, skipCap) {
  var p = ctx.battle.area58Params(6, null);
  if (!skipCap && ctx.battle.activeTreasureOrbs().length >= p.orbCap) return null;
  var group = new THREE.Group();
  var shellMat = (ctx.phys.ballMats && ctx.phys.ballMats.gold && ctx.phys.ballMats.gold.shell)
    ? ctx.phys.ballMats.gold.shell
    : new THREE.MeshStandardMaterial({ color: 0xffd54a, roughness: 0.22, metalness: 0.85, emissive: 0x8a5a00, emissiveIntensity: 0.6 });
  if (!ctx.state.treasureOrbGeo) {
    ctx.state.treasureOrbGeo = new THREE.SphereGeometry(0.42, 24, 16);
    ctx.state.treasureCoreGeo = new THREE.SphereGeometry(0.20, 14, 10);
    ctx.state.treasureRingGeo = new THREE.TorusGeometry(0.48, 0.045, 8, 28);
  }
  var shell = new THREE.Mesh(ctx.state.treasureOrbGeo, shellMat);
  shell.castShadow = true;
  group.add(shell);
  var core = new THREE.Mesh(ctx.state.treasureCoreGeo,
    new THREE.MeshBasicMaterial({ color: 0xfff8c2 }));
  group.add(core);
  var ring = new THREE.Mesh(ctx.state.treasureRingGeo,
    new THREE.MeshBasicMaterial({ color: 0xffe082, transparent: true, opacity: 0.85 }));
  ring.rotation.x = Math.PI / 2;
  group.add(ring);
  ctx.phys.scene.add(group);
  var b = ctx.phys.makeBody("box", Math.max(-1.6, Math.min(1.6, x || 0)), 3.20, -0.95, [0, 0, 0, 1], group, "treasureOrb");
  b.half = [0.42, 0.42, 0.42];
  ctx.phys.refreshShape(b);
  b.invMass = 1 / 2.2;
  b.isTreasureOrb = true;
  b.isBomb = false;
  b.treasureOrbRemain = (typeof remainOpt === "number" && isFinite(remainOpt)) ? remainOpt : p.orbLife;
  b.treasureOrbDmg = p.orbDmg;
  b.treasureRing = ring;
  b.treasureCore = core;
  b.v = [0, -1.2, 0]; b.w = [0, 0, 0];
  b.dropping = true; b.dropX = b.p[0]; b.dropZ = -0.95; b.dropQ = b.q.slice();
  ctx.battle.updateHud();
  return b;
};
ctx.battle.expireTreasureOrb = function expireTreasureOrb(b) {
  var idx = ctx.phys.bodies.indexOf(b);
  if (idx >= 0) ctx.phys.bodies.splice(idx, 1);
  ctx.phys.scene.remove(b.mesh);
  // 爆発・吹っ飛び・ダメージなしの安全消滅
  ctx.battle.area56Toast("✨ 黄金の宝玉が光になって消えた", "sand", 1800);
  ctx.battle.updateHud();
};
ctx.battle.collectTreasureOrb = function collectTreasureOrb(b, lane) {
  var p = ctx.battle.area58Params(6, null);
  var dmg = b.treasureOrbDmg || p.orbDmg;
  var l = (lane != null && lane >= 0) ? lane : 2;
  for (var di = 0; di < 3; di++) {
    if (ctx.state.enemies[di] && ctx.state.enemies[di].alive) {
      ctx.battle.hitEnemy(di, l, dmg, {});
    }
  }
  ctx.battle.rainSkillCoins(l, 4);
  for (var li = 0; li < 5; li++) {
    var mon = ctx.save.partyMonster(li);
    if (mon && mon.noSkill) continue;
    if (ctx.state.laneStock[li] >= ctx.battle.STOCK_MAX) continue;
    ctx.state.laneCharge[li] = (ctx.state.laneCharge[li] || 0) + 1;
    if (ctx.state.laneCharge[li] >= ctx.battle.chargeNeedForLane(li)) {
      ctx.state.laneCharge[li] = 0;
      ctx.battle.addStock(li);
    }
  }
  if (typeof ctx.audio.boxFanfare === "function") ctx.audio.boxFanfare();
  else if (typeof ctx.audio.barrierSound === "function") ctx.audio.barrierSound();
  ctx.battle.flashLane(l, true);
  ctx.phys.laneFlashUntil[l] = performance.now() + 700;
  ctx.battle.area56Toast("✨ 黄金の宝玉獲得！敵全体" + dmg + "＆銀4枚＆全ゲージ+1！", "sand", 2800);
  ctx.battle.updateHud();
  ctx.battle.refreshSkillDisplay();
};
ctx.battle.updateTreasureOrbs = function updateTreasureOrbs(gdt, attackLocked, now) {
  var orbs = ctx.battle.activeTreasureOrbs();
  if (!orbs.length) return;
  var expired = [];
  orbs.forEach(function (orb) {
    if (!attackLocked && gdt > 0) orb.treasureOrbRemain -= gdt;
    var pulse = 1 + Math.sin(now / 160) * 0.14;
    if (orb.treasureCore) orb.treasureCore.scale.setScalar(pulse);
    if (orb.treasureRing) orb.treasureRing.rotation.z = now / 380;
    if (orb.treasureOrbRemain <= 0) expired.push(orb);
  });
  expired.forEach(ctx.battle.expireTreasureOrb);
};
ctx.battle.syncSandFx = function syncSandFx() {
  var st = ctx.state.area56State;
  var active = !!(ctx.battle.normalArea58Number() === 6 && st && st.quicksandRemain > 0);
  ctx.phys.state.quicksandFx = {
    active: active,
    phase: st ? (st.quicksandPhase || 0) : 0,
    pulse: st ? (st.quicksandPulse || 0) : 0
  };
  document.body.classList.toggle("sand-active", active);
  document.body.classList.toggle("sand-quicksand", active);
  return active;
};
ctx.battle.updateSandGimmick = function updateSandGimmick(gdt, attackLocked) {
  if (!ctx.state.area56State) ctx.state.area56State = ctx.battle.freshArea56State();
  var st = ctx.state.area56State;
  if (!ctx.state.battleInserted) {
    ctx.phys.state.quicksandFx = { active: false, phase: 0, pulse: 0 };
    document.body.classList.remove("sand-active", "sand-quicksand");
    return;
  }
  if (st.quicksandRemain > 0) {
    if (!attackLocked && gdt > 0) {
      st.quicksandRemain = Math.max(0, st.quicksandRemain - gdt);
      st.quicksandPhase = (st.quicksandPhase || 0) + gdt;
      st.quicksandPulse = Math.max(0, (st.quicksandPulse || 0) - gdt * 3.0);
      var pScale = Math.min(1.3, st.quicksandPower || 1);
      if (typeof st.quicksandNextPulse !== "number") st.quicksandNextPulse = 0.15;
      var pulseFire = false;
      if (st.quicksandPhase >= st.quicksandNextPulse) {
        pulseFire = true;
        st.quicksandNextPulse += 0.45;
        st.quicksandPulse = 1.0;
      }
      ctx.phys.bodies.forEach(function (b) {
        if (b.kind !== "coin" || b.isTreasureOrb || b.counted || b.sideFallen || b.dropping || b.shelfDrop) return;
        if (Math.abs(b.p[0]) > 1.85 || b.p[1] < -0.1 || b.p[2] > 1.35 || b.p[2] <= -3.55) return;
        b.asleep = false; b.sleepT = 0;
        b.v[2] = Math.max(-3.4 * pScale, b.v[2] - (4.6 * pScale) * gdt);
        if (pulseFire) {
          b.v[1] = Math.min(1.8, Math.max(b.v[1], 1.15 * pScale));
          b.v[2] = Math.max(-3.6 * pScale, b.v[2] - 2.1 * pScale);
          var sx = b.p[0] > 0.04 ? 1 : b.p[0] < -0.04 ? -1 : 0;
          if (sx !== 0) b.v[0] = Math.max(-2.6, Math.min(2.6, b.v[0] - sx * 0.45 * pScale));
        }
      });
    }
    if (st.quicksandRemain <= 0) {
      st.quicksandRemain = 0;
      st.quicksandPulse = 0;
      ctx.battle.area56Toast("🏜 流砂の渦が収まった", "sand", 1500);
    }
  }
  var active = ctx.battle.syncSandFx();
  var now = performance.now();
  if (now < st.toastUntil) {
    ctx.battle.showGimmickSign(st.toastText, st.toastCls, 400);
  } else if (active) {
    ctx.battle.showGimmickSign("🏜流砂の渦 残" + Math.ceil(st.quicksandRemain) + "秒（宝玉を手前へ！）", "sand", 400);
  } else {
    var orbs = ctx.battle.activeTreasureOrbs();
    if (orbs.length) {
      var minOrb = Math.min.apply(null, orbs.map(function (o) { return o.treasureOrbRemain; }));
      ctx.battle.showGimmickSign("✨黄金の宝玉 残" + Math.max(1, Math.ceil(minOrb)) + "秒（手前へ落とせ！）", "sand", 400);
    } else if (ctx.state.gimmickSignUntil && now > ctx.state.gimmickSignUntil) {
      ctx.battle.hideGimmickSign();
    }
  }
};

/* ===== エリア7「天空の突風」＋帯電タイム／エリア8「暗黒の引力」＋壁対策 ===== */
ctx.battle.freshArea78State = function freshArea78State() {
  return {
    galeRemain: 0, galeDur: 5.5, galeDir: 1, galeNextDir: 1, galeDrift: 2.05,
    chargeRemain: 0, overdrive: false,
    magnetRemain: 0, magnetDur: 5.0, magnetSide: -1, magnetNextSide: -1, magnetPower: 1, magnetPhase: 0, magnetBlocked: false,
    eclipse: false,
    toastText: "", toastCls: "", toastUntil: 0
  };
};
ctx.battle.resetArea78State = function resetArea78State() {
  ctx.state.area78State = ctx.battle.freshArea78State();
  ctx.battle.endArea78Fx();
};
ctx.battle.resetArea78ForWave = function resetArea78ForWave() {
  ctx.state.area78State = ctx.battle.freshArea78State();
  ctx.battle.endArea78Fx();
};
ctx.battle.endArea78Fx = function endArea78Fx() {
  ctx.phys.state.gravityScale = 1; // 確定GRAVを常に維持
  ctx.phys.state.skyGaleActive = false;
  ctx.phys.state.skyGaleDrift = 0;
  ctx.phys.state.darkMagnetFx = { active: false, side: -1, blocked: false, phase: 0 };
  if (typeof ctx.phys.clearDarkMagnetClamped === "function") ctx.phys.clearDarkMagnetClamped();
  document.body.classList.remove("lightning-warn", "charge-active", "gravity-active",
    "gale-active", "gale-dir-left", "gale-dir-right",
    "magnet-left", "magnet-right", "magnet-guard");
  var fx = document.getElementById("lightningFx");
  if (fx) fx.classList.remove("warn", "strike");
};
ctx.battle.area78Toast = function area78Toast(text, cls, ms) {
  if (!ctx.state.area78State) ctx.state.area78State = ctx.battle.freshArea78State();
  ctx.state.area78State.toastText = text;
  ctx.state.area78State.toastCls = cls || "lightning";
  ctx.state.area78State.toastUntil = performance.now() + (ms || 2200);
  ctx.battle.showGimmickSign(text, ctx.state.area78State.toastCls, ms || 2200);
};
ctx.battle.chargeTimeActive = function chargeTimeActive() {
  return !!(ctx.battle.normalArea58Number() === 7 && ctx.state.area78State &&
    ctx.state.area78State.chargeRemain > 0);
};
ctx.battle.syncLightningFx = function syncLightningFx() {
  var st = ctx.state.area78State;
  var active = !!(ctx.battle.normalArea58Number() === 7 && st && st.galeRemain > 0);
  var attackLocked = typeof ctx.battle.enemyAttackLockActive === "function" &&
    ctx.battle.enemyAttackLockActive();
  var dir = st && st.galeDir < 0 ? -1 : 1;
  ctx.phys.state.skyGaleActive = active && !attackLocked;
  ctx.phys.state.skyGaleDir = dir;
  ctx.phys.state.skyGaleDrift = (active && !attackLocked) ? (st.galeDrift || 2.05) : 0;
  document.body.classList.toggle("gale-active", active);
  document.body.classList.toggle("gale-dir-right", active && dir > 0);
  document.body.classList.toggle("gale-dir-left", active && dir < 0);
  document.body.classList.toggle("charge-active", !!(ctx.battle.normalArea58Number() === 7 && st && st.chargeRemain > 0));
  document.body.classList.remove("lightning-warn");
};
ctx.battle.updateLightningGimmick = function updateLightningGimmick(gdt, attackLocked) {
  if (!ctx.state.area78State) ctx.state.area78State = ctx.battle.freshArea78State();
  var st = ctx.state.area78State;
  if (!ctx.state.battleInserted) { ctx.battle.syncLightningFx(); return; }
  if (!attackLocked && gdt > 0) {
    if (st.chargeRemain > 0) st.chargeRemain = Math.max(0, st.chargeRemain - gdt);
    if (st.galeRemain > 0) {
      st.galeRemain = Math.max(0, st.galeRemain - gdt);
      if (st.galeRemain <= 0) {
        st.galeRemain = 0;
        st.chargeRemain = 5.0; // 突風終了後5秒間の帯電タイム（ゲージ2倍）
        ctx.battle.area78Toast("⚡帯電タイム（5秒・ゲージ2倍）", "lightning", 2200);
      }
    }
  }
  ctx.battle.syncLightningFx();
  var now = performance.now();
  if (now < st.toastUntil) {
    ctx.battle.showGimmickSign(st.toastText, st.toastCls, 400);
  } else if (st.galeRemain > 0) {
    ctx.battle.showGimmickSign(
      (st.galeDir < 0 ? "◀ 強風 " : "強風 ▶ ") + "残" + Math.ceil(st.galeRemain) + "秒（落下中のみ）",
      "lightning", 400);
  } else if (st.chargeRemain > 0) {
    ctx.battle.showGimmickSign("⚡帯電タイム 残" + Math.ceil(st.chargeRemain) + "秒（ゲージ2倍）", "lightning", 400);
  } else if (ctx.state.gimmickSignUntil && now > ctx.state.gimmickSignUntil) {
    ctx.battle.hideGimmickSign();
  }
};
ctx.battle.syncGravityFx = function syncGravityFx() {
  ctx.phys.state.gravityScale = 1; // 確定GRAV完全不変
  var st = ctx.state.area78State;
  var active = !!(ctx.battle.normalArea58Number() === 8 && st && st.magnetRemain > 0);
  var side = (st && st.magnetSide > 0) ? 1 : -1;
  var wallUntil = side < 0 ? ctx.phys.state.leftWallUntil : ctx.phys.state.rightWallUntil;
  var blocked = !!(active && wallUntil > ctx.phys.state.simTime);
  if (st) st.magnetBlocked = blocked;
  ctx.phys.state.darkMagnetFx = {
    active: active,
    side: side,
    blocked: blocked,
    phase: st ? (st.magnetPhase || 0) : 0
  };
  document.body.classList.toggle("gravity-active", active);
  document.body.classList.toggle("magnet-left", active && side < 0 && !blocked);
  document.body.classList.toggle("magnet-right", active && side > 0 && !blocked);
  document.body.classList.toggle("magnet-guard", active && blocked);
  return { active: active, side: side, blocked: blocked };
};
ctx.battle.updateGravityGimmick = function updateGravityGimmick(gdt, attackLocked) {
  if (!ctx.state.area78State) ctx.state.area78State = ctx.battle.freshArea78State();
  var st = ctx.state.area78State;
  if (!ctx.state.battleInserted) { ctx.battle.syncGravityFx(); return; }
  var wasActive = st.magnetRemain > 0;
  var wasBlocked = !!st.magnetBlocked;
  if (!attackLocked && gdt > 0 && st.magnetRemain > 0) {
    st.magnetRemain = Math.max(0, st.magnetRemain - gdt);
    st.magnetPhase = (st.magnetPhase || 0) + gdt;
  }
  var fx = ctx.battle.syncGravityFx();
  if (fx.active && fx.blocked && !wasBlocked) {
    if (typeof ctx.phys.releaseDarkMagnetClamped === "function") ctx.phys.releaseDarkMagnetClamped();
    ctx.battle.area78Toast("🛡 GUARD! 暗黒の引力をブロック！", "gravity guard", 1600);
  } else if (fx.active && !fx.blocked && wasBlocked && st.toastCls === "gravity guard") {
    st.toastUntil = 0;
  }
  if (fx.active && !fx.blocked && !attackLocked && gdt > 0) {
    var mPow = Math.min(1.30, st.magnetPower || 1);
    var pullCap = 9.2;
    var dv = 44.0 * mPow * gdt;
    ctx.phys.bodies.forEach(function (b) {
      if (b.kind !== "coin" || b.counted || b.sideFallen || b.dropping || b.shelfDrop || b.magnetClamped) return;
      if (b.p[1] < -0.1 || b.p[2] > 1.15 || b.p[2] <= ctx.phys.SLOPE_Z1) return;
      if (fx.side < 0 ? (b.p[0] > -0.55) : (b.p[0] < 0.55)) return; // 対象側2列のみ（最下層保護撤廃・全段対象）
      b.asleep = false; b.sleepT = 0;
      var nextVx = b.v[0] + fx.side * dv;
      b.v[0] = fx.side < 0 ? Math.max(-pullCap, nextVx) : Math.min(pullCap, nextVx);
      if (b.p[1] < 0.36 && b.v[1] < 0.45) {
        b.v[1] = Math.min(0.45, b.v[1] + 5.5 * gdt); // 段差引っかかり防止の微小浮上補助
      }
    });
  }
  if (wasActive && st.magnetRemain <= 0) {
    st.magnetRemain = 0;
    ctx.battle.syncGravityFx();
    if (typeof ctx.phys.releaseDarkMagnetClamped === "function") ctx.phys.releaseDarkMagnetClamped();
    ctx.battle.area78Toast("🌌暗黒の引力が収まった", "gravity", 1500);
    return;
  }
  var now = performance.now();
  if (now < st.toastUntil) {
    ctx.battle.showGimmickSign(st.toastText, st.toastCls, 400);
  } else if (fx.active) {
    if (fx.blocked) {
      ctx.battle.showGimmickSign("🛡 GUARD! 暗黒の引力ブロック中 残" + Math.ceil(st.magnetRemain) + "秒", "gravity guard", 400);
    } else {
      ctx.battle.showGimmickSign(
        "🌌暗黒の引力 " + (fx.side < 0 ? "左2列" : "右2列") + " 残" + Math.ceil(st.magnetRemain) + "秒",
        "gravity", 400);
    }
  } else if (ctx.state.gimmickSignUntil && now > ctx.state.gimmickSignUntil) {
    ctx.battle.hideGimmickSign();
  }
};

/* 敵カウント0スキルカットイン後の予約ギミックを、全敵攻撃完了＆ロック解除時に1回だけ起動する（案A） */
ctx.battle.flushPendingArea58Gimmick = function flushPendingArea58Gimmick() {
  var pg = ctx.state.pendingArea58Gimmick;
  if (!pg) return false;
  if (typeof ctx.battle.enemyAttackLockActive === "function" &&
      ctx.battle.enemyAttackLockActive()) return false;
  ctx.state.pendingArea58Gimmick = null;
  if (pg.gen !== ctx.state.battleGeneration || pg.wave !== ctx.state.wave) return false;
  if (ctx.state.battleOver || ctx.state.finishPhase > 0 || ctx.state.waveTransition ||
      ctx.state.screen !== "battle") return false;
  if (ctx.ptm && typeof ctx.ptm.isInBattle === "function" && ctx.ptm.isInBattle()) return false;
  if (typeof ctx.battle.raidActive === "function" && ctx.battle.raidActive()) return false;
  if (ctx.battle.normalArea58Number() !== pg.area) return false;
  var leader = ctx.state.enemies[pg.leaderIdx];
  if (!leader || !leader.alive || !leader.isWaveLeader) return false;
  return ctx.battle.triggerArea58Gimmick(pg.area, pg.leaderIdx);
};

/* 敵カウント0スキル新ギミック起動ディスパッチャ */
ctx.battle.triggerArea58Gimmick = function triggerArea58Gimmick(area, leaderIdx) {
  if (ctx.battle.normalArea58Number() !== area) return false;
  if (typeof ctx.state.enemyAtkClock === "number") {
    ctx.state.gimmickLastClock = ctx.state.enemyAtkClock;
  }
  var leader = ctx.state.enemies[leaderIdx];
  var p = ctx.battle.area58Params(area, leader);
  if (area === 5) {
    if (!ctx.state.area56State) ctx.state.area56State = ctx.battle.freshArea56State();
    ctx.state.area56State.rootSurgeDur = p.rootDur;
    ctx.state.area56State.rootSurgeRemain = p.rootDur;
    ctx.state.area56State.rootSurgePower = p.power;
    ctx.state.area56State.rootSurgePhase = 0;
    ctx.state.area56State.rootSurgeNextBurst = 0.15;
    ctx.state.area56State.rootSurgePulse = 0.85;
    ctx.battle.wakeBoardBodies();
    ctx.battle.syncVineFx();
    if (!ctx.state.prefersReduced) {
      ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, 0.06);
      ctx.phys.state.shakeUntil = performance.now() + 360;
    }
    ctx.battle.area56Toast("🌿 大樹の根の突上げ！", "vine", 2000);
    if (typeof ctx.audio.barrierSound === "function") ctx.audio.barrierSound();
    return true;
  }
  if (area === 6) {
    if (!ctx.state.area56State) ctx.state.area56State = ctx.battle.freshArea56State();
    ctx.state.area56State.quicksandDur = p.quicksandDur;
    ctx.state.area56State.quicksandRemain = p.quicksandDur;
    ctx.state.area56State.quicksandPower = p.power;
    ctx.state.area56State.quicksandPhase = 0;
    ctx.state.area56State.quicksandNextPulse = 0.15;
    ctx.state.area56State.quicksandPulse = 0.85;
    ctx.battle.wakeBoardBodies();
    ctx.battle.syncSandFx();
    ctx.battle.spawnTreasureOrb((Math.random() - 0.5) * 1.4, p.orbLife);
    ctx.battle.area56Toast("🏜 流砂の渦！黄金の宝玉が出現！", "sand", 2200);
    return true;
  }
  if (area === 7) {
    if (!ctx.state.area78State) ctx.state.area78State = ctx.battle.freshArea78State();
    var s7 = ctx.state.area78State;
    s7.galeDir = s7.galeNextDir < 0 ? -1 : 1;
    s7.galeNextDir = -s7.galeDir;
    s7.galeDur = p.galeDur;
    s7.galeRemain = p.galeDur;
    s7.galeDrift = p.galeDrift;
    ctx.battle.syncLightningFx();
    ctx.battle.area78Toast((s7.galeDir < 0 ? "◀ 天空の突風！" : "天空の突風 ▶！"), "lightning", 2000);
    if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
    return true;
  }
  if (area === 8) {
    if (!ctx.state.area78State) ctx.state.area78State = ctx.battle.freshArea78State();
    var s8 = ctx.state.area78State;
    s8.magnetSide = s8.magnetNextSide > 0 ? 1 : -1;
    s8.magnetNextSide = -s8.magnetSide;
    s8.magnetDur = p.magnetDur;
    s8.magnetRemain = p.magnetDur;
    s8.magnetPower = p.power;
    s8.magnetPhase = 0;
    ctx.battle.wakeBoardBodies();
    var fx8 = ctx.battle.syncGravityFx();
    ctx.battle.area78Toast(fx8.blocked
      ? "🛡 GUARD! 暗黒の引力をブロック！"
      : ("🌌暗黒の引力！" + (s8.magnetSide < 0 ? "左2列" : "右2列") + "吸引！"),
      fx8.blocked ? "gravity guard" : "gravity", 2200);
    return true;
  }
  return false;
};

ctx.battle.endFreezeFx = function endFreezeFx() {
  ctx.phys.state.freezeMuScale = 1; // 確定物理の摩擦へ正確に復帰
  if (ctx.state.snowState) { ctx.state.snowState.freezeRemain = 0; ctx.state.snowState.freezeInserts = 0; }
  document.body.classList.remove("freeze-active");
};

ctx.battle.freezeActive = function freezeActive() {
  return !!(ctx.state.snowState && ctx.state.snowState.freezeRemain > 0);
};

ctx.battle.fullMoonActive = function fullMoonActive() {
  if (!ctx.state.snowState || !ctx.battle.snowGimmickActive()) return false;
  if (ctx.state.snowState.permMoon) return true;
  return ctx.battle.snowMoonEnabled() && ctx.state.snowState.moonT >= 13; // 25秒周期の後半12秒
};

ctx.battle.snowToast = function snowToast(text, cls, ms) {
  if (!ctx.state.snowState) ctx.state.snowState = ctx.battle.freshSnowState();
  ctx.state.snowState.toastText = text;
  ctx.state.snowState.toastCls = cls || "freeze";
  ctx.state.snowState.toastUntil = performance.now() + (ms || 2200);
  ctx.battle.showGimmickSign(text, ctx.state.snowState.toastCls, ms || 2200);
};

ctx.battle.wakeBoardBodies = function wakeBoardBodies() {
  ctx.phys.bodies.forEach(function (b) {
    if (!b.counted && !b.sideFallen) { b.asleep = false; b.sleepT = 0; }
  });
};

ctx.battle.startFreeze = function startFreeze() {
  ctx.state.snowState.freezeRemain = 10.5;
  ctx.state.snowState.freezeInserts = 0;
  ctx.phys.state.freezeMuScale = 0.5; // 盤面摩擦を通常の約50%へ
  document.body.classList.add("freeze-active");
  ctx.battle.wakeBoardBodies(); // 眠った山も滑り出せるように起こす
  ctx.battle.snowToast("❄ 凍結！6枚投入でクラッシュ", "freeze", 2600);
  if (typeof ctx.audio.barrierSound === "function") ctx.audio.barrierSound();
};

ctx.battle.endFreeze = function endFreeze(crashed) {
  ctx.battle.endFreezeFx();
  if (ctx.state.snowState) ctx.state.snowState.freezeNext = 11.5; // 22秒周期（開始→開始。持続10.5秒）
  if (!crashed) {
    ctx.battle.snowToast("❄ 凍結が解けた", "freeze", 1600);
  }
};

/* 氷結クラッシュ：凍結を即解除し、敵全体へ固定ダメージ＋軽い前方衝撃 */
ctx.battle.iceCrash = function iceCrash(lane) {
  if (!ctx.battle.freezeActive()) return false;
  var dmg = ctx.battle.snowCrashDamage();
  ctx.battle.endFreeze(true);
  ctx.battle.snowToast("❄ 氷結クラッシュ！敵全体に" + dmg + "ダメージ", "freeze", 2400);
  var ring = document.getElementById("shockRing");
  if (ring && !ctx.state.prefersReduced) {
    ring.classList.remove("go"); void ring.offsetWidth; ring.classList.add("go");
  }
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, ctx.state.prefersReduced ? 0.03 : 0.09);
  ctx.phys.state.shakeUntil = performance.now() + 420;
  ctx.phys.bodies.forEach(function (b) { // 軽い前方衝撃
    if (b.dropping || b.shelfDrop || b.counted || b.sideFallen) return;
    if (b.p[1] < -0.15 || b.p[2] > 1.35) return;
    b.asleep = false; b.sleepT = 0;
    b.v[1] += b.kind === "box" ? 0.55 : 0.8;
    b.v[2] += b.kind === "box" ? 0.5 : 0.75;
  });
  for (var di = 0; di < 3; di++) {
    if (ctx.state.enemies[di] && ctx.state.enemies[di].alive) {
      ctx.battle.hitEnemy(di, (lane != null && lane >= 0) ? lane : 2, dmg, {});
    }
  }
  if (typeof ctx.audio.taipanSound === "function") ctx.audio.taipanSound();
  ctx.battle.updateHud();
  return true;
};

/* 雪崩の前方推進（ギミック本体とルナフェンリルのスキルで共用）。
   includeBall=true のスキル版だけボール・結晶も押し出す */
ctx.battle.avalanchePush = function avalanchePush(scale, includeBall) {
  var fx = document.getElementById("avalancheFx");
  if (fx && !ctx.state.prefersReduced) {
    fx.classList.remove("go"); void fx.offsetWidth; fx.classList.add("go");
  }
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, ctx.state.prefersReduced ? 0.03 : 0.11);
  ctx.phys.state.shakeUntil = performance.now() + 650;
  ctx.phys.bodies.forEach(function (b) {
    if (b.dropping || b.shelfDrop || b.counted || b.sideFallen) return;
    if (b.p[1] < -0.15 || b.p[2] > 1.35) return;
    var isBox = b.kind === "box";
    if (!includeBall && b.kind === "ball") return; // ギミックはコイン・BOXのみ
    if (b.kind !== "coin" && !isBox && b.kind !== "ball" && !b.isCrystal) return;
    b.asleep = false; b.sleepT = 0;
    var targetVz = (2.3 + Math.random() * 0.5) * scale * (isBox ? 0.85 : 1);
    if (b.v[2] < targetVz) b.v[2] = targetVz; // プッシャー約2往復分の推進
    b.v[1] += (0.9 + Math.random() * 0.4) * scale;
    b.v[0] += (Math.random() - 0.5) * 0.5 - b.p[0] * 0.06; // わずかな散らばり＋中央寄せ
  });
  if (typeof ctx.audio.enemyImpactThump === "function") ctx.audio.enemyImpactThump();
};

ctx.battle.updateSnowGimmicks = function updateSnowGimmicks() {
  if (!ctx.state.snowState) ctx.state.snowState = ctx.battle.freshSnowState();
  var st = ctx.state.snowState;
  var clock = (typeof ctx.state.enemyAtkClock === "number") ? ctx.state.enemyAtkClock : 0;
  var dt = Math.max(0, Math.min(0.25, clock - st.lastClock));
  st.lastClock = clock;
  /* 敵の攻撃モーション中（コイン投入ロック中）は凍結・満月・雪崩の
     タイマーを一時停止し、操作できない時間に消費させない。
     カットイン中・WAVE遷移中は enemyAtkClock 自体が止まるため
     dt=0 となり、同じく一時停止する */
  if (typeof ctx.battle.enemyAttackLockActive === "function" &&
      ctx.battle.enemyAttackLockActive()) dt = 0;
  document.body.classList.add("snow-gimmick");
  if (!ctx.state.battleInserted) return; // 最初の投入前は初期配置を守る
  /* 凍結の周期 */
  if (st.freezeRemain > 0) {
    st.freezeRemain -= dt;
    if (st.freezeRemain <= 0) ctx.battle.endFreeze(false);
  } else {
    st.freezeNext -= dt;
    if (st.freezeNext <= 0) ctx.battle.startFreeze();
  }
  /* 満月の月齢（25秒周期・後半12秒が満月） */
  if (ctx.battle.snowMoonEnabled() && !st.permMoon) {
    st.moonT += dt;
    if (st.moonT >= 25) st.moonT -= 25;
  }
  document.body.classList.toggle("fullmoon", ctx.battle.fullMoonActive());
  /* 雪崩（予兆2.0秒→本発動、WAVEごとに最大2回） */
  if (ctx.battle.snowAvalancheEnabled() && st.avalancheCount < 2) {
    if (st.avalancheWarn > 0) {
      st.avalancheWarn -= dt;
      ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, ctx.state.prefersReduced ? 0.015 : 0.045);
      ctx.phys.state.shakeUntil = performance.now() + 120;
      if (st.avalancheWarn <= 0) {
        document.body.classList.remove("avalanche-warn");
        st.avalancheCount++;
        st.avalancheNext = 28 + Math.random() * 7;
        ctx.battle.avalanchePush(1, false);
        ctx.battle.snowToast("🏔 雪崩！コインが一気に押し出された", "freeze", 2000);
      }
    } else {
      st.avalancheNext -= dt;
      if (st.avalancheNext <= 0) {
        st.avalancheWarn = 2.0;
        document.body.classList.add("avalanche-warn");
        if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
      }
    }
  }
  /* 上部コンパクトバナー（375pxでも見切れない短文で合成） */
  var now = performance.now();
  if (st.avalancheWarn > 0) {
    ctx.battle.showGimmickSign("⚠ 雪崩が来る!!", "avalanche", 400);
  } else if (now < st.toastUntil) {
    ctx.battle.showGimmickSign(st.toastText, st.toastCls, 400);
  } else {
    var parts = [], cls = "freeze";
    if (st.freezeRemain > 0) {
      parts.push("❄凍結 残" + Math.ceil(st.freezeRemain) + "秒（" +
        st.freezeInserts + "/6）");
    }
    if (st.permMoon) {
      parts.push("🌕永続満月 ATK×1.5");
      cls = "moon";
    } else if (ctx.battle.fullMoonActive()) {
      parts.push("🌕満月 ATK×1.5・撃破×1.3");
      cls = parts.length > 1 ? "freeze" : "moon";
    } else if (ctx.battle.snowMoonEnabled()) {
      var icon = st.moonT < 4.3 ? "🌙" : st.moonT < 8.7 ? "🌓" : "🌔";
      parts.push(icon + "満月まで" + Math.max(1, Math.ceil(13 - st.moonT)) + "秒");
      cls = parts.length > 1 ? "freeze" : "moon";
    }
    /* 同時発動時は上下2段表示（375〜390pxでも1pxも見切れない） */
    if (parts.length) ctx.battle.showGimmickSign(parts.join("\n"), cls, 400);
    else ctx.battle.hideGimmickSign();
  }
};

ctx.battle.spawnBomb = function spawnBomb(x) {
  if (!ctx.state.bombGeo) {
    ctx.state.bombGeo = new THREE.SphereGeometry(0.42, 28, 20);
    ctx.state.bombCapGeo = new THREE.CylinderGeometry(0.13, 0.17, 0.16, 14);
    ctx.state.bombFuseGeo = new THREE.SphereGeometry(0.11, 12, 10);
  }
  var group = new THREE.Group();
  var shell = new THREE.Mesh(ctx.state.bombGeo, new THREE.MeshStandardMaterial({
    color: 0x23232e, roughness: 0.35, metalness: 0.55,
    emissive: 0x3a1050, emissiveIntensity: 0.55 }));
  shell.castShadow = true;
  group.add(shell);
  var cap = new THREE.Mesh(ctx.state.bombCapGeo, new THREE.MeshStandardMaterial({
    color: 0x8a6a3a, roughness: 0.5, metalness: 0.7 }));
  cap.position.y = 0.44;
  group.add(cap);
  var spark = new THREE.Mesh(ctx.state.bombFuseGeo, new THREE.MeshBasicMaterial({
    color: 0xffb03a }));
  spark.position.set(0.10, 0.60, 0);
  group.add(spark);
  ctx.phys.scene.add(group);
  var b = ctx.phys.makeBody("box", x, 3.30, -0.95, [0, 0, 0, 1], group, "bomb");
  b.half = [0.42, 0.42, 0.42];
  ctx.phys.refreshShape(b);
  b.invMass = 1 / 2.4; // Boxより軽く、山に押されて手前へ運ばれる
  b.isBomb = true;
  b.bombRemain = ctx.battle.bombParams().fuse;
  b.bombSpark = spark;
  b.bombShell = shell;
  b.v = [0, -1.2, 0]; b.w = [0, 0, 0];
  b.dropping = true; b.dropX = x; b.dropZ = -0.95; b.dropQ = b.q.slice();
  ctx.battle.updateHud();
  return b;
};

/* 岩塊ジオメトリ：方向の関数だけで頂点を膨らませるので、重なった
   頂点同士も同じだけ動いて面が割れない。flatShadingと合わせて
   ゴツゴツした岩肌になる */
ctx.battle.rockGeometry = function rockGeometry(radius, seed) {
  var geo = new THREE.IcosahedronGeometry(radius, 1);
  var pos = geo.attributes.position, v = new THREE.Vector3();
  for (var i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
    var n = Math.sin(v.x * 6.3 + seed) * Math.sin(v.y * 5.1 - seed * 1.7) +
            Math.sin(v.z * 7.7 + seed * 2.3) * Math.sin(v.x * 4.2 - seed) +
            Math.sin((v.y + v.z) * 9.1 + seed * 0.6);
    var k = 1 + n * 0.075; // ±約20%の凹凸
    pos.setXYZ(i, v.x * radius * k, v.y * radius * k, v.z * radius * k);
  }
  geo.computeVertexNormals();
  return geo;
};

/* 溶岩テクスチャ：黒い地殻の板が割れて、亀裂から赤熱した溶岩が
   光る。mapとemissiveMapに同じ絵を使い、亀裂だけが発光する */
ctx.battle.magmaTexture = function magmaTexture() {
  if (ctx.state.magmaTex) return ctx.state.magmaTex;
  ctx.state.magmaTex = ctx.phys.canvasTex(512, 256, function (g, w, h) {
    var grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#ff7a12"); grad.addColorStop(0.5, "#f24e02");
    grad.addColorStop(1, "#c22e02");
    g.fillStyle = grad; g.fillRect(0, 0, w, h); // 下地は赤熱した溶岩
    function rnd(seed) {
      var x = Math.sin(seed * 149.3 + 97.7) * 24634.63;
      return x - Math.floor(x);
    }
    // 地殻の板（不規則な多角形）を敷き詰め、板の隙間が亀裂になる
    for (var i = 0; i < 110; i++) {
      var cx = rnd(i * 3 + 1) * w, cy = rnd(i * 3 + 2) * h;
      var rad = 16 + rnd(i * 5) * 30, sides = 5 + Math.floor(rnd(i * 7) * 3);
      var li = 7 + rnd(i * 11) * 9;
      g.fillStyle = "hsl(" + (14 + rnd(i * 13) * 14) + ",32%," + li + "%)";
      g.beginPath();
      for (var j = 0; j < sides; j++) {
        var a = j / sides * Math.PI * 2 + rnd(i + j) * 0.5;
        var rr = rad * (0.72 + rnd(i * 17 + j) * 0.45);
        var px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr * 0.78;
        if (j === 0) g.moveTo(px, py); else g.lineTo(px, py);
        // 左右の継ぎ目でも柄が続くよう、反対側にも同じ板を描く
        if (cx < rad) { /* 左端は右端へ複写 */ }
      }
      g.closePath(); g.fill();
      if (cx < 52) { g.save(); g.translate(w, 0); g.fill(); g.restore(); }
      if (cx > w - 52) { g.save(); g.translate(-w, 0); g.fill(); g.restore(); }
    }
    // 太い亀裂を何本か走らせて黄白く光らせる
    g.lineCap = "round";
    for (var k2 = 0; k2 < 16; k2++) {
      var sx = rnd(k2 * 19 + 2) * w, sy = rnd(k2 * 23 + 3) * h;
      g.strokeStyle = k2 % 3 ? "rgba(255,176,32,0.95)" : "rgba(255,236,160,0.98)";
      g.lineWidth = 2.4 + rnd(k2 * 29) * 2.6;
      g.shadowColor = "rgba(255,110,0,0.95)"; g.shadowBlur = 7;
      g.beginPath(); g.moveTo(sx, sy);
      var px2 = sx, py2 = sy;
      for (var seg = 0; seg < 4; seg++) {
        px2 += (rnd(k2 * 31 + seg) - 0.32) * 74;
        py2 += (rnd(k2 * 37 + seg) - 0.5) * 46;
        g.lineTo(px2, py2);
      }
      g.stroke();
    }
    g.shadowBlur = 0;
  });
  ctx.state.magmaTex.wrapS = ctx.state.magmaTex.wrapT = THREE.RepeatWrapping;
  return ctx.state.magmaTex;
};

/* マグマ玉／黒曜石ブロック共通の見た目。hot=trueは赤熱した溶岩、
   falseは冷えて暗くなった黒曜石（同じ岩塊形状で色だけ冷める） */
ctx.battle.makeMagmaMesh = function makeMagmaMesh(hot) {
  if (hot && !ctx.state.magmaGeo) ctx.state.magmaGeo = ctx.battle.rockGeometry(ctx.battle.MAGMA_R, 1.9);
  if (!hot && !ctx.state.obsidianGeo) ctx.state.obsidianGeo = ctx.battle.rockGeometry(ctx.battle.MAGMA_R * 1.02, 4.6);
  var group = new THREE.Group();
  var shell = new THREE.Mesh(hot ? ctx.state.magmaGeo : ctx.state.obsidianGeo,
    new THREE.MeshStandardMaterial(hot ? {
      map: ctx.battle.magmaTexture(), emissiveMap: ctx.battle.magmaTexture(),
      color: 0xffffff, roughness: 0.82, metalness: 0.05,
      emissive: 0xff5a00, emissiveIntensity: 0.95, flatShading: true
    } : {
      color: 0x211a20, roughness: 0.94, metalness: 0.10,
      emissive: 0x300f04, emissiveIntensity: 0.45, flatShading: true
    }));
  shell.castShadow = true; shell.receiveShadow = true;
  group.add(shell);
  // 表面の岩の突起（ゴツゴツ感の主役）。冷めたら同じ突起が暗くなる
  var chunkMat = new THREE.MeshStandardMaterial(hot ? {
    map: ctx.battle.magmaTexture(), emissiveMap: ctx.battle.magmaTexture(),
    color: 0xd8c8bc, roughness: 0.85, metalness: 0.05,
    emissive: 0xff5a00, emissiveIntensity: 0.8, flatShading: true
  } : {
    color: 0x2b222a, roughness: 0.94, metalness: 0.10,
    emissive: 0x1c0a03, emissiveIntensity: 0.4, flatShading: true
  });
  var dirs = [[0.7, 0.55, 0.45], [-0.75, 0.4, 0.5], [0.15, 0.9, -0.4],
              [-0.45, -0.55, 0.7], [0.85, -0.3, -0.42], [-0.2, 0.25, -0.95],
              [0.35, -0.85, 0.35]];
  dirs.forEach(function (d, i) {
    var len = Math.hypot(d[0], d[1], d[2]);
    var chunk = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.13 + (i % 3) * 0.035, 0), chunkMat);
    chunk.position.set(d[0] / len * ctx.battle.MAGMA_R * 0.92,
                       d[1] / len * ctx.battle.MAGMA_R * 0.92,
                       d[2] / len * ctx.battle.MAGMA_R * 0.92);
    chunk.rotation.set(i * 1.3, i * 2.1, i * 0.7);
    chunk.castShadow = true;
    group.add(chunk);
  });
  group.userData.shell = shell;
  return group;
};

ctx.battle.spawnMagma = function spawnMagma(x) {
  var group = ctx.battle.makeMagmaMesh(true);
  ctx.phys.scene.add(group);
  var b = ctx.phys.makeBody("box", x, 3.30, -0.95, [0, 0, 0, 1], group, "bomb");
  b.half = [ctx.battle.MAGMA_R, ctx.battle.MAGMA_R, ctx.battle.MAGMA_R];
  ctx.phys.refreshShape(b);
  b.invMass = 1 / 2.6;
  b.isBomb = true; b.isMagma = true;
  b.bombRemain = ctx.battle.magmaParams().fuse;
  b.bombShell = group.userData.shell; b.magmaCore = null;
  b.v = [0, -1.2, 0]; b.w = [0, 0, 0];
  b.dropping = true; b.dropX = x; b.dropZ = -0.95; b.dropQ = b.q.slice();
  ctx.battle.updateHud();
  return b;
};

/* 時間切れ：ジュッと蒸気を上げて黒曜石ブロックへ冷却石化する。
   味方HPダメージは無し。通常コインより重く（invMass小）、
   盤面に居座ってコインの流れを部分的に塞ぐお邪魔障害物になる。
   手前／左右へ落とし切ればパリンと砕けて消滅（報酬なし） */
ctx.battle.petrifyMagma = function petrifyMagma(b) {
  b.isBomb = false; b.isMagma = false; b.isObsidian = true;
  b.invMass = 1 / 5.2; // 重い
  var rock = ctx.battle.makeMagmaMesh(false);
  rock.position.copy(b.mesh.position);
  rock.quaternion.copy(b.mesh.quaternion);
  var old = b.mesh;
  ctx.phys.scene.remove(old);
  ctx.phys.scene.add(rock);
  b.mesh = rock;
  b.bombShell = null; b.magmaCore = null; b.bombSpark = null;
  b.asleep = false; b.sleepT = 0;
  ctx.battle.showGimmickSign("マグマ玉が冷えて黒曜石ブロックになった！落として砕こう",
    "magma", 2600);
  if (typeof ctx.audio.enemyImpactThump === "function") ctx.audio.enemyImpactThump();
  ctx.battle.updateHud();
};

/* 解除成功（熱いうちに手前へ落とす）：MAGMA BURST!!＋
   スキルストック+1＋敵全体へ解除ダメージ */
ctx.battle.magmaBurst = function magmaBurst(b, lane) {
  var dmg = ctx.battle.magmaParams().burstDmg;
  ctx.battle.showGimmickSign("MAGMA BURST!! 敵全体に" + dmg + "ダメージ＆ストック+1",
    "magma", 2600);
  var ring = document.getElementById("shockRing");
  if (ring && !ctx.state.prefersReduced) {
    ring.classList.remove("go"); void ring.offsetWidth; ring.classList.add("go");
  }
  var bFlash = document.getElementById("bombFlash");
  if (bFlash && bFlash.animate && !ctx.state.prefersReduced) {
    bFlash.animate([{ opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 0 }],
      { duration: 520, easing: "ease-out" });
  }
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, ctx.state.prefersReduced ? 0.03 : 0.09);
  ctx.phys.state.shakeUntil = performance.now() + 420;
  for (var di = 0; di < 3; di++) {
    if (ctx.state.enemies[di] && ctx.state.enemies[di].alive) {
      ctx.battle.hitEnemy(di, (lane != null && lane >= 0) ? lane : 2, dmg, {});
    }
  }
  if (typeof ctx.audio.taipanSound === "function") ctx.audio.taipanSound();
  if (lane != null && lane >= 0) {
    ctx.battle.addStock(lane);
    ctx.battle.flashLane(lane, true);
    ctx.phys.laneFlashUntil[lane] = performance.now() + 650;
  }
  ctx.battle.updateHud();
};

ctx.battle.obsidianShatter = function obsidianShatter(b) {
  ctx.battle.showGimmickSign("黒曜石ブロックが砕けた！", "magma", 1800);
  if (typeof ctx.audio.enemyImpactThump === "function") ctx.audio.enemyImpactThump();
  ctx.battle.updateHud();
};

/* 胞子ポッド（エリア5）：緑の胞子玉。手前落下で弾けて敵全体
   固定ダメージ＋落下レーンスキルストック+1、時間切れ破裂で
   生存敵全員の攻撃カウント-2（味方HP直接ダメージなし） */
ctx.battle.spawnSporePod = function spawnSporePod(x) {
  if (!ctx.state.sporeGeo) {
    ctx.state.sporeGeo = new THREE.SphereGeometry(0.42, 26, 18);
    ctx.state.sporeSpotGeo = new THREE.SphereGeometry(0.10, 12, 10);
    ctx.state.sporeStemGeo = new THREE.CylinderGeometry(0.09, 0.14, 0.22, 10);
  }
  var group = new THREE.Group();
  var shell = new THREE.Mesh(ctx.state.sporeGeo, new THREE.MeshStandardMaterial({
    color: 0x2e7d46, roughness: 0.55, metalness: 0.05,
    emissive: 0x1d7a3a, emissiveIntensity: 0.55 }));
  shell.castShadow = true;
  group.add(shell);
  var spotMat = new THREE.MeshStandardMaterial({
    color: 0xd8ffb0, roughness: 0.6, emissive: 0x7ac74f, emissiveIntensity: 0.5 });
  [[0.24, 0.26, 0.24], [-0.28, 0.18, 0.20], [0.05, -0.30, 0.28],
   [-0.18, -0.22, -0.26], [0.30, -0.10, -0.22]].forEach(function (pt) {
    var spot = new THREE.Mesh(ctx.state.sporeSpotGeo, spotMat);
    spot.position.set(pt[0], pt[1], pt[2]);
    group.add(spot);
  });
  var stem = new THREE.Mesh(ctx.state.sporeStemGeo, new THREE.MeshStandardMaterial({
    color: 0x8a6a3a, roughness: 0.7 }));
  stem.position.y = 0.46;
  group.add(stem);
  var spark = new THREE.Mesh(ctx.state.bombFuseGeo ||
    new THREE.SphereGeometry(0.11, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xb6ff7a }));
  spark.position.set(0.08, 0.62, 0);
  group.add(spark);
  ctx.phys.scene.add(group);
  var b = ctx.phys.makeBody("box", x, 3.30, -0.95, [0, 0, 0, 1], group, "bomb");
  b.half = [0.42, 0.42, 0.42];
  ctx.phys.refreshShape(b);
  b.invMass = 1 / 2.4;
  b.isBomb = true; b.isSporePod = true;
  b.bombRemain = ctx.battle.sporeParams().fuse;
  b.bombSpark = spark;
  b.bombShell = shell;
  b.v = [0, -1.2, 0]; b.w = [0, 0, 0];
  b.dropping = true; b.dropX = x; b.dropZ = -0.95; b.dropQ = b.q.slice();
  ctx.battle.updateHud();
  return b;
};
ctx.battle.sporeBurst = function sporeBurst(b, lane) {
  var dmg = ctx.battle.sporeParams().burstDmg;
  ctx.battle.showGimmickSign("胞子ポッド破裂！敵全体に" + dmg +
    "ダメージ＆ストック+1", "vine", 2600);
  var ring = document.getElementById("shockRing");
  if (ring && !ctx.state.prefersReduced) {
    ring.classList.remove("go"); void ring.offsetWidth; ring.classList.add("go");
  }
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp,
    ctx.state.prefersReduced ? 0.03 : 0.09);
  ctx.phys.state.shakeUntil = performance.now() + 420;
  for (var di = 0; di < 3; di++) {
    if (ctx.state.enemies[di] && ctx.state.enemies[di].alive) {
      ctx.battle.hitEnemy(di, (lane != null && lane >= 0) ? lane : 2, dmg, {});
    }
  }
  if (typeof ctx.audio.barrierSound === "function") ctx.audio.barrierSound();
  if (lane != null && lane >= 0) {
    ctx.battle.addStock(lane);
    ctx.battle.flashLane(lane, true);
    ctx.phys.laneFlashUntil[lane] = performance.now() + 650;
  }
  ctx.battle.updateHud();
};
ctx.battle.sporeExplode = function sporeExplode(b) {
  var idx = ctx.phys.bodies.indexOf(b);
  if (idx >= 0) ctx.phys.bodies.splice(idx, 1);
  ctx.phys.scene.remove(b.mesh);
  /* 時間切れ破裂：生存敵全員の攻撃カウント-2（0未満にしない。
     0到達時は次処理で攻撃へ。時間凍結中・カウント停止区間では
     0のまま保持し、次回投入で攻撃へ入る。味方HPダメージなし） */
  var attackers = [];
  ctx.state.enemies.forEach(function (e, ei) {
    if (!e || !e.alive || e.absent || e.isAttacking) return;
    e.turn = Math.max(0, e.turn - 2);
    if (e.turn <= 0) attackers.push(ei);
    ctx.battle.updateEnemyUi(ei);
    ctx.battle.floatOverEnemy(ei, "カウント-2", "#a5d6a7");
  });
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp,
    ctx.state.prefersReduced ? 0.03 : 0.10);
  ctx.phys.state.shakeUntil = performance.now() + 500;
  if (typeof ctx.audio.enemyImpactThump === "function") ctx.audio.enemyImpactThump();
  ctx.battle.showGimmickSign("胞子ポッド破裂！敵の攻撃が早まった！",
    "vine urgent", 2400);
  if (attackers.length && !ctx.phys.stopActive() &&
      ctx.battle.roundCountingActive() && !ctx.state.battleOver &&
      !ctx.state.waveTransition && !ctx.state.openingActive) {
    attackers.forEach(function (ei, n) { ctx.battle.startEnemyAttack(ei, n); });
  }
  ctx.battle.updateHud();
};

/* 呪いのスカラベ玉（エリア6）：黄金の玉。手前落下で敵全体
   固定ダメージ＋ボーナス銀コイン3〜5枚、時間切れで砂の渦が
   周囲のコインを吹き飛ばす */
ctx.battle.spawnScarab = function spawnScarab(x) {
  if (!ctx.state.scarabGeo) {
    ctx.state.scarabGeo = new THREE.SphereGeometry(0.42, 26, 18);
    ctx.state.scarabWingGeo = new THREE.BoxGeometry(0.34, 0.06, 0.52);
  }
  var group = new THREE.Group();
  var shell = new THREE.Mesh(ctx.state.scarabGeo, new THREE.MeshStandardMaterial({
    color: 0xd9a527, roughness: 0.28, metalness: 0.85,
    emissive: 0x8a5a00, emissiveIntensity: 0.55 }));
  shell.scale.y = 0.80;
  shell.castShadow = true;
  group.add(shell);
  var wingMat = new THREE.MeshStandardMaterial({
    color: 0x2a7a8c, roughness: 0.35, metalness: 0.6,
    emissive: 0x0e4a5c, emissiveIntensity: 0.6 });
  [-1, 1].forEach(function (side) {
    var wing = new THREE.Mesh(ctx.state.scarabWingGeo, wingMat);
    wing.position.set(side * 0.30, 0.16, -0.05);
    wing.rotation.z = side * -0.35;
    group.add(wing);
  });
  var spark = new THREE.Mesh(ctx.state.bombFuseGeo ||
    new THREE.SphereGeometry(0.11, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xffe082 }));
  spark.position.set(0, 0.52, 0.18);
  group.add(spark);
  ctx.phys.scene.add(group);
  var b = ctx.phys.makeBody("box", x, 3.30, -0.95, [0, 0, 0, 1], group, "bomb");
  b.half = [0.42, 0.42, 0.42];
  ctx.phys.refreshShape(b);
  b.invMass = 1 / 2.6;
  b.isBomb = true; b.isScarab = true;
  b.bombRemain = ctx.battle.scarabParams().fuse;
  b.bombSpark = spark;
  b.bombShell = shell;
  b.v = [0, -1.2, 0]; b.w = [0, 0, 0];
  b.dropping = true; b.dropX = x; b.dropZ = -0.95; b.dropQ = b.q.slice();
  ctx.battle.updateHud();
  return b;
};
ctx.battle.scarabBurst = function scarabBurst(b, lane) {
  var dmg = ctx.battle.scarabParams().burstDmg;
  var bonus = 3 + Math.floor(Math.random() * 3); // 3〜5枚
  ctx.battle.showGimmickSign("スカラベ玉解除！敵全体に" + dmg +
    "ダメージ＆ボーナス" + bonus + "枚", "sand", 2600);
  var ring = document.getElementById("shockRing");
  if (ring && !ctx.state.prefersReduced) {
    ring.classList.remove("go"); void ring.offsetWidth; ring.classList.add("go");
  }
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp,
    ctx.state.prefersReduced ? 0.03 : 0.09);
  ctx.phys.state.shakeUntil = performance.now() + 420;
  for (var di = 0; di < 3; di++) {
    if (ctx.state.enemies[di] && ctx.state.enemies[di].alive) {
      ctx.battle.hitEnemy(di, (lane != null && lane >= 0) ? lane : 2, dmg, {});
    }
  }
  if (typeof ctx.audio.barrierSound === "function") ctx.audio.barrierSound();
  if (lane != null && lane >= 0) {
    ctx.battle.rainSkillCoins(lane, bonus);
    ctx.battle.flashLane(lane, true);
    ctx.phys.laneFlashUntil[lane] = performance.now() + 650;
  }
  ctx.battle.updateHud();
};
ctx.battle.scarabVortex = function scarabVortex(b) {
  var idx = ctx.phys.bodies.indexOf(b);
  if (idx >= 0) ctx.phys.bodies.splice(idx, 1);
  ctx.phys.scene.remove(b.mesh);
  /* 砂の渦：中心から渦巻き状に周囲のコインを吹き飛ばす */
  ctx.phys.bodies.forEach(function (o) {
    if (o.counted || o.sideFallen || o.dropping || o.shelfDrop) return;
    var dx = o.p[0] - b.p[0], dz = o.p[2] - b.p[2];
    var d = Math.hypot(dx, dz);
    if (d > 2.3 || o.p[1] > 1.7) return;
    var k = Math.max(0, 1 - d / 2.3);
    var inv = d > 0.05 ? 1 / d : 0;
    o.asleep = false; o.sleepT = 0;
    o.v[0] += (-dz * inv * 2.6 + dx * inv * 1.2) * (0.35 + 0.65 * k);
    o.v[2] += (dx * inv * 2.6 + dz * inv * 1.2) * (0.35 + 0.65 * k);
    o.v[1] += 1.0 + 1.4 * k;
    o.w = [(Math.random() - 0.5) * 3, 2 + Math.random() * 2,
           (Math.random() - 0.5) * 3];
  });
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp,
    ctx.state.prefersReduced ? 0.04 : 0.12);
  ctx.phys.state.shakeUntil = performance.now() + 560;
  var ring = document.getElementById("shockRing");
  if (ring && !ctx.state.prefersReduced) {
    ring.classList.remove("go"); void ring.offsetWidth; ring.classList.add("go");
  }
  if (typeof ctx.audio.enemyImpactThump === "function") ctx.audio.enemyImpactThump();
  if (typeof ctx.audio.taipanSound === "function") ctx.audio.taipanSound();
  ctx.battle.showGimmickSign("砂の渦！コインが吹き飛んだ！", "sand urgent", 2400);
  ctx.battle.updateHud();
};

/* 暗黒オーブ（エリア8）：紫黒の魔力球。手前落下で浄化され
   敵全体大ダメージ＋落下レーンスキルストック+1、時間切れ爆発で
   周囲のコインを吹き飛ばす（味方HP直接ダメージなし） */
ctx.battle.spawnDarkOrb = function spawnDarkOrb(x) {
  if (!ctx.state.orbGeo) {
    ctx.state.orbGeo = new THREE.SphereGeometry(0.42, 26, 18);
    ctx.state.orbRingGeo = new THREE.TorusGeometry(0.46, 0.055, 10, 36);
    ctx.state.orbCoreGeo = new THREE.SphereGeometry(0.17, 16, 12);
  }
  var group = new THREE.Group();
  var shell = new THREE.Mesh(ctx.state.orbGeo, new THREE.MeshStandardMaterial({
    color: 0x2a1450, roughness: 0.32, metalness: 0.25,
    emissive: 0x6a1fd0, emissiveIntensity: 0.65,
    transparent: true, opacity: 0.94 }));
  shell.castShadow = true;
  group.add(shell);
  var core = new THREE.Mesh(ctx.state.orbCoreGeo,
    new THREE.MeshBasicMaterial({ color: 0xe6ccff }));
  group.add(core);
  var ringMat = new THREE.MeshStandardMaterial({
    color: 0xb388ff, roughness: 0.3, metalness: 0.4,
    emissive: 0x8a3ffc, emissiveIntensity: 0.9 });
  [0.7, -0.55].forEach(function (tilt) {
    var ring = new THREE.Mesh(ctx.state.orbRingGeo, ringMat);
    ring.rotation.x = Math.PI / 2 + tilt;
    ring.rotation.y = tilt * 0.8;
    group.add(ring);
  });
  var spark = new THREE.Mesh(ctx.state.bombFuseGeo ||
    new THREE.SphereGeometry(0.11, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xd8b4ff }));
  spark.position.set(0, 0.55, 0.12);
  group.add(spark);
  ctx.phys.scene.add(group);
  var b = ctx.phys.makeBody("box", x, 3.30, -0.95, [0, 0, 0, 1], group, "bomb");
  b.half = [0.42, 0.42, 0.42];
  ctx.phys.refreshShape(b);
  b.invMass = 1 / 2.5;
  b.isBomb = true; b.isDarkOrb = true;
  b.bombRemain = ctx.battle.orbParams().fuse;
  b.bombSpark = spark;
  b.bombShell = shell;
  b.v = [0, -1.2, 0]; b.w = [0, 0, 0];
  b.dropping = true; b.dropX = x; b.dropZ = -0.95; b.dropQ = b.q.slice();
  ctx.battle.updateHud();
  return b;
};
ctx.battle.orbBurst = function orbBurst(b, lane) {
  var dmg = ctx.battle.orbParams().burstDmg;
  ctx.battle.showGimmickSign("暗黒オーブ浄化！敵全体に" + dmg +
    "ダメージ＆ストック+1", "orb", 2600);
  var ring = document.getElementById("shockRing");
  if (ring && !ctx.state.prefersReduced) {
    ring.classList.remove("go"); void ring.offsetWidth; ring.classList.add("go");
  }
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp,
    ctx.state.prefersReduced ? 0.03 : 0.09);
  ctx.phys.state.shakeUntil = performance.now() + 420;
  for (var di = 0; di < 3; di++) {
    if (ctx.state.enemies[di] && ctx.state.enemies[di].alive) {
      ctx.battle.hitEnemy(di, (lane != null && lane >= 0) ? lane : 2, dmg, {});
    }
  }
  if (typeof ctx.audio.barrierSound === "function") ctx.audio.barrierSound();
  if (lane != null && lane >= 0) {
    ctx.battle.addStock(lane);
    ctx.battle.flashLane(lane, true);
    ctx.phys.laneFlashUntil[lane] = performance.now() + 650;
  }
  ctx.battle.updateHud();
};
ctx.battle.orbExplode = function orbExplode(b) {
  var idx = ctx.phys.bodies.indexOf(b);
  if (idx >= 0) ctx.phys.bodies.splice(idx, 1);
  ctx.phys.scene.remove(b.mesh);
  /* 爆発：周囲のコインを放射状に吹き飛ばす（速度上限ガード付き。
     端では内向き成分を強めて異常飛び出しを防ぐ） */
  ctx.phys.bodies.forEach(function (o) {
    if (o.counted || o.sideFallen || o.dropping || o.shelfDrop) return;
    if (o.isBomb || o.isCrystal) return;
    var dx = o.p[0] - b.p[0], dz = o.p[2] - b.p[2];
    var d = Math.hypot(dx, dz);
    if (d > 2.4 || o.p[1] > 1.7) return;
    var k = Math.max(0, 1 - d / 2.4);
    var inv = d > 0.05 ? 1 / d : 0;
    o.asleep = false; o.sleepT = 0;
    var vx = o.v[0] + dx * inv * (1.1 + 1.7 * k);
    if (Math.abs(o.p[0]) > 2.0) vx = -Math.sign(o.p[0]) * 0.8;
    o.v[0] = Math.max(-2.4, Math.min(2.4, vx));
    o.v[2] = Math.max(-1.8, Math.min(3.0,
      o.v[2] + dz * inv * (0.7 + 1.1 * k)));
    o.v[1] = Math.min(3.8, o.v[1] + 1.0 + 1.5 * k);
    o.w = [(Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2,
           (Math.random() - 0.5) * 3];
  });
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp,
    ctx.state.prefersReduced ? 0.04 : 0.12);
  ctx.phys.state.shakeUntil = performance.now() + 560;
  var ring = document.getElementById("shockRing");
  if (ring && !ctx.state.prefersReduced) {
    ring.classList.remove("go"); void ring.offsetWidth; ring.classList.add("go");
  }
  if (typeof ctx.audio.enemyImpactThump === "function") ctx.audio.enemyImpactThump();
  if (typeof ctx.audio.taipanSound === "function") ctx.audio.taipanSound();
  ctx.battle.showGimmickSign("暗黒オーブ爆発！コインが吹き飛んだ！",
    "orb urgent", 2400);
  ctx.battle.updateHud();
};

ctx.battle.throwBomb = function throwBomb(idx) {
  if (typeof ctx.battle.normalArea58Number === "function" &&
      ctx.battle.normalArea58Number() > 0) return; // 通常エリア5〜8では爆弾完全廃止
  var e = ctx.state.enemies[idx];
  if (!e || !e.alive || ctx.battle.activeBombs().length >= ctx.battle.throwParams().max) return;
  var x = [-1.55, 0, 1.55][idx] || 0;
  if (ctx.ptm.gimmickMagmaActive()) { // ヘルベロス／ヴォルガドラ（PTM B6系含む）がマグマ玉を投下
    ctx.battle.spawnMagma(x);
    if (!ctx.state.magmaSeen) {
      ctx.state.magmaSeen = true;
      ctx.battle.showGimmickSign("マグマ玉！熱いうちに手前に落とせばMAGMA BURST!!", "magma", 4200);
    } else {
      ctx.battle.showGimmickSign(e.name + "がマグマ玉を投げた！", "magma", 2600);
    }
  } else {
    ctx.battle.spawnBomb(x);
    if (!ctx.state.bombSeen) {
      ctx.state.bombSeen = true;
      ctx.battle.showGimmickSign("時限ボム！手前に落とせば解除できる！", "bomb", 4200);
    } else {
      ctx.battle.showGimmickSign(e.name + "が時限ボムを投げた！", "bomb", 2600);
    }
  }
  if (typeof ctx.audio.curseSound === "function") ctx.audio.curseSound();
};

ctx.battle.explodeBomb = function explodeBomb(b) {
  var idx = ctx.phys.bodies.indexOf(b);
  if (idx >= 0) ctx.phys.bodies.splice(idx, 1);
  ctx.phys.scene.remove(b.mesh);
  /* 爆発（Ver.-76緩和）：爆発中心から左右へコインを横へ吹き飛ばす。
     横の初速は中心近くで約2.0、半径2.2の縁でも約1.0で、
     上向きは摩擦に捕まらず横へ滑走できる程度の小さな跳ねだけ、
     手前方向はほぼ付けない。真上・真下のコイン（dx≒0）も
     左右どちらかへ必ず飛ばす。味方HPへの直接ダメージは入れない */
  ctx.phys.bodies.forEach(function (o) {
    if (o.counted || o.sideFallen || o.dropping || o.shelfDrop) return;
    var dx = o.p[0] - b.p[0], dz = o.p[2] - b.p[2];
    var d = Math.hypot(dx, dz);
    if (d > 2.2 || o.p[1] > 1.7) return;
    var k = Math.max(0, 1 - d / 2.2); // 中心1 → 縁0
    var side = dx > 0.18 ? 1 : dx < -0.18 ? -1 : (o.id % 2 ? 1 : -1);
    o.asleep = false; o.sleepT = 0;
    /* 横へ吹っ飛ばす（既に同じ向きへ速く動いていれば上乗せしない） */
    var blastVx = side * (1.0 + 1.0 * k); // 横速度1.0〜2.0（Ver.-76）
    if (o.v[0] * side < Math.abs(blastVx)) o.v[0] = blastVx;
    o.v[1] += 1.1 + 1.5 * k;               // 小さく跳ねて横滑走を助ける
    o.v[2] += (d > 0.05 ? dz / d : 0) * 0.45 * k; // 前後はほぼ無し
    o.w = [(Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2,
           side * (1.5 + Math.random() * 2)]; // 横回転で転がり飛ぶ
  });
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, ctx.state.prefersReduced ? 0.04 : 0.13);
  ctx.phys.state.shakeUntil = performance.now() + 560;
  var ring = document.getElementById("shockRing");
  if (ring && !ctx.state.prefersReduced) {
    ring.classList.remove("go"); void ring.offsetWidth; ring.classList.add("go");
  }
  var bFlash = document.getElementById("bombFlash");
  if (bFlash && bFlash.animate && !ctx.state.prefersReduced) {
    bFlash.animate([{ opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 0 }],
      { duration: 520, easing: "ease-out" });
  }
  if (typeof ctx.audio.enemyImpactThump === "function") ctx.audio.enemyImpactThump();
  if (typeof ctx.audio.taipanSound === "function") ctx.audio.taipanSound();
  ctx.battle.showGimmickSign("ボム爆発！コインが横へ吹き飛んだ！", "bomb urgent", 2400);
  ctx.battle.updateHud();
};

ctx.battle.defuseBomb = function defuseBomb(b, lane) {
  var dmg = ctx.battle.bombParams().defuseDmg;
  ctx.battle.showGimmickSign("ボム解除！敵全体に" + dmg +
    "ダメージ＆スキルストック+1＆コイン+5枚", "", 2600);
  /* 解除ダメージは敵全体へ（属性・コンボ・クリティカルなしの
     固定値。着弾前に倒し切れば攻撃キャンセルも通常通り働く） */
  for (var di = 0; di < 3; di++) {
    if (ctx.state.enemies[di] && ctx.state.enemies[di].alive) {
      ctx.battle.hitEnemy(di, (lane != null && lane >= 0) ? lane : 2, dmg, {});
    }
  }
  if (typeof ctx.audio.barrierSound === "function") ctx.audio.barrierSound();
  if (lane != null && lane >= 0) {
    ctx.battle.addStock(lane);
    ctx.battle.flashLane(lane, true);
    ctx.phys.laneFlashUntil[lane] = performance.now() + 650;
    /* Ver.-76：解除報酬に盤面ボーナスコイン+5枚（初級〜上級共通。
       PTMボム／波フロアも共通処理のため同じく+5枚。既存ボーナス
       経路 rainSkillCoins 経由で pendingBonusCoins 対応済み） */
    ctx.battle.rainSkillCoins(lane, 5);
  }
  ctx.battle.updateHud();
};

ctx.battle.triggerEnrage = function triggerEnrage(idx) {
  var e = ctx.state.enemies[idx];
  if (!e || e.enraged) return;
  e.enraged = true;
  if (e.moonrageCapable) {
    /* 上級ルナフェンリルの永続満月：ATKは着弾時に×1.5（780→1170。
       e.atk自体は書き換えず二重掛けを防ぐ）、カウントは14へ */
    if (!ctx.state.snowState) ctx.state.snowState = ctx.battle.freshSnowState();
    ctx.state.snowState.permMoon = true;
    document.body.classList.add("fullmoon");
    var mt = ctx.battle.enragedBossTurn(e);
    if (!e.isAttacking && e.turn > mt) e.turn = mt;
    e.turnMax = Math.min(e.turnMax, mt);
    var mel = document.getElementById("enemy" + idx);
    if (mel) mel.classList.add("enraged", "moonraged");
    ctx.battle.updateEnemyUi(idx);
    ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, 0.08);
    ctx.phys.state.shakeUntil = performance.now() + 600;
    if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
    ctx.battle.showBattleBanner("🌕 永続満月!!",
      e.name + "が月光を纏った！攻撃力×1.5＆カウント" + mt, false, "bb-final");
    var mtoken = ++ctx.state.enrageBannerToken;
    ctx.battle.battleLater(function () {
      if (mtoken === ctx.state.enrageBannerToken && !ctx.state.battleOver && ctx.state.finishPhase === 0) {
        ctx.battle.hideBattleBanner();
      }
    }, 1500);
    return;
  }
  var overheat = !!e.overheatCapable; // 上級ヴォルガドラの灼熱覚醒
  var overgrowth = !!e.overgrowthCapable; // エリア5上級 OVERGROWTH!!
  var sandstorm = !!e.sandstormCapable;   // エリア6上級 SANDSTORM!!
  var overdrive = !!e.overdriveCapable;   // エリア7上級 OVERDRIVE!!
  var eclipse = !!e.eclipseCapable;       // エリア8ラスボス ECLIPSE!!
  e.atk = (overheat || overgrowth || sandstorm || overdrive || eclipse)
    ? Math.round(e.atk * 1.3 / 10) * 10
    : Math.round(e.atk * 1.3); // レヴィアード怒り
  var et = ctx.battle.enragedBossTurn(e);
  if (!e.isAttacking && e.turn > et) e.turn = et; // 上級18→14、極上級は12へ短縮
  e.turnMax = Math.min(e.turnMax, et);
  var el = document.getElementById("enemy" + idx);
  if (el) el.classList.add("enraged");
  ctx.battle.updateEnemyUi(idx);
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, 0.08);
  ctx.phys.state.shakeUntil = performance.now() + 600;
  if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
  if (overgrowth) {
    if (!ctx.state.area56State) ctx.state.area56State = ctx.battle.freshArea56State();
    ctx.state.area56State.overgrowth = true;
    ctx.battle.showBattleBanner("OVERGROWTH!!",
      e.name + "が大繁茂！攻撃力アップ＆根の突上げ強化！",
      false, "bb-final");
  } else if (overdrive) {
    if (!ctx.state.area78State) ctx.state.area78State = ctx.battle.freshArea78State();
    ctx.state.area78State.overdrive = true;
    ctx.battle.showBattleBanner("OVERDRIVE!!",
      e.name + "が雷を纏った！攻撃力アップ＆天空の突風強化！",
      false, "bb-final");
  } else if (eclipse) {
    if (!ctx.state.area78State) ctx.state.area78State = ctx.battle.freshArea78State();
    ctx.state.area78State.eclipse = true;
    ctx.battle.showBattleBanner("ECLIPSE!!",
      e.name + "が蝕を纏った！攻撃力アップ＆暗黒の引力強化！",
      false, "bb-final");
  } else if (sandstorm) {
    if (!ctx.state.area56State) ctx.state.area56State = ctx.battle.freshArea56State();
    ctx.state.area56State.sandstorm = true;
    ctx.battle.showBattleBanner("SANDSTORM!!",
      e.name + "が流砂を呼んだ！攻撃力アップ＆流砂の渦強化！",
      false, "bb-final");
  } else if (overheat) {
    var bFlash = document.getElementById("bombFlash");
    if (bFlash && bFlash.animate && !ctx.state.prefersReduced) {
      bFlash.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 0 }],
        { duration: 600, easing: "ease-out" });
    }
    ctx.battle.showBattleBanner("OVERHEAT!!",
      e.name + "が灼熱覚醒！攻撃力アップ＆マグマ玉投下！", false, "bb-final");
    // 発動の瞬間にマグマ玉を最大2個同時投下（同時上限2を超えない）
    var room = ctx.battle.magmaParams().max - ctx.battle.activeBombs().length;
    for (var mi = 0; mi < Math.min(2, room); mi++) {
      ctx.battle.spawnMagma(mi === 0 ? -1.35 : 1.35);
    }
  } else {
    ctx.battle.showBattleBanner("BOSS ENRAGED!!",
      e.name + "が怒り狂った！攻撃力アップ！", false, "bb-final");
  }
  var token = ++ctx.state.enrageBannerToken;
  ctx.battle.battleLater(function () {
    if (token === ctx.state.enrageBannerToken && !ctx.state.battleOver && ctx.state.finishPhase === 0) {
      ctx.battle.hideBattleBanner();
    }
  }, (overheat || overgrowth || sandstorm || overdrive || eclipse) ? 1200 : 1500);
};

/* 噴火の吹っ飛び1回分。scale=1が本震、余震は0.5。
   コインは台パン級に跳ね上がり（上向き初速3.8〜5.2）、左右へ
   強く（1.6〜3.2）、前後へもランダムに（-1.1〜+1.7）飛んで
   回転しながら散らばる。横方向は中心から外向きを主にしつつ
   3割は逆向きにも飛ばして、雪崩と横落ちリスクを両立させる。
   ボール・Box・マグマ玉・黒曜石は重さに応じて弱める */
ctx.battle.eruptionBlast = function eruptionBlast(scale) {
  ctx.phys.bodies.forEach(function (b) {
    if (b.counted || b.sideFallen || b.dropping || b.shelfDrop) return;
    if (b.p[1] < -0.15 || b.p[2] > 1.35) return;
    b.asleep = false; b.sleepT = 0;
    var heavy = b.isObsidian ? 0.45 : b.isMagma ? 0.6 :
                b.kind === "ball" ? 0.7 : b.kind === "box" ? 0.65 : 1;
    var k = heavy * scale;
    var side = Math.random() < 0.7
      ? (b.p[0] >= 0 ? 1 : -1)               // 主に外向きへ吹っ飛ぶ
      : (Math.random() < 0.5 ? 1 : -1);      // 時々逆向きにも散る
    b.v[1] += (3.8 + Math.random() * 1.4) * k;
    b.v[0] += side * (1.6 + Math.random() * 1.6) * k;
    b.v[2] += ((Math.random() - 0.4) * 2.8) * k; // 手前寄りだが奥へも飛ぶ
    b.w = [(Math.random() - 0.5) * 7 * k,
           (Math.random() - 0.5) * 5 * k,
           side * (2 + Math.random() * 3) * k];
  });
};

/* 小揺れ（床グラグラ）1回分。大噴火の余震（scale0.5）よりさらに弱く、
   コインは吹っ飛ばず、わずかに浮いて左右へ小刻みにずれ、手前寄りに
   崩れる程度。山に埋まって動かなかったコインが崩れて手前へ流れ、
   盤面が枯渇しすぎるのを防ぐ。重い物ほど弱める */
ctx.battle.smallTremorBlast = function smallTremorBlast(scale) {
  ctx.phys.bodies.forEach(function (b) {
    if (b.counted || b.sideFallen || b.dropping || b.shelfDrop) return;
    if (b.p[1] < -0.15 || b.p[2] > 1.35) return;
    b.asleep = false; b.sleepT = 0;
    var heavy = b.isObsidian ? 0.3 : b.isMagma ? 0.5 :
                b.kind === "ball" ? 0.6 : b.kind === "box" ? 0.55 : 1;
    var k = heavy * scale;
    b.v[1] += (1.3 + Math.random() * 0.6) * k;
    b.v[0] += (Math.random() - 0.5) * 1.1 * k;
    b.v[2] += ((Math.random() - 0.25) * 0.9) * k; // 手前寄りに崩れる
    b.w = [(Math.random() - 0.5) * 1.6 * k,
           (Math.random() - 0.5) * 1.2 * k,
           (Math.random() - 0.5) * 1.6 * k];
  });
};

/* 小揺れの発動：控えめな地響き＋画面・背景の小さな揺れ＋
   弱いインパルスを3回小刻みに（グラグラと床が震えて山が崩れる）。
   予告サインは出さない（予告は大噴火の1秒前のみ） */
ctx.battle.fireSmallTremor = function fireSmallTremor() {
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, ctx.state.prefersReduced ? 0.02 : 0.055);
  ctx.phys.state.shakeUntil = performance.now() + 750;
  var bgEl = document.getElementById(ctx.ptm.ptmGimmickKind() ? "battleBgPtm" : "battleBgVolcano");
  if (bgEl && bgEl.animate && !ctx.state.prefersReduced) {
    bgEl.animate([
      { transform: "translate(0,0) rotate(0deg) scale(1.14)" },
      { transform: "translate(-4px,3px) rotate(-0.25deg) scale(1.14)", offset: 0.15 },
      { transform: "translate(4px,-2px) rotate(0.2deg) scale(1.14)", offset: 0.35 },
      { transform: "translate(-3px,-2px) rotate(-0.15deg) scale(1.14)", offset: 0.55 },
      { transform: "translate(2px,2px) rotate(0.1deg) scale(1.14)", offset: 0.75 },
      { transform: "translate(0,0) rotate(0deg) scale(1.14)" }
    ], { duration: 750, easing: "ease-out" });
  }
  if (typeof ctx.audio.enemyImpactThump === "function") ctx.audio.enemyImpactThump();
  ctx.battle.smallTremorBlast(1);
  [260, 520].forEach(function (delay, idx) {
    ctx.battle.battleLater(function () {
      if (ctx.state.screen === "battle" && !ctx.state.battleOver && ctx.state.finishPhase === 0 &&
          !ctx.state.waveTransition && ctx.ptm.gimmickMagmaActive()) {
        ctx.battle.smallTremorBlast(idx === 0 ? 0.8 : 0.65);
      }
    }, delay);
  });
};

/* ギミック進行（フレームから呼ぶ。カットイン・編成中は呼ばれない） */
ctx.battle.updateGimmicks = function updateGimmicks(dt) {
  var gClock = (typeof ctx.state.enemyAtkClock === "number") ? ctx.state.enemyAtkClock : 0;
  if (ctx.battle.raidActive()) {
    ctx.state.gimmickLastClock = gClock;
    return; // 緊急ミッション本戦・PVスタジオでは通常ギミックを完全遮断
  }
  var now = performance.now();
  /* エリア2（ボム導火線・投下・うねり）／エリア3（マグマ玉・投下・
     噴火揺れ）の進行はエリア4と同様に enemyAtkClock の差分ベース
     実時間で進める（省エネ30fps・低fpsでも周期が間延びしない。
     1回あたり上限0.25秒は雪原ギミックと同じ停滞対策）。
     敵の攻撃モーション中（投入ロック中）は導火線含め進行タイマーを
     一時停止し、操作できない時間に爆発・消費させない */
  var gdt = (ctx.state.gimmickLastClock == null) ? 0
    : Math.max(0, Math.min(0.25, gClock - ctx.state.gimmickLastClock));
  ctx.state.gimmickLastClock = gClock;
  var attackLocked = typeof ctx.battle.enemyAttackLockActive === "function" &&
    ctx.battle.enemyAttackLockActive();
  if (attackLocked) gdt = 0;
  var bombs = ctx.battle.activeBombs(); // 上級は同時2個まで
  var inBattle = ctx.state.screen === "battle" && !ctx.state.battleOver && ctx.state.finishPhase === 0 &&
    !ctx.state.waveTransition && !ctx.state.warnSeqActive && !ctx.state.openingActive;
  var na58 = ctx.battle.normalArea58Number();
  if (inBattle && typeof ctx.battle.updateTreasureOrbs === "function") {
    ctx.battle.updateTreasureOrbs(gdt, attackLocked, now);
  }
  /* クモッピ「追い風」：期限内は盤面コインの手前速度を穏やかに
     補助する（敵攻撃ロック中・バトル外は停止。期限はsimTime基準で
     メニュー・カットイン・スリープ中も止まる） */
  if (inBattle && !attackLocked &&
      ctx.phys.state.simTime < ctx.phys.state.tailwindUntil) {
    var twTarget = ctx.state.tailwindPower || 0.55;
    ctx.phys.bodies.forEach(function (b) {
      if (b.kind !== "coin" || b.counted || b.sideFallen ||
          b.dropping || b.shelfDrop) return;
      if (b.p[1] < -0.1 || b.p[2] > 1.05) return;
      if (b.asleep && b.p[1] < 0.20) return; // 最下層は土台として残す
      if (b.asleep) { b.asleep = false; b.sleepT = 0; }
      if (b.v[2] < twTarget) b.v[2] = twTarget;
    });
  }
  /* 時限ボムの導火線（WAVE移行・クリア中は止まる。移行時は除去済み）。
     表示は一番残り時間が短いボムに合わせる */
  if (bombs.length && inBattle) {
    var shortest = Infinity, exploded = [], anyMagma = false,
        anySpore = false, anyScarab = false, anyOrb = false;
    bombs.forEach(function (bomb) {
      if (bomb.isMagma) anyMagma = true;
      if (bomb.isSporePod) anySpore = true;
      if (bomb.isScarab) anyScarab = true;
      if (bomb.isDarkOrb) anyOrb = true;
      bomb.bombRemain -= gdt; // ボム・マグマ玉とも攻撃ロック中は停止（gdt=0）
      shortest = Math.min(shortest, bomb.bombRemain);
      var urgent = bomb.bombRemain <= 3;
      if (bomb.bombSpark) {
        var pulse = 1 + Math.sin(now / (urgent ? 55 : 130)) * 0.45;
        bomb.bombSpark.scale.setScalar(pulse);
      }
      if (bomb.bombShell) {
        bomb.bombShell.material.emissiveIntensity = bomb.isMagma
          ? (urgent ? 1.3 + Math.sin(now / 60) * 0.7 : 0.95)
          : (urgent ? 0.9 + Math.sin(now / 70) * 0.6 : 0.55);
      }
      if (bomb.magmaCore) {
        var cp = 1 + Math.sin(now / (urgent ? 60 : 140)) * 0.35;
        bomb.magmaCore.scale.setScalar(cp);
      }
      if (bomb.bombRemain <= 0) exploded.push(bomb);
    });
    if (anyOrb) {
      ctx.battle.showGimmickSign("暗黒オーブ あと" + Math.max(0, Math.ceil(shortest)) +
        "秒！手前に落として浄化！",
        "orb" + (shortest <= 3 ? " urgent" : ""), 400);
    } else if (anySpore) {
      ctx.battle.showGimmickSign("胞子ポッド あと" + Math.max(0, Math.ceil(shortest)) +
        "秒！手前に落として弾けさせろ！",
        "vine" + (shortest <= 3 ? " urgent" : ""), 400);
    } else if (anyScarab) {
      ctx.battle.showGimmickSign("スカラベ玉 あと" + Math.max(0, Math.ceil(shortest)) +
        "秒！手前に落として解除！",
        "sand" + (shortest <= 3 ? " urgent" : ""), 400);
    } else if (anyMagma && ctx.ptm.gimmickMagmaActive() &&
        ctx.state.battleInserted) {
      /* Ver.-88：噴火カウントと2段合成するため表示は下の噴火
         ブロックへ委ねる（フューズ残秒はそちらで再計算） */
    } else if (anyMagma) {
      ctx.battle.showGimmickSign("マグマ玉 あと" + Math.max(0, Math.ceil(shortest)) +
        "秒！熱いうちに手前へ落とせ！",
        "magma" + (shortest <= 3 ? " urgent" : ""), 400);
    } else {
      ctx.battle.showGimmickSign("時限ボム あと" + Math.max(0, Math.ceil(shortest)) +
        "秒！手前に落として解除！",
        "bomb" + (shortest <= 3 ? " urgent" : ""), 400);
    }
    exploded.forEach(function (bomb) {
      if (bomb.isDarkOrb) ctx.battle.orbExplode(bomb); // 爆発で周囲吹き飛ばし
      else if (bomb.isSporePod) ctx.battle.sporeExplode(bomb); // 破裂で敵カウント-2
      else if (bomb.isScarab) ctx.battle.scarabVortex(bomb); // 砂の渦
      else if (bomb.isMagma) ctx.battle.petrifyMagma(bomb); // 時間切れは黒曜石化（HPダメージなし）
      else ctx.battle.explodeBomb(bomb);
    });
  } else if (!bombs.length && ctx.state.gimmickSignUntil && now > ctx.state.gimmickSignUntil) {
    ctx.battle.hideGimmickSign();
  }
  if (!inBattle || !(ctx.save.isArea2() || ctx.save.isArea3() ||
        na58 > 0 || ctx.ptm.ptmGimmickKind() ||
        ctx.battle.snowGimmickActive())) {
    document.body.classList.remove("swell-active", "tremor-warn",
      "avalanche-warn", "vine-active", "vine-relief", "sand-active",
      "sand-dir-left", "sand-dir-right", "sand-quicksand",
      "lightning-warn", "charge-active", "gravity-active",
      "gale-active", "gale-dir-left", "gale-dir-right",
      "magnet-left", "magnet-right", "magnet-guard");
    if (!inBattle) {
      ctx.phys.state.vineMuScale = 1;
      ctx.phys.state.gravityScale = 1;
      ctx.phys.state.skyGaleActive = false;
      ctx.phys.state.skyGaleDrift = 0;
      ctx.phys.state.rootSurgeFx = { active: false, phase: 0, pulse: 0, relief: false };
      ctx.phys.state.quicksandFx = { active: false, phase: 0, pulse: 0 };
      ctx.phys.state.darkMagnetFx = { active: false, side: -1, blocked: false, phase: 0 };
      if (typeof ctx.phys.clearDarkMagnetClamped === "function") ctx.phys.clearDarkMagnetClamped();
    }
    ctx.state.swellCamX *= 0.9;
    ctx.battle.setSwellRot(0); // 背景の傾きを水平へ戻す
    return;
  }
  /* ボム投下スケジュール（通常エリア5〜8では爆弾完全廃止。
     エリア2・3・PTMボム/マグマ/波のみ維持） */
  if (na58 === 0 &&
      (ctx.save.isArea2() || ctx.save.isArea3() ||
        ["bomb", "magma", "wave"].indexOf(ctx.ptm.ptmGimmickKind()) >= 0) &&
      ctx.battle.activeBombs().length < ctx.battle.throwParams().max) {
    for (var i = 0; i < 3; i++) {
      var e = ctx.state.enemies[i];
      if (!e || !e.alive || e.bombLeft <= 0) continue;
      e.bombTimer -= gdt;
      if (e.bombTimer <= 0) {
        e.bombLeft--;
        e.bombTimer = ctx.battle.throwParams().interval; // 次の投下まで
        ctx.battle.throwBomb(i);
        break;
      }
    }
  }
  /* 神殿の噴火揺れ（トレマー）：全難易度共通の30秒サイクル。
     10秒・20秒に小揺れ（床グラグラ：控えめな地響き＋小さな揺れで
     コイン山が崩れる程度。吹っ飛ばさない。予告サインなし）、
     30秒に大噴火（1.0秒前に地響き＋背景溶岩発光＋警告サイン、
     続いて約1.7秒、カメラと背景が大きく振動し、銀コイン・ボール・
     マグマ玉・黒曜石が上＋ランダム方向へ吹っ飛ぶ。0.5秒後に弱めの
     余震でもう一度跳ねる）。
     小揺れで山に埋まったコインが手前へ崩れて補給されるため、
     大噴火までの間も盤面が枯渇しすぎない。
     UI文字・味方カードは揺らさない（カメラ＋背景のみ）。
     盤面一掃中は inBattle が false になり無効。最初の投入前は
     発動せず初期配置を守る。WAVE遷移で resetGimmicks が
     tremorT を0へ戻す（サイクルはWAVEごとに最初から） */
  if (ctx.ptm.gimmickMagmaActive()) {
    if (!ctx.state.battleInserted) return;
    var period = 30;
    var prevTremorT = ctx.state.tremorT;
    ctx.state.tremorT += gdt;
    // 10秒・20秒の小揺れ（閾値を跨いだ瞬間に1回だけ）
    if ((prevTremorT < 10 && ctx.state.tremorT >= 10) ||
        (prevTremorT < 20 && ctx.state.tremorT >= 20)) {
      ctx.battle.fireSmallTremor();
    }
    if (!ctx.state.tremorWarned && ctx.state.tremorT >= period - 1.0) {
      ctx.state.tremorWarned = true;
      document.body.classList.add("tremor-warn");
      /* Ver.-88：予告サインは🌋噴火まで○秒の赤点滅（残り5秒以下）
         へ統一し、カウント表示を上書きしない */
      if (typeof ctx.audio.enemyImpactThump === "function") ctx.audio.enemyImpactThump();
    }
    if (ctx.state.tremorT >= period) {
      ctx.state.tremorT = 0; ctx.state.tremorWarned = false;
      document.body.classList.remove("tremor-warn");
      /* 大きく揺らす：カメラシェイクは従来の約1.5倍の振幅で長めに、
         背景レイヤーも scale(1.14) を保ったまま大きく平行移動＋
         わずかな回転で振る（はみ出し済みで黒フチは出ない） */
      ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, ctx.state.prefersReduced ? 0.04 : 0.16);
      ctx.phys.state.shakeUntil = performance.now() + 1700;
      var bgEl = document.getElementById(ctx.ptm.ptmGimmickKind() ? "battleBgPtm" : "battleBgVolcano");
      if (bgEl && bgEl.animate && !ctx.state.prefersReduced) {
        bgEl.animate([
          { transform: "translate(0,0) rotate(0deg) scale(1.14)" },
          { transform: "translate(-16px,10px) rotate(-0.9deg) scale(1.15)", offset: 0.08 },
          { transform: "translate(15px,-9px) rotate(0.8deg) scale(1.15)", offset: 0.18 },
          { transform: "translate(-13px,-8px) rotate(-0.7deg) scale(1.14)", offset: 0.30 },
          { transform: "translate(11px,8px) rotate(0.6deg) scale(1.14)", offset: 0.43 },
          { transform: "translate(-8px,5px) rotate(-0.4deg) scale(1.14)", offset: 0.58 },
          { transform: "translate(6px,-4px) rotate(0.3deg) scale(1.14)", offset: 0.74 },
          { transform: "translate(-3px,2px) rotate(-0.15deg) scale(1.14)", offset: 0.88 },
          { transform: "translate(0,0) rotate(0deg) scale(1.14)" }
        ], { duration: 1700, easing: "ease-out" });
      }
      var ring2 = document.getElementById("shockRing");
      if (ring2 && !ctx.state.prefersReduced) {
        ring2.classList.remove("go"); void ring2.offsetWidth; ring2.classList.add("go");
      }
      var tFlash = document.getElementById("bombFlash");
      if (tFlash && tFlash.animate && !ctx.state.prefersReduced) {
        tFlash.animate([{ opacity: 0 }, { opacity: 0.85, offset: 0.12 },
                        { opacity: 0.25, offset: 0.45 }, { opacity: 0 }],
          { duration: 900, easing: "ease-out" });
      }
      if (typeof ctx.audio.taipanSound === "function") ctx.audio.taipanSound();
      /* Ver.-88：噴火瞬間は約1.7秒「噴火！」を優先表示し、
         その後カウント表示へ復帰する */
      ctx.state.eruptionSignUntil = now + 1700;
      ctx.battle.showGimmickSign("噴火！コインが吹っ飛ぶ！", "tremor", 1700);
      ctx.battle.eruptionBlast(1);
      /* 余震：着地しかけたコインがもう一度跳ねる（弱め）。
         WAVE移行・クリアに入っていたら発動しない */
      ctx.battle.battleLater(function () {
        if (ctx.state.screen === "battle" && !ctx.state.battleOver && ctx.state.finishPhase === 0 &&
            !ctx.state.waveTransition && ctx.ptm.gimmickMagmaActive()) {
          ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, ctx.state.prefersReduced ? 0.03 : 0.10);
          ctx.phys.state.shakeUntil = performance.now() + 800;
          if (typeof ctx.audio.enemyImpactThump === "function") ctx.audio.enemyImpactThump();
          ctx.battle.eruptionBlast(0.5);
        }
      }, 520);
    }
    /* Ver.-88🌋噴火まで○秒：満月カウントと同一 #gimmickSign・
       同一フォーマットで常時表示（エリア3・PTMマグマ階共通。
       表示条件は噴火タイマーと同一＝最初の投入後・inBattle中。
       歯車一時停止・攻撃ロック・スリープ復元は tremorT 連動で
       既存3点セットと完全整合）。残り5秒以下は .magma.urgent
       赤点滅。マグマ玉フューズ同時は2段合成。噴火瞬間の
       「噴火！」約1.7秒のみ優先し直後にカウントへ復帰 */
    if (!(ctx.state.eruptionSignUntil && now < ctx.state.eruptionSignUntil)) {
      var eruptRemain = period - ctx.state.tremorT;
      var eruptLine = "🌋噴火まで" +
        Math.max(1, Math.ceil(eruptRemain)) + "秒";
      var magmaBombs = ctx.battle.activeBombs().filter(function (b) {
        return b.isMagma;
      });
      if (magmaBombs.length) {
        var fuseShort = Math.min.apply(null, magmaBombs.map(function (b) {
          return b.bombRemain;
        }));
        ctx.battle.showGimmickSign(
          "マグマ玉 あと" + Math.max(0, Math.ceil(fuseShort)) +
            "秒！熱いうちに手前へ落とせ！\n" + eruptLine,
          "magma" + ((fuseShort <= 3 || eruptRemain <= 5) ? " urgent" : ""),
          400);
      } else {
        ctx.battle.showGimmickSign(eruptLine,
          "magma" + (eruptRemain <= 5 ? " urgent" : ""), 400);
      }
    }
    return;
  }
  if (ctx.battle.snowGimmickActive()) { // エリア4／PTM強制「雪」：凍結・満月・雪崩
    ctx.state.swellCamX *= 0.9;
    ctx.battle.setSwellRot(0);
    ctx.battle.updateSnowGimmicks();
    return;
  }
  if (na58 === 5) { // 通常エリア5：大樹の根の突上げ
    ctx.state.swellCamX *= 0.9;
    ctx.battle.setSwellRot(0);
    ctx.battle.updateVineGimmick(gdt, attackLocked);
    return;
  }
  if (na58 === 6) { // 通常エリア6：流砂の渦＋黄金の宝玉
    ctx.state.swellCamX *= 0.9;
    ctx.battle.setSwellRot(0);
    ctx.battle.updateSandGimmick(gdt, attackLocked);
    return;
  }
  if (na58 === 7) { // 通常エリア7：天空の突風＋帯電タイム
    ctx.state.swellCamX *= 0.9;
    ctx.battle.setSwellRot(0);
    ctx.battle.updateLightningGimmick(gdt, attackLocked);
    return;
  }
  if (na58 === 8) { // 通常エリア8：暗黒の引力＋壁スキル対策
    ctx.state.swellCamX *= 0.9;
    ctx.battle.setSwellRot(0);
    ctx.battle.updateGravityGimmick(gdt, attackLocked);
    return;
  }
  if (!ctx.ptm.gimmickSwellActive()) { // PTM時限ボムのみのフロアではうねりなし
    ctx.state.swellCamX *= 0.9;
    ctx.battle.setSwellRot(0);
    return;
  }
  /* 波のうねり（Ver.-77でVer.-75以前の値へ復帰）：14秒周期の
     うち4.5秒間、コインが横へ流れる（向きは周期ごとに左右交互。
     初回は開始9秒後）。最初の投入前は発動せず、初期配置の
     無操作安定を守る。
     旧仕様は横加速度0.5を足すだけだったため、山の静止摩擦
     （実効で重力の半分超）に毎フレーム打ち消されてほぼ動かなかった。
     そこで盤面一掃の加速補正と同じく、横速度そのものを目標値まで
     引き上げる方式にする（目標は最大0.50/秒で、4.5秒の山なり
     包絡で最大約1.43枚分流れる計算）。
     崩壊防止の歯止め：最下層（眠ったまま）は土台として残し2層目
     以上だけ流す／流れ方向の端（|x|>2.05）に達したコインはそれ
     以上押さず横落ちさせない／スキルBox・ボール・ボムは流さない／
     手前落下口の直前（z>1.05）は対象外 */
  if (!ctx.state.battleInserted) return;
  ctx.state.swellT += gdt;
  var cycle = Math.floor(ctx.state.swellT / 14);
  var phase = ctx.state.swellT - cycle * 14;
  var active = phase >= 9 && phase < 13.5;
  document.body.classList.toggle("swell-active", active);
  if (active && !attackLocked) { // 攻撃ロック中は横流れも一時停止
    var dir = cycle % 2 === 0 ? 1 : -1;
    var prog = (phase - 9) / 4.5;
    var env = Math.sin(prog * Math.PI); // 0→1→0 の山なり
    var targetVx = dir * env * 0.50;
    ctx.state.swellCamX = dir * env * 0.10;
    /* 船のローリング：背景レイヤーだけ最大±3.4°傾ける（scale(1.10)＋
       はみ出し済みで黒い隙間なし。UI・味方カードは水平のまま。
       コインの横流れと同方向・同包絡で連動する） */
    ctx.battle.setSwellRot((typeof ctx.state.prefersReduced !== "undefined" && ctx.state.prefersReduced)
      ? 0 : dir * env * 3.4);
    if (ctx.state.swellAnnouncedCycle !== cycle) {
      ctx.state.swellAnnouncedCycle = cycle;
      if (!ctx.battle.activeBomb()) {
        ctx.battle.showGimmickSign("波のうねり！盤面が" + (dir > 0 ? "右" : "左") + "へ流れる",
          "", 2400);
      }
    }
    ctx.phys.bodies.forEach(function (b) {
      if (b.kind !== "coin") return; // Box・ボール・ボムは流さない
      if (b.counted || b.sideFallen || b.dropping || b.shelfDrop) return;
      if (b.p[1] < -0.1 || b.p[2] > 1.05) return;
      if (b.asleep && b.p[1] < 0.20) return; // 最下層は土台として残す
      if (b.p[0] * dir > 2.05) return; // 端まで来たら押さない（横落ち防止）
      if (b.asleep) { b.asleep = false; b.sleepT = 0; }
      /* 目標横速度まで引き上げる（既に速く流れている時は邪魔しない） */
      if (b.v[0] * dir < Math.abs(targetVx)) b.v[0] = targetVx;
    });
  } else if (!active) {
    ctx.state.swellCamX *= 0.92;
    ctx.battle.setSwellRot(ctx.state.swellRotDeg * 0.92); // うねり終了後は水平へ戻す
  }
};


/* 通常バトル曲はエリアで切り替える（エリア2＝Fair Winds Ahead、
   エリア3＝Through the Molten Gate、エリア4＝Steel Beneath the
   Aurora。最終WAVEのボス曲は全エリア共通で Steel Against The
   Throne） */
ctx.battle.battleBgmId = function battleBgmId() {
  /* Ver.-89直前演出：暗転解除まで bgm_13 も通常曲も先鳴りさせない
     （null は requestBgm 側で無効IDとして捨てられる） */
  if (ctx.state.pvIntroDeferBgm) return null;
  /* Ver.-82：大ボス中は開始順序・WAVE遷移・再開に依存せず常に
     ラスボス専用曲。startMissionNow() が resetBattle()（initWave
     末尾で大ボス化＋eclipseBoss開始）後に battleBgmId() で
     上書きする経路でも bgm_13 が維持される */
  if (ctx.battle.raidActive()) return "eclipseBoss";
  // PTM通常部屋は専用曲 Gilded Vault Standoff（bgm_11・64kbps AAC）。
  // 門番部屋は initWave の bossEntry 判定でボス曲 final になる
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.inBattle) return "ptm";
  // エリア5＝エリア1曲／6＝エリア2曲／7＝エリア3曲／8＝エリア4曲流用
  return ctx.save.isArea8() ? "battle4" : ctx.save.isArea7() ? "battle3"
    : ctx.save.isArea6() ? "battle2" : ctx.save.isArea5() ? "battle"
    : ctx.save.isArea4() ? "battle4" : ctx.save.isArea3() ? "battle3"
    : ctx.save.isArea2() ? "battle2" : "battle";
};

/* 現在のバトルで鳴らすべき曲（編成／ガチャから戻る時用）。
   PTMは1WAVEでも通常部屋なら専用曲、門番部屋ならボス曲 */
ctx.battle.currentBattleBgmId = function currentBattleBgmId() {
  if (ctx.battle.raidActive()) return "eclipseBoss"; /* 大ボス中は維持 */
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.inBattle) {
    var cell = ctx.state.ptmRun.cells[ctx.state.ptmRun.currentRoom];
    return cell && cell.type === "boss" ? "final" : "ptm";
  }
  return ctx.save.isFinalWave() ? ctx.battle.finalWaveBgmId()
    : ctx.battle.battleBgmId();
};
/* 最終WAVE曲：エリア8中級・上級のエクリプスドラグ戦のみ
   ラスボス専用曲 eclipseBoss（bgm_13）。他は共通 final */
ctx.battle.finalWaveBgmId = function finalWaveBgmId() {
  /* Ver.-81／-82：大ボス表示中はラスボス専用曲 bgm_13 を維持 */
  if (ctx.battle.raidActive()) return "eclipseBoss";
  var m = ctx.save.MISSIONS[ctx.state.currentMissionIndex];
  if (m && (m.difficulty === "castle_middle" ||
            m.difficulty === "castle_upper")) {
    var boss = null;
    (ctx.state.enemies || []).forEach(function (e) {
      if (e && e.boss) boss = e;
    });
    if (!boss || boss.id === "eclipsedrag") return "eclipseBoss";
  }
  return "final";
};

ctx.battle.chargeNeedForLane = function chargeNeedForLane(lane) {
  var mon = (typeof ctx.save.partyMonster === "function") ? ctx.save.partyMonster(lane) : null;
  if (!mon || mon.noSkill) return 20; // スキルなしはゲージ計算の分母用ダミー
  return (typeof ctx.save.effChargeNeed === "function")
    ? ctx.save.effChargeNeed(mon) : (ctx.battle.CHARGE_NEED_BY_RARITY[mon.rarity] || 12);
};

ctx.battle.elementMultiplier = function elementMultiplier(atkElement, defElement) {
  var row = ctx.save.ELEMENT_CHART[atkElement];
  return (row && row[defElement]) || 1.0;
};

/* ===== バトル連動系持続バフ（Ver.2026-12-26-32 / A-2） =====
   クリ率UP・コンボブースト・ダブルカウント・全レーン連動の期限は
   すべて phys.state の simTime 基準で一元管理する。歯車メニュー・
   カットイン・スリープ中は simTime が止まり、WAVE遷移・WARNING中は
   shiftSkillDeadlines が期限をずらすため、残り時間は巻き戻らない。
   重ね掛けは Math.max で延長保護（短い時間で上書きしない） */
ctx.battle.linkBuffActive = function linkBuffActive(key) {
  return ctx.phys.state.simTime < ctx.phys.state[key];
};
ctx.battle.critBuffActive = function critBuffActive() {
  return ctx.battle.linkBuffActive("critBuffUntil");
};
ctx.battle.comboBoostActive = function comboBoostActive() {
  return ctx.battle.linkBuffActive("comboBoostUntil");
};
ctx.battle.doubleCountActive = function doubleCountActive() {
  return ctx.battle.linkBuffActive("doubleCountUntil");
};
ctx.battle.allLaneActive = function allLaneActive() {
  return ctx.battle.linkBuffActive("allLaneUntil");
};
/* コイン落下コンボの維持時間：通常約1.4秒、コンボブースト中は
   約2.5秒へ延長する（メニュー・カットイン・スリープの残り時間
   計算もこの窓で統一する） */
ctx.battle.comboWindowMs = function comboWindowMs() {
  return ctx.battle.comboBoostActive() ? 2500 : 1400;
};
/* COMBO表示の維持時間：通常約1.3秒、コンボブースト中は約2.5秒 */
ctx.battle.hitComboDisplayMs = function hitComboDisplayMs() {
  return ctx.battle.comboBoostActive() ? 2500 : ctx.battle.HIT_COMBO_DISPLAY_MS;
};

ctx.battle.comboMultiplier = function comboMultiplier() {
  return Math.min(2.0, 1.0 + Math.floor(ctx.state.hitCombo / 5) * 0.1);
};

ctx.battle.updateHitComboDisplay = function updateHitComboDisplay(pop) {
  if (ctx.state.hitCombo < 2) { ctx.state.comboEl.classList.remove("show"); return; }
  /* 敵の攻撃中は「● 敵の攻撃中」バナーと重なるため表示しない
     （コンボ数・倍率は保持し、攻撃終了後の次のヒットで再表示） */
  if (typeof ctx.battle.enemyAttackLockActive === "function" && ctx.battle.enemyAttackLockActive()) {
    ctx.battle.hideHitCombo();
    return;
  }
  ctx.state.comboNumEl.textContent = ctx.state.hitCombo;
  /* 倍率は現行仕様「5コンボごとに+10%」（comboMultiplier と同一式。
     ダメージ計算は不変で表示だけ仕様に合わせる）。2〜4コンボは
     +0%のため倍率表記を出さず「2 COMBO!」のように数だけ表示し、
     5コンボから「5 COMBO! (+10%)」「10 COMBO! (+20%)」と出す */
  if (ctx.state.comboPctEl) {
    var comboBonusPct = Math.round((ctx.battle.comboMultiplier() - 1) * 100);
    ctx.state.comboPctEl.textContent = comboBonusPct > 0
      ? "(+" + comboBonusPct + "%)" : "";
    ctx.state.comboPctEl.style.display = comboBonusPct > 0 ? "" : "none";
  }
  ctx.state.comboEl.classList.toggle("big", ctx.state.hitCombo >= 10);
  ctx.state.comboEl.classList.toggle("huge", ctx.state.hitCombo >= 20);
  ctx.state.comboEl.classList.toggle("d3", ctx.state.hitCombo >= 100);
  ctx.state.comboEl.classList.toggle("d4", ctx.state.hitCombo >= 1000);
  ctx.state.comboEl.classList.add("show");
  if (pop) {
    ctx.state.comboEl.classList.remove("pop");
    void ctx.state.comboEl.offsetWidth;
    ctx.state.comboEl.classList.add("pop");
  }
  /* 表示は実時間で約1.3秒（コンボブースト中は約2.5秒）後に自動
     消去する（フレームが間引かれても居座らない）。バーは表示の
     残り時間を表す */
  ctx.state.hitComboDisplayDur = ctx.battle.hitComboDisplayMs();
  ctx.state.hitComboDisplayUntil = performance.now() + ctx.state.hitComboDisplayDur;
  if (ctx.state.comboBarFillEl) ctx.state.comboBarFillEl.style.width = "100%";
  clearTimeout(ctx.state.hitComboHideTimer);
  ctx.state.hitComboHideTimer = setTimeout(function () {
    if (performance.now() >= ctx.state.hitComboDisplayUntil - 20) ctx.battle.hideHitCombo();
  }, ctx.state.hitComboDisplayDur);
};

ctx.battle.hideHitCombo = function hideHitCombo() {
  ctx.state.comboEl.classList.remove("show");
  ctx.state.hitComboDisplayUntil = 0;
  clearTimeout(ctx.state.hitComboHideTimer);
};

ctx.battle.registerHitCombo = function registerHitCombo() {
  ctx.state.hitCombo++;
  ctx.state.hitComboRemain = 4000;
  if (ctx.state.hitCombo > ctx.state.maxCombo) ctx.state.maxCombo = ctx.state.hitCombo; // 最大コンボ（リザルト表示用）
  ctx.battle.updateHitComboDisplay(true);
};

ctx.battle.resetBattleSystems = function resetBattleSystems() {
  ctx.state.hitCombo = 0; ctx.state.hitComboRemain = 0;
  ctx.phys.state.critBuffUntil = 0; ctx.phys.state.critBuffBonus = 0;
  ctx.phys.state.comboBoostUntil = 0; ctx.phys.state.doubleCountUntil = 0;
  ctx.phys.state.allLaneUntil = 0;
  ctx.state.atkBuffRemain = 0; ctx.state.takenDebuffRemain = 0; ctx.state.barrierActive = false; ctx.state.guardRemain = 0;
  ctx.state.atkBuffMult = 1.3; ctx.state.takenDebuffMult = 1.5; ctx.state.guardRate = 0.65;
  ctx.state.moonVeilRemain = 0;
  ctx.state.pendingArea58Gimmick = null;
  ctx.state.laneAtkCount = [0,0,0,0,0];
  ctx.battle.hideHitCombo();
  if (ctx.state.comboBarFillEl) ctx.state.comboBarFillEl.style.width = "0%";
};

/* バトル終了・緊急開始・CLEAR確定で使うバフ全消去。盤面系
   （神威衝・終焉衝・壁・凍結・マグネット等）と数値系
   （被ダメUP・攻撃UP・連動・バリア・守護・月影等）の状態と
   タイマーをすべて落とし、左上ピルDOMと下段カード残秒も
   同じフレームで消す。clearStock指定時はSKILL!!点灯も消す。
   通常のスキル終了や塔の部屋遷移では呼ばず、既存挙動を守る。 */
ctx.battle.clearActiveBuffsAndSkillTimers =
function clearActiveBuffsAndSkillTimers(opts) {
  opts = opts || {};
  if (typeof ctx.battle.stopAllSkills === "function") {
    ctx.battle.stopAllSkills();
  }
  ctx.battle.resetBattleSystems();
  var ps = ctx.phys.state;
  ps.godUntil = -1; ps.godPusherUntil = -1; ps.stopUntil = -1;
  ps.endState = null; ps.endQueued = 0; ps.endQueuedPower = 1;
  ps.sweepState = null;
  ps.taipanUntil = -1; ps.taipanNextShock = -1;
  ps.barrelPushStart = -1;
  ps.leftWallUntil = 0; ps.rightWallUntil = 0;
  ps.phantomWallUntil = 0; ps.slipUntil = 0;
  ps.critBuffUntil = 0; ps.critBuffBonus = 0;
  ps.comboBoostUntil = 0; ps.doubleCountUntil = 0;
  ps.allLaneUntil = 0;
  ps.vineReliefUntil = 0; ps.tailwindUntil = 0;
  ps.leftWallAnim = 0; ps.rightWallAnim = 0; ps.phantomAnim = 0;
  ps.leftWallOffCur = -2.85; ps.rightWallOffCur = -2.85;
  ps.leftWallWasActive = false; ps.rightWallWasActive = false;
  if (opts.resetPusherBlend) ps.godBlend = 0;
  ctx.state.combo = 0; ctx.state.lastFallAt = 0;
  ctx.state.atkBuffRemain = 0; ctx.state.takenDebuffRemain = 0;
  ctx.state.barrierActive = false; ctx.state.barrierRate = 0.5;
  ctx.state.guardRemain = 0; ctx.state.moonVeilRemain = 0;
  clearTimeout(ctx.state.comboResetTimer);
  clearTimeout(ctx.state.comboTimer);
  if (ctx.state.laneFlashTimers) {
    ctx.state.laneFlashTimers.forEach(function (t) {
      if (t) clearTimeout(t);
    });
  }
  if (opts.clearStock) {
    ctx.state.laneStock = [0, 0, 0, 0, 0];
    ctx.state.laneCharge = [0, 0, 0, 0, 0];
  }
  if (typeof ctx.battle.refreshSkillDisplay === "function") {
    ctx.battle.refreshSkillDisplay();
  }
  if (typeof document !== "undefined" && document.querySelectorAll) {
    document.querySelectorAll("#skillTimers .skill-pill, .skill-pill")
      .forEach(function (el) {
        el.classList.remove("show");
        var sec = el.querySelector &&
          el.querySelector(".skill-pill-sec");
        if (sec) sec.textContent = "";
      });
  }
  if (ctx.state.laneEls) {
    ctx.state.laneEls.forEach(function (el, lane) {
      if (!el) return;
      el.classList.remove("active", "flash", "flash-box");
      if (opts.clearStock) el.classList.remove("stocked");
      var action = el.querySelector &&
        el.querySelector(".lane-action");
      if (action && opts.clearStock) {
        action.textContent = ctx.state.laneNoSkill &&
          ctx.state.laneNoSkill[lane] ? "スキルなし" : "ストックなし";
      }
    });
  }
  if (typeof document !== "undefined" && document.body) {
    document.body.classList.remove("fever", "pinch", "stop-active");
  }
  ctx.battle.hideHitCombo();
  if (!opts.skipHud &&
      typeof ctx.battle.updateHud === "function" &&
      ctx.state.laneEls) {
    ctx.battle.updateHud();
  }
};

/* 緊急本戦の敵攻撃ロック中だけ数値バフ／デバフを止める単一判定
   （Ver.-106・5.15）。通常／古龍の塔／PVは現行どおり消費する。
   残秒型は updateBattleTimers の早期return、simTime連動4期限は
   frame側の選択的ずらしで止め、神威衝・終焉衝・壁・凍結等の
   盤面制御系期限は一切ずらさず継続させる */
ctx.battle.emergencyNumericBuffPauseActive =
function emergencyNumericBuffPauseActive() {
  return ctx.battle.emergencyRaidActive() &&
    typeof ctx.battle.enemyAttackLockActive === "function" &&
    ctx.battle.enemyAttackLockActive();
};
ctx.battle.EMERGENCY_NUMERIC_BUFF_KEYS = [
  "critBuffUntil", "comboBoostUntil", "doubleCountUntil",
  "allLaneUntil"
];
/* 物理ステップ前に有効だった連動4期限だけを、simTime進行分
   後ろへずらす。期限直前でステップ中に跨いでも残秒を失わない */
ctx.battle.shiftEmergencyNumericBuffDeadlines =
function shiftEmergencyNumericBuffDeadlines(d, activeKeys) {
  if (!(d > 0) || !Array.isArray(activeKeys)) return;
  activeKeys.forEach(function (k) {
    if (ctx.battle.EMERGENCY_NUMERIC_BUFF_KEYS.indexOf(k) >= 0) {
      ctx.phys.state[k] += d;
    }
  });
};

/* コンボ・バフ・デバフのタイマー進行（フレームから呼ぶ）。
   カットイン中はフレーム側で呼ばれず、WAVE移行・開幕・全回収・
   ゲームオーバー中はここで止める。緊急本戦の敵攻撃ロック中も
   数値バフ／デバフ残秒を消費しない（Ver.-106） */
ctx.battle.updateBattleTimers = function updateBattleTimers(dt) {
  if (ctx.state.screen !== "battle" || ctx.state.cutinActive || ctx.state.enemyCutinActive || ctx.state.openingActive || ctx.state.overlayScreenOpen ||
      ctx.state.waveTransition || ctx.state.battleOver || ctx.state.finishPhase > 0) return;
  if (ctx.battle.emergencyNumericBuffPauseActive()) return;
  if (ctx.state.hitCombo > 0) {
    ctx.state.hitComboRemain -= dt * 1000;
    if (ctx.state.hitComboRemain <= 0) {
      ctx.state.hitCombo = 0; ctx.state.hitComboRemain = 0; ctx.battle.hideHitCombo();
    } else if (ctx.state.comboBarFillEl && ctx.state.hitCombo >= 2) {
      /* バーはCOMBO表示（実時間約1.3秒／ブースト中約2.5秒）の残りを表す */
      ctx.state.comboBarFillEl.style.width = Math.max(0, Math.min(100,
        (ctx.state.hitComboDisplayUntil - performance.now()) /
          ((ctx.state.hitComboDisplayDur || ctx.battle.HIT_COMBO_DISPLAY_MS) / 100))) + "%";
    }
  }
  var buffChanged = false;
  if (ctx.state.atkBuffRemain > 0) {
    ctx.state.atkBuffRemain = Math.max(0, ctx.state.atkBuffRemain - dt);
    if (ctx.state.atkBuffRemain === 0) buffChanged = true;
  }
  if (ctx.state.takenDebuffRemain > 0) {
    ctx.state.takenDebuffRemain = Math.max(0, ctx.state.takenDebuffRemain - dt);
    if (ctx.state.takenDebuffRemain === 0) buffChanged = true;
  }
  if (ctx.state.guardRemain > 0) {
    ctx.state.guardRemain = Math.max(0, ctx.state.guardRemain - dt);
    if (ctx.state.guardRemain === 0) buffChanged = true;
  }
  if (ctx.state.moonVeilRemain > 0) {
    ctx.state.moonVeilRemain = Math.max(0, ctx.state.moonVeilRemain - dt);
    if (ctx.state.moonVeilRemain === 0) buffChanged = true;
  }
  if (buffChanged) ctx.battle.refreshSkillDisplay();
};

ctx.battle.flashLane = function flashLane(lane, isBox) {
  var el = ctx.state.laneEls[lane];
  var now = performance.now();
  el.classList.add("flash");
  if (isBox) el.classList.add("flash-box");
  if (now - ctx.state.laneFlashAt[lane] < 60) { ctx.state.laneFlashAt[lane] = now; return; }
  ctx.state.laneFlashAt[lane] = now;
  clearTimeout(ctx.state.laneFlashTimers[lane]);
  var arm = function (ms) {
    ctx.state.laneFlashTimers[lane] = setTimeout(function () {
      var remain = 420 - (performance.now() - ctx.state.laneFlashAt[lane]);
      if (remain > 30) { arm(remain); return; }
      el.classList.remove("flash"); el.classList.remove("flash-box");
    }, ms);
  };
  arm(420);
};

ctx.battle.updateHud = function updateHud() {
  if (ctx.state.hudBatchDepth > 0) { ctx.state.hudDirty = true; return; }
  ctx.battle.updateHudNow();
};

ctx.battle.beginHudBatch = function beginHudBatch() { ctx.state.hudBatchDepth++; };

ctx.battle.endHudBatch = function endHudBatch() {
  ctx.state.hudBatchDepth--;
  if (ctx.state.hudBatchDepth <= 0) {
    ctx.state.hudBatchDepth = 0;
    if (ctx.state.hudDirty) { ctx.state.hudDirty = false; ctx.battle.updateHudNow(); }
  }
};

ctx.battle.updateHudNow = function updateHudNow() {
  ctx.state.fallenEl.textContent = ctx.state.fallenCount;
  ctx.state.onTableEl.textContent = ctx.phys.bodies.filter(function (b) { return b.kind === "coin"; }).length;
  for (var i = 0; i < ctx.phys.LANE_COUNT; i++) {
    // レーン別カウント（laneCounts）は内部で維持し、カードの丸数字表示は出さない。
    // 進捗は下部のチャージゲージのみで表す（ストック上限1・×2バッジなし）
    var laneMon = ctx.save.partyMonster(i);
    ctx.state.laneBoxEls[i].textContent = laneMon.noSkill ? "スキルなし"
      : ctx.state.laneStock[i] > 0 ? "スキルOK" : "ストックなし";
    ctx.state.laneEls[i].classList.toggle("stocked",
      !laneMon.noSkill && ctx.state.laneStock[i] > 0);
    // ゲージ＝発動までのチャージ量（レア度別必要枚数。ストック時は満タン）
    var gaugePct = laneMon.noSkill ? 0
      : ctx.state.laneStock[i] >= ctx.battle.STOCK_MAX ? 100
      : Math.min(100, ctx.state.laneCharge[i] / ctx.battle.chargeNeedForLane(i) * 100);
    ctx.state.laneGaugeEls[i].style.width = gaugePct + "%";
    // 必要コイン進捗ドット（●●○）：貯まると通常攻撃して0に戻る。
    // あと1枚で攻撃できるリーチ時はピルを金縁発光で強調し、
    // 次に灯るドット（next）を白く光らせる（必要1枚のキャラは常時リーチ）
    var mon = ctx.save.partyMonster(i), dots = "";
    var reach = mon.need - ctx.state.laneAtkCount[i] === 1;
    for (var d = 0; d < mon.need; d++) {
      dots += '<span class="' + (d < ctx.state.laneAtkCount[i] ? "on"
        : (reach && d === ctx.state.laneAtkCount[i] ? "next" : "")) + '">●</span>';
    }
    if (ctx.state.laneNeedDotsEls[i]) {
      if (ctx.state.laneNeedDotsEls[i]._html !== dots) {
        ctx.state.laneNeedDotsEls[i].innerHTML = dots;
        ctx.state.laneNeedDotsEls[i]._html = dots;
      }
      ctx.state.laneNeedDotsEls[i].classList.toggle("reach", reach);
    }
    ctx.state.laneEls[i].setAttribute("aria-disabled", ctx.state.laneStock[i] > 0 ? "false" : "true");
    ctx.state.laneEls[i].setAttribute("aria-label", "レーン" + (i + 1) +
      (i === ctx.save.leaderIndex() ? "（リーダー）" : "") + "の" + mon.name +
      "（" + ctx.save.rarityLabel(mon) + "）" +
      (mon.noSkill ? "スキル：なし" : "スキル" + mon.skillName) +
      "、通常攻撃まであとコイン" + (mon.need - ctx.state.laneAtkCount[i]) + "枚" +
      (mon.noSkill ? ""
        : ctx.state.laneStock[i] >= ctx.battle.STOCK_MAX ? "、スキル発動可能"
        : "、スキルまでコインあと" +
          Math.max(0, ctx.battle.chargeNeedForLane(i) - ctx.state.laneCharge[i]) + "枚") +
      (!mon.noSkill && ctx.state.laneStock[i] > 0 ? "、タップで発動" : "、発動できません"));
  }
  ctx.battle.refreshSkillDisplay();
};

/* ストックを1回分にする（上限1）。増えたら true。
   ゲージは0へ戻し、発動後に次回分を貯め直す */
ctx.battle.addStock = function addStock(lane) {
  if (ctx.battle.emergencyClearCollectionBlocked()) return false;
  var mon = ctx.save.partyMonster(lane);
  if (mon && mon.noSkill) return false; // スキルなしはBOXでもストックしない
  if (ctx.state.laneStock[lane] >= ctx.battle.STOCK_MAX) return false;
  ctx.state.laneStock[lane] = ctx.battle.STOCK_MAX;
  ctx.state.laneCharge[lane] = 0;
  return true;
};

/* コイン落下による再チャージ。レア度別必要枚数で満タン→ストック1回分。
   スキル効果時間中でも加算する（裏ルールなし）。ストックがある間だけ
   上乗せしない */
ctx.battle.chargeLane = function chargeLane(lane) {
  if (ctx.battle.emergencyClearCollectionBlocked()) return;
  var mon = ctx.save.partyMonster(lane);
  if (mon && mon.noSkill) return; // スキルなしはチャージしない
  if (!ctx.battle.roundCountingActive()) return; // 移行・DANGER・開幕・クリア中は加算しない
  if (ctx.state.laneStock[lane] >= ctx.battle.STOCK_MAX) return;
  /* 帯電タイム（エリア7落雷直後約5秒）はゲージ蓄積2倍 */
  ctx.state.laneCharge[lane] += ctx.battle.chargeTimeActive() ? 2 : 1;
  if (ctx.state.laneCharge[lane] < ctx.battle.chargeNeedForLane(lane)) return;
  ctx.state.laneCharge[lane] = 0;
  if (!ctx.battle.addStock(lane)) return;
  ctx.battle.updateHud(); // カードせり上がり＆発光（stocked）
  var el = ctx.state.laneEls[lane];
  el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
  clearTimeout(ctx.state.laneFlashTimers[lane]);
  ctx.state.laneFlashTimers[lane] = setTimeout(function () {
    el.classList.remove("flash"); el.classList.remove("flash-box");
  }, 420);
  var nowMs = performance.now();
  if (nowMs - ctx.state.lastReadySeAt >= 350) { ctx.state.lastReadySeAt = nowMs; ctx.audio.boxFanfare(); }
};
     // MISSION COMPLETE!!〜一掃〜リザルト遷移中
ctx.battle.syncStateFlags = function syncStateFlags() {
  ctx.state.isSkillCutinActive = !!ctx.state.cutinActive;
  ctx.state.isWaveTransitioning = !!ctx.state.waveTransition;
  ctx.state.isStageClearing = ctx.state.finishPhase > 0;
};

/* 味方スキルカードをタップ不可にする条件。WAVE遷移中・別スキル
   カットイン中・クリア進行中・敵攻撃モーション中（「敵の攻撃中」
   ピル点灯中）は全キャラ・全スキルを発動ロックし、割り込みを
   根本から防ぐ（Ver.2026-12-26-39。敵攻撃終了後は通常通り解除） */
ctx.battle.skillActivationLocked = function skillActivationLocked() {
  ctx.battle.syncStateFlags();
  return ctx.state.screen !== "battle" || ctx.state.battleOver || ctx.state.openingActive ||
    ctx.state.isSkillCutinActive || ctx.state.enemyCutinActive ||
    ctx.state.isWaveTransitioning || ctx.state.isStageClearing ||
    ctx.state.warnSeqActive || ctx.state.sleepPaused || ctx.state.ptmTutorialPause ||
    (ctx.battle.emergencyRaidActive() &&
     (!ctx.state.emergencyRaid ||
      ctx.state.emergencyRaid.phase !== "fight")) ||
    !ctx.state.roundActive ||
    (typeof ctx.battle.enemyAttackLockActive === "function" &&
      ctx.battle.enemyAttackLockActive());
};
 // 最大コンボ数（リザルト表示用）
ctx.battle.leftmostAlive = function leftmostAlive() {
  for (var i = 0; i < 3; i++) if (ctx.state.enemies[i] && ctx.state.enemies[i].alive) return i;
  return -1;
};

ctx.battle.updateTargetMarker = function updateTargetMarker(popIdx) {
  for (var i = 0; i < 3; i++) {
    var el = document.getElementById("enemy" + i);
    if (!el) continue;
    var on = i === ctx.state.targetEnemy && !ctx.state.battleOver &&
             ctx.state.enemies[i] && ctx.state.enemies[i].alive;
    el.classList.toggle("targeted", !!on);
    if (on && i === popIdx) {
      var marker = el.querySelector(".target-marker");
      if (marker && marker.animate) {
        marker.animate([
          { transform: "scale(1.5)", opacity: 0.4 },
          { transform: "scale(0.94)", opacity: 1, offset: 0.65 },
          { transform: "scale(1)", opacity: 1 }
        ], { duration: 340, easing: "ease-out" });
      }
    }
  }
  if (ctx.battle.raidActive() &&
      typeof ctx.battle.pvSyncRaidHud === "function") {
    ctx.battle.pvSyncRaidHud();
  }
};

ctx.battle.setTarget = function setTarget(idx) {
  if (idx < 0 || !ctx.state.enemies[idx] || !ctx.state.enemies[idx].alive) return;
  ctx.state.targetEnemy = idx;
  ctx.battle.updateTargetMarker(idx); // マーカーが一瞬拡大→収束して手応えを出す
};

ctx.battle.currentTarget = function currentTarget() {
  if (ctx.state.targetEnemy >= 0 && ctx.state.enemies[ctx.state.targetEnemy] && ctx.state.enemies[ctx.state.targetEnemy].alive) {
    return ctx.state.targetEnemy;
  }
  ctx.state.targetEnemy = ctx.battle.leftmostAlive();
  ctx.battle.updateTargetMarker(-1);
  return ctx.state.targetEnemy;
};
 // {id, fn, independent, remaining, startedAt}
/* 敵攻撃・撃破ボーナス・WAVE移行などの遅延処理。カットイン一時停止中と
   開幕セットアップ中は実行せず、終了後へ繰り延べる（敵カウント停止の徹底）。
   スリープ凍結中はタイマー自体を止めて残り時間を保持し、再開ボタン
   押下後に残り時間から再開する（復帰直後に勝手に進行しない） */
ctx.battle.armBattleTimer = function armBattleTimer(entry) {
  if (ctx.state.sleepPaused || ctx.state.ptmTutorialPause ||
      (typeof ctx.ui.isMenuModalOpen === "function" && ctx.ui.isMenuModalOpen())) {
    entry.id = null; return; // スリープ／歯車メニュー中は再開まで発火させない
  }
  entry.startedAt = performance.now();
  entry.id = setTimeout(function () {
    entry.id = null;
    var i = ctx.state.battleTimers.indexOf(entry);
    if (i >= 0) ctx.state.battleTimers.splice(i, 1);
    /* WAVE遷移・クリア進行のステップ（independent）はカットインや
       開幕演出に引きずられて繰り延べない。遷移タイマーはスキル側の
       一時停止とは独立に必ず進み、ROUND FIGHT!! の自動非表示と
       バトル再開が保証される */
    if (!entry.independent && (ctx.state.cutinActive || ctx.state.enemyCutinActive || ctx.state.openingActive)) {
      entry.remaining = 200;
      ctx.state.battleTimers.push(entry);
      ctx.battle.armBattleTimer(entry);
      return;
    }
    entry.fn();
  }, Math.max(0, entry.remaining));
};

ctx.battle.battleLater = function battleLater(fn, ms, independent) {
  var entry = { id: null, fn: fn, independent: !!independent,
                remaining: ms, startedAt: 0 };
  ctx.state.battleTimers.push(entry);
  ctx.battle.armBattleTimer(entry);
  return entry;
};

ctx.battle.clearBattleTimers = function clearBattleTimers() {
  ctx.state.battleTimers.forEach(function (t) { if (t.id) clearTimeout(t.id); });
  ctx.state.battleTimers.length = 0;
};

ctx.battle.pauseBattleTimers = function pauseBattleTimers() {
  var now = performance.now();
  ctx.state.battleTimers.forEach(function (t) {
    if (t.id) {
      clearTimeout(t.id); t.id = null;
      t.remaining = Math.max(0, t.remaining - (now - t.startedAt));
    }
  });
};

ctx.battle.resumeBattleTimers = function resumeBattleTimers() {
  ctx.state.battleTimers.slice().forEach(function (t) { if (!t.id) ctx.battle.armBattleTimer(t); });
};

/* ===== PTMチュートリアル専用一時停止ゲート（Ver.-54） =====
   フェーズ3（初回出撃直後のマップ案内）表示中は、ptmTick側の
   AI・制限時間停止に加えて、万一バトルと重なっても物理・敵
   カウント・遅延タイマー・投入・スキルが一切進まないよう
   ここでも一括停止する。解除時は残り時間から再開し、停止分を
   物理・PTMタイマーへ持ち込まない。歯車メニュー／スリープと
   重なった場合も arm 系ガードにより勝手に再開しない */
ctx.state.ptmTutorialPause = false;
ctx.battle.setPtmTutorialPause = function setPtmTutorialPause(on) {
  on = !!on;
  if (ctx.state.ptmTutorialPause === on) return;
  ctx.state.ptmTutorialPause = on;
  if (on) {
    ctx.battle.pauseBattleTimers();
    pausePausableTimers(ctx.state.openingTimers);
    pausePausableTimers(treasureTimers);
  } else {
    ctx.state.ptmLastTickAt = performance.now();
    ctx.state.lastT = performance.now();
    ctx.battle.resumeBattleTimers();
    resumePausableTimers(ctx.state.openingTimers);
    resumePausableTimers(treasureTimers);
  }
  ctx.battle.syncBattleLoop();
};

/* ===== 歯車メニュー完全一時停止（Ver.2026-12-25-23） =====
   メニューを開いている間、物理・敵カウント・PTMタイマーに加えて
   WAVE遷移（battleTimers）・カットイン終了・開幕演出（着地SE・
   お宝発見・完了）・コンボ途切れも止め、閉じた瞬間に残り時間
   から再開する。開幕コインの落下位置（openingFall.startAt）や
   実時間基準の期限も停止分だけ後ろへずらして見た目と同期させる */
ctx.battle.pauseForMenu = function pauseForMenu() {
  ctx.state.menuOpeningStartedAt = ctx.state.openingStartedAt || 0;
  /* 本戦・PV共通：大ボス／前哨カットインのCSSアニメも凍結 */
  ctx.state.menuRaidAnims = [];
  ["raidBoss", "emergencyVanguard"].forEach(function (id) {
    var el = document.getElementById(id);
    if (el && el.getAnimations) {
      el.getAnimations({ subtree: true }).forEach(function (a) {
        try { a.pause(); ctx.state.menuRaidAnims.push(a); } catch (e) {}
      });
    }
  });
  ctx.battle.pauseBallToastTimer(); // 珠出現バナーは残り時間で止める
  ctx.battle.pauseBattleTimers(); // WAVE遷移・DANGER・ボール落下等の遅延処理
  pausePausableTimers(ctx.state.openingTimers); // 開幕演出タイマー
  pausePausableTimers(treasureTimers); // お宝発見ポップ
  if (ctx.state.cutinActive && ctx.state.cutinTimer) {
    clearTimeout(ctx.state.cutinTimer); ctx.state.cutinTimer = null;
    ctx.state.menuCutinRemain = Math.max(0,
      ctx.state.cutinDurMs - (performance.now() - ctx.state.cutinStartedAt));
    ctx.state.cutinAnims.forEach(function (a) { try { a.pause(); } catch (e) {} });
  }
  if (ctx.state.enemyCutinActive && ctx.state.enemyCutinTimer) {
    clearTimeout(ctx.state.enemyCutinTimer); ctx.state.enemyCutinTimer = null;
    ctx.state.menuEnemyCutinRemain = Math.max(0,
      (ctx.state.enemyCutinDurMs || 900) - (performance.now() - ctx.state.enemyCutinStartedAt));
    ctx.state.enemyCutinAnims.forEach(function (a) { try { a.pause(); } catch (e) {} });
  }
  if (ctx.state.combo > 0 && !ctx.state.cutinActive && !ctx.state.enemyCutinActive) {
    clearTimeout(ctx.state.comboResetTimer);
    ctx.state.menuComboRemain = Math.max(0,
      ctx.battle.comboWindowMs() - (performance.now() - ctx.state.lastFallAt));
  } else ctx.state.menuComboRemain = null;
};

ctx.battle.resumeFromMenu = function resumeFromMenu(dur) {
  if (dur > 0) {
    /* Ver.-95：歯車メニュー中は fxNow 凍結でゴースト見た目も止まるため、
       再開時に countedAt／removeAt を停止分ずらして落下・沈み込み・
       削除を残り時間から再開する（カットイン・スリープと同方式の
       3点セット。従来は再開時に沈み込みが跳んで即削除されていた） */
    ctx.phys.bodies.forEach(function (b) {
      if (b.countedAt) b.countedAt += dur;
      if (b.removeAt) b.removeAt += dur;
    });
    if (ctx.state.cutinActive && ctx.state.cutinStartedAt) {
      ctx.state.cutinStartedAt += dur; // 一元加算（ui.js側での二重加算を撤去済み）
    }
    if (ctx.state.enemyCutinActive && ctx.state.enemyCutinStartedAt) {
      ctx.state.enemyCutinStartedAt += dur;
    }
    if (ctx.state.gimmickSignUntil > 0) ctx.state.gimmickSignUntil += dur;
    if (ctx.state.eruptionSignUntil > 0) ctx.state.eruptionSignUntil += dur;
    if (ctx.state.area56State && ctx.state.area56State.toastUntil > 0) ctx.state.area56State.toastUntil += dur;
    if (ctx.state.area78State && ctx.state.area78State.toastUntil > 0) ctx.state.area78State.toastUntil += dur;
    if (ctx.state.snowState && ctx.state.snowState.toastUntil > 0) ctx.state.snowState.toastUntil += dur;
    /* 開幕がメニュー開放中に再開されていない場合だけ落下位置をずらす
       （スリープ復帰で開幕を再生し直した場合は新しい開始時刻が正） */
    if ((ctx.state.openingStartedAt || 0) === (ctx.state.menuOpeningStartedAt || 0)) {
      ctx.phys.bodies.forEach(function (b) {
        if (b.openingFall) b.openingFall.startAt += dur;
      });
      if (ctx.state.openingBannerUntil) ctx.state.openingBannerUntil += dur;
      if (ctx.state.treasureDoneAt) ctx.state.treasureDoneAt += dur;
    }
    if (ctx.state.battleStartAt > 0 && !ctx.state.clearTimeFrozen &&
        ctx.state.screen === "battle") {
      ctx.state.battleStartAt += dur; // クリアタイムにメニュー時間を数えない
    }
  }
  if (dur > 0 && ctx.state.finishPhase > 0) {
    /* クリア一掃の実時間期限もメニュー分だけ後ろへずらす
       （開いたまま一掃タイムアウトが裏で進まない） */
    if (ctx.state.finishSweepAt) ctx.state.finishSweepAt += dur;
    if (ctx.state.finishStartAt) ctx.state.finishStartAt += dur;
    if (ctx.state.finishEmptyAt) ctx.state.finishEmptyAt += dur;
    if (ctx.state.lastBallGetPopEndAt) ctx.state.lastBallGetPopEndAt += dur;
  }
  if (ctx.state.menuRaidAnims) {
    ctx.state.menuRaidAnims.forEach(function (a) {
      try { a.play(); } catch (e) {}
    });
    ctx.state.menuRaidAnims = [];
  }
  ctx.battle.resumeBallToastTimer(); // 珠出現バナーを残り時間から再開
  ctx.battle.resumeBattleTimers();
  resumePausableTimers(ctx.state.openingTimers);
  resumePausableTimers(treasureTimers);
  if (ctx.state.cutinActive && ctx.state.menuCutinRemain != null) {
    var token = ctx.state.cutinToken, lane = ctx.state.cutinLane;
    ctx.state.cutinAnims.forEach(function (a) { try { a.play(); } catch (e) {} });
    ctx.state.cutinTimer = setTimeout(function () {
      ctx.battle.endCutin(token, lane);
    }, ctx.state.menuCutinRemain);
    ctx.state.menuCutinRemain = null;
  }
  if (ctx.state.enemyCutinActive && ctx.state.menuEnemyCutinRemain != null) {
    var eToken = ctx.state.enemyCutinToken;
    ctx.state.enemyCutinAnims.forEach(function (a) { try { a.play(); } catch (e) {} });
    ctx.state.enemyCutinTimer = setTimeout(function () {
      ctx.battle.endEnemyCutin(eToken);
    }, ctx.state.menuEnemyCutinRemain);
    ctx.state.menuEnemyCutinRemain = null;
  }
  if (ctx.state.menuComboRemain != null && ctx.state.combo > 0 &&
      !ctx.state.cutinActive && !ctx.state.enemyCutinActive) {
    ctx.state.lastFallAt += dur;
    clearTimeout(ctx.state.comboResetTimer);
    ctx.state.comboResetTimer = setTimeout(function () {
      ctx.state.combo = 0;
      document.body.classList.remove("fever");
    }, ctx.state.menuComboRemain);
  }
  ctx.state.menuComboRemain = null;
};

/* 撤退・やり直し・データ初期化時の全タイマークリア。
   進行中タイマーを残さず、スリープ途中保存も破棄する
   （呼び出し側で clearSleepSave と合わせて使う） */
ctx.battle.clearAllBattleTimersForExit = function clearAllBattleTimersForExit() {
  if (ctx.phys && typeof ctx.phys.releaseClearPusherHold === "function") {
    ctx.phys.releaseClearPusherHold(true);
  }
  ctx.battle.clearEmergencyClearFade();
  ctx.battle.hideEmergencyPartBreakNotice();
  ctx.state.pendingBonusCoins = 0;
  ctx.battle.clearBattleTimers();
  ctx.battle.clearOpeningTimers();
  ctx.battle.clearTreasurePop();
  ctx.battle.cancelCutin();
  if (typeof ctx.battle.cancelEnemyCutin === "function") ctx.battle.cancelEnemyCutin();
  ctx.state.pendingArea58Gimmick = null;
  ctx.battle.cancelCoinRain();
  clearTimeout(ctx.state.comboResetTimer);
  clearTimeout(ctx.state.comboTimer);
  ctx.battle.clearBallToastTimerState();
  clearTimeout(ctx.state.ballGetPopTimer);
  clearTimeout(ctx.state.hitComboHideTimer);
  if (ctx.state.laneFlashTimers) {
    ctx.state.laneFlashTimers.forEach(function (t) { if (t) clearTimeout(t); });
  }
  if (typeof ctx.battle.stopClearSparkles === "function") {
    ctx.battle.stopClearSparkles(true);
  }
  ctx.state.menuCutinRemain = null;
  ctx.state.menuComboRemain = null;
  ctx.state.openingActive = false;
  ctx.state.waveTransition = false; ctx.state.isWaveTransitioning = false;
  ctx.state.warnSeqActive = false;
  if (typeof ctx.battle.hideWarningFx === "function") ctx.battle.hideWarningFx();
  ctx.battle.hideBattleBanner();
};

ctx.battle.fmtNum = function fmtNum(n) { return n.toLocaleString("ja-JP"); };

ctx.battle.updatePlayerHp = function updatePlayerHp() {
  var fill = document.getElementById("playerHpFill");
  var text = document.getElementById("playerHpText");
  var wrap = document.getElementById("playerHp");
  var frac = Math.max(0, ctx.state.playerHp / ctx.save.PLAYER_MAX_HP);
  if (fill) fill.style.width = (frac * 100) + "%";
  if (text) text.textContent = ctx.battle.fmtNum(Math.max(0, Math.round(ctx.state.playerHp))) + " / " + ctx.battle.fmtNum(ctx.save.PLAYER_MAX_HP);
  if (wrap) {
    wrap.classList.toggle("low", frac <= 0.3);
    wrap.setAttribute("aria-label", "プレイヤーHP " + Math.max(0, Math.round(ctx.state.playerHp)));
  }
  // ピンチ演出：残りHP25%以下（0より大きい間）で赤ビネットが脈打つ
  document.body.classList.toggle("pinch", frac <= 0.25 && ctx.state.playerHp > 0);
};

/* カウントバッジ表示の共通同期：3桁以上だけ turn-wide で
   カプセル伸縮＋10px化し、1〜2桁／!!／—は従来寸法のまま中央表示 */
ctx.battle.syncTurnBadge = function syncTurnBadge(el, value) {
  if (!el) return;
  var text = String(value);
  el.textContent = text;
  el.classList.toggle("turn-wide", /^[0-9]{3,}$/.test(text));
};

ctx.battle.updateEnemyUi = function updateEnemyUi(idx) {
  var e = ctx.state.enemies[idx];
  if (!e) return;
  var bar = document.getElementById("enemyHp" + idx);
  if (bar) bar.style.width = (Math.max(0, e.hp / e.maxHp) * 100) + "%";
  var badge = document.getElementById("turn" + idx);
  if (badge) {
    // 攻撃モーション中は「!!」で固定し、カウントが減らないことを示す
    ctx.battle.syncTurnBadge(badge,
      !e.alive ? "—" : e.isAttacking ? "!!" : e.turn);
    badge.classList.toggle("danger",
      e.alive && (e.isAttacking || e.turn <= 5)); // あと5タップ以内／攻撃中は危険表示
    badge.setAttribute("aria-label", !e.alive ? "撃破済み"
      : e.isAttacking ? "攻撃モーション中。コイン投入とスキル発動はロック中"
      : "あと" + e.turn + "タップで攻撃" + (ctx.phys.stopActive() ? "（時間凍結発動中でカウント停止中）" : ""));
  }
  var ui = document.getElementById("enemyUi" + idx);
  if (ui) ui.classList.toggle("dead", !e.alive);
  if (ctx.battle.raidActive() &&
      typeof ctx.battle.pvSyncRaidHud === "function") {
    ctx.battle.pvSyncRaidHud();
  }
};

/* 敵2体編成の「真ん中詰め・均等配置」（Ver.2026-12-29-79）：
   WAVE開始時の初期敵数（absentでないスロット数）が2体のときだけ
   敵表示エリア（.battle）とHP行（.enemy-ui-row）へ duo クラスを
   付け、左の敵へ duo-l・右の敵へ duo-r を付ける。生存数では
   判定しないため、3体から1体倒して2体になってもスライドしない。
   通常クエスト・ソロPTM共通（どちらも initWave 経由）。
   非ボス2体は中心30%/70%、ボス＋取り巻きはボス36%／取り巻き
   78%（ボスが右なら鏡像）。HP行の列中心はCSS側で敵画像中心と
   厳密一致させている。スリープ復元時にも再計算して崩さない */
ctx.battle.applyDuoLayout = function applyDuoLayout() {
  var battleEl = document.querySelector(".battle");
  var rowEl = document.querySelector(".enemy-ui-row");
  var present = [];
  (ctx.state.enemies || []).forEach(function (e, i) {
    if (e && !e.absent) present.push(i);
  });
  var duo = present.length === 2;
  var bossIdx = -1;
  if (duo) {
    present.forEach(function (i) {
      if (ctx.state.enemies[i].boss) bossIdx = i;
    });
  }
  if (battleEl) {
    battleEl.classList.toggle("duo", duo);
    battleEl.classList.toggle("duo-boss", duo && bossIdx >= 0);
  }
  if (rowEl) {
    rowEl.classList.toggle("duo", duo);
    rowEl.classList.toggle("duo-boss", duo && bossIdx >= 0);
    rowEl.classList.toggle("duo-boss-r",
      duo && bossIdx >= 0 && bossIdx === present[1]);
  }
  for (var i = 0; i < 3; i++) {
    var el = document.getElementById("enemy" + i);
    var ui = document.getElementById("enemyUi" + i);
    var side = !duo ? "" : i === present[0] ? "duo-l"
      : i === present[1] ? "duo-r" : "";
    if (el) {
      el.classList.toggle("duo-l", side === "duo-l");
      el.classList.toggle("duo-r", side === "duo-r");
    }
    if (ui) {
      ui.classList.toggle("duo-l", side === "duo-l");
      ui.classList.toggle("duo-r", side === "duo-r");
    }
  }
};

/* holdTransition: ロゴ演出が終わるまで waveTransition（コンボ・バフ・
   敵カウントの一時停止）を維持する */
ctx.battle.initWave = function initWave(w, spawnAnim, keepBgm, holdTransition) {
  ctx.battle.cancelAllEnemyAttacks(); // 前WAVEの攻撃モーション・飛翔弾を残さない
  if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs(); // 時限ボムもWAVEを跨がない
  ctx.state.wave = w;
  var diff = ctx.save.currentDifficulty(); // 難易度ごとの係数・敵構成
  var waveDef = diff.waves[w - 1];
  var bossEntry = null;
  waveDef.forEach(function (entry) { if (entry.boss) bossEntry = entry; });
  var na58Init = typeof ctx.battle.normalArea58Number === "function"
    ? ctx.battle.normalArea58Number() : 0;
  ctx.state.enemies = [0, 1, 2].map(function (slot) {
    var entry = null;
    waveDef.forEach(function (e) { if (e.slot === slot) entry = e; });
    if (!entry) { // このスロットは不在
      return { hp: 0, maxHp: 1, turn: 0, turnMax: 0, element: "light",
               atk: 0, alive: false, boss: false, isWaveLeader: false, absent: true,
               isAttacking: false, attack: null,
               halfCoinDropped: false, halfCoinSkip: false,
               coinDropTotal: null, coinDropped: 0 };
    }
    var mon = ctx.save.MONSTERS[entry.id];
    // 基礎値 × 難易度係数（初級×1.0/1.0・中級HP×1.8攻撃×1.4・上級HP×4.3攻撃×2.6）
    var maxHp = Math.round(entry.hp * diff.hpScale);
    return { hp: maxHp, maxHp: maxHp, turn: entry.turn, turnMax: entry.turn,
             id: entry.id, name: mon.name, rarity: mon.rarity,
             element: mon.element,
             atk: Math.round(entry.atk * diff.atkScale), alive: true,
             boss: !!entry.boss, midboss: !!entry.midboss,
             isWaveLeader: false,
             absent: false, isAttacking: false, attack: null,
             pattern: mon.attackPattern || null,
             bombLeft: na58Init > 0 ? 0 : (entry.bomb || 0),
             bombTimer: entry.bombTimer || ((entry.bomb &&
               ctx.save.MISSIONS[ctx.state.currentMissionIndex].difficulty ===
                 "volcano_beginner") ? 3.5 : 7),
             enrageCapable: !!(entry.enrage || entry.overheat ||
               entry.moonrage || entry.overgrowth || entry.sandstorm ||
               entry.overdrive || entry.eclipse),
             overheatCapable: !!entry.overheat,
             overgrowthCapable: !!entry.overgrowth,
             sandstormCapable: !!entry.sandstorm,
             overdriveCapable: !!entry.overdrive,
             eclipseCapable: !!entry.eclipse,
             moonrageCapable: !!entry.moonrage, enraged: false,
             /* Ver.-76 2段階ドロップ：HP50%で半分・撃破時残り。
                coinDropTotal は初回ドロップ時に確定（null=未確定） */
             halfCoinDropped: false, halfCoinSkip: false,
             coinDropTotal: null, coinDropped: 0 };
  });
  if (na58Init > 0 && typeof ctx.battle.assignWaveLeader === "function") {
    ctx.battle.assignWaveLeader(ctx.state.enemies, false);
  }
  ctx.state.waveTransition = !!holdTransition;
  ctx.state.isWaveTransitioning = ctx.state.waveTransition;
  if (!ctx.state.waveTransition) ctx.state.waveTransitionSince = 0;
  else if (!ctx.state.waveTransitionSince) ctx.state.waveTransitionSince = performance.now();
  ctx.state.allDownSince = 0; // 新WAVEの敵がいるので全滅監視をリセット
  var badge = document.getElementById("waveBadge");
  if (badge) badge.innerHTML = bossEntry
    ? ctx.save.totalWaves() + "/" + ctx.save.totalWaves() + "&nbsp;FINAL"
    : w + "/" + ctx.save.totalWaves() + "&nbsp;ショート";
  for (var i = 0; i < 3; i++) {
    var el = document.getElementById("enemy" + i);
    var ui = document.getElementById("enemyUi" + i);
    var e = ctx.state.enemies[i], absent = !!e.absent;
    if (el) {
      el.classList.remove("dead", "hit", "atk-charge", "atk-action",
        "spawn", "spawn-boss",
        "spawn-zoom", "boss", "enraged", "moonraged", "no-tint",
        "rarity-n", "rarity-r", "rarity-sr", "rarity-ssr",
        "el-fire", "el-water", "el-wood", "el-light", "el-dark");
      el.style.transform = ""; // 攻撃モーションの変形を残さない
      el.querySelectorAll(".atk-aura, .atk-label").forEach(function (n) {
        n.remove();
      });
      el.classList.toggle("absent", absent);
      if (!absent) {
        if (e.boss) el.classList.add("boss");
        el.classList.add("rarity-" + e.rarity.toLowerCase(), "el-" + e.element);
        var monDef = ctx.save.MONSTERS[e.id];
        // 全37体が個別透過立ち絵のため旧属性色替え（hue-rotate）は廃止。
        // 出現直後から本来の色で出す（ヒノコ水色変色の根治）
        if (monDef.battleScale) {
          /* エリア2の6体はスロット幅によらず絶対サイズを揃える：
             ザコ基準幅25.5% × battleScale（クラーケス約1.3倍・
             レヴィアード約1.55倍）になるよう --es を逆算する */
          var slotW = e.boss ? 0.4125 : i === 1 ? 0.33 : 0.26;
          el.style.setProperty("--es",
            (0.255 * monDef.battleScale / slotW).toFixed(3));
        } else {
          // レアリティで大きさ差（ボスは元々大きいので等倍寄り）
          el.style.setProperty("--es",
            e.boss ? "0.98" : e.rarity === "SR" ? "1.06" : e.rarity === "R" ? "0.96" : "0.84");
        }
        el.style.setProperty("--ec", ctx.save.ELEMENT_INFO[e.element].color);
        var img = el.querySelector("img");
        if (img) {
          img.style.filter = ""; // 前WAVEの被弾フラッシュ等の残留を消す
          img.src = ctx.save.MONSTERS[e.id].battleSprite;
          img.alt = ctx.save.ELEMENT_INFO[e.element].label + "属性の敵" + e.name;
        }
        var nameEl = el.querySelector(".enemy-name");
        if (nameEl) nameEl.textContent = e.name + "・" + e.rarity;
        el.setAttribute("aria-label", e.name + "（" +
          ctx.save.ELEMENT_INFO[e.element].label + "属性・" + e.rarity +
          "）をターゲットにする");
      }
      if (spawnAnim && !absent) {
        void el.offsetWidth;
        // ボス戦はボス中央大きめ＋取り巻き左右が奥から着地・ズームイン
        el.classList.add(bossEntry ? (e.boss ? "spawn-boss" : "spawn-zoom")
                                   : "spawn");
      }
    }
    if (ui) {
      ui.classList.toggle("absent", absent);
      ui.classList.remove("spawn-ui");
      if (spawnAnim && !absent) { void ui.offsetWidth; ui.classList.add("spawn-ui"); }
      if (!absent) { // 属性アイコンを敵の属性に合わせる（相性判定の手がかり）
        var ico = ui.querySelector(".attr-ico");
        if (ico) {
          ico.style.background = "radial-gradient(circle at 35% 28%,#ffffff88,transparent 55%)," +
            ctx.save.ELEMENT_INFO[e.element].color;
          ico.innerHTML = ctx.save.elementIconSvg(e.element);
        }
      }
    }
    ctx.battle.updateEnemyUi(i);
  }
  ctx.state.targetEnemy = ctx.battle.leftmostAlive(); // WAVE開始時は一番左の敵を自動ターゲット
  ctx.battle.updateTargetMarker(-1);
  // ROUND 1〜2は通常バトル曲、3/3突入で最終ラウンド曲へ切り替え。
  // ROUND 1→2は同じ曲なのでマネージャーがスキップして鳴らし続ける
  if (!keepBgm && !ctx.state.pvIntroArmed) ctx.audio.setBgm(bossEntry ? ctx.battle.finalWaveBgmId() : ctx.battle.battleBgmId());
  ctx.battle.resetSnowForWave(); // エリア4ギミック周期はWAVEごとに最初から
  ctx.battle.resetArea56ForWave(); // エリア5・6ギミック周期もWAVEごとに最初から
  ctx.battle.resetArea78ForWave(); // エリア7・8ギミック周期もWAVEごとに最初から
  /* チュートリアル（Ver.-48／HPはVer.-51でSR5体火力向けに引上げ）：
     敵構成は通常初級のまま、HP・攻撃カウントだけ教材用に上書きする。
     WAVE1は現行550/700の約2.27/2.29倍＝1250/1600（コイン十数枚の
     落下で攻撃＆コインチャージを体感して倒せる硬さ）、WAVE2は
     現行750/950/750のちょうど3.0倍＝2250/2850/2250（通常攻撃で
     すぐ溶けず、ロックオン→ゲージ満タン→神威衝まで成立する硬さ）。
     物理・通常バトルの数値は不変 */
  if (ctx.state.tutorial) {
    var tutDef = w === 1
      ? [{ hp: 1250, turn: 999 }, { hp: 1600, turn: 999 }, null]
      : [{ hp: 2250, turn: 16 }, { hp: 2850, turn: 19 }, { hp: 2250, turn: 14 }];
    ctx.state.enemies.forEach(function (e, i) {
      var d = tutDef[i];
      if (!d || e.absent) return;
      e.hp = d.hp; e.maxHp = d.hp; e.turn = d.turn; e.turnMax = d.turn;
      e.atk = 30; e.boss = false;
      ctx.battle.updateEnemyUi(i);
    });
    var tutBadge = document.getElementById("waveBadge");
    if (tutBadge) tutBadge.innerHTML = w + "/2&nbsp;チュートリアル";
    if (typeof ctx.ui.tutorialOnWave === "function") ctx.ui.tutorialOnWave(w);
  }
  /* WAVE切り替えではスキルBOXを補充しない（撃破ドロップのみ） */
  // FINAL ROUNDロゴは startWaveTransition の3段階演出側で出す
  /* Ver.-79：初期2体戦のみ真ん中詰め配置（通常・PTM共通）。
     PV撮影の大ボス開始指定がある時だけ initWave 末尾でPV用
     大ボス構成へ差し替え、それ以外は大ボス表示を必ず畳む */
  ctx.battle.applyDuoLayout();
  if (ctx.state.emergencyRaidPending && ctx.state.emergencyRaid) {
    /* 本番緊急ミッション：暗転裏で大ボス化（bgm_13は登場まで
       先鳴りさせない）。前哨・FIGHT・120秒開始は
       emergencyRaidIntroSequence 終端へ委ねる */
    ctx.state.emergencyRaidPending = false;
    ctx.battle.applyRaidBoss("emergency", { deferBgm: true });
  } else if (ctx.state.pvStudio && ctx.state.pvRaidPending &&
      typeof ctx.battle.pvApplyRaidBoss === "function") {
    ctx.state.pvRaidPending = false;
    if (ctx.state.pvIntroArmed &&
        typeof ctx.battle.pvRaidIntroSequence === "function") {
      /* Ver.-89：直前演出（暗転×黄色EMERGENCY!!）経由で大ボス化 */
      ctx.state.pvIntroArmed = false;
      ctx.battle.pvRaidIntroSequence();
    } else {
      ctx.battle.pvApplyRaidBoss();
    }
  } else if (typeof ctx.battle.pvClearRaidVisual === "function") {
    /* 新WAVE開始時は登場前BGMでなく新WAVEの曲へ復帰させる */
    ctx.state.pvRaidPrevBgm = null;
    ctx.battle.pvClearRaidVisual();
  }
  if (typeof ctx.ptm.ptmAfterInitWave === "function") ctx.ptm.ptmAfterInitWave(); // PTMバッジ上書き
};

/* ===== PV撮影スタジオ（Ver.2026-12-29-79・DEVタブ専用） =====
   ENABLE_DEV_TAB=false（公開時）は一切働かない。スタジオ親フラグ
   ctx.state.pvStudio は devTestActive() のOR条件に入っており、
   既存の退避／復元機構で主セーブ・スリープ保存・報酬・実績への
   書き込みが完全遮断される。撮影中ギミック（コイン補充・
   カカシ・スキル連発・自動デモ）はバトル内切替の別フラグ。
   一枚絵大ボスは内部ロジック既存3スロット（左腕・本体・右腕）を
   維持し、見た目だけ単一固定アスペクト比コンテナ＋同解像度
   透過PNG3枚の絶対配置重ね＋透明ヒットゾーン3つで構成する。
   画像配置先は既存モンスター画像と同じ assets/monsters/ 配下。
   MEDIA_VERSION は据え置き（既存メディアの全再取得を避ける）の
   ため、読み込みは fetch 確認後に blob URL を付ける方式とし、
   未配置（404）でも #err・未処理例外を出さず通常スプライトへ
   フォールバックする。取得済み分はSWのメディア層へ通常通り
   オンデマンド保存される */
ctx.battle.pvStudioActive = function pvStudioActive() {
  return !!(ctx.data.ENABLE_DEV_TAB && ctx.state.pvStudio);
};

ctx.battle.pvLoadRaidImages = function pvLoadRaidImages() {
  /* Ver.-87／-88：着弾エフェクト透過PNG2枚（軽量化640×640）を
     大ボス突入前にプリロードし、img.decode() を先行実行して
     Promiseを保持する。デコード済み<img>は #fxLayer 内へ非表示
     保持し、着弾時は新規生成せず再利用する（1発目不発対策）。
     本体3レイヤーの成否と独立。読み込み失敗・未完了でもエラーに
     せず、着弾時は赤フラッシュ＋ダメージ数値が通常通り動作する
     フォールバック。各2枚プール（左右腕の近接着弾にも対応） */
  if (!ctx.state.pvRaidFxPreloaded) {
    ctx.state.pvRaidFxPreloaded = true;
    var fxLayer = document.getElementById("fxLayer");
    ctx.state.pvRaidFxPool = {};
    [["claw", "assets/monsters/fx_raid_claw.png"],
     ["bite", "assets/monsters/fx_raid_bite.png"]].forEach(function (pair) {
      ctx.state.pvRaidFxPool[pair[0]] = [0, 1].map(function () {
        var im = new Image();
        im.alt = "";
        im.draggable = false;
        im.className = "raid-fx-pool-img";
        im.setAttribute("aria-hidden", "true");
        im.style.display = "none";
        var entry = { img: im, decoded: false, failed: false,
                      busy: false, promise: null };
        im.onerror = function () { entry.failed = true; };
        im.src = pair[1];
        if (fxLayer) fxLayer.appendChild(im); /* 非表示保持 */
        if (typeof im.decode === "function") {
          try {
            entry.promise = im.decode().then(function () {
              entry.decoded = true;
            }).catch(function () { /* 未完了・失敗はフォールバック */ });
          } catch (err) { entry.promise = null; }
        }
        return entry;
      });
    });
    /* 旧参照互換（先頭プール画像） */
    ctx.state.pvRaidFxImgs = [ctx.state.pvRaidFxPool.claw[0].img,
      ctx.state.pvRaidFxPool.bite[0].img];
  }
  if (ctx.state.pvRaidImgState === "loading" ||
      ctx.state.pvRaidImgState === "done") return;
  ctx.state.pvRaidImgState = "loading";
  var files = [
    [".raid-body", "assets/monsters/boss_raid_01_body.png"],
    [".raid-arm-l", "assets/monsters/boss_raid_01_arm_l.png"],
    [".raid-arm-r", "assets/monsters/boss_raid_01_arm_r.png"]
  ];
  var root = document.getElementById("raidBoss");
  if (!root || typeof fetch !== "function") {
    ctx.state.pvRaidImgState = "failed";
    return;
  }
  Promise.all(files.map(function (pair) {
    return fetch(pair[1]).then(function (res) {
      if (!res || !res.ok) throw new Error("raid image missing");
      return res.blob();
    }).then(function (blob) {
      var img = root.querySelector(pair[0]);
      if (img) img.src = URL.createObjectURL(blob);
    });
  })).then(function () {
    ctx.state.pvRaidImgState = "done";
  }).catch(function () {
    /* 未配置・取得失敗：#err を出さず通常スプライト表示へ戻す */
    ctx.state.pvRaidImgState = "failed";
    root.hidden = true;
    var vig = document.getElementById("raidVignette");
    if (vig) vig.hidden = true;
    var battleEl = document.querySelector(".battle");
    if (battleEl) battleEl.classList.remove("raid-boss");
  });
};

/* 大ボスコンテナの実寸調整（Ver.-81 お腹見切れ拡大）：
   幅104%・bottom:-24px（CSS）を基準に、上端がヘッダー下34pxを
   確保できる高さへ収める。iPhone SE（幅375）では幅390px・
   高さ約167px、iPhone 17 Pro（幅402）では幅418px・高さ約179px
   となり、頭・角・両手は上端で見切れず胸〜お腹が下端で
   自然に見切れる。盤面へは親.battleのoverflow:hiddenで
   クリップされ干渉しない */
ctx.battle.pvFitRaidBoss = function pvFitRaidBoss() {
  var root = document.getElementById("raidBoss");
  var battleEl = document.querySelector(".battle");
  if (!root || !battleEl) return;
  var w = battleEl.clientWidth, h = battleEl.clientHeight;
  if (!w || !h) return;
  /* 上端34px確保＋下端24px見切れ分まで高さを使える */
  var widthByHeight = Math.max(160, (h - 34 + 24) * 1206 / 517);
  var width = Math.min(w * 1.04, widthByHeight);
  root.style.width = width.toFixed(1) + "px";
  root.style.left = ((w - width) / 2).toFixed(1) + "px";
};

/* 部位アンカー（拡大後#raidBoss実座標）：左腕24%/46%・
   本体50%/38%・右腕76%/46%。TARGET・ダメージ数値・
   コインドロップ起点は透明スロットでなくここを基準にする */
ctx.battle.pvRaidAnchor = function pvRaidAnchor(idx) {
  var root = document.getElementById("raidBoss");
  if (!root) return null;
  var r = root.getBoundingClientRect();
  var pts = [[0.24, 0.46], [0.50, 0.38], [0.76, 0.46]];
  var p = pts[idx] || pts[1];
  return { x: r.left + r.width * p[0], y: r.top + r.height * p[1],
           rect: r };
};

ctx.battle.pvRaidLayer = function pvRaidLayer(part) {
  var root = document.getElementById("raidBoss");
  if (!root) return null;
  return root.querySelector(part === 1 ? ".raid-body"
    : part === 0 ? ".raid-arm-l" : ".raid-arm-r");
};

/* 前面HUD同期：部位名は静的（左腕／紅蓮の古龍／右腕）、
   HP・カウント・TARGET・ATTACK!・オーラ激化を実状態へ合わせる。
   ATTACK!は着弾（impacted）まで表示維持しopacity:0にしない */
ctx.battle.pvSyncRaidHud = function pvSyncRaidHud() {
  var root = document.getElementById("raidBoss");
  if (!root || !ctx.battle.raidActive()) return;
  var now = performance.now();
  var manualUntil = ctx.state.pvRaidManualUntil || [0, 0, 0];
  var charging = false;
  /* Ver.-82：口元発光は本体攻撃時のみ。左右腕の溜めでは
     raid-body-charging を立てず、真っ白帯の原因を断つ */
  var bodyCharging = now < (manualUntil[1] || 0);
  for (var i = 0; i < 3; i++) {
    var e = ctx.state.enemies[i];
    var part = root.querySelector(".raid-part-" + i);
    if (!part || !e) continue;
    var hp = part.querySelector(".raid-part-hp i");
    if (hp) hp.style.width =
      (Math.max(0, e.hp / Math.max(1, e.maxHp)) * 100) + "%";
    var attacking = !!((e.alive && e.isAttacking && e.attack &&
      !e.attack.impacted) || now < (manualUntil[i] || 0));
    if (attacking) charging = true;
    if (i === 1 && e.alive && e.isAttacking && e.attack &&
        !e.attack.impacted) bodyCharging = true;
    var turn = part.querySelector(".raid-part-turn");
    if (turn) {
      ctx.battle.syncTurnBadge(turn,
        !e.alive ? "—" : e.isAttacking ? "!!" : e.turn);
      turn.classList.toggle("danger",
        !!(e.alive && (e.isAttacking || e.turn <= 5)));
    }
    part.classList.toggle("dead", !e.alive);
    part.classList.toggle("attacking", attacking);
    part.classList.toggle("targeted",
      !!(i === ctx.state.targetEnemy && !ctx.state.battleOver && e.alive));
    /* Ver.-85：撃破済み部位は画像レイヤーも暗転＋彩度低下＋揺れ停止。
       TARGET選択中は淡い金色ハイライト（撃破済みには付けない） */
    var layer = ctx.battle.pvRaidLayer(i);
    if (layer) {
      layer.classList.toggle("raid-dead", !e.alive);
      layer.classList.toggle("raid-targeted",
        !!(i === ctx.state.targetEnemy && !ctx.state.battleOver && e.alive));
      if (!e.alive) layer.classList.remove("raid-front");
    }
  }
  root.classList.toggle("raid-charging", charging);
  root.classList.toggle("raid-body-charging", !!bodyCharging);
};

/* 大ボス専用攻撃ポーズ（着弾2.60秒／戻り0.30秒骨格へ同期）。
   t・hitAtは敵攻撃骨格の実時間（staggerでhitAtがずれても
   相対位相は不変）。Ver.-82強アクション化：腕は溜め0〜1.85で
   上・外側へ rotate(∓22deg)・translate(∓5%,-18%)・scale1.10
   → ホールド1.85〜2.10微振動 → 叩きつけ2.10〜2.60で中央
   手前下へ translate(±10%,+14%)・scale1.52 → 戻り2.60〜2.90。
   本体は溜めで身を引き（scale0.96）→迫り出し→着弾2.60で
   scale1.28・translateY+5%大ズーム → 戻り */
ctx.battle.pvRaidAttackTransform = function pvRaidAttackTransform(part, t, hitAt) {
  var lt = t - ((hitAt || 2.60) - 2.60);
  var s = part === 0 ? 1 : -1;
  /* Ver.-85本体噛みつき強化：奥へ scale0.92 まで引き込み→
     ホールド微振動（口元発光はCSSで漸増）→着弾 scale1.38
     （SE幅でも頭頂部が不自然にクリップしない安全上限） */
  var poses = part === 1
    ? [[0, 0, 0, 0, 1], [1.20, 0, 0, -3, 0.92],
       [1.92, 0, 0, -3, 0.92], [2.14, 0, 0, 1, 1.08],
       [2.60, 0, 0, 6, 1.38], [2.90, 0, 0, 0, 1]]
    : [[0, 0, 0, 0, 1], [1.85, -s * 22, -s * 5, -18, 1.10],
       [2.10, -s * 22, -s * 5, -18, 1.10],
       [2.60, s * 8, s * 10, 14, 1.52], [2.90, 0, 0, 0, 1]];
  var a = poses[0], b = poses[poses.length - 1], p = 1;
  for (var i = 0; i < poses.length - 1; i++) {
    if (lt <= poses[i + 1][0] || i === poses.length - 2) {
      a = poses[i]; b = poses[i + 1];
      p = Math.min(1, Math.max(0,
        (lt - a[0]) / Math.max(0.01, b[0] - a[0])));
      break;
    }
  }
  var e;
  if (b[0] <= 2.10) e = p * p * (3 - 2 * p);        /* 溜め：smoothstep */
  else if (b[0] <= 2.60) e = Math.pow(p, 2.2);      /* 叩きつけ：急加速 */
  else e = 1 - Math.pow(1 - p, 2);                  /* 戻り：easeOut */
  var rot = a[1] + (b[1] - a[1]) * e;
  var tx = a[2] + (b[2] - a[2]) * e;
  var ty = a[3] + (b[3] - a[3]) * e;
  var sc = a[4] + (b[4] - a[4]) * e;
  if (part !== 1 && lt >= 1.85 && lt < 2.10 &&
      !ctx.state.prefersReduced) { /* ホールド微振動 */
    rot += Math.sin(lt * 72) * 0.7;
    ty += Math.sin(lt * 72 + 1.3) * 0.35;
  }
  if (part === 1 && lt >= 1.55 && lt < 2.14 &&
      !ctx.state.prefersReduced) { /* 本体ホールド微振動（Ver.-85） */
    tx += Math.sin(lt * 68) * 0.28;
    ty += Math.sin(lt * 68 + 1.1) * 0.32;
  }
  if (ctx.state.prefersReduced) {
    rot *= 0.4; tx *= 0.4; ty *= 0.4; sc = 1 + (sc - 1) * 0.4;
  }
  return "rotate(" + rot.toFixed(2) + "deg) translate(" +
    tx.toFixed(2) + "%," + ty.toFixed(2) + "%) scale(" +
    sc.toFixed(3) + ")";
};

/* 着弾演出（Ver.-82／-87透過PNG化）：溜め中は一切出さず、着弾
   2.60秒同期から約0.52〜0.55秒だけ #fxLayer（fixed・.battle の
   overflow:hidden 外）へ描く。左右腕は顔を避けた盤面上部〜中央の
   爪痕スラッシュ透過PNG（左腕=左上→右下／右腕=右上→左下）、
   本体は盤面側へ突き抜ける噛みつき＆業火バースト透過PNG。
   画面端赤フラッシュ＋強揺れ＋重いSEも同尺で同期する。
   実戦攻撃と手動確認で共通 */
ctx.battle.pvRaidImpactFx = function pvRaidImpactFx(part) {
  if (!ctx.battle.raidActive()) return;
  var eco = !!(ctx.state.ecoMode ||
    document.body.classList.contains("eco-mode"));
  var layer = document.getElementById("fxLayer");
  var battleEl = document.querySelector(".battle");
  if (layer) {
    var br = battleEl ? battleEl.getBoundingClientRect()
      : { left: 0, width: window.innerWidth,
          bottom: window.innerHeight * 0.32 };
    /* Ver.-87／-88 透過PNG：左腕／右腕は爪痕 fx_raid_claw.png
       （元絵は右上→左下。左腕は scaleX(-1) 反転）、本体は
       噛みつき＆業火 fx_raid_bite.png。filter は付けない
       （DEV_RULES 5.17）。ピーク保持カーブ0%透明→12%不透明→
       55%保持→100%フェード、尺爪約0.60秒／牙約0.65秒・除去
       700ms（eco約0.35秒）。デコード済みプール画像を再利用し、
       decode未完了でもダメージ・SEは即時（下記）、FX表示開始
       のみ decode完了待ち上限250ms（タイムアウト・失敗時は
       赤フラッシュ＋ダメージ数値のフォールバック） */
    var kind = part === 1 ? "bite" : "claw";
    var pool = ctx.state.pvRaidFxPool && ctx.state.pvRaidFxPool[kind];
    var entry = null;
    if (pool) {
      for (var pi = 0; pi < pool.length; pi++) {
        if (!pool[pi].busy && !pool[pi].failed) { entry = pool[pi]; break; }
      }
    }
    var edge = document.createElement("div");
    edge.className = "raid-impact-fx raid-edge-flash";
    layer.appendChild(edge);
    setTimeout(function () { edge.remove(); }, eco ? 400 : 700);
    var showFx = function () {
      if (!ctx.battle.raidActive()) {
        if (entry) entry.busy = false;
        return;
      }
      var fx = document.createElement("div");
      fx.className = "raid-impact-fx " + (part === 1
        ? "raid-breath-fx"
        : "raid-slash-fx " + (part === 0 ? "from-left" : "from-right"));
      var img;
      if (entry) {
        img = entry.img;
        img.className = "";
        img.style.display = "";
        img.removeAttribute("aria-hidden");
      } else {
        /* プール枯渇・未構築時のフォールバック（従来の新規生成） */
        img = document.createElement("img");
        img.alt = "";
        img.draggable = false;
        img.onerror = function () { fx.remove(); };
        img.src = part === 1 ? "assets/monsters/fx_raid_bite.png"
          : "assets/monsters/fx_raid_claw.png";
      }
      fx.appendChild(img);
      if (part === 1) {
        var bw = Math.min(br.width * 0.8, 310);
        fx.style.width = bw.toFixed(1) + "px";
        fx.style.left = (br.left + br.width / 2).toFixed(1) + "px";
        fx.style.top = (br.bottom + 58).toFixed(1) + "px";
      } else {
        var sw = Math.min(br.width * 0.94, 370);
        fx.style.width = sw.toFixed(1) + "px";
        fx.style.left = (br.left + br.width *
          (part === 0 ? 0.46 : 0.54)).toFixed(1) + "px";
        fx.style.top = (br.bottom + 52).toFixed(1) + "px";
        fx.style.setProperty("--raid-flip", part === 0 ? "-1" : "1");
      }
      layer.appendChild(fx);
      setTimeout(function () {
        fx.remove();
        if (entry) {
          /* プールへ非表示で戻して次回再利用する */
          entry.busy = false;
          img.className = "raid-fx-pool-img";
          img.setAttribute("aria-hidden", "true");
          img.style.display = "none";
          if (layer.isConnected !== false) layer.appendChild(img);
        }
      }, eco ? 400 : 700);
    };
    if (entry) {
      entry.busy = true;
      if (entry.decoded || (entry.img.complete && entry.img.naturalWidth > 0)) {
        entry.decoded = true;
        showFx();
      } else if (entry.promise) {
        var shown = false;
        var once = function () { if (!shown) { shown = true; showFx(); } };
        entry.promise.then(once);
        setTimeout(once, 250); /* decode待ち上限250ms */
      } else {
        showFx();
      }
    } else {
      showFx();
    }
  }
  if (part === 1) ctx.audio.raidBiteSound();
  else ctx.audio.raidClawSound();
  /* Ver.-85：本体着弾は揺れ 0.24 / 700ms へ強化 */
  if (part === 1) ctx.battle.pvShake(0.24, 700);
  else ctx.battle.pvShake(0.17, 620);
};

/* 大ボス構成へ差し替え（共通描画・敵3スロット骨格）。
   mode="pv" は従来通りPVスタジオ専用数値・挙動を1mmも変えず、
   mode="emergency" は data.js EMERGENCY_RAID の Lv スケーリング
   （検証HP倍率込み）を使う。報酬・クリア記録経路には入らない */
ctx.battle.applyRaidBoss = function applyRaidBoss(mode, opts) {
  opts = opts || {};
  if (mode === "pv" && !ctx.battle.pvStudioActive()) return false;
  if (mode === "emergency" && !ctx.state.emergencyRaid) return false;
  if (mode !== "pv" && mode !== "emergency") return false;
  ctx.battle.cancelAllEnemyAttacks();
  if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs();
  var wasRaid = !!ctx.battle.raidActive();
  if (!wasRaid) ctx.state.pvRaidPrevBgm = ctx.battle.currentBattleBgmId();
  ctx.battle.setRaidMode(mode);
  /* 攻撃カウント初期配置：PVは左腕25／本体50／右腕75を完全維持。
     緊急限定はVer.-107で左腕25／本体40／右腕55（data一元） */
  var R = D.EMERGENCY_RAID || {};
  var stats = mode === "emergency"
    ? ctx.battle.emergencyRaidStats(ctx.state.emergencyRaid.lv,
        ctx.state.emergencyRaid.hpMult)
    : null;
  if (stats) ctx.state.emergencyRaid.stats = stats;
  var defs = mode === "emergency" ? [
    { name: "左腕", rarity: "SR", hp: stats.armHp, atk: stats.armAtk,
      boss: false, midboss: true, pattern: "rush",
      turn: R.turnLeftArm || 25 },
    { name: "紅蓮の古龍", rarity: "SSR", hp: stats.bodyHp,
      atk: stats.bodyAtk, boss: true, midboss: false,
      pattern: "shot", turn: R.turnBody || 40 },
    { name: "右腕", rarity: "SR", hp: stats.armHp, atk: stats.armAtk,
      boss: false, midboss: true, pattern: "rush",
      turn: R.turnRightArm || 55 }
  ] : [
    { name: "左腕", rarity: "SR", hp: 30000, atk: 260, boss: false,
      midboss: true, pattern: "rush", turn: 25 },
    { name: "紅蓮の古龍", rarity: "SSR", hp: 60000, atk: 420, boss: true,
      midboss: false, pattern: "shot", turn: 50 },
    { name: "右腕", rarity: "SR", hp: 30000, atk: 260, boss: false,
      midboss: true, pattern: "rush", turn: 75 }
  ];
  ctx.state.enemies = defs.map(function (d) {
    return { hp: d.hp, maxHp: d.hp, turn: d.turn, turnMax: d.turn,
             id: "volgadra", name: d.name, rarity: d.rarity,
             element: "fire", atk: d.atk, alive: true,
             boss: d.boss, midboss: d.midboss, absent: false,
             isAttacking: false, attack: null, pattern: d.pattern,
             bombLeft: 0, bombTimer: 7, enrageCapable: false,
             overheatCapable: false, overgrowthCapable: false,
             sandstormCapable: false, overdriveCapable: false,
             eclipseCapable: false, moonrageCapable: false,
             enraged: false, halfCoinDropped: false,
             halfCoinSkip: false, coinDropTotal: null, coinDropped: 0 };
  });
  for (var i = 0; i < 3; i++) {
    var e = ctx.state.enemies[i];
    var el = document.getElementById("enemy" + i);
    var ui = document.getElementById("enemyUi" + i);
    if (el) {
      el.classList.remove("dead", "hit", "atk-charge", "atk-action",
        "spawn", "spawn-boss", "spawn-zoom", "absent", "enraged",
        "moonraged", "rarity-n", "rarity-r", "rarity-sr", "rarity-ssr",
        "el-fire", "el-water", "el-wood", "el-light", "el-dark");
      el.classList.toggle("boss", e.boss);
      el.classList.add("rarity-" + e.rarity.toLowerCase(), "el-fire");
      el.style.transform = "";
      var nameEl = el.querySelector(".enemy-name");
      if (nameEl) nameEl.textContent = e.name; /* 大ボス部位名は簡潔表記（前面HUDと統一） */
      el.setAttribute("aria-label", e.name + "をターゲットにする");
    }
    if (ui) {
      ui.classList.remove("absent", "dead");
      var ico = ui.querySelector(".attr-ico");
      if (ico) {
        ico.style.background =
          "radial-gradient(circle at 35% 28%,#ffffff88,transparent 55%)," +
          ctx.save.ELEMENT_INFO.fire.color;
        ico.innerHTML = ctx.save.elementIconSvg("fire");
      }
    }
    ctx.battle.updateEnemyUi(i);
  }
  ctx.battle.applyDuoLayout(); // 3体構成のため duo は必ず外れる
  var battleEl = document.querySelector(".battle");
  if (battleEl) battleEl.classList.add("raid-boss");
  var root = document.getElementById("raidBoss");
  if (root) root.hidden = false;
  var vig = document.getElementById("raidVignette");
  if (vig) vig.hidden = false; /* Ver.-82：暗紅ビネット（大ボス専用） */
  /* Ver.-85：左上ステージ表示を EMERGENCY へ差し替え（解除時に復元） */
  var badge = document.getElementById("waveBadge");
  if (badge) {
    if (!wasRaid) ctx.state.pvRaidPrevBadge = badge.innerHTML;
    badge.innerHTML = mode === "emergency"
      ? "EMERGENCY&nbsp;Lv" + ctx.state.emergencyRaid.lv
      : "EMERGENCY";
  }
  var raidRoot = document.getElementById("raidBoss");
  if (raidRoot) {
    raidRoot.querySelectorAll(".raid-layer").forEach(function (n) {
      n.classList.remove("raid-dead", "raid-targeted", "raid-front");
    });
  }
  /* Ver.-91：初期ターゲットは左腕（画面左 arm_l＝スロット0）。
     初期からTARGET／raid-targeted金色ハイライトが付き、タップで
     本体・右腕へ切替可。左腕撃破時はkillEnemyが生存部位へ自動移行し、
     本体撃破時の両腕連動撃破は従来通り */
  ctx.state.targetEnemy = 0;
  ctx.battle.updateTargetMarker(-1);
  ctx.battle.pvLoadRaidImages();
  ctx.battle.pvFitRaidBoss();
  ctx.battle.pvSyncRaidHud();
  if (ctx.phys && typeof ctx.phys.applyAreaBoardTheme === "function") {
    ctx.phys.applyAreaBoardTheme("emergency");
  }
  /* Ver.-81／-82：登場遷移でラスボス専用曲へ切替。再適用時も
     同曲指定（再生中なら継続・頭戻しなし）で確実に bgm_13 へ寄せる。
     Ver.-89直前演出の暗転裏適用（deferBgm）では暗転解除まで
     bgm_13 を先鳴りさせない */
  if (!opts.deferBgm) ctx.audio.setBgm("eclipseBoss");
  return true;
};
ctx.battle.pvApplyRaidBoss = function pvApplyRaidBoss(opts) {
  return ctx.battle.applyRaidBoss("pv", opts);
};

ctx.battle.clearRaidVisual = function clearRaidVisual() {
  var wasMode = ctx.state.raidMode;
  var wasRaid = !!wasMode;
  if (wasMode === "emergency" && ctx.phys &&
      typeof ctx.phys.releaseClearPusherHold === "function") {
    ctx.phys.releaseClearPusherHold(true);
  }
  if (wasMode === "emergency") {
    ctx.battle.clearEmergencyClearFade();
    ctx.battle.hideEmergencyPartBreakNotice();
  }
  ctx.battle.setRaidMode(null);
  var timerEl = document.getElementById("raidTimer");
  if (timerEl) {
    timerEl.hidden = true;
    timerEl.classList.remove("warn", "danger");
  }
  ctx.state.pvRaidManualChargeUntil = 0;
  ctx.state.pvRaidManualUntil = [0, 0, 0];
  var vig = document.getElementById("raidVignette");
  if (vig) vig.hidden = true;
  var fxLayer = document.getElementById("fxLayer");
  if (fxLayer) {
    /* Ver.-88：プール画像は消さず #fxLayer 内非表示保持へ戻す */
    if (ctx.state.pvRaidFxPool) {
      ["claw", "bite"].forEach(function (kind) {
        (ctx.state.pvRaidFxPool[kind] || []).forEach(function (entry) {
          entry.busy = false;
          entry.img.className = "raid-fx-pool-img";
          entry.img.setAttribute("aria-hidden", "true");
          entry.img.style.display = "none";
          fxLayer.appendChild(entry.img);
        });
      });
    }
    fxLayer.querySelectorAll(".raid-impact-fx").forEach(function (n) {
      n.remove();
    });
  }
  var root = document.getElementById("raidBoss");
  if (root) {
    root.hidden = true;
    root.classList.remove("raid-charging", "raid-body-charging");
    root.querySelectorAll(".raid-layer").forEach(function (n) {
      n.classList.remove("raid-attacking", "raid-dead",
        "raid-targeted", "raid-front");
      n.style.transform = "";
    });
    if (root.getAnimations) {
      root.getAnimations({ subtree: true }).forEach(function (a) {
        try { a.cancel(); } catch (err) {}
      });
    }
  }
  var battleEl = document.querySelector(".battle");
  if (battleEl) battleEl.classList.remove("raid-boss");
  /* Ver.-85：左上表示を元のステージ表示へ必ず復元する */
  if (ctx.state.pvRaidPrevBadge != null) {
    var badge = document.getElementById("waveBadge");
    if (badge) badge.innerHTML = ctx.state.pvRaidPrevBadge;
    ctx.state.pvRaidPrevBadge = null;
  }
  /* 緊急／PVレイド解除時に盤面テーマを元の区分（PTM中なら "ptm"、通常戦なら現在エリア）へ確実復帰 */
  if (ctx.phys && typeof ctx.phys.applyAreaBoardTheme === "function" &&
      (wasRaid || (typeof ctx.phys.getCurrentBoardTheme === "function" &&
        ctx.phys.getCurrentBoardTheme() === "emergency"))) {
    var restoreArea = (ctx.state.ptmRun && ctx.state.ptmRun.inBattle)
      ? "ptm"
      : (ctx.save && typeof ctx.save.currentMission === "function" &&
         ctx.save.currentMission() ? ctx.save.currentMission().area : 1);
    ctx.phys.applyAreaBoardTheme(restoreArea);
  }
  /* Ver.-81／-82：解除遷移（true→false）でのみ元のBGMへ安全復帰。
     クリア確定・ゲームオーバー後はクリア曲／メニュー曲を上書きしない */
  /* Ver.-88：討伐クリアBGM継続中（pvKeepClearBgm）は旧BGMへ戻さない */
  if (wasMode === "pv" && ctx.state.screen === "battle" &&
      !ctx.state.battleOver && ctx.state.finishPhase === 0 &&
      !ctx.state.pvKeepClearBgm) {
    ctx.audio.setBgm(ctx.state.pvRaidPrevBgm ||
      ctx.battle.currentBattleBgmId());
    ctx.state.pvRaidPrevBgm = null;
  }
};

/* PV経路の解除は本番緊急ミッション表示を絶対に畳まない */
ctx.battle.pvClearRaidVisual = function pvClearRaidVisual() {
  if (ctx.battle.emergencyRaidActive()) return;
  ctx.battle.clearRaidVisual();
};

ctx.battle.pvShake = function pvShake(amp, ms) {
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp,
    ctx.state.prefersReduced ? Math.min(amp, 0.03) : amp);
  ctx.phys.state.shakeUntil = performance.now() + ms;
  if (ctx.state.prefersReduced) return;
  var app = document.getElementById("app");
  if (app && app.animate) {
    app.animate([
      { transform: "translate(0,0)" },
      { transform: "translate(-6px,3px)" },
      { transform: "translate(5px,-3px)" },
      { transform: "translate(-3px,-2px)" },
      { transform: "translate(0,0)" }
    ], { duration: Math.min(ms, 420), easing: "ease-out" });
  }
};

/* 部位アクションテスト：part 0=左腕引っ掻き／1=本体噛みつき／
   2=右腕引っ掻き。「ゆっくり振り上げ → 頂点ホールド → 一気に
   斜め下へガッ！」＋爪痕／牙エフェクト＋画面揺れ＋専用SE。
   待機アニメ（CSS）へはWAAPI終了後に自然復帰する */
ctx.battle.pvRaidPartAction = function pvRaidPartAction(part) {
  if (!ctx.battle.pvStudioActive() || !ctx.battle.pvRaidActive() ||
      ctx.state.screen !== "battle") return;
  var root = document.getElementById("raidBoss");
  if (!root || root.hidden) return;
  var now = performance.now();
  ctx.state.pvPartBusyUntil = ctx.state.pvPartBusyUntil || [0, 0, 0];
  if (now < ctx.state.pvPartBusyUntil[part]) return;
  /* 実戦攻撃中の部位は骨格駆動を優先し手動で上書きしない */
  var e = ctx.state.enemies[part];
  if (e && e.isAttacking) return;
  var gen = ctx.state.battleGeneration;
  var layer = ctx.battle.pvRaidLayer(part);
  if (!layer) return;
  var dur = 2900; /* 着弾2.60秒＋戻り0.30秒（実戦骨格と同一） */
  ctx.state.pvPartBusyUntil[part] = now + dur;
  ctx.state.pvRaidManualChargeUntil = now + 2600;
  ctx.state.pvRaidManualUntil = ctx.state.pvRaidManualUntil || [0, 0, 0];
  ctx.state.pvRaidManualUntil[part] = now + 2600;
  ctx.battle.pvSyncRaidHud();
  ctx.audio.enemyChargeSound();
  layer.classList.add("raid-attacking");
  if (layer.animate) {
    var frames = [];
    for (var ms = 0; ms <= dur; ms += 100) {
      frames.push({
        transform: ctx.battle.pvRaidAttackTransform(part, ms / 1000, 2.60),
        offset: ms / dur
      });
    }
    var anim = layer.animate(frames, { duration: dur, easing: "linear" });
    var done = function () {
      layer.classList.remove("raid-attacking");
      layer.style.transform = "";
      ctx.battle.pvSyncRaidHud();
    };
    if (anim) { anim.onfinish = done; anim.oncancel = done; }
    else setTimeout(done, dur);
  } else {
    setTimeout(function () {
      layer.classList.remove("raid-attacking");
      layer.style.transform = "";
    }, dur);
  }
  /* Ver.-85：本体は攻撃後半（強襲開始〜戻り）のみ前面強調 */
  if (part === 1) {
    setTimeout(function () {
      if (gen === ctx.state.battleGeneration && ctx.battle.pvRaidActive()) {
        layer.classList.add("raid-front");
      }
    }, 2100);
    setTimeout(function () { layer.classList.remove("raid-front"); }, 2900);
  }
  /* 着弾2.60秒同期：爪痕／牙＋赤フラッシュ＋強揺れ＋重いSE */
  setTimeout(function () {
    if (gen !== ctx.state.battleGeneration || !ctx.battle.pvRaidActive()) return;
    if (ctx.state.pvRaidManualUntil) ctx.state.pvRaidManualUntil[part] = 0;
    ctx.battle.pvRaidImpactFx(part);
    ctx.battle.pvSyncRaidHud();
  }, 2600);
};

/* Ver.-90 PV直前演出（pvStudioActive配下のみ）：「PVバトル開始
   （一枚絵大ボス）」押下と同一タスク内（resetBattle の暗転掃除を
   通過した直後＝initWave末尾）で暗転＋黄色円形EMERGENCY!!
   （#warnFx.emergency-yellow・z39で暗転z38より前面）＋古の戦角笛
   （Ver.-92法螺貝se15・3.76秒、失敗時合成フォールバック）を
   同期開始し、通常敵・ROUND 1 が
   1フレームも描画されないようにする（250ms遅延は廃止。
   DEV_RULES 5.22）。暗転裏で deferBgm 付き pvApplyRaidBoss、
   2100msで暗転解除＋地響き＋bgm_13開始＋FIGHT!!バナー、
   約3050msで正式開始（戦角笛の余韻が着地へ自然に乗る）。
   通常・PTM・既存緊急ミッション・セーブへは一切影響しない
   （devTestActive() 遮断維持）。二重起動ガード＋battleGeneration
   遮断、resetBattle で全フラグ・クラスを掃除する */
ctx.battle.pvRaidIntroSequence = function pvRaidIntroSequence() {
  if (!ctx.battle.pvStudioActive() || ctx.state.pvIntroBusy) return;
  ctx.state.pvIntroBusy = true;
  ctx.state.pvIntroPending = true;
  ctx.state.pvIntroPlayed = false;
  /* 開幕完了タイマー（約2.2秒）に正式開始・バナー消去を先取り
     させない。FIGHT!!保持と beginRound は本演出終端へ委ねる */
  ctx.state.pvIntroBannerHold = true;
  var gen = ctx.state.battleGeneration;
  var alive = function () {
    return gen === ctx.state.battleGeneration &&
      ctx.state.screen === "battle" && !ctx.state.battleOver;
  };
  ctx.state.warnSeqActive = true; // 投入・スキルをロックして演出に集中
  if (ctx.state.comboEl) ctx.state.comboEl.classList.add("warn-hidden");
  /* 同期実行：タイマー遅延なし（押下〜initWaveは同一タスク内で
     途中描画されないため通常敵2体は1フレームも映らない） */
  var fd = document.getElementById("finishDark");
  if (fd) fd.classList.add("pv-instant", "show");
  ctx.audio.warHornSound();
  var warn = document.getElementById("warnFx");
  if (warn) warn.classList.add("emergency-yellow");
  ctx.battle.showWarningFx();
  /* 暗転の裏で大ボス差し替え（bgm_13は暗転解除まで鳴らさない） */
  ctx.battle.pvApplyRaidBoss({ deferBgm: true });
  ctx.battle.battleLater(function () { // 2100ms：暗転解除＋登場
    if (!alive()) return;
    var fd = document.getElementById("finishDark");
    if (fd) fd.classList.remove("show");
    ctx.battle.hideWarningFx();
    var warn = document.getElementById("warnFx");
    if (warn) warn.classList.remove("emergency-yellow");
    ctx.audio.bossLandSound();
    ctx.battle.pvShake(0.09, 520);
    ctx.state.pvIntroDeferBgm = false;
    ctx.audio.setBgm("eclipseBoss"); // bgm_13開始
    /* 直前演出再生時のみ1回消費：EMERGENCY!!二重表示を避けて
       開幕バナーを FIGHT!!／紅蓮の古龍が立ちはだかる！ へ */
    ctx.state.pvIntroPlayed = true;
    ctx.state.pvIntroBannerHold = true;
    ctx.battle.showBattleBanner("FIGHT!!",
      "紅蓮の古龍が立ちはだかる！", false, "bb-emergency");
    ctx.battle.battleLater(function () {
      var fd2 = document.getElementById("finishDark");
      if (fd2) fd2.classList.remove("pv-instant");
    }, 200, true);
  }, 2100, true);
  ctx.battle.battleLater(function () { // 約3050ms：ロック解除・正式開始
    if (!alive()) return;
    ctx.battle.hideBattleBanner();
    ctx.state.warnSeqActive = false;
    ctx.state.pvIntroPending = false;
    ctx.state.pvIntroBusy = false;
    ctx.state.pvIntroBannerHold = false;
    ctx.state.pvIntroPlayed = false; // 1回消費済み
    if (ctx.state.comboEl) {
      ctx.state.comboEl.classList.remove("warn-hidden");
    }
    ctx.battle.beginRound();
    ctx.battle.updateHitComboDisplay(false);
    ctx.battle.flushBallToastQueue();
    ctx.battle.pvSyncHud();
  }, 3050, true);
};

/* 緊急ミッション演出（DEV先行）：擬似クリア（報酬・クリア記録
   経路には絶対に入らない）→ BGM静寂 → 瞬間暗転（約0.12秒）→
   戦角笛SE＆暗転の裏で大ボス差し替え → 暗転解除と同時に赤い
   EMERGENCY!!（#warnFx流用・約2.1秒）→ 地響きと大ボス登場＋
   EMERGENCY MISSION!!バナー → バトル再開。暗転（z38）は
   WARNING（z35）より前面のため順序を厳守する */
ctx.battle.pvEmergencySequence = function pvEmergencySequence() {
  if (!ctx.battle.pvStudioActive() || ctx.state.screen !== "battle" ||
      ctx.state.battleOver || ctx.state.finishPhase > 0 ||
      ctx.state.openingActive || ctx.state.pvEmergencyBusy) return;
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun &&
      ctx.state.ptmRun.inBattle) return;
  ctx.state.pvEmergencyBusy = true;
  var gen = ctx.state.battleGeneration;
  var alive = function () {
    return gen === ctx.state.battleGeneration &&
      ctx.state.screen === "battle" && !ctx.state.battleOver;
  };
  ctx.battle.pvLoadRaidImages(); // 暗転までに取得を始めておく
  ctx.battle.endRound(); // 擬似クリア：計上除外（報酬経路には入らない）
  ctx.battle.cancelAllEnemyAttacks();
  if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs();
  ctx.state.waveTransition = true;
  ctx.state.isWaveTransitioning = true;
  ctx.state.waveTransitionSince = performance.now();
  ctx.state.warnSeqActive = true; // 投入・スキルをロックして演出に集中
  ctx.state.comboEl.classList.add("warn-hidden");
  ctx.battle.showBattleBanner("WAVE CLEAR!", "", false);
  ctx.audio.waveClearSound(false);
  ctx.battle.battleLater(function () { // BGM静寂
    if (!alive()) return;
    ctx.battle.hideBattleBanner();
    ctx.audio.fadeOutBgm(200);
  }, 650, true);
  ctx.battle.battleLater(function () { // 瞬間暗転（約0.12秒）
    if (!alive()) return;
    var fd = document.getElementById("finishDark");
    if (fd) fd.classList.add("pv-instant", "show");
  }, 900, true);
  ctx.battle.battleLater(function () { // 戦角笛＆暗転の裏で差し替え
    if (!alive()) return;
    ctx.audio.warHornSound();
    ctx.battle.pvApplyRaidBoss();
    var badge = document.getElementById("waveBadge");
    if (badge) badge.innerHTML = "EMERGENCY";
  }, 1040, true);
  ctx.battle.battleLater(function () { // 暗転解除と同時にEMERGENCY!!
    if (!alive()) return;
    var fd = document.getElementById("finishDark");
    if (fd) fd.classList.remove("show");
    var warn = document.getElementById("warnFx");
    if (warn) warn.classList.add("emergency");
    ctx.battle.showWarningFx();
    ctx.battle.pvShake(0.06, 650);
    ctx.battle.battleLater(function () {
      var fd2 = document.getElementById("finishDark");
      if (fd2) fd2.classList.remove("pv-instant");
    }, 200, true);
  }, 1500, true);
  ctx.battle.battleLater(function () { // 地響きと大ボス登場＋バナー
    if (!alive()) return;
    ctx.battle.hideWarningFx();
    var warn = document.getElementById("warnFx");
    if (warn) warn.classList.remove("emergency");
    ctx.audio.bossLandSound();
    ctx.battle.pvShake(0.09, 520);
    ctx.battle.showBattleBanner("EMERGENCY MISSION!!",
      "紅蓮の古龍が立ちはだかる！", false, "bb-emergency");
    ctx.audio.setBgm(ctx.battle.finalWaveBgmId());
  }, 3650, true);
  ctx.battle.battleLater(function () { // バトル再開
    if (!alive()) return;
    ctx.battle.hideBattleBanner();
    ctx.state.warnSeqActive = false;
    ctx.state.waveTransition = false;
    ctx.state.isWaveTransitioning = false;
    ctx.state.waveTransitionSince = 0;
    ctx.state.pvEmergencyBusy = false;
    ctx.battle.beginRound();
    ctx.state.comboEl.classList.remove("warn-hidden");
    ctx.battle.updateHitComboDisplay(false);
    ctx.battle.flushBallToastQueue();
    ctx.battle.pvSyncHud();
  }, 4750, true);
};

/* ===== 緊急ミッション本戦リレー（Ver.1.2 Phase 2B） =====
   出撃タップ同一タスクで暗転＋黄色EMERGENCY!!＋se15＋
   clear BGM事前アンロック（5.21/5.22）済みの状態から、
   大ボス登場＆bgm_13 → 仲間3隊前哨カットイン → FIGHT!! →
   決戦120秒へ接続する。前哨進行は battleLater（歯車メニュー
   で pauseBattleTimers により完全停止）で制御し、前哨中は
   warnSeqActive でコイン投入・スキル・敵攻撃をロックする。
   貢献・タイマー・部位HPはメモリのみ（スリープ不保存） */
ctx.battle.syncRaidTimer = function syncRaidTimer() {
  var el = document.getElementById("raidTimer");
  var session = ctx.state.emergencyRaid;
  if (!el) return;
  if (!ctx.battle.emergencyRaidActive() || !session) {
    el.hidden = true;
    return;
  }
  var remain = Math.max(0, session.remain);
  var sec = Math.ceil(remain);
  el.hidden = false;
  el.textContent = Math.floor(sec / 60) + ":" +
    ("0" + (sec % 60)).slice(-2);
  el.classList.toggle("warn", remain <= 30 && remain > 10);
  el.classList.toggle("danger", remain <= 10);
  el.setAttribute("aria-label",
    "決戦残り時間 " + Math.floor(sec / 60) + "分" + (sec % 60) + "秒");
};
/* 前哨1隊の生ダメージ計算（実覚醒のみ・仮覚醒を混ぜない）。
   作戦画面の予想ダメージも同じ関数を使うため、予想と実適用が
   必ず一致する */
ctx.battle.emergencyTeamRawDamage =
function emergencyTeamRawDamage(teamIds, allyMult) {
  var bossElement = (D.EMERGENCY_BOSS || {}).element || "fire";
  return ctx.battle.emergencyAllyRawDamage(
    teamIds,
    function (id) {
      var mon = ctx.save.MONSTERS[id];
      if (!mon) return 0;
      var realAwakened = !!(ctx.save.saveData.awakened &&
        ctx.save.saveData.awakened[id]);
      return ctx.save.effAtk(mon, realAwakened);
    },
    function (id) {
      var mon = ctx.save.MONSTERS[id];
      if (!mon) return 0;
      var chart = (D.ELEMENT_CHART || {})[mon.element] || {};
      return typeof chart[bossElement] === "number"
        ? chart[bossElement] : 1;
    },
    allyMult);
};
ctx.battle.emergencyTeamDamage = function emergencyTeamDamage(teamIdx) {
  var session = ctx.state.emergencyRaid;
  if (!session) return { damage: 0, filled: 0 };
  return ctx.battle.emergencyTeamRawDamage(
    session.assignments[teamIdx], session.allyMult);
};
/* 前哨ダメージを実適用し、実減少量だけ貢献へ計上する。
   各隊1回だけ適用する（タップ早送り・タイマー競合でも二重／
   未適用ゼロ）。前哨で腕を破壊してもBOX・銀コイン・テロップは
   出さず、封印＋本体倍率＋決戦開始時ゲージ+2だけを予約する */
ctx.battle.applyEmergencyVanguardTeam =
function applyEmergencyVanguardTeam(teamIdx) {
  var session = ctx.state.emergencyRaid;
  if (!session || !ctx.battle.emergencyRaidActive()) {
    return { applied: 0, broken: [], filled: 0 };
  }
  if (!session.vanguardApplied) session.vanguardApplied = [false, false, false];
  if (session.vanguardApplied[teamIdx]) {
    var prev = (session.vanguardResults || [])[teamIdx];
    return prev || { applied: 0, broken: [], filled: 0, already: true };
  }
  session.vanguardApplied[teamIdx] = true;
  var calc = ctx.battle.emergencyTeamDamage(teamIdx);
  var floor = session.stats ? session.stats.bodyFloor : 1;
  var target = session.targets ? session.targets[teamIdx] : "left";
  var result = ctx.battle.applyEmergencyAllyDamage(
    ctx.state.enemies, calc.damage, floor, target);
  session.contributions[teamIdx] += result.applied;
  if (!session.pendingGaugeBonus) session.pendingGaugeBonus = [];
  result.broken.forEach(function (idx) {
    ctx.battle.noteEmergencyBrokenArm(idx);
    session.pendingGaugeBonus.push(idx);
    var el = document.getElementById("enemy" + idx);
    if (el) el.classList.add("dead");
  });
  [0, 1, 2].forEach(function (idx) { ctx.battle.updateEnemyUi(idx); });
  ctx.state.targetEnemy = ctx.battle.emergencyInitialTarget();
  ctx.battle.updateTargetMarker(-1);
  ctx.battle.pvSyncRaidHud();
  var out = { applied: result.applied, broken: result.broken,
              filled: calc.filled, rawConsumed: result.rawConsumed };
  if (!session.vanguardResults) session.vanguardResults = [];
  session.vanguardResults[teamIdx] = out;
  return out;
};
/* スキルゲージ+2（全レーン・ストック上限1は chargeLane 側）。
   前哨破壊分は決戦正式開始（beginRound後）にここで付与する */
ctx.battle.grantEmergencyGaugeBonus =
function grantEmergencyGaugeBonus() {
  if (!ctx.battle.emergencyRaidActive() ||
      ctx.battle.emergencyClearCollectionBlocked()) return;
  var R = D.EMERGENCY_RAID || {};
  var gauge = R.partBreakGaugeBonus || 2;
  for (var lane = 0; lane < 5; lane++) {
    for (var g = 0; g < gauge; g++) ctx.battle.chargeLane(lane);
  }
  ctx.battle.updateHud();
};
/* 決戦中プレイヤー自身の腕破壊限定ボーナス：BOX確定＋銀6枚
   （MAX_COINS=160は dropCoin 側チェック・countedゴースト化
   5.28不変）＋スキルゲージ+2。前哨破壊では呼ばない */
ctx.battle.grantEmergencyPartBreakBonus =
function grantEmergencyPartBreakBonus(idx) {
  var session = ctx.state.emergencyRaid;
  if (!ctx.battle.emergencyRaidActive() || !session ||
      session.phase !== "fight" || session.finished ||
      ctx.state.battleOver) return;
  var R = D.EMERGENCY_RAID || {};
  ctx.battle.battleLater(function () {
    if (!ctx.battle.emergencyRaidActive() || ctx.state.battleOver ||
        ctx.battle.emergencyClearCollectionBlocked()) return;
    ctx.battle.dropSkillBox([-1.02, 0, 1.02][idx] || 0, -0.55, 0);
  }, 420);
  ctx.battle.dropEnemyCoins(idx, R.partBreakCoinBonus || 6);
  ctx.battle.grantEmergencyGaugeBonus();
};
/* 部位破壊通知の専用配置：前哨パネル内へ入れず、大ボスHPバー
   3本とパネル上端 max(230px,34dvh) の実測位置から、どちらにも
   重ならないYを選ぶ。隙間が十分ならHPバー直下、狭い端末では
   HPバー直上（大ボス領域）へ置く。決戦中の破壊でも同じ通知を
   短時間だけ出し、討伐・リセット・次隊開始で確実に消す */
ctx.battle.hideEmergencyPartBreakNotice =
function hideEmergencyPartBreakNotice() {
  ctx.state.emergencyPartBreakNoticeToken =
    (ctx.state.emergencyPartBreakNoticeToken || 0) + 1;
  var el = document.getElementById("emergencyPartBreakNotice");
  if (el) {
    el.hidden = true;
    el.classList.remove("show");
  }
};
ctx.battle.showEmergencyPartBreakNotice =
function showEmergencyPartBreakNotice(autoHideMs) {
  var el = document.getElementById("emergencyPartBreakNotice");
  if (!el) return;
  var token = (ctx.state.emergencyPartBreakNoticeToken || 0) + 1;
  ctx.state.emergencyPartBreakNoticeToken = token;
  el.hidden = false;
  el.classList.remove("show");
  var panelTop = Math.max(230, window.innerHeight * 0.34);
  var hud = document.querySelector("#raidBoss .raid-part-1");
  var rect = hud ? hud.getBoundingClientRect() : null;
  var noticeH = Math.max(28, el.offsetHeight || 32);
  var top;
  if (rect && rect.height > 0 &&
      panelTop - rect.bottom >= noticeH + 8) {
    top = rect.bottom + 4;
  } else if (rect && rect.height > 0) {
    top = rect.top - noticeH - 6;
  } else {
    top = panelTop - noticeH - 6;
  }
  el.style.top = Math.max(44, Math.round(top)) + "px";
  void el.offsetWidth;
  el.classList.add("show");
  if (autoHideMs > 0) {
    ctx.battle.battleLater(function () {
      if (ctx.state.emergencyPartBreakNoticeToken === token) {
        ctx.battle.hideEmergencyPartBreakNotice();
      }
    }, autoHideMs, true);
  }
};
/* 総動員リレー突撃（Ver.-105）：大ボス画面のまま相棒丸顔
   （.m-slot非使用5.29）＋隊名・セリフ＋配属最大5体の
   battleSprite勢揃い→斬撃・ボス揺れ・大ポップ・HP減少。
   結果確定前は「突撃中！」とし「ダメージなし」は出さない。
   0体隊は明確にスキップ表示する */
ctx.battle.showEmergencyVanguard =
function showEmergencyVanguard(teamIdx, applied, filled, opts) {
  opts = opts || {};
  var session = ctx.state.emergencyRaid;
  var root = document.getElementById("emergencyVanguard");
  if (!root || !session) return;
  var done = !!opts.done;
  var broken = opts.broken || [];
  var faceEl = document.getElementById("emVanguardFace");
  var nameEl = document.getElementById("emVanguardTeam");
  var speechEl = document.getElementById("emVanguardSpeech");
  var subEl = document.getElementById("emVanguardSub");
  var monsEl = document.getElementById("emVanguardMons");
  var dmgEl = document.getElementById("emVanguardDamage");
  var profile = (session.teamProfiles || [])[teamIdx] || {};
  if (faceEl) {
    faceEl.style.setProperty("--c", profile.faceColor || "#ffca28");
    faceEl.innerHTML = profile.faceImage
      ? '<img draggable="false" src="' + profile.faceImage + '" alt="" style="' +
        'object-position:' + (profile.facePos || "50% 40%") +
        ';transform:scale(' + (profile.faceScale || 2) +
        ');transform-origin:' + (profile.facePos || "50% 40%") + '">'
      : "";
  }
  if (nameEl) nameEl.textContent = session.teamNames[teamIdx] || "";
  if (speechEl) speechEl.textContent = profile.speech || "";
  if (subEl) {
    subEl.textContent = filled <= 0
      ? "配属なしのため見守る…（スキップ）"
      : "総動員リレー突撃！";
  }
  if (done && broken.length) {
    ctx.battle.showEmergencyPartBreakNotice(0);
  } else if (!done || filled <= 0) {
    ctx.battle.hideEmergencyPartBreakNotice();
  }
  if (monsEl) {
    var ids = (session.assignments[teamIdx] || []).filter(function (id) {
      return id && ctx.save.MONSTERS[id];
    }).slice(0, 5);
    monsEl.style.gridTemplateColumns =
      "repeat(" + Math.max(1, ids.length) + ",minmax(0,1fr))";
    monsEl.innerHTML = ids.map(function (id, i) {
      var mon = ctx.save.MONSTERS[id];
      var elem = ctx.save.ELEMENT_INFO[mon.element] || {};
      var nameLen = Array.from(mon.name).length;
      var nameCls = nameLen >= 8 ? " em-name-8"
        : nameLen === 7 ? " em-name-7"
        : nameLen === 6 ? " em-name-long" : "";
      return '<span class="em-vg-mon" style="--c:' +
        (elem.color || "#888") + ';animation-delay:' + (i * 70) + 'ms">' +
        '<img draggable="false" src="' + mon.battleSprite + '" alt="">' +
        '<span class="em-vg-mon-name' + nameCls + '">' +
        String(mon.name).replace(/&/g, "&amp;").replace(/</g, "&lt;") +
        '</span></span>';
    }).join("");
  }
  if (dmgEl) {
    dmgEl.textContent = filled <= 0 ? "スキップ"
      : !done ? "突撃中！"
      : ctx.battle.fmtNum(applied || 0) + " ダメージ！";
    dmgEl.classList.toggle("done", done && filled > 0);
  }
  root.hidden = false;
  root.classList.remove("play", "hit");
  void root.offsetWidth;
  root.classList.add("play");
  if (done && filled > 0) root.classList.add("hit");
};
ctx.battle.hideEmergencyVanguard = function hideEmergencyVanguard() {
  ctx.battle.hideEmergencyPartBreakNotice();
  var root = document.getElementById("emergencyVanguard");
  if (root) {
    root.hidden = true;
    root.classList.remove("play", "hit");
  }
  var session = ctx.state.emergencyRaid;
  if (session) session.vanguardAdvance = null;
};
/* 総動員タップ早送り結線：innerだけ pointer-events:auto とし、
   歯車ボタン（topbar）を塞がない。適用1回保証は runTeam 側 */
(function () {
  var inner = document.getElementById("emVanguardInner");
  if (!inner) return;
  inner.addEventListener("pointerdown", function (e) {
    var session = ctx.state.emergencyRaid;
    if (!session || !ctx.battle.emergencyRaidActive() ||
        session.phase !== "vanguard" ||
        typeof session.vanguardAdvance !== "function") return;
    e.preventDefault();
    e.stopPropagation();
    session.vanguardAdvance();
  });
})();
/* 直前演出〜前哨〜FIGHT の接続。暗転・黄色EMERGENCY!!・se15・
   BGMアンロックは出撃タップ同一タスクで開始済み（ui側）。
   開幕コインは deferOpening で空盤面のまま前哨を終え、
   FIGHT!!同時 startOpeningSetup→開幕完了接続で正式開始する */
ctx.battle.emergencyRaidIntroSequence =
function emergencyRaidIntroSequence() {
  var session = ctx.state.emergencyRaid;
  if (!session || !ctx.battle.emergencyRaidActive()) return;
  var gen = ctx.state.battleGeneration;
  var alive = function () {
    return gen === ctx.state.battleGeneration &&
      ctx.state.screen === "battle" && !ctx.state.battleOver &&
      ctx.battle.emergencyRaidActive() &&
      ctx.state.emergencyRaid === session;
  };
  session.phase = "intro";
  ctx.battle.clearActiveBuffsAndSkillTimers({
    clearStock: true, resetPusherBlend: true
  });
  if (ctx.state.toastEl) ctx.state.toastEl.classList.remove("show");
  ctx.state.warnSeqActive = true; // 前哨終了まで投入・スキルをロック
  ctx.state.pvIntroBannerHold = true; // 開幕完了で正式開始させない
  if (ctx.state.comboEl) ctx.state.comboEl.classList.add("warn-hidden");
  ctx.battle.syncRaidTimer();
  var startFight = function () {
    if (!alive()) return;
    ctx.battle.hideEmergencyVanguard();
    session.phase = "opening"; // 開幕中はタイマー停止・カウント除外
    ctx.state.targetEnemy = ctx.battle.emergencyInitialTarget();
    ctx.battle.updateTargetMarker(-1);
    ctx.battle.startOpeningSetup(function () {
      if (!alive() || session.openingDone) return;
      session.openingDone = true;
      session.phase = "fight";
      ctx.battle.hideBattleBanner();
      ctx.state.warnSeqActive = false;
      ctx.state.pvIntroBannerHold = false;
      if (ctx.state.comboEl) {
        ctx.state.comboEl.classList.remove("warn-hidden");
      }
      ctx.state.targetEnemy = ctx.battle.emergencyInitialTarget();
      ctx.battle.updateTargetMarker(-1);
      ctx.battle.markEmergencyBodyHpBonusesSkipped(session);
      ctx.battle.beginRound(); // 決戦正式開始＝120秒計測開始
      ctx.battle.updateHitComboDisplay(false);
      ctx.battle.flushBallToastQueue();
      ctx.battle.syncRaidTimer();
      /* 前哨破壊はゲージ+2/腕のみ（BOX・銀6枚なし） */
      var pending = (session.pendingGaugeBonus || []).splice(0);
      pending.forEach(function () {
        ctx.battle.grantEmergencyGaugeBonus();
      });
    });
    /* startOpeningSetup の hideBattleBanner より後にFIGHT!!を出す */
    ctx.battle.showBattleBanner("FIGHT!!",
      "制限時間内に紅蓮の古龍を討伐せよ！", false, "bb-emergency");
  };
  var cancelTimer = function (entry) {
    if (!entry) return;
    if (entry.id) clearTimeout(entry.id);
    var i = ctx.state.battleTimers.indexOf(entry);
    if (i >= 0) ctx.state.battleTimers.splice(i, 1);
  };
  var runTeam = function (teamIdx) {
    if (!alive()) return;
    if (teamIdx >= 3) { startFight(); return; }
    session.phase = "vanguard";
    var calc = ctx.battle.emergencyTeamDamage(teamIdx);
    var state = { teamIdx: teamIdx, filled: calc.filled,
                  appliedDone: false, advancing: false, timers: [] };
    session.vanguardState = state;
    var schedule = function (fn, ms) {
      var entry = ctx.battle.battleLater(fn, ms, true);
      state.timers.push(entry);
      return entry;
    };
    var next = function () {
      if (state.advancing || !alive()) return;
      state.advancing = true;
      state.timers.forEach(cancelTimer);
      ctx.battle.hideEmergencyVanguard();
      runTeam(teamIdx + 1);
    };
    var applyOnce = function () {
      if (state.appliedDone || !alive()) return null;
      state.appliedDone = true;
      var result = ctx.battle.applyEmergencyVanguardTeam(teamIdx);
      ctx.battle.showEmergencyVanguard(
        teamIdx, result.applied, result.filled,
        { done: true, broken: result.broken });
      ctx.battle.pvShake(result.broken.length ? 0.14 : 0.08, 460);
      if (typeof ctx.audio.allyVanguardDamageSound === "function") {
        ctx.audio.allyVanguardDamageSound(teamIdx);
      }
      return result;
    };
    /* タップ早送り：突撃中なら即適用して結果表示、結果表示中／
       0体スキップ中なら次隊へ。各隊の適用は applyOnce＋
       vanguardApplied の二重ガードで必ず1回だけ */
    session.vanguardAdvance = function () {
      if (!alive() || state.advancing) return;
      if (typeof ctx.ui.isMenuModalOpen === "function" &&
          ctx.ui.isMenuModalOpen()) return; // 歯車中は凍結
      if (calc.filled <= 0 || state.appliedDone) { next(); return; }
      state.timers.forEach(cancelTimer);
      state.timers.length = 0;
      applyOnce();
      schedule(next, 520);
    };
    if (calc.filled === 0) {
      ctx.battle.showEmergencyVanguard(teamIdx, 0, 0, { done: true });
      ctx.audio.skillSound();
      schedule(next, 520);
      return;
    }
    ctx.battle.showEmergencyVanguard(teamIdx, 0, calc.filled);
    ctx.audio.cutinSound();
    schedule(function () {
      if (!alive()) return;
      applyOnce();
    }, 620);
    schedule(next, 1550);
  };
  ctx.battle.battleLater(function () { // 登場：暗転解除＋bgm_13
    if (!alive()) return;
    var fd = document.getElementById("finishDark");
    if (fd) fd.classList.remove("show");
    ctx.battle.hideWarningFx();
    var warn = document.getElementById("warnFx");
    if (warn) warn.classList.remove("emergency-yellow");
    ctx.audio.bossLandSound();
    ctx.battle.pvShake(0.09, 520);
    ctx.audio.setBgm("eclipseBoss"); // bgm_13開始
    ctx.battle.showBattleBanner("EMERGENCY MISSION!!",
      "紅蓮の古龍 Lv" + session.lv + " が立ちはだかる！",
      false, "bb-emergency");
    ctx.battle.battleLater(function () {
      var fd2 = document.getElementById("finishDark");
      if (fd2) fd2.classList.remove("pv-instant");
    }, 200, true);
    ctx.battle.battleLater(function () {
      if (!alive()) return;
      ctx.battle.hideBattleBanner();
      if (session.skipVanguard) {
        /* 検証フック：演出だけ省略し、ダメージ・貢献は実適用 */
        for (var ti = 0; ti < 3; ti++) {
          ctx.battle.applyEmergencyVanguardTeam(ti);
        }
        startFight();
      } else {
        runTeam(0);
      }
    }, 1050, true);
  }, 2100, true);
};
/* 決戦120秒タイマー：dt積算で残りを保持し、歯車一時停止・
   前哨カットイン・敵攻撃ロック・開幕・カットイン中は停止する。
   0秒で投入二重ガード（waveTransition＋battleOver）のうえ失敗。
   同フレームで本体HP0なら勝利優先 */
ctx.battle.updateEmergencyRaidTimer =
function updateEmergencyRaidTimer(dt) {
  var session = ctx.state.emergencyRaid;
  if (!session || !ctx.battle.emergencyRaidActive()) return;
  if (session.phase !== "fight" || session.finished) return;
  if (ctx.state.screen !== "battle" || ctx.state.battleOver ||
      ctx.state.waveTransition || ctx.state.warnSeqActive ||
      ctx.state.openingActive || ctx.state.cutinActive || ctx.state.enemyCutinActive ||
      ctx.state.overlayScreenOpen || ctx.state.sleepPaused ||
      ctx.state.ptmTutorialPause ||
      (typeof ctx.ui.isMenuModalOpen === "function" &&
       ctx.ui.isMenuModalOpen()) ||
      ctx.battle.enemyAttackLockActive()) return;
  session.remain = Math.max(0, session.remain - dt);
  ctx.battle.syncRaidTimer();
  if (session.remain > 0) return;
  var body = ctx.state.enemies[1];
  if (body && body.hp <= 0) {
    ctx.battle.finishRaid("emergency", "win"); // 勝利優先
  } else {
    ctx.battle.finishRaid("emergency", "timeout");
  }
};
/* 終了処理の分岐（相互不干渉）：PVは既存 beginWaveClear の
   1R完結ホーム復帰が正で、ここでは一切触らない。本番は
   結果を1回だけ反映し、専用リザルトへ接続する */
ctx.battle.finishRaid = function finishRaid(mode, result) {
  if (mode === "pv") return false; // PV隔離：既存経路が担当
  if (mode !== "emergency") return false;
  var session = ctx.state.emergencyRaid;
  if (!session || !ctx.battle.emergencyRaidActive()) return false;
  if (session.finished) return false; // 結果1回更新ガード
  var body = ctx.state.enemies[1];
  if (result !== "win" && body && body.hp <= 0) result = "win";
  session.finished = true;
  ctx.battle.clearEmergencyClearFade(); // 敗北・リタイア含め黒幕残留なし
  session.phase = "finished";
  session.result = result;
  session.clearCollectionBlocked = result === "win";
  var reward = result === "win"
    ? ctx.battle.emergencyReward(session.lv,
        ctx.battle.emergencyBrokenArmCount(session))
    : { base: 0, part: 0, total: 0, brokenArms: 0 };
  session.rewardBase = reward.base;
  session.rewardPart = reward.part;
  session.rewardTotal = reward.total;
  session.rewardBrokenArms = reward.brokenArms;
  session.rewardSpawned = session.rewardSpawned || 0;
  session.rewardVisualCollected =
    session.rewardVisualCollected || 0;
  session.rewardVisualLost = session.rewardVisualLost || 0;
  session.rewardVisualTotal = 0;
  session.rewardVisualSpawned = 0;
  session.rewardAbsorbed = 0;
  session.rewardAbsorbedDone = false;
  var gen = ctx.state.battleGeneration;
  /* 終了確定の瞬間に●敵の攻撃中ピル・ダメージ数字・バフ・
     カード残秒を消す。勝利時は通常回収遮断を先に立て、遅延銀・
     BOX・珠を止めて盤面を一掃し、プッシャーを最奥へ引いて
     固定する。 */
  ctx.battle.clearEmergencyClearNoise();
  ctx.battle.clearActiveBuffsAndSkillTimers({ clearStock: true });
  ctx.battle.cancelCoinRain();
  ctx.state.pendingBonusCoins = 0;
  ctx.state.pendingBallColors = [];
  var clearHoldSec = 0;
  if (result === "win") {
    ctx.phys.clearBoardBodiesForClear();
    clearHoldSec = ctx.phys.startClearPusherHold();
    session.clearPusherHoldSec = clearHoldSec;
  }
  /* 結果反映（active/lv/回収銀コイン）は ui 側で1回だけ。
     検証中は emergencyDevOverride のみ・本セーブ不書込（5.32） */
  if (typeof ctx.ui.applyEmergencyRaidResult === "function") {
    ctx.ui.applyEmergencyRaidResult(session, result);
  }
  ctx.battle.endRound();
  ctx.battle.cancelAllEnemyAttacks();
  ctx.battle.clearEmergencyClearNoise();
  if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs();
  ctx.state.waveTransition = true; // 投入二重ガード①
  ctx.state.isWaveTransitioning = true;
  ctx.state.waveTransitionSince = performance.now();
  ctx.state.battleOver = true; // 投入二重ガード②
  ctx.state.warnSeqActive = false;
  ctx.state.pvIntroBannerHold = false;
  ctx.battle.hideEmergencyVanguard();
  ctx.state.hitCombo = 0; ctx.state.hitComboRemain = 0;
  if (ctx.state.comboEl) {
    ctx.state.comboEl.classList.remove("show", "warn-hidden");
  }
  ctx.battle.syncRaidTimer();
  var showResult = function () {
    if (gen !== ctx.state.battleGeneration) return;
    ctx.battle.absorbEmergencyReward(session);
    if (typeof ctx.ui.showEmergencyResult === "function") {
      ctx.ui.showEmergencyResult(session, result);
    }
    ctx.battle.clearEmergencyClearFade();
  };
  /* 勝利時だけ、完全暗転（黒100%）の裏でリザルトDOMを準備する。
     ここへ入る時点でフェードアウト0.48秒が完了しているため、
     リザルトが暗転前に先行表示されることはない。盤面掃除と
     プッシャー最奥固定解除も真っ暗な間に済ませる。 */
  var prepareWinResultBehindBlack = function () {
    if (gen !== ctx.state.battleGeneration) return false;
    ctx.battle.hideBattleBanner();
    ctx.battle.stopClearSparkles(true);
    ctx.battle.absorbEmergencyReward(session);
    if (typeof ctx.phys.clearBoardBodiesForClear === "function") {
      ctx.phys.clearBoardBodiesForClear();
    }
    ctx.phys.releaseClearPusherHold(false);
    if (typeof ctx.ui.showEmergencyResult === "function") {
      ctx.ui.showEmergencyResult(session, result);
    }
    return true;
  };
  if (result === "win") {
    /* 見出しは最初から上部へ置き、盤面中央を隠さない。
       最奥到達後に翠龍貨を約0.8〜1.1秒雨のように降らせ、
       シャワー開始から3.30秒（山積み鑑賞約1.4〜1.5秒）で
       純黒フェードアウトへ入る。0.48秒で黒100%→0.25秒
       ホールド（裏でリザルト準備）→0.28秒で明ける直列遷移。 */
    ctx.state.targetEnemy = -1;
    ctx.battle.updateTargetMarker(-1);
    ctx.battle.pvSyncRaidHud();
    ctx.audio.fadeOutBgm(250);
    ctx.audio.preloadClearBgm();
    ctx.battle.spawnFinishFlash(1);
    var rainStartDelayMs = Math.round(clearHoldSec * 1000) + 50;
    var clearTiming = ctx.battle.EMERGENCY_CLEAR_TIMING;
    session.clearRainStartDelayMs = rainStartDelayMs;
    session.clearDarkStartDelayMs =
      rainStartDelayMs + clearTiming.rainToDarkMs;
    ctx.battle.startEmergencyRewardRain(session, gen,
      rainStartDelayMs);
    ctx.battle.battleLater(function () {
      if (gen !== ctx.state.battleGeneration) return;
      if (!ctx.audio.playSample("se10", 1.0)) {
        ctx.audio.waveClearSound(true);
      }
      ctx.audio.scheduleBgm("clear", 500); // bgm_05
      ctx.battle.showBattleBanner("MISSION COMPLETE!!",
        "紅蓮の古龍を討伐した！", false,
        "bb-emergency-clear bb-docked bb-emergency-clear-top");
      ctx.battle.startClearSparkles();
    }, 180, true);
    ctx.battle.battleLater(function () {
      if (gen !== ctx.state.battleGeneration) return;
      var banner = document.getElementById("battleBanner");
      if (banner) banner.classList.add("bb-fading");
      ctx.battle.stopClearSparkles(false);
      var fd = document.getElementById("finishDark");
      if (fd) {
        fd.classList.remove("emergency-clear-reveal");
        fd.classList.add("emergency-clear-black");
        void fd.offsetWidth; // opacity 0から0.48秒で純黒へ
        fd.classList.add("show");
      }
      /* フェードアウト完了（黒100%）後にだけ準備へ進む */
      ctx.battle.battleLater(function () {
        if (gen !== ctx.state.battleGeneration) return;
        if (!prepareWinResultBehindBlack()) return;
        /* 黒100%ホールド：透けゼロのまま一呼吸置く */
        ctx.battle.battleLater(function () {
          if (gen !== ctx.state.battleGeneration) return;
          var veil = document.getElementById("finishDark");
          if (veil) {
            veil.classList.add("emergency-clear-reveal");
            void veil.offsetWidth; // 0.28秒へ切替えてから明ける
            veil.classList.remove("show");
          }
          ctx.battle.battleLater(function () {
            if (gen === ctx.state.battleGeneration) {
              ctx.battle.clearEmergencyClearFade();
            }
          }, clearTiming.revealMs, true);
        }, clearTiming.blackHoldMs, true);
      }, clearTiming.fadeOutMs, true);
    }, session.clearDarkStartDelayMs, true);
  } else {
    ctx.audio.fadeOutBgm(250);
    ctx.audio.preloadClearBgm();
    ctx.battle.showBattleBanner("討伐失敗…",
      result === "retire" ? "リタイアしました"
        : result === "timeout" ? "制限時間切れ…"
        : "力尽きてしまった…", false, "bb-emergency");
    ctx.battle.battleLater(function () {
      if (gen !== ctx.state.battleGeneration) return;
      ctx.battle.hideBattleBanner();
      ctx.audio.scheduleBgm("clear", 200); // リザルト曲 bgm_05
      showResult();
    }, result === "retire" ? 700 : 1500, true);
  }
  return true;
};

/* 撮り直し：同ステージを再開始し、開幕完了後に緊急ミッション
   演出を自動再生する（何度でも撮り直せる） */
ctx.battle.pvRetake = function pvRetake() {
  if (!ctx.battle.pvStudioActive()) return;
  ctx.state.pvRaidPending = false;
  ctx.state.pvEmergencyBusy = false;
  ctx.ui.startMissionNow(ctx.state.currentMissionIndex);
  var gen = ctx.state.battleGeneration;
  var tries = 0;
  var wait = function () {
    tries++;
    if (gen !== ctx.state.battleGeneration || tries > 60) return;
    var menuOpen = typeof ctx.ui.isMenuModalOpen === "function" &&
      ctx.ui.isMenuModalOpen();
    if (!menuOpen && !ctx.state.openingActive &&
        ctx.state.screen === "battle" && !ctx.state.battleOver) {
      ctx.battle.pvEmergencySequence();
      return;
    }
    setTimeout(wait, 300);
  };
  setTimeout(wait, 600);
};

/* ===== 9:16特大カットイン（Ver.2026-12-29-80・PV専用） =====
   動画編集でそのまま差し込める全画面サイズの特大スキルカットイン。
   通常プレイのカットイン（#cutin／playCutin）には一切触れず、
   専用オーバーレイ #pvCutin で別再生する。入口は pvStudioActive()
   （ENABLE_DEV_TAB && pvStudio＝devTestActive() 保護下）のみで、
   公開版（ENABLE_DEV_TAB=false）ではボタン無効＋ここでも早期return
   するため挙動・セーブへ影響しない。
   構成：開始前 約0.3秒の黒暗転（切り出し余白）→ 本編 約1.2秒 →
   終了後 約0.3秒の黒暗転 → 自動復帰。5体連続再生は各キャラ間に
   約0.5秒の黒暗転を挟む。再生中タップ／Escで即キャンセル復帰。
   立ち絵・スキル名・属性色は既存定義（MONSTERS の battleSprite／
   skillName、大海震=水・獄炎引力=炎の演出色上書き）をそのまま使う。
   音は本編開始で既存カットインSE（cutinSound）、プレートが決まる
   約0.82秒地点でスキル別SE（skillSeByEffect）を重ねる。
   バトル中は overlayScreenOpen を立てて物理・敵カウント・PTM
   タイマーを凍結し（終了／キャンセル時に元の値へ復元）、撮影素材へ
   バトル進行音が混ざらないようにする */
var PV_CUTIN_ORDER = ["light_sr", "helberos", "krakes", "dark_sr", "water_sr"];
var PV_CUTIN_MAIN_MS = 1200;   // 本編 約1.2秒（1.1〜1.3秒帯）
var PV_CUTIN_EDGE_MS = 300;    // 前後の黒暗転 約0.3秒
var PV_CUTIN_GAP_MS = 500;     // 連続再生のキャラ間 黒暗転 約0.5秒
ctx.state.pvCutinToken = 0;
ctx.state.pvCutinTimers = [];
ctx.state.pvCutinPrevOverlay = false;

ctx.battle.pvCutinLater = function pvCutinLater(token, fn, ms) {
  var t = setTimeout(function () {
    if (token !== ctx.state.pvCutinToken) return;
    fn();
  }, ms);
  ctx.state.pvCutinTimers.push(t);
  return t;
};

/* 黒暗転フェーズ：オーバーレイは出したまま中身だけ消す */
ctx.battle.pvCutinBlack = function pvCutinBlack() {
  var root = document.getElementById("pvCutin");
  if (!root) return;
  root.classList.remove("play", "el-fire", "el-water", "el-wood",
    "el-light", "el-dark");
  root.classList.add("black");
};

/* 本編1体分：立ち絵・名前・スキル名・属性色を差し替えて再生 */
ctx.battle.pvCutinShow = function pvCutinShow(token, monId) {
  var root = document.getElementById("pvCutin");
  var mon = D.MONSTERS[monId];
  if (!root || !mon) return;
  var img = document.getElementById("pvCutinImg");
  if (img) {
    img.src = mon.battleSprite; // ゲーム本体の公式透過立ち絵そのまま
    img.alt = mon.name + " " + mon.skillName;
  }
  document.getElementById("pvCutinName").textContent = mon.name;
  document.getElementById("pvCutinRarity").textContent =
    ctx.save.rarityLabel(mon);
  document.getElementById("pvCutinSkillName").textContent = mon.skillName;
  root.style.setProperty("--pv-ci-dur", PV_CUTIN_MAIN_MS + "ms");
  root.classList.remove("black", "play", "el-fire", "el-water",
    "el-wood", "el-light", "el-dark");
  void root.offsetWidth; // CSSアニメーションを最初から再生する
  /* 演出色は通常カットインと同一規則（大海震=水・獄炎引力=炎） */
  var el = mon.effect === "seaQuake" ? "water"
    : mon.effect === "magnet" ? "fire" : mon.element;
  root.classList.add("el-" + el, "play");
  ctx.audio.cutinSound(); // 出現の瞬間に既存スキル発動SE
  ctx.battle.pvCutinLater(token, function () {
    if (typeof ctx.audio.skillSeByEffect === "function") {
      ctx.audio.skillSeByEffect(mon.effect); // スキル別SEを重ねる
    }
  }, 820);
};

/* 終了／キャンセル共通の復帰処理（トークンで古いタイマーを無効化） */
ctx.battle.pvCutinStop = function pvCutinStop() {
  ctx.state.pvCutinToken++;
  ctx.state.pvCutinTimers.forEach(function (t) { clearTimeout(t); });
  ctx.state.pvCutinTimers = [];
  var wasPlaying = !!ctx.state.pvCutinPlaying;
  ctx.state.pvCutinPlaying = false;
  var root = document.getElementById("pvCutin");
  if (root) {
    root.hidden = true;
    root.classList.remove("black", "play", "el-fire", "el-water",
      "el-wood", "el-light", "el-dark");
  }
  if (wasPlaying) {
    ctx.state.overlayScreenOpen = !!ctx.state.pvCutinPrevOverlay;
  }
  ctx.battle.pvSyncHud();
};

/* 再生入口：id はモンスターID、"all" は5体を規定順で連続再生 */
ctx.battle.pvPlayCutin = function pvPlayCutin(id) {
  if (!ctx.battle.pvStudioActive()) return false;
  if (ctx.state.pvCutinPlaying) return false;
  var ids = id === "all" ? PV_CUTIN_ORDER.slice()
    : PV_CUTIN_ORDER.indexOf(id) >= 0 ? [id] : null;
  if (!ids) return false;
  var root = document.getElementById("pvCutin");
  if (!root) return false;
  /* 立ち絵を先読みして本編開始時の読み込み待ちをなくす */
  ids.forEach(function (mid) {
    var mon = D.MONSTERS[mid];
    if (mon) { var pre = new Image(); pre.src = mon.battleSprite; }
  });
  ctx.state.pvCutinPlaying = true;
  ctx.state.pvCutinPrevOverlay = !!ctx.state.overlayScreenOpen;
  ctx.state.overlayScreenOpen = true; // バトル進行を凍結（復帰時に戻す）
  var token = ++ctx.state.pvCutinToken;
  root.hidden = false;
  ctx.battle.pvCutinBlack(); // 開始前 約0.3秒の黒暗転（余白）
  var at = PV_CUTIN_EDGE_MS;
  ids.forEach(function (mid, i) {
    if (i > 0) {
      ctx.battle.pvCutinLater(token, function () {
        ctx.battle.pvCutinBlack(); // キャラ間 約0.5秒の黒暗転
      }, at);
      at += PV_CUTIN_GAP_MS;
    }
    (function (m, startAt) {
      ctx.battle.pvCutinLater(token, function () {
        ctx.battle.pvCutinShow(token, m);
      }, startAt);
    })(mid, at);
    at += PV_CUTIN_MAIN_MS;
  });
  ctx.battle.pvCutinLater(token, function () {
    ctx.battle.pvCutinBlack(); // 終了後 約0.3秒の黒暗転
  }, at);
  ctx.battle.pvCutinLater(token, function () {
    ctx.battle.pvCutinStop(); // スタジオ画面へ自動復帰
  }, at + PV_CUTIN_EDGE_MS);
  return true;
};

/* 再生中タップ／Escで即キャンセル復帰（オーバーレイ表示中のみ有効） */
(function () {
  var root = document.getElementById("pvCutin");
  if (root) {
    root.addEventListener("pointerdown", function (e) {
      if (!ctx.state.pvCutinPlaying) return;
      e.preventDefault();
      e.stopPropagation();
      ctx.battle.pvCutinStop();
    });
  }
  document.addEventListener("keydown", function (e) {
    if (!ctx.state.pvCutinPlaying) return;
    if (e.key === "Escape" || e.key === "Esc") {
      e.preventDefault();
      ctx.battle.pvCutinStop();
    }
  }, true);
})();

/* PV HUDの表示同期：スタジオON＋バトル中だけ出し、HUD非表示時は
   パネルとDEVバッジを隠して極小復帰ドットだけ残す */
ctx.battle.pvSyncHud = function pvSyncHud() {
  var hud = document.getElementById("pvHud");
  var dot = document.getElementById("pvDot");
  var on = ctx.battle.pvStudioActive() && ctx.state.screen === "battle";
  if (hud) hud.hidden = !on;
  if (dot) dot.hidden = !(on && ctx.state.pvHudHidden);
  document.body.classList.toggle("pv-hud-hidden",
    !!(on && ctx.state.pvHudHidden));
  [["pvCoinBtn", ctx.state.pvCoinRefill],
   ["pvKakashiBtn", ctx.state.pvKakashi],
   ["pvSkillBtn", ctx.state.pvSkillLoop],
   ["pvAutoBtn", ctx.state.pvAutoDemo]].forEach(function (pair) {
    var b = document.getElementById(pair[0]);
    if (!b) return;
    b.classList.toggle("on", !!pair[1]);
    b.setAttribute("aria-pressed", pair[1] ? "true" : "false");
  });
};

/* 撮影中ギミックの定期処理（300ms）：コイン自動補充（目標帯
   80〜110枚を下回る間 dropCoin(x,true) で1枚ずつ・上限160
   張り付き回避・physics直接呼出なし）／スキル即チャージ連発
   （addStockで再チャージ・カットイン約1秒間隔の制約は維持）／
   部位アクション自動デモ。歯車メニュー・スリープ・演出中は止める */
ctx.battle.pvTick = function pvTick() {
  if (!ctx.data.ENABLE_DEV_TAB) return;
  ctx.battle.pvSyncHud();
  var root = document.getElementById("raidBoss");
  var menuOpen = typeof ctx.ui.isMenuModalOpen === "function" &&
    ctx.ui.isMenuModalOpen();
  if (root && root.getAnimations) {
    root.getAnimations({ subtree: true }).forEach(function (a) {
      try {
        if (menuOpen || ctx.state.sleepPaused) a.pause(); else a.play();
      } catch (err) {}
    });
  }
  if (!ctx.battle.pvStudioActive() || ctx.state.screen !== "battle" ||
      menuOpen || ctx.state.sleepPaused || ctx.state.battleOver ||
      ctx.state.pvCutinPlaying ||
      ctx.state.finishPhase > 0) return;
  if (ctx.state.pvCoinRefill && !ctx.state.openingActive &&
      !ctx.state.warnSeqActive && !ctx.state.waveTransition &&
      !ctx.state.cutinActive && !ctx.state.enemyCutinActive) {
    var coinCount = ctx.phys.bodies.filter(function (b) {
      return b.kind === "coin";
    }).length + (ctx.state.pendingRainCoins || 0);
    if (coinCount < 95) {
      ctx.battle.dropCoin(-2.2 + Math.random() * 4.4, true);
    }
  }
  if (ctx.state.pvSkillLoop) {
    var changed = false;
    for (var i = 0; i < 5; i++) {
      if (ctx.battle.addStock(i)) changed = true;
    }
    if (changed) ctx.battle.updateHud();
  }
  if (ctx.state.pvAutoDemo && ctx.battle.pvRaidActive() &&
      !ctx.state.warnSeqActive && !ctx.state.waveTransition) {
    var now = performance.now();
    if (now >= (ctx.state.pvAutoNextAt || 0)) {
      ctx.state.pvAutoPart = ((ctx.state.pvAutoPart || 0) + 1) % 3;
      /* 左腕→噛みつき→右腕→噛みつき…の順で見せる */
      var order = [0, 1, 2, 1];
      ctx.state.pvAutoStep = ((ctx.state.pvAutoStep || 0) + 1) % 4;
      ctx.battle.pvRaidPartAction(order[ctx.state.pvAutoStep]);
      ctx.state.pvAutoNextAt = now + 1750;
    }
  }
};
setInterval(function () {
  try { ctx.battle.pvTick(); } catch (err) {}
}, 300);
window.addEventListener("resize", function () {
  if (ctx.battle.raidActive()) ctx.battle.pvFitRaidBoss();
});

ctx.battle.resetBattle = function resetBattle(keepBgm) {
  ctx.battle.endRound(); // 新バトルは開幕配置完了まで計上しない（未消化攻撃も破棄）
  if (typeof ctx.battle.cancelEnemyCutin === "function") ctx.battle.cancelEnemyCutin();
  ctx.state.pendingArea58Gimmick = null;
  ctx.battle.clearTreasurePop(); // お宝発見ポップを残さない
  ctx.state.battleGeneration++;
  ctx.battle.cancelAllEnemyAttacks(); // 攻撃モーション・飛翔弾・残像を即破棄（投入ロックも解除）
  ctx.battle.clearBattleTimers();
  ctx.state.battleOver = false;
  ctx.battle.preloadBossWarning(); // ボス突入エンブレムを先読み
  // 保持ボールはステージ単位。リトライ／リセットで0に戻る
  // （ゲームオーバー時は開封できず、そのまま失われる）
  ctx.state.heldBallColors = [];
  ctx.state.skillBoxDryKills = 0;
  ctx.state.pendingBallColors = []; ctx.state.pendingBonusCoins = 0; ctx.state.waveClearHealApplied = false;
  ctx.battle.updateBallHud(false);
  ctx.battle.clearBallToastQueue(); // 保留中の通知バナーも破棄する
  ctx.state.finishPhase = 0; ctx.state.isStageClearing = false; ctx.state.finishMode = null;
  var collectSkip = document.getElementById("ptmCollectSkipBtn");
  if (collectSkip) collectSkip.hidden = true; // PTM回収ボタンは通常へ残さない
  ctx.state.finishCollectionFinalized = false;
  ctx.state.isWaveTransitioning = false; ctx.state.waveTransitionSince = 0; ctx.state.allDownSince = 0;
  ctx.state.finishSeMuted = false; // 全回収フィニッシュを解除
  ctx.state.finishSweepAt = 0; ctx.state.finishEmptyAt = 0;
  ctx.battle.stopClearSparkles(true); // キラキラ光粒・トドメの光も残さない
  ctx.state.warnSeqActive = false; ctx.battle.hideWarningFx(); ctx.battle.clearBallGetPop(); // WARNING演出も解除
  /* Ver.-89直前演出の中断掃除（pvIntroArmed は initWave が消費する
     ためここでは消さない。開始済み演出のフラグは完全掃除） */
  /* 本番緊急ミッション開始（emergencyRaidPending）以外の
     resetBattle では残留セッション・タイマーを畳む */
  if (!ctx.state.emergencyRaidPending) {
    ctx.state.emergencyRaid = null;
    var raidTimerEl = document.getElementById("raidTimer");
    if (raidTimerEl) raidTimerEl.hidden = true;
    var vanguardEl = document.getElementById("emergencyVanguard");
    if (vanguardEl) vanguardEl.hidden = true;
  }
  ctx.state.pvIntroPending = false; ctx.state.pvIntroBusy = false;
  ctx.state.pvIntroPlayed = false; ctx.state.pvIntroBannerHold = false;
  if (!ctx.state.pvIntroArmed) ctx.state.pvIntroDeferBgm = false;
  ctx.state.comboEl.classList.remove("warn-hidden"); // COMBO非表示も解除
  ctx.phys.state.sweepState = null; // 盤面一掃制御も解除
  if (ctx.phys && typeof ctx.phys.releaseClearPusherHold === "function") {
    ctx.phys.releaseClearPusherHold(true);
  }
  ctx.battle.clearActiveBuffsAndSkillTimers({
    clearStock: true, resetPusherBlend: true, skipHud: true
  });
  ctx.state.battleStartAt = performance.now(); ctx.state.clearTimeMs = 0; ctx.state.clearTimeFrozen = false;
  ctx.phys.state.pusherGlowUntil = 0;
  if (ctx.phys && ctx.phys.laneFlashUntil) {
    for (var lfi = 0; lfi < ctx.phys.laneFlashUntil.length; lfi++) {
      ctx.phys.laneFlashUntil[lfi] = 0;
    }
  }
  var shockRingEl = document.getElementById("shockRing");
  if (shockRingEl) shockRingEl.classList.remove("go");
  var bombFlashEl = document.getElementById("bombFlash");
  if (bombFlashEl) bombFlashEl.classList.remove("go");
  ctx.state.maxCombo = 0;
  var fd = document.getElementById("finishDark");
  if (fd) fd.classList.remove("show", "fast", "pv-instant",
    "emergency-clear-fade", "emergency-clear-black",
    "emergency-clear-reveal"); // 暗転オーバーレイを消す
  if (fd) { fd.style.opacity = ""; fd.style.pointerEvents = ""; }
  ctx.battle.hideEmergencyPartBreakNotice();
  ctx.state.playerHp = ctx.save.PLAYER_MAX_HP;
  ctx.battle.updatePlayerHp();
  ctx.battle.hideBattleBanner();
  document.body.classList.toggle("area2", ctx.save.isArea2()); // 海賊船の背景・配色
  document.body.classList.toggle("area3", ctx.save.isArea3()); // 溶岩神殿の背景・配色
  document.body.classList.toggle("area4", ctx.save.isArea4()); // 月夜の雪原の背景・配色
  document.body.classList.toggle("area5", ctx.save.isArea5()); // 翠緑の古代樹海の背景・配色
  document.body.classList.toggle("area6", ctx.save.isArea6());
  document.body.classList.toggle("area7", ctx.save.isArea7());
  document.body.classList.toggle("area8", ctx.save.isArea8()); // 黄金の砂漠神殿の背景・配色
  if (ctx.save.isArea2()) ctx.battle.preloadPirateBg(); // エリア2開始時に専用背景を読み込む
  if (ctx.save.isArea3()) ctx.battle.preloadVolcanoBg(); // エリア3開始時に専用背景を読み込む
  if (ctx.save.isArea4()) ctx.battle.preloadSnowBg(); // エリア4開始時に専用背景を読み込む
  if (ctx.save.isArea5()) ctx.battle.preloadForestBg();
  if (ctx.save.isArea6()) ctx.battle.preloadDesertBg();
  if (ctx.save.isArea7()) ctx.battle.preloadSkyBg();
  if (ctx.save.isArea8()) ctx.battle.preloadCastleBg();
  ctx.phys.applyAreaBoardTheme(ctx.save.currentMission().area); // 盤面をエリア別配色へ切替
  if (typeof ctx.battle.resetGimmicks === "function") ctx.battle.resetGimmicks();
  ctx.battle.initWave(1, false, keepBgm);
  if (typeof ctx.ptm.ptmAfterResetBattle === "function") ctx.ptm.ptmAfterResetBattle(); // PTM背景・盤面
};

/* variant: "bb-round"（ROUND 2）／"bb-final"（FINAL ROUND）／
   "bb-mission"（MISSION COMPLETE!!）でロゴの色とバウンドを切り替える */
ctx.battle.showBattleBanner = function showBattleBanner(title, sub, action, variant) {
  var banner = document.getElementById("battleBanner");
  var titleEl = document.getElementById("bbTitle");
  var variantList = variant ? variant.split(" ").filter(Boolean) : [];
  var isMcSvg = variantList.indexOf("bb-mission") >= 0 ||
    variantList.indexOf("bb-emergency-clear") >= 0;
  var isRoundSvg = variantList.indexOf("bb-round") >= 0 && !!title && /^[A-Z0-9 !?.-]+$/.test(title);
  var isFinalSvg = title === "FINAL ROUND";
  var isFightSvg = title === "FIGHT!!";
  var isEmMissionSvg = title === "EMERGENCY MISSION!!" || title === "EMERGENCY MISSION";
  var useDynSvg = !isMcSvg && (isRoundSvg || isFinalSvg || isFightSvg || isEmMissionSvg);

  if (isMcSvg) {
    titleEl.textContent = title;
    titleEl.setAttribute("aria-label", "MISSION COMPLETE!!");
  } else {
    titleEl.textContent = title;
    titleEl.removeAttribute("aria-label");
  }
  document.getElementById("bbSub").textContent = sub || "";
  banner.classList.remove("show", "action", "bb-round", "bb-final",
    "bb-mission", "bb-clear", "bb-floor", "bb-center-hold",
    "bb-emergency", "bb-emergency-clear", "bb-docked",
    "bb-emergency-clear-top", "bb-fading",
    "bb-svg-active", "bb-svg-sub-in-logo");
  void banner.offsetWidth;
  banner.classList.add("show");
  if (action) banner.classList.add("action");
  variantList.forEach(function (v) { banner.classList.add(v); });

  if (useDynSvg) {
    var svg = document.getElementById("bbSvgLogo");
    if (svg) {
      var l1Text = title, l2Text = "";
      var fill1 = "url(#bbGradRoundTop)", stroke1 = "#0d5ca8";
      var fill2 = "url(#bbGradRoundBot)", stroke2 = "#c85c00";
      var y1 = 128, fs1 = 112, sw1 = [34, 22, 2, 0];
      var y2 = 242, fs2 = 96, sw2 = [30, 19, 2, 0];
      var subInLogo = false;
      if (isEmMissionSvg) {
        l1Text = "EMERGENCY"; l2Text = "MISSION";
        fill1 = "url(#bbGradEmTop)"; stroke1 = "#9e5a00";
        fill2 = "url(#bbGradEmBot)"; stroke2 = "#7a0014";
        y1 = 124; fs1 = 104; sw1 = [34, 22, 2, 0];
        y2 = 246; fs2 = 118; sw2 = [36, 24, 2, 0];
      } else if (isFinalSvg) {
        l1Text = "FINAL"; l2Text = "ROUND";
        fill1 = "url(#bbGradFinalTop)"; stroke1 = "#b83a00";
        fill2 = "url(#bbGradFinalBot)"; stroke2 = "#7a0014";
        fs1 = 118; fs2 = 116; sw1 = [36, 23, 2, 0]; sw2 = [36, 23, 2, 0];
      } else if (isFightSvg) {
        l1Text = "FIGHT!!"; l2Text = "";
        fill1 = "url(#bbGradFight)"; stroke1 = "#a81408";
        y1 = 186; fs1 = 148; sw1 = [44, 28, 2, 0];
      } else if (isRoundSvg) {
        if (sub && /^[A-Z0-9 !?.-]+$/.test(sub) && sub.length <= 12) {
          l2Text = sub; subInLogo = true;
        } else {
          y1 = 178; fs1 = 122; sw1 = [36, 24, 2, 0];
        }
        if (l1Text.length > 9) { fs1 = Math.max(84, Math.floor(112 * 9 / l1Text.length)); }
      }
      var l1Nodes = svg.querySelectorAll(".bb-l1");
      var l2Nodes = svg.querySelectorAll(".bb-l2");
      for (var li = 0; li < l1Nodes.length; li++) {
        l1Nodes[li].textContent = l1Text;
        l1Nodes[li].setAttribute("y", String(y1));
        l1Nodes[li].setAttribute("font-size", String(fs1));
        l1Nodes[li].setAttribute("stroke-width", String(sw1[li] || 0));
      }
      for (var lj = 0; lj < l2Nodes.length; lj++) {
        l2Nodes[lj].textContent = l2Text;
        l2Nodes[lj].setAttribute("y", String(y2));
        l2Nodes[lj].setAttribute("font-size", String(fs2));
        l2Nodes[lj].setAttribute("stroke-width", String(sw2[lj] || 0));
      }
      var f1 = svg.querySelector(".bb-fill-1");
      var f2 = svg.querySelector(".bb-fill-2");
      if (f1) { f1.setAttribute("fill", fill1); f1.setAttribute("stroke", stroke1); }
      if (f2) { f2.setAttribute("fill", fill2); f2.setAttribute("stroke", stroke2); }
      svg.setAttribute("aria-label", l2Text ? (l1Text + " " + l2Text) : l1Text);
      banner.classList.add("bb-svg-active");
      if (subInLogo) banner.classList.add("bb-svg-sub-in-logo");
    }
  }
  /* 大文字バナーの実測フィット：端末フォントの字幅差で右端が
     見切れないよう、表示直後に実測して必要なら字サイズを縮める
     （FLOOR CLEAR!! 等。SVGロゴ表示時は対象外） */
  titleEl.style.fontSize = "";
  if (!isMcSvg && !useDynSvg && title) {
    var avail = Math.min(window.innerWidth || 375,
      banner.clientWidth || 375) - 36;
    var tw = titleEl.scrollWidth;
    if (tw > avail && tw > 0) {
      var cur = parseFloat(getComputedStyle(titleEl).fontSize) || 32;
      titleEl.style.fontSize =
        Math.max(18, Math.floor(cur * avail / tw)) + "px";
    }
  }
  ctx.state.bannerShownAt = performance.now();
  // ROUND X / FINAL ROUND だけを自動非表示ウォッチドッグの対象にする
  // （BOSS ENRAGED!! 等の bb-final 流用バナーは対象外）
  ctx.state.bannerIsRound = title === "FINAL ROUND" || /^ROUND \d+$/.test(title);
  /* チュートリアル中はバナーと吹き出し／ミニガイドを重ねない
     （Ver.2026-12-27-49。表示制御のみでバナー自体は不変） */
  if (ctx.state.tutorial && typeof ctx.ui.syncTutorialBanner === "function") {
    ctx.ui.syncTutorialBanner();
  }
};

ctx.battle.hideBattleBanner = function hideBattleBanner() {
  ctx.state.bannerIsRound = false; ctx.state.bannerShownAt = 0;
  var banner = document.getElementById("battleBanner");
  banner.classList.remove("show", "action", "bb-round", "bb-final",
    "bb-mission", "bb-clear", "bb-floor", "bb-center-hold",
    "bb-emergency", "bb-emergency-clear", "bb-docked",
    "bb-emergency-clear-top", "bb-fading",
    "bb-svg-active", "bb-svg-sub-in-logo");
  /* バナー終了後にチュートリアルの吹き出し／ミニガイドを戻す */
  if (ctx.state.tutorial && typeof ctx.ui.syncTutorialBanner === "function") {
    ctx.ui.syncTutorialBanner();
  }
};

ctx.battle.preloadPirateBg = function preloadPirateBg() {
  if (ctx.state.pirateBgLoaded) return;
  ctx.state.pirateBgLoaded = true;
  var img = document.getElementById("battleBgPirateImg");
  if (img && !img.getAttribute("src")) {
    img.src = "assets/bg/bg_area2_pirate.webp";
  }
};

ctx.battle.preloadVolcanoBg = function preloadVolcanoBg() {
  if (ctx.state.volcanoBgLoaded) return;
  ctx.state.volcanoBgLoaded = true;
  var img = document.getElementById("battleBgVolcanoImg");
  if (img && !img.getAttribute("src")) {
    img.src = "assets/bg/bg_area3_volcano.webp";
  }
};

ctx.battle.preloadSnowBg = function preloadSnowBg() {
  if (ctx.state.snowBgLoaded) return;
  ctx.state.snowBgLoaded = true;
  var img = document.getElementById("battleBgSnowfieldImg");
  if (img && !img.getAttribute("src")) {
    img.src = "assets/bg/bg_area4_snowfield.webp";
  }
};

ctx.battle.preloadForestBg = function preloadForestBg() {
  if (ctx.state.forestBgLoaded) return;
  ctx.state.forestBgLoaded = true;
  var img = document.getElementById("battleBgForestImg");
  if (img && !img.getAttribute("src")) {
    img.src = "assets/bg/bg_area5_forest.webp";
  }
};

ctx.battle.preloadDesertBg = function preloadDesertBg() {
  if (ctx.state.desertBgLoaded) return;
  ctx.state.desertBgLoaded = true;
  var img = document.getElementById("battleBgDesertImg");
  if (img && !img.getAttribute("src")) {
    img.src = "assets/bg/bg_area6_desert.webp";
  }
};

ctx.battle.preloadSkyBg = function preloadSkyBg() {
  if (ctx.state.skyBgLoaded) return;
  ctx.state.skyBgLoaded = true;
  var img = document.getElementById("battleBgSkyImg");
  if (img && !img.getAttribute("src")) {
    img.src = "assets/bg/bg_area7_sky.webp";
  }
};

ctx.battle.preloadCastleBg = function preloadCastleBg() {
  if (ctx.state.castleBgLoaded) return;
  ctx.state.castleBgLoaded = true;
  var img = document.getElementById("battleBgCastleImg");
  if (img && !img.getAttribute("src")) {
    img.src = "assets/bg/bg_area8_castle.webp";
  }
};

ctx.battle.preloadBossWarning = function preloadBossWarning() {
  ctx.audio.loadSample("se11"); // 唸り声は毎回確認（読込済みなら即戻る）
  ctx.audio.decodeSample("se11");
  if (ctx.state.bossWarningPreloaded) return;
  ctx.state.bossWarningPreloaded = true;
  /* WARNING画像はバトル開始時に初めて取得する（起動時・メニューでは
     読まない。LTE軽快化Ver.2026-12-26-29）。Ver.-92：黄金ドラゴン
     （.warn-core-gold）も同じdata-src経路でsrc付与し、decode()まで
     先行させる（初回の赤→金差し替わりチラつき防止）。読込・decode
     失敗は握り潰し、下の赤ドラゴンを残して通常表示へ安全に倒す
     （DEV_RULES 5.25） */
  document.querySelectorAll("#warnFx img[data-src]").forEach(function (img) {
    img.src = img.getAttribute("data-src");
    img.removeAttribute("data-src");
    if (img.classList.contains("warn-core-gold") &&
        typeof img.decode === "function") {
      try {
        var dp = img.decode();
        if (dp && dp.catch) dp.catch(function () {});
      } catch (e) {}
    }
  });
  var pre = new Image();
  pre.src = "assets/ui/boss_warning.webp";
  var preGold = new Image();
  preGold.src = "assets/ui/boss_warning_gold.webp";
  if (typeof preGold.decode === "function") {
    try {
      var gp = preGold.decode();
      if (gp && gp.catch) gp.catch(function () {});
    } catch (e) {}
  }
};

/* WARNING オーバーレイの表示／非表示（アニメーションは毎回最初から） */
ctx.battle.showWarningFx = function showWarningFx() {
  var el = document.getElementById("warnFx");
  if (!el) return;
  el.classList.remove("show");
  void el.offsetWidth;
  el.classList.add("show");
};

ctx.battle.hideWarningFx = function hideWarningFx() {
  var el = document.getElementById("warnFx");
  if (el) el.classList.remove("show", "emergency-yellow");
};

ctx.battle.showBallGetPop = function showBallGetPop(color) {
  var sweeping = typeof ctx.state.finishPhase !== "undefined" && ctx.state.finishPhase > 0;
  var dur = sweeping ? 900 : 1000;
  ctx.state.ballGetPopQueue.push({ color: color, dur: dur, replays: 0 });
  ctx.state.lastBallGetPopEndAt =
    Math.max(performance.now(), ctx.state.lastBallGetPopEndAt) + dur + 60;
  ctx.battle.playNextBallGetPop();
};

ctx.battle.playNextBallGetPop = function playNextBallGetPop() {
  if (ctx.state.ballGetPopPlaying) return;
  var item = ctx.state.ballGetPopQueue[0];
  if (!item) return;
  if (ctx.state.cutinActive || ctx.state.enemyCutinActive || ctx.state.warnSeqActive) { // 演出に被せて見逃さないよう終了後に再生
    ctx.state.lastBallGetPopEndAt = Math.max(ctx.state.lastBallGetPopEndAt,
      performance.now() + item.dur + 240);
    clearTimeout(ctx.state.ballGetPopTimer);
    ctx.state.ballGetPopTimer = setTimeout(ctx.battle.playNextBallGetPop, 180);
    return;
  }
  ctx.state.ballGetPopQueue.shift();
  ctx.state.ballGetPopPlaying = true;
  ctx.audio.ballGetSound(item.color); // 獲得SEはポップ出現と同時
  var el = document.getElementById("ballGetPop");
  if (!el) { ctx.state.ballGetPopPlaying = false; ctx.battle.playNextBallGetPop(); return; }
  el.style.setProperty("--bgp-dur", item.dur + "ms");
  el.classList.remove("show", "blue", "red", "gold");
  void el.offsetWidth; // アニメーションを最初から再生し直す
  el.classList.add("show",
    item.color === "gold" ? "gold" : item.color === "red" ? "red" : "blue");
  clearTimeout(ctx.state.ballGetPopTimer);
  ctx.state.ballGetPopTimer = setTimeout(function () {
    el.classList.remove("show", "blue", "red", "gold");
    ctx.state.ballGetPopPlaying = false;
    if ((ctx.state.cutinActive || ctx.state.enemyCutinActive || ctx.state.warnSeqActive) && item.replays < 2) {
      // 再生中にカットイン等へ隠れた分は、終了後にもう一度見せる
      item.replays++;
      ctx.state.ballGetPopQueue.unshift(item);
      ctx.state.lastBallGetPopEndAt = Math.max(ctx.state.lastBallGetPopEndAt,
        performance.now() + item.dur + 240);
    }
    ctx.battle.playNextBallGetPop();
  }, item.dur + 80);
};

ctx.battle.clearBallGetPop = function clearBallGetPop() {
  clearTimeout(ctx.state.ballGetPopTimer);
  ctx.state.ballGetPopTimer = null;
  ctx.state.ballGetPopQueue.length = 0;
  ctx.state.ballGetPopPlaying = false;
  ctx.state.lastBallGetPopEndAt = 0;
  var el = document.getElementById("ballGetPop");
  if (el) el.classList.remove("show", "blue", "red", "gold");
};

/* 一掃タイムアウト等の強制回収で、物理ボールがその場で光って
   消える閃光（盤面に残さずGET!!へつなぐ） */
ctx.battle.spawnBallCollectFlash = function spawnBallCollectFlash(b) {
  var layer = document.getElementById("fxLayer");
  if (!layer || !b) return;
  var pt = ctx.phys.worldToScreen(b.p[0], b.p[1], b.p[2]);
  var size = 104;
  var flash = document.createElement("div");
  flash.className = "boom-spark";
  flash.style.left = (pt.x - size / 2) + "px";
  flash.style.top = (pt.y - size / 2) + "px";
  flash.style.width = size + "px";
  flash.style.height = size + "px";
  flash.style.background = "radial-gradient(circle, rgba(255,255,255,1) 0%, " +
    (b.ballColor === "gold"
      ? "rgba(255,240,170,.98) 32%, rgba(255,190,30,.6) 58%, rgba(255,170,0,0) 76%)"
      : b.ballColor === "red"
      ? "rgba(255,150,150,.95) 32%, rgba(255,60,60,.55) 58%, rgba(255,40,40,0) 76%)"
      : "rgba(190,246,255,.95) 32%, rgba(73,214,255,.55) 58%, rgba(40,169,255,0) 76%)");
  layer.appendChild(flash);
  if (flash.animate) {
    flash.animate([
      { transform: "scale(.4)", opacity: 1 },
      { transform: "scale(1.65)", opacity: 0 }
    ], { duration: 460, easing: "ease-out" }).onfinish = function () {
      flash.remove();
    };
  } else setTimeout(function () { flash.remove(); }, 460);
};

/* トドメの余韻：最後の敵が消える瞬間の強い光フラッシュ。
   敵の位置の光の芯＋画面全体の白〜金の閃光を約0.45秒で減衰させる
   （通常の撃破爆発 spawnExplosion と重ねて、最後の1体だけ特別にする） */
ctx.battle.spawnFinishFlash = function spawnFinishFlash(idx) {
  var layer = document.getElementById("clearFx");
  if (!layer || ctx.state.prefersReduced) return;
  var full = document.createElement("div");
  full.className = "clear-flash-full";
  layer.appendChild(full);
  if (full.animate) {
    full.animate([
      { opacity: 0.95 }, { opacity: 0.55, offset: 0.35 }, { opacity: 0 }
    ], { duration: 460, easing: "ease-out" }).onfinish = function () {
      full.remove();
    };
  } else setTimeout(function () { full.remove(); }, 460);
  var el = document.getElementById("enemy" + idx);
  if (!el || !el.animate) return;
  var lr = layer.getBoundingClientRect(), r = el.getBoundingClientRect();
  var size = Math.max(r.width, r.height) * 2.1;
  var core = document.createElement("div");
  core.className = "clear-flash-core";
  core.style.left = (r.left + r.width / 2 - lr.left - size / 2) + "px";
  core.style.top = (r.top + r.height * 0.46 - size / 2) + "px";
  core.style.width = size + "px";
  core.style.height = size + "px";
  layer.appendChild(core);
  core.animate([
    { transform: "scale(.35)", opacity: 1 },
    { transform: "scale(1.15)", opacity: .9, offset: 0.4 },
    { transform: "scale(1.55)", opacity: 0 }
  ], { duration: 520, easing: "ease-out" }).onfinish = function () {
    core.remove();
  };
};

ctx.battle.spawnClearSparkles = function spawnClearSparkles(n) {
  if (ctx.state.prefersReduced) return;
  n = ctx.save.ecoCount(n); // 省電力時は光粒を約半分に
  var layer = document.getElementById("clearFx");
  if (!layer) return;
  for (var i = 0; i < n; i++) {
    if (layer.childElementCount >= ctx.save.ecoCount(36)) return;
    var piece = document.createElement("div");
    piece.className = "clear-spark";
    var color = ctx.battle.CLEAR_SPARK_COLORS[
      Math.floor(Math.random() * ctx.battle.CLEAR_SPARK_COLORS.length)];
    var w = 4 + Math.random() * 4;
    piece.style.left = (Math.random() * 100) + "%";
    piece.style.width = w + "px";
    piece.style.height = w + "px";
    piece.style.background = color;
    piece.style.color = color;
    piece.style.setProperty("--sway",
      ((Math.random() - 0.5) * 70).toFixed(0) + "px");
    var dur = 2600 + Math.random() * 1700;
    piece.style.animationDuration = dur.toFixed(0) + "ms";
    piece.style.animationDelay = (Math.random() * 350).toFixed(0) + "ms";
    layer.appendChild(piece);
    (function (node) {
      node.addEventListener("animationend", function () { node.remove(); });
    })(piece);
  }
};

ctx.battle.startClearSparkles = function startClearSparkles() {
  ctx.battle.stopClearSparkles(false);
  ctx.battle.spawnClearSparkles(18); // ロゴ登場の瞬間に少し舞わせる
  ctx.state.finishSparkleTimer = setInterval(function () {
    if (ctx.state.finishPhase !== 1) { ctx.battle.stopClearSparkles(false); return; }
    ctx.battle.spawnClearSparkles(2);
  }, 420);
};

ctx.battle.stopClearSparkles = function stopClearSparkles(clearDom) {
  if (ctx.state.finishSparkleTimer) {
    clearInterval(ctx.state.finishSparkleTimer);
    ctx.state.finishSparkleTimer = null;
  }
  if (clearDom) {
    var layer = document.getElementById("clearFx");
    if (layer) layer.innerHTML = "";
  }
};

/* 最後の敵を撃破した瞬間の爆発エフェクト（閃光＋火花の飛散） */
ctx.battle.spawnExplosion = function spawnExplosion(idx) {
  if (ctx.state.prefersReduced) return;
  var layer = document.getElementById("fxLayer");
  var el = document.getElementById("enemy" + idx);
  if (!layer || !el || !el.animate) return;
  var r = el.getBoundingClientRect();
  var cx = r.left + r.width / 2, cy = r.top + r.height * 0.46;
  var flash = document.createElement("div");
  flash.className = "boom-spark";
  var fs = Math.max(r.width, r.height) * 1.25;
  flash.style.left = (cx - fs / 2) + "px";
  flash.style.top = (cy - fs / 2) + "px";
  flash.style.width = fs + "px";
  flash.style.height = fs + "px";
  flash.style.background = "radial-gradient(circle, rgba(255,255,255,1) 0%, " +
    "rgba(255,220,120,.95) 30%, rgba(255,140,40,.55) 58%, rgba(255,80,20,0) 76%)";
  layer.appendChild(flash);
  flash.animate([
    { transform: "scale(.3)", opacity: 1 },
    { transform: "scale(1.5)", opacity: 0 }
  ], { duration: 560, easing: "ease-out" }).onfinish = function () { flash.remove(); };
  var colors = ["#ffe95e", "#ffb01e", "#ff7043", "#ffffff", "#ff5252"];
  for (var i = 0; i < ctx.save.ecoCount(24); i++) { // 省電力時は火花を約半分に
    var sp = document.createElement("div");
    sp.className = "boom-spark";
    var sz = 5 + Math.random() * 9;
    sp.style.left = (cx - sz / 2) + "px";
    sp.style.top = (cy - sz / 2) + "px";
    sp.style.width = sz + "px";
    sp.style.height = sz + "px";
    sp.style.background = colors[i % colors.length];
    sp.style.boxShadow = "0 0 10px " + colors[i % colors.length];
    layer.appendChild(sp);
    var ang = Math.random() * Math.PI * 2;
    var dist = 60 + Math.random() * 130;
    (function (node, dx, dy) {
      node.animate([
        { transform: "translate(0,0) scale(1)", opacity: 1 },
        { transform: "translate(" + dx + "px," + (dy + 46) + "px) scale(.25)",
          opacity: 0 }
      ], { duration: 620 + Math.random() * 260, easing: "cubic-bezier(.2,.7,.4,1)" }
      ).onfinish = function () { node.remove(); };
    })(sp, Math.cos(ang) * dist, Math.sin(ang) * dist - 34);
  }
};

/* 攻撃先はレーンによらず、常に現在のターゲット敵 */
ctx.battle.chooseTarget = function chooseTarget(lane) {
  return ctx.battle.currentTarget();
};

/* Ver.-76 敵コイン2段階ドロップ（通常／PTM共通）：
   基礎枚数は通常6／W2中ボス8／ココガニ・オブシナイト10／
   W3最終ボス・PTM門番12。満月×1.3・PTMギミック階×1.3と
   四捨五入は従来通り。合計は初回ドロップ時に確定し、
   HP50%以下到達で floor(total/2)、撃破時に残額を出す。
   一撃で50%をまたいで撃破した場合は撃破時に全額。
   PTM門番が開始時点でHP50%以下の場合は halfCoinSkip を立て
   （ptm.js）、半分を出さず撃破時に満額を出す */
ctx.battle.enemyCoinTotal = function enemyCoinTotal(e) {
  if (typeof e.coinDropTotal === "number" && isFinite(e.coinDropTotal)) {
    return e.coinDropTotal;
  }
  var base = (e.id === "cocogani" || e.id === "obsiknight") ? 10
    : e.boss ? 12 : e.midboss ? 8 : 6;
  e.coinDropTotal = Math.round(base *
    (typeof ctx.ptm.ptmRewardMult === "function" ? ctx.ptm.ptmRewardMult() : 1) *
    (typeof ctx.battle.fullMoonActive === "function" && ctx.battle.fullMoonActive() ? 1.3 : 1));
  return e.coinDropTotal;
};
/* 既存ボーナス経路で n 枚降らせる（pendingBonusCoins 加算で
   スリープ復元時にも降らせ直す）。通常・塔・PVの落下間隔と
   分散は従来どおり。緊急決戦のHP補充・部位破壊ボーナスだけ、
   約0.4〜0.6秒に1〜2枚ずつ時間分散し、X・Zを左右前後へ
   散らして微傾き・微角速度を付け、上段の縦積み柱を防ぐ */
ctx.battle.dropEnemyCoins = function dropEnemyCoins(idx, n) {
  if (!(n > 0) || ctx.battle.emergencyClearCollectionBlocked()) return;
  var el = document.getElementById("enemy" + idx);
  var enemyCenterX = [-1.9, 0, 1.9][idx] || 0;
  var enemyOrigin = null;
  if (ctx.battle.raidActive()) {
    enemyOrigin = ctx.battle.pvRaidAnchor(idx);
  } else if (el) {
    var er = el.getBoundingClientRect();
    enemyOrigin = { x: er.left + er.width / 2, y: er.top + er.height * 0.46 };
  }
  var session = ctx.state.emergencyRaid;
  var emergencyBonus = ctx.battle.emergencyRaidActive() &&
    session && session.phase === "fight" && !session.finished;
  for (var i = 0; i < n; i++) {
    ctx.state.pendingBonusCoins++;
    (function (k) {
      var delay = emergencyBonus
        ? 40 + Math.floor(k / 2) * 165 + (k % 2) * 60 +
            Math.random() * 30
        : 80 + k * 55;
      ctx.battle.battleLater(function () {
        ctx.state.pendingBonusCoins = Math.max(0, ctx.state.pendingBonusCoins - 1);
        if (ctx.state.battleOver ||
            ctx.battle.emergencyClearCollectionBlocked()) return;
        if (emergencyBonus) {
          var spreadX = [-1.75, -0.55, 0.65, 1.80,
            -1.15, 0.05, 1.25, -2.00, 0.95, -0.25][k % 10];
          var dropX2 = Math.max(-2.05, Math.min(2.05,
            enemyCenterX * 0.18 + spreadX +
              (Math.random() - 0.5) * 0.36));
          var spreadZ = [-0.02, 0.34, -0.28, 0.12,
            -0.42, 0.42, -0.14, 0.24, -0.36, 0.04][k % 10];
          var dropZ2 = Math.max(-3.95, Math.min(-3.45,
            ctx.phys.dropZ() + spreadZ +
              (Math.random() - 0.5) * 0.14));
          ctx.battle.dropCoin(dropX2, true, enemyOrigin, {
            z: dropZ2, tiltRad: 0.22,
            landAngularVelocity: [
              (Math.random() - 0.5) * 1.1,
              (Math.random() - 0.5) * 0.8,
              (Math.random() - 0.5) * 1.1]
          });
          return;
        }
        var spread = [-1.6, -0.8, 0, 0.8, 1.6, -1.2, 1.2, -0.4, 0.4, 0][k % 10];
        var dropX = Math.max(-2.4, Math.min(2.4,
          enemyCenterX * 0.55 + spread + (Math.random() - 0.5) * 0.3));
        ctx.battle.dropCoin(dropX, true, enemyOrigin);
      }, delay);
    })(i);
  }
};
/* HP50%以下到達時の半分ドロップ。予約前に同期的にフラグと
   放出済み枚数を確定し、二重ドロップを完全に防ぐ */
ctx.battle.maybeHalfCoinDrop = function maybeHalfCoinDrop(idx) {
  if (ctx.battle.emergencyRaidActive()) return; // 通常撃破ドロップ遮断
  var e = ctx.state.enemies[idx];
  if (!e || !e.alive || e.absent) return;
  if (e.halfCoinDropped || e.halfCoinSkip) return;
  if (!(e.hp > 0) || e.hp > e.maxHp * 0.5) return;
  var total = ctx.battle.enemyCoinTotal(e);
  var half = Math.floor(total / 2);
  e.halfCoinDropped = true;
  e.coinDropped = (e.coinDropped || 0) + half;
  ctx.battle.dropEnemyCoins(idx, half);
};

ctx.battle.hitEnemy = function hitEnemy(idx, lane, dmg, opts) {
  opts = opts || {};
  /* ラウンド世代ガード：発射／発生時点の roundSeq を保持し、敵全滅で
     世代が進んでいたら繰延ヒットを次WAVEへ持ち越さず破棄する */
  if (opts.roundSeq == null) opts.roundSeq = ctx.state.roundSeq || 0;
  if (opts.roundSeq !== (ctx.state.roundSeq || 0)) return;
  if (ctx.state.cutinActive || ctx.state.enemyCutinActive || ctx.state.openingActive) { // 一時停止中はヒットも終了後へ
    var gen = ctx.state.battleGeneration;
    setTimeout(function () {
      if (gen === ctx.state.battleGeneration) ctx.battle.hitEnemy(idx, lane, dmg, opts);
    }, 200);
    return;
  }
  var e = ctx.state.enemies[idx];
  if (!e || !e.alive || ctx.state.battleOver) return;
  if (ctx.battle.emergencyRaidActive() &&
      ctx.state.emergencyRaid && ctx.state.emergencyRaid.finished) {
    return; // CLEAR確定後の遅延ヒットで数字・効果を再生成しない
  }
  var el = document.getElementById("enemy" + idx);
  /* 部位破壊②：本体被ダメージ倍率 1+0.30×破壊腕数（中央計算） */
  if (ctx.battle.emergencyRaidActive() && idx === 1) {
    dmg = Math.max(1, Math.round(dmg *
      ctx.battle.emergencyBodyDamageMult(ctx.state.enemies)));
  }
  var hpBefore = e.hp;
  e.hp -= dmg;
  /* あなたの貢献は実減少量のみ計上（メモリのみ） */
  if (ctx.battle.emergencyRaidActive() && ctx.state.emergencyRaid) {
    ctx.state.emergencyRaid.contributions[3] +=
      Math.max(0, hpBefore - Math.max(0, e.hp));
  }
  /* PV撮影スタジオのカカシ化（Ver.-79）：HP下限1でクランプし、
     怒り・HP50%ドロップ・撃破を抑止する（下の各判定も合わせて
     ガード）。ダメージ数字・被弾演出は通常通り出す */
  var pvKakashi = !!(ctx.state.pvStudio && ctx.state.pvKakashi);
  if (pvKakashi && e.hp < 1) e.hp = 1;
  if (e.hp > 0) ctx.battle.maybeEmergencyBodyHpBonus(idx);
  if (opts.crit) ctx.audio.critSound(); else ctx.audio.hitSound();
  if (opts.crit) { // 軽微なヒットシェイク
    ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, 0.045);
    ctx.phys.state.shakeUntil = performance.now() + 280;
  }
  if (el) {
    el.classList.remove("hit"); void el.offsetWidth; el.classList.add("hit");
    setTimeout(function () { el.classList.remove("hit"); }, 340);
  }
  /* 突進中は元の敵が隠れているため、前面のクローンを光らせて
     ダメージ数字もクローン位置へ出す（着弾前撃破の手応えを保つ） */
  var atkClone = (e.isAttacking && e.attack) ? e.attack.clone : null;
  if (ctx.battle.raidActive()) { /* 部位レイヤーを光らせる */
    var raidLayer = ctx.battle.pvRaidLayer(idx);
    if (raidLayer && raidLayer.animate) {
      raidLayer.animate([
        { filter: "brightness(2.1) drop-shadow(0 0 20px rgba(255,90,40,.95))" },
        { filter: "brightness(1) drop-shadow(0 10px 12px rgba(20,6,4,.55))" }
      ], { duration: 300, easing: "ease-out" });
    }
  }
  if (atkClone && atkClone.animate) {
    atkClone.animate([
      { filter: "brightness(2.3) drop-shadow(0 0 22px rgba(255,45,35,.9))" },
      { filter: "brightness(1) drop-shadow(0 0 20px rgba(255,45,35,.8))" }
    ], { duration: 300, easing: "ease-out" });
  }
  var layer = document.getElementById("fxLayer");
  if (layer && el && (layer.querySelectorAll(".dmg").length < 16 || opts.crit)) {
    var r = (atkClone || el).getBoundingClientRect();
    var dmgEl = document.createElement("div");
    // 有利=大きくWEAK!／不利=小さく青グレー／クリティカル=黄金色太枠大文字
    dmgEl.className = "dmg" +
      (opts.elemMult > 1 ? " dmg-weak" : opts.elemMult < 1 ? " dmg-resist" : "") +
      (opts.crit ? " dmg-crit" : "");
    dmgEl.innerHTML =
      (opts.crit ? '<span class="dmg-label">CRITICAL!!</span>' : "") +
      (opts.elemMult > 1 ? '<span class="dmg-label">WEAK!</span>' : "") + dmg;
    if (ctx.battle.raidActive()) { /* 実部位アンカー基準（#fxLayer前面） */
      var anchor = ctx.battle.pvRaidAnchor(idx);
      dmgEl.style.left = (anchor.x + (Math.random() - 0.5) * 44) + "px";
      dmgEl.style.top = anchor.y + "px";
    } else {
      dmgEl.style.left = (r.left + r.width * (0.35 + Math.random() * 0.3)) + "px";
      dmgEl.style.top = (r.top + r.height * 0.32) + "px";
    }
    dmgEl.style.color = ctx.save.LANE_CSS_COLORS[lane];
    layer.appendChild(dmgEl);
    if (dmgEl.animate) {
      dmgEl.animate([
        { transform: "translate(-50%,-50%) scale(.6)", opacity: 0 },
        { transform: "translate(-50%,-90%) scale(1.25)", opacity: 1, offset: 0.3 },
        { transform: "translate(-50%,-170%) scale(1)", opacity: 0 }
      ], { duration: 750, easing: "ease-out" }).onfinish = function () { dmgEl.remove(); };
    } else setTimeout(function () { dmgEl.remove(); }, 750);
  }
  if (!pvKakashi && e.hp > 0 && e.enrageCapable && !e.enraged && e.hp <= e.maxHp / 2) {
    ctx.battle.triggerEnrage(idx); // 上級レヴィアード：HP50%以下で怒りモード
  }
  /* Ver.-76：HP50%以下で半分ドロップ（撃破時は killEnemy が残額。
     一撃撃破ではここを通らず撃破時に全額出る） */
  if (!pvKakashi && e.hp > 0) ctx.battle.maybeHalfCoinDrop(idx);
  if (!pvKakashi && e.hp <= 0) { e.hp = 0; ctx.battle.killEnemy(idx); }
  ctx.battle.updateEnemyUi(idx);
};

/* 最終ダメージ計算：攻撃力×スキル倍率×属性倍率×コンボ倍率×
   クリティカル1.8×攻撃バフ1.3×被ダメデバフ1.5×乱数0.95〜1.05。
   ヒットした瞬間にコンボ+1してから倍率を決める（全体攻撃は敵ごとに呼ぶ） */
ctx.battle.dealDamage = function dealDamage(idx, lane, skillMult, roundSeq) {
  if (roundSeq != null && roundSeq !== (ctx.state.roundSeq || 0)) return false;
  var e = ctx.state.enemies[idx];
  if (!e || !e.alive || ctx.state.battleOver) return false;
  if (ctx.state.tutorial && typeof ctx.ui.tutorialOnHit === "function") {
    ctx.ui.tutorialOnHit(); // チュートリアル初攻撃案内（Ver.-48）
  }
  ctx.battle.registerHitCombo();
  var mon = ctx.save.partyMonster(lane);
  var elemMult = ctx.battle.elementMultiplier(mon.element, e.element);
  var critRate = Math.min(1.0, ctx.save.CRIT_RATE[mon.rarity] +
    (ctx.state.hitCombo >= 10 ? 0.05 : 0) +
    (ctx.battle.critBuffActive() ? ctx.phys.state.critBuffBonus : 0));
  var isCrit = Math.random() < critRate;
  var rawDamage =
    ctx.save.effAtk(mon) *
    skillMult *
    elemMult *
    ctx.battle.comboMultiplier() *
    (isCrit ? 1.8 : 1.0) *
    (ctx.state.atkBuffRemain > 0 ? (ctx.state.atkBuffMult || 1.3) : 1.0) *
    (ctx.state.takenDebuffRemain > 0 ? (ctx.state.takenDebuffMult || 1.5) : 1.0) *
    (0.95 + Math.random() * 0.10);
  var finalDamage = Math.max(1, Math.floor(rawDamage));
  ctx.battle.hitEnemy(idx, lane, finalDamage,
    { crit: isCrit, elemMult: elemMult, roundSeq: roundSeq });
  return true;
};

/* 発動中のスキルタイマーを即座に全部止める（STAGE CLEAR確定時）。
   両壁・神威衝・時間凍結・終焉衝と、表示中の
   カットイン（終了時の効果発動含む）も止める */
ctx.battle.stopAllSkills = function stopAllSkills() {
  ctx.battle.cancelCutin();
  if (typeof ctx.battle.cancelEnemyCutin === "function") ctx.battle.cancelEnemyCutin();
  ctx.battle.clearBoardSkillTimers();
  ctx.phys.state.godUntil = -1; // godBlendはupdatePusherが約0.6秒で滑らかに戻す
  ctx.phys.state.godPusherUntil = -1; // 神威衝由来フラグも解除（Ver.-76）
  ctx.phys.state.taipanUntil = -1; ctx.phys.state.taipanNextShock = -1;
  ctx.phys.state.stopUntil = -1;
  ctx.phys.state.endState = null; ctx.phys.state.endQueued = 0;
  ctx.phys.state.endQueuedPower = 1;
  ctx.phys.state.sweepState = null; // 盤面一掃制御も止める（クリア確定時は開始前）
  ctx.phys.state.pusherGlowUntil = 0; ctx.phys.state.shakeUntil = 0;
  ctx.state.atkBuffRemain = 0; ctx.state.takenDebuffRemain = 0; ctx.state.barrierActive = false; ctx.state.guardRemain = 0;
  ctx.state.atkBuffMult = 1.3; ctx.state.takenDebuffMult = 1.5; ctx.state.guardRate = 0.65;
  ctx.state.moonVeilRemain = 0;
  if (typeof ctx.state.pendingSkillTimers !== "undefined") {
    ctx.state.pendingSkillTimers.forEach(function (t) { clearTimeout(t); });
    ctx.state.pendingSkillTimers.length = 0;
  }
  ctx.battle.refreshSkillDisplay();
};

ctx.battle.killEnemy = function killEnemy(idx) {
  var e = ctx.state.enemies[idx];
  if (!e || !e.alive) return; // 二重撃破では何もしない
  e.hp = 0;
  e.alive = false;
  if (ctx.state.enemyCutinPending && ctx.state.enemyCutinPending.leaderIdx === idx &&
      typeof ctx.battle.cancelEnemyCutin === "function") {
    ctx.battle.cancelEnemyCutin(); // 同フレーム撃破時は勝利優先で敵カットイン・ギミック・攻撃を即破棄
  }
  if (ctx.state.pendingArea58Gimmick && ctx.state.pendingArea58Gimmick.leaderIdx === idx) {
    ctx.state.pendingArea58Gimmick = null; // 攻撃中のリーダー撃破時は予約ギミックも即破棄
  }
  /* 着弾前に倒し切ったら進行中の攻撃モーション・飛翔弾・着弾予定を
     即座にキャンセルし、ダメージを受けずに済む（爽快感の核） */
  ctx.battle.cancelEnemyAttack(idx);
  if (idx === ctx.state.targetEnemy) {
    // ターゲットを倒した瞬間に自動移行（緊急は生存腕 左→右優先）
    ctx.state.targetEnemy = ctx.battle.emergencyRaidActive()
      ? ctx.battle.emergencyInitialTarget()
      : ctx.battle.leftmostAlive();
    ctx.battle.updateTargetMarker(ctx.state.targetEnemy);
  }
  var el = document.getElementById("enemy" + idx);
  ctx.battle.spawnExplosion(idx); // 撃破エフェクト（閃光＋火花）は全敵共通
  if (el) {
    /* 出現・攻撃・被弾アニメーションを全部外してから dead を付ける。
       spawn-boss／spawn-zoom が残っているとCSSの後勝ちで撃破
       アニメーションが上書きされ、消えたはずの立ち絵が残ってしまう */
    el.classList.remove("spawn", "spawn-boss", "spawn-zoom",
      "atk-charge", "atk-action", "hit", "tap", "targeted");
    void el.offsetWidth;
    el.classList.add("dead");
  }
  ctx.battle.updateEnemyUi(idx); // HPバー・攻撃カウントも即座に消去する
  ctx.audio.enemyDownSound();
  /* 撃破ボーナス（Ver.-76 2段階ドロップの残額）：合計
     （通常6／中ボス8／ココガニ・オブシナイト10／ボス・門番12、
     満月・PTMギミック階は各×1.3四捨五入）から HP50% で放出済み
     分を引いた残額を、倒した敵の座標から放射状に弾け飛ばし
     放物線でコイン台上段へ落とす。一撃撃破・PTM門番50%以下
     開始（halfCoinSkip）では未放出の全額が出る */
  if (ctx.battle.emergencyRaidActive()) {
    /* 本戦は通常撃破コインを遮断。腕破壊時のみ部位破壊
       ボーナス③（BOX確定＋銀6枚＋ゲージ+2）を付与する。
       ①破壊腕は alive=false で攻撃封印・自動再ターゲット済み */
    e.halfCoinDropped = true;
    /* 本体撃破に連動した腕撃破ではボーナス・翠龍貨部位分を
       出さない。実際に破壊した腕だけをセッションへ記録する */
    if (idx !== 1 && ctx.state.enemies[1] &&
        ctx.state.enemies[1].alive) {
      ctx.battle.noteEmergencyBrokenArm(idx);
      ctx.battle.showEmergencyPartBreakNotice(1500);
      ctx.battle.grantEmergencyPartBreakBonus(idx);
    }
  } else {
    var killCoins = Math.max(0,
      ctx.battle.enemyCoinTotal(e) - (e.coinDropped || 0));
    e.coinDropped = (e.coinDropped || 0) + killCoins;
    e.halfCoinDropped = true; // 撃破後は半分ドロップ対象にしない
    ctx.battle.dropEnemyCoins(idx, killCoins);
  }
  /* クリア条件は「出現している全員（ボス＋取り巻き）のHPが0」。
     中央のボスだけ倒しても、取り巻きが残っていればクリアにならない */
  /* Ver.-85大ボス1WAVE完結：本体撃破時点で残存する腕部位も
     同時に撃破扱い（HP0・raid-dead）にする。カカシON時は
     hitEnemy のHP下限1クランプでここへ到達しない */
  if (ctx.battle.raidActive() && idx === 1) {
    [0, 2].forEach(function (armIdx) {
      var arm = ctx.state.enemies[armIdx];
      if (arm && arm.alive) ctx.battle.killEnemy(armIdx);
    });
  }
  var allDown = ctx.state.enemies.every(function (en) {
    return en.absent || (!en.alive && en.hp <= 0);
  });
  ctx.battle.maybeDropSkillBoxOnKill(e, allDown); // 撃破ドロップ（通常25%／ボス50%）
  if (ctx.battle.raidActive()) ctx.battle.pvSyncRaidHud();
  if (allDown && !ctx.state.waveTransition) ctx.battle.beginWaveClear(idx);
};

/* WAVEクリア開始（通常の全滅判定と、生存敵0が続いた時の
   フェイルセーフ監視の両方から呼ぶ共通入口）。二重開始は
   waveTransition / finishPhase で防ぐ */
ctx.battle.beginWaveClear = function beginWaveClear(lastIdx) {
  if (ctx.state.waveTransition || ctx.state.finishPhase > 0 || ctx.state.battleOver) return;
  if (typeof ctx.battle.cancelEnemyCutin === "function") ctx.battle.cancelEnemyCutin();
  ctx.state.pendingArea58Gimmick = null;
  /* Ver.-85／-86大ボス戦1ラウンド完結（pvRaidActive限定）：
     通常敵の次WAVE（ROUND 2）や同WAVE通常構成へは再開させず、
     EMERGENCY CLEAR!!＋長尺ファンファーレの余韻の後、大ボス
     状態を解除してホーム画面へ復帰する。報酬・主セーブ・
     スリープ保存は devTestActive() 遮断のまま。通常クエスト・
     PTMはこの分岐を通らず副作用ゼロ */
  if (ctx.battle.emergencyRaidActive()) {
    /* 本番討伐：通常WAVE遷移・珠・回復・進捗へは進まず、
       finishRaid の CLEAR 演出→専用リザルトへ接続する */
    ctx.battle.finishRaid("emergency", "win");
    return;
  }
  if (ctx.battle.pvRaidActive()) {
    /* Ver.-88討伐演出格上げ（MISSION COMPLETE同格）：討伐瞬間に
       コンボ即消去＋BGMフェード＋クリア曲先読み＋トドメフラッシュ、
       +450msでse10＋リザルトBGM（clear=bgm_05）＋EMERGENCY
       CLEAR!バナー＋キラキラ、+2150msで上部へ縮小（bb-docked）、
       +3750msでフェード→リザルトBGM継続のままホーム復帰。
       報酬・主セーブ・スリープ保存へは接続せず devTestActive()
       遮断維持。左上EMERGENCY表示は pvClearRaidVisual で復元 */
    ctx.battle.endRound();
    ctx.battle.cancelAllEnemyAttacks();
    if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs();
    ctx.state.waveTransition = true;
    ctx.state.isWaveTransitioning = true;
    ctx.state.waveTransitionSince = performance.now();
    ctx.state.allDownSince = 0;
    ctx.state.targetEnemy = -1;
    ctx.battle.updateTargetMarker(-1);
    ctx.battle.pvSyncRaidHud();
    ctx.state.hitCombo = 0; ctx.state.hitComboRemain = 0;
    if (ctx.state.comboEl) {
      ctx.state.comboEl.classList.remove("show", "warn-hidden");
    }
    ctx.state.pvKeepClearBgm = true;
    ctx.audio.fadeOutBgm(250);
    ctx.audio.preloadClearBgm();
    ctx.battle.spawnFinishFlash(lastIdx);
    var raidGen = ctx.state.battleGeneration;
    ctx.battle.battleLater(function () {
      if (raidGen !== ctx.state.battleGeneration || ctx.state.battleOver) return;
      if (!ctx.audio.playSample("se10", 1.0)) ctx.audio.waveClearSound(true);
      ctx.audio.scheduleBgm("clear", 500);
      ctx.battle.showBattleBanner("MISSION COMPLETE!!",
        "紅蓮の古龍を討伐した！", false, "bb-emergency-clear");
      ctx.battle.startClearSparkles();
    }, 450, true);
    ctx.battle.battleLater(function () {
      if (raidGen !== ctx.state.battleGeneration || ctx.state.battleOver) return;
      var banner = document.getElementById("battleBanner");
      if (banner) banner.classList.add("bb-docked");
    }, 2150, true);
    ctx.battle.battleLater(function () {
      if (raidGen !== ctx.state.battleGeneration || ctx.state.battleOver) return;
      var banner = document.getElementById("battleBanner");
      if (banner) banner.classList.add("bb-fading");
      ctx.battle.stopClearSparkles(false);
      /* bb-fading（約0.45秒遷移）を見せてからホームへ */
      ctx.battle.battleLater(function () {
        if (raidGen !== ctx.state.battleGeneration || ctx.state.battleOver) return;
        ctx.battle.hideBattleBanner();
      ctx.battle.pvClearRaidVisual(); /* 左上EMERGENCY表示を復元・旧BGM復帰は抑止 */
      ctx.state.waveTransition = false;
      ctx.state.isWaveTransitioning = false;
      ctx.state.waveTransitionSince = 0;
      ctx.state.allDownSince = 0;
      /* 残存する遅延処理・攻撃を持ち込まずホームへ復帰する */
      ctx.state.battleGeneration++;
      ctx.battle.endRound();
      ctx.battle.cancelAllEnemyAttacks();
      ctx.battle.clearBattleTimers();
      if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs();
      ctx.state.targetEnemy = -1;
      ctx.battle.updateTargetMarker(-1);
      if (typeof ctx.ui.showHomeScreen === "function") {
        /* keepClearBgm：リザルトBGMを途切れさせずホームでも継続。
           次の画面遷移でメニュー曲へ戻る */
        ctx.ui.showHomeScreen(true);
      }
        ctx.state.pvKeepClearBgm = false;
      }, 400, true);
    }, 3750, true);
    return;
  }
  /* 敵全滅の瞬間に除外区間へ入る（通常・最終・PTM共通の単一入口）。
     未消化の味方攻撃キュー／遅延ダメージはここでクリアし、次WAVE・
     ボス登場と同時の攻撃を防ぐ。既存ドット／チャージは維持する */
  ctx.battle.endRound();
  /* ラストプッシュは完全無効化：盤面にスキルBOX・結晶が残っていても
     延長待機せず即クリア演出へ。通常WAVE遷移では残BOXは消去せず
     位置・状態そのまま次WAVEへ引き継ぐ（initWaveは盤面を消さない） */
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.inBattle) {
    ctx.ptm.ptmOnWaveClear(lastIdx); // PTMはROOM CLEAR演出→マップ復帰（ボールなし）
    return;
  }
  ctx.battle.cancelAllEnemyAttacks(); // クリア後に残った攻撃でダメージが入らないよう破棄
  if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs(); // ボム／マグマ玉／黒曜石はWAVEクリアで無害消滅
  /* チュートリアル最終WAVE（Ver.-48）：リザルト・珠開封・記録へ進まず
     TUTORIAL CLEAR演出から導入フローへ戻す（非破壊） */
  if (ctx.state.tutorial && ctx.state.wave >= 2 &&
      typeof ctx.ui.tutorialOnClear === "function") {
    ctx.state.waveTransition = true;
    ctx.state.isWaveTransitioning = true;
    ctx.state.waveTransitionSince = performance.now();
    ctx.ui.tutorialOnClear();
    return;
  }
  ctx.state.waveTransition = true;
  ctx.state.isWaveTransitioning = true;
  ctx.state.waveTransitionSince = performance.now();
  ctx.state.allDownSince = 0;
  ctx.state.waveClearHealApplied = false; // 回復は遷移演出の中で行う（スリープ保存の正規化用）
  if (ctx.save.isFinalWave()) {
    // 最終WAVEのボール抽選はクリア確定前に行う。ボールはトドメの
    // 余韻＋MISSION COMPLETE!!表示の後、盤面一掃の開始直後
    // （撃破から約2.4秒）に台へ落ち、両壁＋高速一掃で手前へ
    // 回収されればゲットになる。確定後の新規出現判定・出現通知
    // バナーは出さない
    ctx.battle.scheduleWaveBalls(2400, true); // 上級は補填で2個（Ver.-73）
    ctx.battle.startStageClearFinish(lastIdx); // トドメ→特大ロゴ→一掃→余韻→フェード→リザルト
  } else {
    ctx.battle.scheduleWaveBalls(1350); // WAVE CLEAR表示の頃に台の上へ落とす（中・上級W2は補填2個）
    ctx.battle.startWaveTransition(ctx.state.wave + 1);
  }
};

/* WAVE移行演出。演出中は waveTransition を維持し、コンボ4秒タイマー・
   10秒バフ/デバフタイマー・敵カウントに加え、すべてのスキル持続
   タイマー（両壁・神威衝・時間凍結）も一時停止する
   （frame側で期限を simTime の進行分だけ後ろへずらす）。通知バナー
   （ボール出現等）は演出中キューに保留し、バトル再開時に表示する。
   - 通常WAVE（ROUND 2）：WAVE CLEAR! → 敵登場＋ROUND 2ロゴ（約0.8秒）
   - 最終WAVE：WAVE CLEAR! → 通常BGMを0.25秒でフェードアウトして
     一瞬の静寂 → BGM無音のまま唸り声だけでドラゴンエンブレムの
     WARNING演出（約2.1秒、外周回転＋中央脈動）→
     ボス＆取り巻き着地・ズームイン（約0.6秒、まだ無音）→
     FINAL ROUNDロゴ表示と同時にボス曲（Steel Against The Throne）を
     開始（約1.0秒）→ 再開 */
ctx.battle.startWaveTransition = function startWaveTransition(next) {
  ctx.battle.cancelAllEnemyAttacks(); // WAVEクリア時に攻撃タイマー・飛翔弾を破棄
  var gen = ctx.state.battleGeneration;
  var alive = function () { return gen === ctx.state.battleGeneration && !ctx.state.battleOver; };
  ctx.battle.holdCurrentBallToast(); // 表示中の通知も演出に被せない
  ctx.battle.battleLater(function () {
    if (!alive()) return;
    ctx.battle.showBattleBanner("WAVE CLEAR!", "HPが少し回復した", false);
    ctx.audio.waveClearSound(false);
    /* WAVEクリア回復はパーティ最大HPに対する割合（初級25%・中級20%・
       上級15%）。固定値+800で実質全回復していた不具合の修正 */
    var healRate = ctx.save.currentDifficulty().waveClearHealRate || 0.2;
    ctx.state.playerHp = Math.min(ctx.save.PLAYER_MAX_HP,
      ctx.state.playerHp + Math.floor(ctx.save.PLAYER_MAX_HP * healRate));
    ctx.state.waveClearHealApplied = true;
    ctx.battle.updatePlayerHp();
  }, 700, true);
  if (next >= ctx.save.totalWaves()) {
    ctx.battle.battleLater(function () { // WARNING前に通常BGMを止めて静寂を作る
      if (!alive()) return;
      ctx.audio.fadeOutBgm(250); // 0.25秒フェードアウト→無音（排他制御は維持）
    }, 1250, true);
    ctx.battle.battleLater(function () { // Step 1: WARNINGエンブレム（約2.1秒、BGM無音＋唸り声のみ）
      if (!alive()) return;
      ctx.battle.hideBattleBanner();
      var badge = document.getElementById("waveBadge");
      if (badge) badge.innerHTML = ctx.save.totalWaves() + "/" + ctx.save.totalWaves() + "&nbsp;FINAL";
      ctx.state.warnSeqActive = true; // 投入・スキルもロックして警告に集中させる
      // WARNING!!!!〜FINAL ROUND演出中はCOMBO表示・タイマーバーを
      // 隠して重なりを解消する（コンボ数・残り時間は保持したまま）
      ctx.state.comboEl.classList.add("warn-hidden");
      ctx.battle.showWarningFx();
      ctx.audio.warningSound();
      ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, 0.045); // ズドンと叩きつける衝撃
      ctx.phys.state.shakeUntil = performance.now() + 650;
    }, 1600, true);
    ctx.battle.battleLater(function () { // Step 2: ボス＆取り巻き登場（約0.6秒）
      if (!alive()) return;
      ctx.battle.hideWarningFx();
      /* keepBgm=true：ボス登場時点ではまだ無音のままにし、ボス曲は
         FINAL ROUNDロゴ表示のタイミングで開始する */
      ctx.battle.initWave(next, true, true, true); // HPバー・属性・攻撃カウントも一緒に出る
    }, 3700, true);
    ctx.battle.battleLater(function () { // 着地のドシン！
      if (!alive()) return;
      ctx.audio.bossLandSound();
      ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, 0.07);
      ctx.phys.state.shakeUntil = performance.now() + 380;
    }, 4150, true);
    ctx.battle.battleLater(function () { // Step 3: FINAL ROUNDロゴ（約1.0秒）＋ボス曲開始
      if (!alive()) return;
      var boss = null;
      ctx.state.enemies.forEach(function (e) { if (e.boss) boss = e; });
      ctx.battle.showBattleBanner("FINAL ROUND",
        boss ? boss.name + "が立ちはだかる！" : "", false, "bb-final");
      ctx.audio.setBgm(ctx.battle.finalWaveBgmId()); // ボス曲（無音から頭出し。エリア8中・上級はラスボス専用曲）
    }, 4300, true);
    ctx.battle.battleLater(function () { // ロゴが消えると同時にバトル再開
      if (!alive()) return;
      ctx.battle.hideBattleBanner();
      ctx.state.warnSeqActive = false;
      ctx.state.waveTransition = false; ctx.state.isWaveTransitioning = false;
      ctx.state.waveTransitionSince = 0;
      ctx.battle.beginRound(); // DANGER〜FINAL ROUND完了＝ボス戦正式開始
      // COMBO表示を元のコンボ数・残り時間のまま再表示する
      ctx.state.comboEl.classList.remove("warn-hidden");
      ctx.battle.updateHitComboDisplay(false);
      ctx.battle.flushBallToastQueue(); // 保留していた通知バナーをここで表示
    }, 5300, true);
  } else {
    ctx.battle.battleLater(function () {
      if (!alive()) return;
      ctx.battle.hideBattleBanner();
      ctx.battle.initWave(next, true, false, true);
      ctx.battle.showBattleBanner("ROUND " + next, "FIGHT!!", false, "bb-round");
    }, 1700, true);
    ctx.battle.battleLater(function () {
      if (!alive()) return;
      ctx.battle.hideBattleBanner();
      ctx.state.waveTransition = false; ctx.state.isWaveTransitioning = false;
      ctx.state.waveTransitionSince = 0;
      ctx.battle.beginRound(); // 次WAVE登場完了＝正式開始、計上再開
      ctx.battle.flushBallToastQueue(); // 保留していた通知バナーをここで表示
    }, 2500, true);
  }
};

/* ================= クリア時全回収フィニッシュ =================
   最終ラウンドの敵全滅（クリア確定）からリザルトまでの流れ：
   ①トドメの余韻 約0.45秒（ボス曲を素早くフェードアウトし、敵消滅の
     強い光フラッシュで間を作る。クリア文字はまだ出さない。物理は
     通常速度のまま＝スロー演出は入れない）
   ②MISSION COMPLETE!!特大ロゴがファンファーレ（se_10）とともに
     中央へ登場し、約1.7秒間は盤面一掃を始めず勝利の余韻を見せる。
     ファンファーレの0.5秒後にクリア曲を開始し、全回収〜フェード〜
     リザルト画面まで止めず・再生し直さず流し続ける（回収中のコイン
     獲得SEは通常の60%でクリア曲を邪魔しない）
   ③盤面一掃の開始と同時にロゴは消さず画面上部中央へ縮小スライドし、
     一掃中も輝き続ける
   ④回収完了後、最後のGET!!が見終わってから約0.75秒の余韻
     （キラキラ光粒は舞い続け、獲得枚数を確認できる）
   ⑤約0.45秒の暗転フェードアウト→リザルトへフェードイン。
     リザルトは約0.4秒の一呼吸のあとコイン／EXP加算→ボール開封
   - 操作入力（コイン投入・スキルボタン）はクリア確定の瞬間に
     ロックし、発動中の通常スキルタイマーを終了する
   - 両壁を自動展開して横落ちを完全に防ぐ（updateWalls が finishPhase を見る）
   - 盤面一掃は終焉衝スキルとは分離した専用制御で、押し出しも
     戻りも大幅高速化する（引き込み上限6.0/秒→0.68秒で手前ギリギリまで
     押し切り→0.38秒で戻る）。押し出し中は残存コイン・ボール・Boxへ
     手前方向の加速補正も与え、端や角に1枚引っかからないようにする。
     残っていれば高速サイクルを繰り返すが、一掃開始から最大2.8秒で
     上限タイムアウトとし、残存分をまとめて回収加算する（ボールは
     GET扱い）。回収中はコインカウンターが増え、獲得SEは通常の
     60%でピッチ上昇しながら鳴る
   - クリア確定後は新規ボール出現判定・出現通知バナーを止め、一掃中は
     既存ボールを落とした「GET!!」だけを表示する。「エンド 発動中」や
     カードの「発動中！」も出さない（専用表示はロゴの
     ロゴのみ） */
ctx.battle.startStageClearFinish = function startStageClearFinish(lastIdx) {
  /* 念のための最終確認：取り巻きでも1体でも生きていればクリアにしない */
  if (ctx.state.enemies.some(function (en) { return !en.absent && en.alive; })) return;
  ctx.battle.cancelAllEnemyAttacks(); // クリア確定で攻撃タイマー・飛翔弾を即破棄
  /* MISSION COMPLETE!!〜盤面一掃のあいだ敵の立ち絵・HPバー・攻撃
     カウントが一切残らないよう、全スロットを確実に消去状態にする */
  for (var ei = 0; ei < 3; ei++) {
    var eel = document.getElementById("enemy" + ei);
    if (eel) {
      eel.classList.remove("spawn", "spawn-boss", "spawn-zoom",
        "atk-charge", "atk-action", "hit", "tap", "targeted");
      eel.classList.add("dead");
    }
    ctx.battle.updateEnemyUi(ei);
  }
  ctx.state.targetEnemy = -1;
  ctx.battle.updateTargetMarker(-1);
  if (!ctx.state.clearTimeFrozen) { // 最終ラウンドの敵全滅時点で即座に確定停止（全回収・リザルト中は動かさない）
    ctx.state.clearTimeMs = ctx.state.battleStartAt ? performance.now() - ctx.state.battleStartAt : 0;
    ctx.state.clearTimeFrozen = true;
  }
  ctx.battle.clearActiveBuffsAndSkillTimers();
  if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs(); // ボムは一掃に混ぜない
  ctx.state.finishMode = null; // 通常クエストのフィニッシュ
  ctx.state.finishCollectionFinalized = false;
  ctx.state.finishPhase = 1;
  ctx.state.isStageClearing = true;
  ctx.battle.clearSleepSave(); // クリア確定でスリープ保存は消去（古い続きを出さない）
  ctx.state.finishSeMuted = false;
  ctx.state.finishSeCombo = 0; // 全回収の獲得SEは元の高さ（1.00倍）から音階上昇させる
  ctx.state.finishStartAt = performance.now();
  ctx.state.hitCombo = 0; ctx.state.hitComboRemain = 0;
  ctx.state.comboEl.classList.remove("show", "warn-hidden");
  ctx.battle.clearBallToastQueue(); // 出現通知バナー・保留分を消し、一掃中はGET!!のみにする
  document.body.classList.remove("fever");
  document.body.classList.remove("pinch"); // クリア後はピンチ演出を消す
  ctx.phys.state.pusherGlowUntil = performance.now() + 9000; // 回収中はプッシャーを黄金に発光させる（進行中は延長）
  /* 全コイン起こしはここでは行わない。クリア確定の瞬間に盤面全部を
     起こすと、ロゴ表示中（約2.15秒）ずっと全コインの物理計算が走って
     処理落ちの原因になるため、起こすのは一掃開始時（Step 3）まで
     遅らせる。トドメ〜ロゴ表示のあいだ盤面は通常速度で静かに動き、
     最後の一気に流れる一掃の爽快感はそのまま残る */
  /* Step 1: トドメの余韻（約0.45秒）。すぐクリア文字を出さず、
     ボス戦BGMを素早くフェードアウトし、敵消滅の強い光フラッシュで
     「倒した」間を作る（物理スローは入れない）。爆発エフェクト自体は
     killEnemy 側で最後の敵にも再生済み（二重にしない）。
     この間コイン投入は finishPhase でロック済み */
  ctx.audio.fadeOutBgm(250); // 最終ラウンド曲を0.25秒でフェードアウト→静寂
  ctx.audio.preloadClearBgm(); // クリア曲は確定時点で先読みし、開始時の取得待ちをなくす
  ctx.battle.spawnFinishFlash(lastIdx);
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, 0.06);
  ctx.phys.state.shakeUntil = performance.now() + 420;
  ctx.state.finishSweepAt = performance.now() + ctx.battle.FINISH_TODOME_MS + ctx.battle.FINISH_LOGO_HOLD_MS;
  ctx.state.finishEmptyAt = 0;
  var gen = ctx.state.battleGeneration;
  ctx.battle.battleLater(function () {
    // Step 2: 勝利ファンファーレとともに特大ロゴが中央へドーン！
    // 約1.7秒間は盤面一掃を始めず、放射光・衝撃波リング・キラキラ光粒と
    // ともに勝利の余韻をしっかり見せる
    if (gen !== ctx.state.battleGeneration || ctx.state.finishPhase !== 1) return;
    if (!ctx.audio.playSample("se10", 1.0)) ctx.audio.waveClearSound(true); // ファンファーレを1回
    ctx.audio.scheduleBgm("clear", 500); // ファンファーレの0.5秒後にクリア曲（全回収〜リザルト継続）
    ctx.battle.showBattleBanner("MISSION COMPLETE!!", "",
      false, "bb-mission");
    ctx.battle.startClearSparkles();
  }, ctx.battle.FINISH_TODOME_MS, true);
  ctx.battle.battleLater(function () {
    // Step 3: 高速盤面一掃を開始。ロゴは消さず画面上部中央
    // （お城の背景エリア）へ縮小スライドし、クリアロゴ下の添え文字を
    // 添えて一掃中も輝き続ける
    if (gen !== ctx.state.battleGeneration || ctx.state.finishPhase !== 1) return;
    var banner = document.getElementById("battleBanner");
    if (banner) banner.classList.add("bb-docked");
    // 眠った山もここで初めて起こして、雪崩のように一気に押し出す
    ctx.phys.bodies.forEach(function (b) {
      if (!b.counted && !b.sideFallen) { b.asleep = false; b.sleepT = 0; }
    });
    if (!ctx.phys.state.sweepState) ctx.phys.startFinishSweep(); // 一掃専用の高速制御で全回収（スキル表示なし）
  }, ctx.battle.FINISH_TODOME_MS + ctx.battle.FINISH_LOGO_HOLD_MS, true);
  ctx.battle.refreshSkillDisplay();
};

/* 台上に残っているコイン・Box（落下演出中でまだ物理化していない
   撃破ボーナス銀コインも含む）の数 */
ctx.battle.tableRemainCount = function tableRemainCount() {
  /* 落下待ちボーナス・落下待ち珠も「まだ回収が確定していない分」
     として数える（先にリザルトへ進んで数値が後から変わらない） */
  var n = ctx.state.pendingRainCoins + (ctx.state.finishMode ? 0 :
    ctx.state.pendingBonusCoins + ctx.state.pendingBallColors.length);
  for (var i = 0; i < ctx.phys.bodies.length; i++) {
    var remainBody = ctx.phys.bodies[i];
    if (remainBody.color === "emerald") continue;
    if (!remainBody.counted && !remainBody.sideFallen) n++;
  }
  return n;
};

/* 上限タイムアウト時の残存分まとめ回収。隅に引っかかって落ち切らな
   かったコイン・Box・ボールも、通常の落下回収と同じカウント・
   ボールGET判定・獲得SEピッチ上昇で加算してから暗転する */
ctx.battle.collectRemainingForFinish = function collectRemainingForFinish() {
  if (ctx.battle.emergencyClearCollectionBlocked()) return;
  ctx.battle.beginHudBatch(); // 残存分を何十枚まとめて回収してもHUD反映は最後に1回
  var nowMs = performance.now();
  var gen = ctx.state.battleGeneration;
  var baseCombo = ctx.state.finishSeCombo, coinN = 0, boxFanfareDone = false;
  // 落下演出中でまだ物理化していない撃破ボーナスコインも数えて止める
  if (ctx.state.pendingRainCoins > 0) {
    coinN += ctx.state.pendingRainCoins;
    for (var pi = 0; pi < ctx.state.pendingRainCoins; pi++) {
      ctx.state.fallenCount++; ctx.state.finishSeCombo++;
    }
    ctx.battle.cancelCoinRain();
  }
  ctx.phys.bodies.slice().forEach(function (b) {
    if (b.isBomb || b.isCrystal || b.isTreasureOrb) { // 結晶・黄金の宝玉は強制回収では獲得できない（PTM回収はここを通らない）
      ctx.phys.scene.remove(b.mesh); ctx.phys.bodies.splice(ctx.phys.bodies.indexOf(b), 1); return;
    }
    if (b.counted || b.sideFallen) return;
    if (b.kind === "coin" && b.color === "emerald") {
      b.counted = true; b.countedAt = nowMs;
      b.removeAt = nowMs + 650;
      return; // 翠龍貨は銀・レーン・ゲージ・コンボへ接続しない
    }
    b.counted = true; b.countedAt = nowMs;
    b.removeAt = nowMs + 800; // Ver.-95：ゴースト化に合わせ1280→800ms
    b.asleep = false; b.sleepT = 0;
    /* Ver.-95：counted後は物理凍結のため手前流れ込み速度は不要。
       盤面上の強制回収分は syncMeshes で沈み込みのみ再生する */
    var lane = ctx.phys.laneIndexAt(Math.max(-2.75, Math.min(2.75, b.p[0])));
    if (b.kind === "ball") {
      /* タイムアウト強制回収でもボールはGET扱い（GET!!表示・保持数
         加算）。物理ボールは盤面に残さず、その場で光って即座に
         消滅させてからGET!!を再生する */
      ctx.state.heldBallColors.push(b.ballColor);
      ctx.battle.updateBallHud(true);
      ctx.battle.flashLane(lane, true);
      ctx.phys.laneFlashUntil[lane] = nowMs + 650;
      ctx.battle.spawnBallCollectFlash(b);
      if (b.mesh) b.mesh.visible = false;
      b.removeAt = nowMs + 40; // 次フレームで物理ごと除去する
      ctx.battle.showBallGetPop(b.ballColor);
    } else if (b.kind === "coin") {
      coinN++;
      ctx.battle.onCoinFallen(lane); // カウンター＋SEピッチ上昇（60%音量）は通常回収と同じ
    } else {
      ctx.battle.onBoxFallen(lane, boxFanfareDone); // ファンファーレは重ねず1回だけ
      boxFanfareDone = true;
    }
  });
  /* 同時回収では獲得SEの60ms間引きで1音しか鳴らないため、暗転中に
     ピッチを上げながら数音だけ追って鳴らし、音階上昇を聞かせる */
  if (coinN > 1) {
    var steps = Math.min(5, coinN - 1);
    for (var k = 1; k <= steps; k++) {
      (function (kk) {
        setTimeout(function () {
          if (gen !== ctx.state.battleGeneration || ctx.state.finishPhase === 0 ||
              ctx.state.finishSeMuted) return;
          ctx.audio.chime(baseCombo + Math.round(coinN * kk / steps));
        }, kk * 65);
      })(k);
    }
  }
  ctx.battle.updateHud();
  ctx.battle.endHudBatch();
};

/* スイープ最終確定（Ver.2026-12-25-24）：暗転開始時とリザルト
   表示直前に1回だけ実行し、盤面残コイン・落下待ちボーナス・
   落下待ち珠・回収珠をすべて即時確定してからリザルトを描く。
   確定後の遅延ボーナス降下は dropCoin 側で止めるため、表示後に
   EXP・獲得コイン・最大コンボ・珠数が書き換わることはない */
ctx.battle.finalizeFinishCollection = function finalizeFinishCollection() {
  if (ctx.state.finishCollectionFinalized) return;
  if (ctx.state.finishPhase === 0 || ctx.state.finishMode) return; // 通常クエストのみ
  ctx.state.finishCollectionFinalized = true;
  if (ctx.state.pendingBonusCoins > 0) {
    ctx.state.fallenCount += ctx.state.pendingBonusCoins;
    ctx.state.finishSeCombo += ctx.state.pendingBonusCoins;
    ctx.state.pendingBonusCoins = 0;
  }
  if (ctx.state.pendingBallColors.length) {
    ctx.state.pendingBallColors.forEach(function (color) {
      ctx.state.heldBallColors.push(color); // 落下待ち珠もGET確定
    });
    ctx.state.pendingBallColors = [];
    ctx.battle.updateBallHud(true);
  }
  if (ctx.battle.tableRemainCount() > 0) ctx.battle.collectRemainingForFinish();
  /* 極上級クリア時の金珠取りこぼしゼロ保証：フィナーレ一掃の
     タイムアウトや物理外れ等で未回収となった場合でも、リザルト
     遷移直前に確実に金珠1個を回収計上してSSRコンプ成立を保証する */
  if (ctx.battle.isExtremeBattle() &&
      ctx.state.heldBallColors.indexOf("gold") < 0) {
    var nowGuarantee = performance.now();
    ctx.phys.bodies.slice().forEach(function (b) {
      if (b.kind === "ball" && b.ballColor === "gold" && !b.counted) {
        b.counted = true; b.countedAt = nowGuarantee;
        b.removeAt = nowGuarantee + 40;
        if (b.mesh) b.mesh.visible = false;
      }
    });
    ctx.state.heldBallColors.push("gold");
    ctx.battle.updateBallHud(true);
  }
  ctx.battle.cancelCoinRain(); // 遅れて着地する演出コインを無効化
  ctx.battle.updateHud();
};

/* メインループから毎フレーム呼ぶ。残っていれば高速サイクル
   （高速引き込み→0.68秒押し切り→0.38秒戻り）を繰り返す。一掃開始
   から最大2.8秒が上限タイムアウトで、残存分はまとめて回収加算する。
   回収が終わったら即座に切り替えず、最後のGET!!演出が見終わって
   から約0.75秒の余韻を置く（この間もキラキラ光粒は舞い続け、上部の
   ロゴと獲得枚数を見て一息つける）。余韻のあとフェードでリザルトへ */
ctx.battle.updateStageClearFinish = function updateStageClearFinish(now) {
  if (ctx.state.finishPhase !== 1) return;
  ctx.phys.state.pusherGlowUntil = Math.max(ctx.phys.state.pusherGlowUntil, now + 600); // 回収中は黄金発光を続ける
  if (now < ctx.state.finishSweepAt) return; // トドメ＋MISSION COMPLETE!!表示中は一掃を始めない
  var remain = ctx.battle.tableRemainCount();
  var sweepTimeout = ctx.state.finishMode ? ctx.state.finishMode.sweepTimeout
    : ctx.battle.FINISH_SWEEP_TIMEOUT_MS;
  var timedOut = now - ctx.state.finishSweepAt >= sweepTimeout;
  if (!ctx.state.finishEmptyAt && !timedOut && !ctx.phys.state.sweepState && remain > 0) {
    ctx.phys.bodies.forEach(function (b) {
      if (!b.counted && !b.sideFallen) { b.asleep = false; b.sleepT = 0; }
    });
    ctx.phys.startFinishSweep(); // まだ残っていれば高速サイクルでもう一度押し切る
  }
  if (!ctx.state.finishEmptyAt) {
    if (timedOut) {
      if (ctx.state.finishMode && ctx.state.finishMode.ptmCollect) {
        /* PTM回収の安全上限：残存分は強制回収せず放棄して次へ
           （手前回収済みのコイン・結晶だけ保持。Ver.-56） */
        ctx.state.finishEmptyAt = now;
      } else {
        // 上限2.8秒：残存分をまとめて回収加算（ボールはGET!!表示）し、
        // ここを回収完了として余韻に入る
        if (remain > 0) ctx.battle.collectRemainingForFinish();
        ctx.state.finishEmptyAt = now;
      }
    } else if (remain === 0) {
      ctx.state.finishEmptyAt = now; // すべて落ち切った。押し出しの途中でも余韻へ
    }
  } else if (remain > 0 && !timedOut) {
    ctx.state.finishEmptyAt = 0; // 余韻中に遅れてボール等が現れたら回収を続ける
  }
  if (ctx.state.finishEmptyAt) {
    /* PTM ROOM/FLOOR CLEARの中央ホールド中は、一掃が早く終わっても
       暗転へ進まない（ロゴ＋報酬サブ行を中央で読み切らせる。
       MISSION COMPLETE!! は finishMode なしのため影響なし） */
    if (ctx.state.finishMode && ctx.state.finishMode.centerHoldUntil &&
        now < ctx.state.finishMode.centerHoldUntil) return;
    // 最後のGET!!が見終わる時刻と回収完了時刻の遅い方から約0.75秒
    var lingerFrom = Math.max(ctx.state.finishEmptyAt, ctx.state.lastBallGetPopEndAt);
    var lingerMs = ctx.state.finishMode ? ctx.state.finishMode.linger : ctx.battle.FINISH_LINGER_MS;
    if (now - lingerFrom >= lingerMs) {
      if (ctx.state.finishMode) ctx.ptm.ptmFinishDarken(); else ctx.battle.startFinishDarken();
    }
  }
};

/* 余韻のあとの滑らかなフェード遷移：約0.45秒かけて暗転フェード
   アウトし、暗転し切った所でリザルトへ切り替えて約0.45秒で
   フェードインする（パッと切り替えない） */
ctx.battle.startFinishDarken = function startFinishDarken() {
  if (ctx.state.finishPhase !== 1) return;
  ctx.battle.finalizeFinishCollection(); // 暗転前に回収を完全確定
  ctx.state.finishPhase = 2;
  ctx.state.isStageClearing = true;
  ctx.battle.stopClearSparkles(false); // 新規の光粒は止め、舞っている分はフェードの裏で落ち切る
  var banner = document.getElementById("battleBanner");
  if (banner) banner.classList.add("bb-fading"); // 上部ロゴも一緒にフェード
  var fd = document.getElementById("finishDark");
  if (fd) fd.classList.add("show"); // 約0.45秒フェードで暗転
  var gen = ctx.state.battleGeneration;
  ctx.battle.battleLater(function () {
    if (gen !== ctx.state.battleGeneration || ctx.state.finishPhase !== 2) return;
    ctx.state.finishSeMuted = true; // 暗転完了と同時に獲得SE完全ミュート＆カウント凍結
    ctx.battle.clearBallGetPop();
    ctx.battle.stopClearSparkles(true);
    ctx.battle.hideBattleBanner();
    ctx.state.battleOver = true;
    ctx.battle.updateTargetMarker(-1);
    ctx.battle.finalizeFinishCollection(); // 念のため表示直前にも確定（1回だけ）
    ctx.ui.showResult(); // 確定済み数値で1回だけ描画する
    // リザルトを暗転の下に置いてからオーバーレイを外し、フェードインさせる
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (gen === ctx.state.battleGeneration && fd) fd.classList.remove("show");
      });
    });
  }, ctx.battle.FINISH_FADE_MS + 10, true);
};

ctx.battle.spawnPillar = function spawnPillar(lane, strong, cardRect, stageRect) {
  if (ctx.state.prefersReduced || ctx.state.pillarActive[lane] >= 2) return;
  var layer = document.getElementById("fxLayer");
  if (!layer || !cardRect || !stageRect) return;
  var x = cardRect.left + cardRect.width / 2;
  var bottom = cardRect.top + 4;                       // カード上端から
  var top = stageRect.top + stageRect.height * 0.05;   // 盤面の上部付近まで
  var w = strong ? 54 : 38;
  var el = document.createElement("div");
  el.className = "pillar";
  el.style.setProperty("--pc", ctx.save.LANE_CSS_COLORS[lane]);
  el.style.left = (x - w / 2) + "px";
  el.style.top = top + "px";
  el.style.width = w + "px";
  el.style.height = Math.max(40, bottom - top) + "px";
  layer.appendChild(el);
  ctx.state.pillarActive[lane]++;
  var doneP = function () { ctx.state.pillarActive[lane]--; el.remove(); };
  if (el.animate) {
    el.animate([
      { transform: "scaleY(0.12) scaleX(1.6)", opacity: 0 },
      { transform: "scaleY(1) scaleX(1)", opacity: 1, offset: 0.30 },
      { transform: "scaleY(1) scaleX(0.5)", opacity: 0 }
    ], { duration: strong ? 300 : 240, easing: "ease-out" }).onfinish = doneP;
  } else setTimeout(doneP, 240);
};

ctx.battle.shootLight = function shootLight(lane, skillMult, forcedIdx) {
  /* 除外区間（移行・DANGER・開幕・クリア確定後）では新規発射しない。
     通常攻撃は onCoinFallen 側でも計上自体を止めている */
  if (!ctx.battle.roundCountingActive()) return;
  var targetIdx = (forcedIdx != null) ? forcedIdx : ctx.battle.chooseTarget(lane);
  if (targetIdx < 0 || !ctx.state.enemies[targetIdx] || !ctx.state.enemies[targetIdx].alive) return;
  var mult = skillMult || 1.0; // 通常攻撃は1.0
  var shootGen = ctx.state.battleGeneration;
  var shootSeq = ctx.state.roundSeq || 0; // 発射時点のラウンド世代
  var layer = document.getElementById("fxLayer");
  var card = ctx.state.laneEls[lane];
  var enemy = document.getElementById("enemy" + targetIdx);
  /* 未消化攻撃キューへ登録。敵全滅（endRound）で cancel され、
     演出・タイマー・ダメージとも次WAVEへ持ち越さない */
  var shot = { lane: lane, seq: shootSeq, timer: null, anim: null,
               el: null, mini: false, settled: false, cancel: null };
  if (!ctx.state.pendingAllyAttacks) ctx.state.pendingAllyAttacks = [];
  ctx.state.pendingAllyAttacks.push(shot);
  var settle = function () {
    if (shot.settled) return false;
    shot.settled = true;
    var qi = ctx.state.pendingAllyAttacks.indexOf(shot);
    if (qi >= 0) ctx.state.pendingAllyAttacks.splice(qi, 1);
    if (shot.timer) { clearTimeout(shot.timer); shot.timer = null; }
    if (shot.anim) { try { shot.anim.cancel(); } catch (err) {} shot.anim = null; }
    if (shot.mini) {
      shot.mini = false;
      ctx.state.miniActive[lane]--; ctx.state.miniTotal--;
    }
    if (shot.el) { shot.el.remove(); shot.el = null; }
    return true;
  };
  shot.cancel = settle; // キュークリア時はダメージなしで破棄
  var hit = function () {
    if (shot.settled) return;
    if (ctx.state.sleepPaused) { ctx.battle.battleLater(hit, 60); return; } // 再開後に着弾させる
    if (!settle()) return;
    if (shootGen !== ctx.state.battleGeneration) return; // リトライ前の攻撃は捨てる
    if (shootSeq !== (ctx.state.roundSeq || 0)) return; // 前WAVEの攻撃は次WAVEへ当てない
    // 飛行中にターゲットが倒れていたら、同一ラウンド内の現在の
    // ターゲットへ当てる（全体攻撃の対象指定時は倒れていたら当たらない）
    var hitIdx = (ctx.state.enemies[targetIdx] && ctx.state.enemies[targetIdx].alive)
      ? targetIdx : (forcedIdx != null ? -1 : ctx.battle.currentTarget());
    if (hitIdx >= 0) ctx.battle.dealDamage(hitIdx, lane, mult, shootSeq);
  };
  if (!layer || !card || !enemy) { hit(); return; }
  var cr = card.getBoundingClientRect(), er = enemy.getBoundingClientRect();
  var sr = ctx.phys.container.getBoundingClientRect();
  ctx.battle.spawnPillar(lane, mult > 1, cr, sr); // 白い光柱がシュパッと立ち昇る（スキルは太め）
  var nowMs = performance.now();
  var canMini = !ctx.state.prefersReduced && ctx.state.miniActive[lane] < 3 && ctx.state.miniTotal < ctx.save.ecoCount(14) &&
                nowMs - ctx.state.miniLastAt[lane] >= 120;
  if (!canMini) { shot.timer = setTimeout(hit, 300); return; } // 演出は省いてもダメージは出す
  ctx.state.miniLastAt[lane] = nowMs;
  var size = mult > 1 ? 56 : 46;
  var x0 = cr.left + cr.width / 2, y0 = cr.top + 2;      // カード位置から
  var x1 = er.left + er.width / 2, y1 = er.top + er.height * 0.45;
  var riseY = sr.top + sr.height * 0.30;                 // 光柱に沿って盤面上部へ
  var el = document.createElement("div");
  el.className = "mini-chara";
  el.style.setProperty("--mc", ctx.save.LANE_CSS_COLORS[lane]);
  el.style.left = (x0 - size / 2) + "px";
  el.style.top = (y0 - size / 2) + "px";
  el.style.width = size + "px";
  el.style.height = size + "px";
  var img = document.createElement("img");
  var miniMon = ctx.save.partyMonster(lane);
  img.src = ctx.save.monsterArt(miniMon);
  img.alt = "";
  img.draggable = false;
  if (miniMon.artPos) {
    img.style.objectPosition = miniMon.artPos;
    img.style.transformOrigin = miniMon.artPos;
    img.style.transform = "scale(" + miniMon.artScale + ")";
  }
  el.appendChild(img);
  layer.appendChild(el);
  shot.el = el; shot.mini = true;
  ctx.state.miniActive[lane]++; ctx.state.miniTotal++;
  if (el.animate) {
    var mx = (x0 + x1) / 2, my = Math.min(riseY, y1) - 26; // 弧を描いて敵へ
    shot.anim = el.animate([
      { transform: "translate(0,12px) scale(0.55)", opacity: 0 },
      { transform: "translate(0,-16px) scale(1.14)", opacity: 1, offset: 0.14 },
      { transform: "translate(0," + (riseY - y0) + "px) scale(1.04)", opacity: 1, offset: 0.44 },
      { transform: "translate(" + (mx - x0) + "px," + (my - y0) + "px) scale(0.96)", opacity: 1, offset: 0.74 },
      { transform: "translate(" + (x1 - x0) + "px," + (y1 - y0) + "px) scale(0.72)", opacity: 0.95 }
    ], { duration: 540, easing: "cubic-bezier(.3,.6,.4,1)" });
    shot.anim.onfinish = hit; // 着弾（settleでミニキャラ除去・カウンタ戻し）
  } else shot.timer = setTimeout(hit, 120);
};

/* コインを1枚投入するごとに、生きている敵全員のカウントが1減る。
   数字は「あと何回タップしたら攻撃してくるか」。投入していない間は
   減らず、時間凍結発動中も減らない。0になった敵は即ダメージでは
   なく攻撃モーション（isAttacking）へ入り、約2.60秒後に着弾する */
ctx.battle.onCoinInserted = function onCoinInserted() {
  ctx.state.battleInserted = true; // 波のうねり解禁（初期配置の無操作安定を守るため投入後から）
  if (ctx.state.tutorial && typeof ctx.ui.tutorialOnInsert === "function") {
    ctx.ui.tutorialOnInsert(); // チュートリアル進行通知（Ver.-48）
  }
  /* 凍結中にコインを6枚投入したら氷結クラッシュ（時間凍結中の
     投入も数える。クラッシュで全滅した場合は下の遷移判定で止まる） */
  if (ctx.battle.freezeActive() && !ctx.state.battleOver && !ctx.state.waveTransition && !ctx.state.openingActive &&
      !ctx.state.cutinActive && !ctx.state.enemyCutinActive) {
    ctx.state.snowState.freezeInserts++;
    if (ctx.state.snowState.freezeInserts >= 6) ctx.battle.iceCrash(2);
  }
  /* 除外区間（移行・DANGER・開幕・クリア確定後）は敵行動カウントも
     減らさない。次ラウンド正式開始（beginRound）後から減算再開 */
  if (ctx.state.battleOver || ctx.state.waveTransition || ctx.state.openingActive || ctx.state.cutinActive ||
      ctx.state.enemyCutinActive || !ctx.battle.roundCountingActive()) return;
  if (ctx.phys.stopActive()) return; // 時間凍結発動中は敵のカウントが減らない
  /* PV撮影スタジオのカカシ化＆敵攻撃OFF（Ver.-79）：カウント
     減算を止める（startEnemyAttack 側の早期returnと二重ガード） */
  if (ctx.state.pvStudio && ctx.state.pvKakashi) return;
  var attackers = [];
  ctx.state.enemies.forEach(function (e, idx) {
    // 攻撃モーション中は投入自体がロックされるため通常ここへ来ないが、
    // 着弾後の戻り動作中などでもその敵のカウントは減らさない（二重発動ロック）
    if (!e.alive || e.isAttacking) return;
    e.turn--;
    if (e.turn <= 0) { e.turn = 0; attackers.push(idx); }
    ctx.battle.updateEnemyUi(idx);
  });
  /* 複数体が同時に0になったら全員同時に予兆・モーションへ入り、
     着弾だけ0.25秒ずつずらして間延びさせない。
     通常エリア5〜8で生存中の敵リーダーが含まれる場合は暗転カットイン→新ギミック→通常攻撃 */
  if (attackers.length) ctx.battle.triggerEnemyTurnZero(attackers);
};

/* コイン投入ロック中か：いずれかの敵が攻撃モーション中で未着弾の間。
   WAVE／ステージクリア・ゲームオーバー・画面遷移など通常バトル外では
   常に解除扱いにし、ロックが残ってフリーズしないフェイルセーフにする */
ctx.battle.enemyAttackLockActive = function enemyAttackLockActive() {
  if (typeof ctx.state.enemies === "undefined" || !ctx.state.enemies || !ctx.state.enemies.length) return false;
  if (ctx.state.battleOver || ctx.state.finishPhase > 0 || ctx.state.waveTransition || ctx.state.warnSeqActive ||
      ctx.state.openingActive || ctx.state.screen !== "battle") return false;
  return ctx.state.enemies.some(function (e) {
    return e && e.alive && e.isAttacking && e.attack && !e.attack.impacted;
  });
};

ctx.battle.syncAttackLockUI = function syncAttackLockUI() {
  var on = false;
  try { on = ctx.battle.enemyAttackLockActive(); } catch (err) { on = false; }
  if (on === ctx.state.attackLockUiOn) return;
  ctx.state.attackLockUiOn = on;
  document.body.classList.toggle("enemy-attack-lock", on);
  var sign = document.getElementById("attackLockSign");
  if (sign) sign.setAttribute("aria-hidden", on ? "false" : "true");
  if (on && typeof ctx.phys.guide !== "undefined" && ctx.phys.guide) ctx.phys.guide.visible = false;
  /* 敵の攻撃開始時はCOMBO表示を即消し、「● 敵の攻撃中」バナーと
     重ならないようにする（コンボ数・倍率は保持） */
  if (on && typeof ctx.battle.hideHitCombo === "function") ctx.battle.hideHitCombo();
};

/* ロック中に盤面をタップされたら「敵の攻撃中」サインを弾ませる */
ctx.battle.pulseAttackLockSign = function pulseAttackLockSign() {
  var el = document.getElementById("attackLockSign");
  if (!el) return;
  el.classList.remove("denied"); void el.offsetWidth; el.classList.add("denied");
  setTimeout(function () { el.classList.remove("denied"); }, 340);
};

ctx.battle.enemyAttackPattern = function enemyAttackPattern(e) {
  if (e.pattern) return e.pattern; // エリア2の6体は個別指定（カモメッポ/ヤドバレル/ペンギード/ココガニ=突進、クラーケス/レヴィアード=射撃）
  // ボス・ドラゴン系（火・水・光）は射撃・ブレス、獣・物理系（木・闇）は突進
  return (e.boss || e.element === "fire" || e.element === "water" ||
          e.element === "light") ? "shot" : "rush";
};

ctx.battle.startEnemyAttack = function startEnemyAttack(idx, stagger) {
  var e = ctx.state.enemies[idx];
  if (!e || !e.alive || e.isAttacking || ctx.state.battleOver) return;
  /* PV撮影スタジオのカカシ化＆敵攻撃OFF（Ver.-79）：カウント減算
     停止（onCoinInserted側）と合わせた二重ガードで攻撃を開始
     させない。通常プレイでは pvKakashi は常に false */
  if (ctx.state.pvStudio && ctx.state.pvKakashi) return;
  e.isAttacking = true;
  e.turn = 0;
  var el = document.getElementById("enemy" + idx);
  var hpWrap = document.getElementById("playerHp");
  var rect = el ? el.getBoundingClientRect()
                : { left: 0, top: 0, width: 120, height: 120 };
  var hpRect = hpWrap ? hpWrap.getBoundingClientRect()
                      : { left: 0, top: window.innerHeight - 40, width: window.innerWidth };
  var fromX = rect.left + rect.width / 2;
  var fromY = rect.top + rect.height / 2;
  if (ctx.battle.raidActive()) {
    var raidAnchor = ctx.battle.pvRaidAnchor(idx);
    if (raidAnchor) { fromX = raidAnchor.x; fromY = raidAnchor.y; }
  }
  var hitAt = ctx.battle.ENEMY_ATK_HIT_SEC + (stagger || 0) * 0.25;
  var atk = {
    t: 0, startClock: ctx.state.enemyAtkClock, pattern: ctx.battle.enemyAttackPattern(e),
    hitAt: hitAt,
    /* Ver.-79：強襲は全員0.46秒固定。着弾時刻から逆算して
       launchAt を決めるため、複数同時攻撃でも強襲速度は同じで
       着弾タイミングだけ0.25秒ずつずれる。holdAt は頂点
       ホールド開始（溜め終了）時刻 */
    launchAt: hitAt - ctx.battle.ENEMY_ATK_RUSH_SEC,
    holdAt: hitAt - ctx.battle.ENEMY_ATK_RUSH_SEC -
      ctx.battle.ENEMY_ATK_HOLD_SEC,
    launched: false, impacted: false, extraTurn: 0,
    aura: null, label: null, clone: null, proj: null,
    ghosts: [], trails: [], ghostAt: 0, trailAt: 0,
    rect: rect, fromX: fromX, fromY: fromY,
    // 突進はHPバー手前中央寄りへ、光球はHPバー中央へ着弾する
    toX: fromX + (hpRect.left + hpRect.width / 2 - fromX) * 0.62,
    toY: hpRect.top - 56,
    projToX: hpRect.left + hpRect.width / 2,
    projToY: hpRect.top + 8
  };
  e.attack = atk;
  if (ctx.battle.raidActive()) {
    /* Ver.-81：旧スロットのオーラ／ATTACK!ラベル／shot光球は
       生成しない。表示は#raidBoss前面HUD、モーションは
       部位レイヤーの骨格駆動（updateEnemyAttacks）へ分離 */
    var raidLayer0 = ctx.battle.pvRaidLayer(idx);
    if (raidLayer0) raidLayer0.classList.add("raid-attacking");
  } else if (el) {
    el.classList.add("atk-charge");
    var aura = document.createElement("span");
    aura.className = "atk-aura";
    el.appendChild(aura);
    atk.aura = aura;
    var label = document.createElement("span");
    label.className = "atk-label";
    label.textContent = "ATTACK!";
    el.appendChild(label);
    atk.label = label;
  }
  if (atk.pattern === "shot" && !ctx.battle.raidActive()) {
    // タメの間、敵の前で属性色の光球が育つ
    var layer = document.getElementById("fxLayer");
    if (layer) {
      var proj = document.createElement("div");
      proj.className = "enemy-proj";
      proj.style.setProperty("--pc", ctx.save.ELEMENT_INFO[e.element].color);
      proj.style.width = "56px";
      proj.style.height = "56px";
      proj.style.left = (fromX - 28) + "px";
      proj.style.top = (fromY - rect.height * 0.04 - 28) + "px";
      layer.appendChild(proj);
      atk.proj = proj;
    }
  }
  ctx.battle.updateEnemyUi(idx); // バッジを「!!」に固定
  if (ctx.battle.raidActive()) ctx.battle.pvSyncRaidHud();
  ctx.audio.enemyChargeSound();
  ctx.battle.syncAttackLockUI(); // コイン投入ロック＋「敵の攻撃中」サイン表示
};

ctx.battle.launchEnemyAttack = function launchEnemyAttack(idx) {
  var e = ctx.state.enemies[idx], atk = e && e.attack;
  if (!atk || atk.launched) return;
  atk.launched = true;
  if (ctx.battle.raidActive()) {
    /* Ver.-81バグ根本修正：裏スロットのcloneNode・残像・
       通常敵shot光球・白い速度線を一切生成しない。
       叩きつけ／噛みつきは部位レイヤーが骨格駆動で再生し、
       ATTACK!は前面HUDで着弾まで表示維持する */
    if (idx === 1) ctx.audio.enemyShotSound();
    else ctx.audio.enemyAttackSound();
    ctx.battle.pvSyncRaidHud();
    return;
  }
  var el = document.getElementById("enemy" + idx);
  if (el) {
    el.classList.remove("atk-charge");
    el.classList.add("atk-action");
    el.style.transform = "";
  }
  if (atk.label) atk.label.style.opacity = "0";
  if (atk.pattern === "rush") {
    ctx.audio.enemyAttackSound(); // 風切り
    var layer = document.getElementById("fxLayer");
    if (el && layer) {
      /* バトルエリアは overflow:hidden のため、突進は前面レイヤーの
         クローンで手前まで飛び出させる（元の敵は隠す） */
      var clone = el.cloneNode(true);
      clone.removeAttribute("id");
      clone.classList.remove("targeted", "atk-charge", "atk-action", "hit");
      clone.querySelectorAll(".target-marker, .enemy-name, .atk-aura, .atk-label")
        .forEach(function (n) { n.remove(); });
      clone.classList.add("enemy-attack-clone");
      clone.style.left = atk.rect.left + "px";
      clone.style.top = atk.rect.top + "px";
      clone.style.width = atk.rect.width + "px";
      clone.style.right = "auto";
      clone.style.bottom = "auto";
      layer.appendChild(clone);
      atk.clone = clone;
      ["img", ".enemy-name", ".target-marker"].forEach(function (sel) {
        var n = el.querySelector(sel);
        if (n) n.style.visibility = "hidden";
      });
    }
  } else {
    ctx.audio.enemyShotSound(); // 発射・ブレス
  }
};

ctx.battle.spawnAttackGhost = function spawnAttackGhost(atk) {
  if (ctx.battle.raidActive()) return; /* 残像・速度線を生成しない */
  if (!atk.clone || ctx.state.prefersReduced) return;
  var layer = document.getElementById("fxLayer");
  if (!layer) return;
  var ghost = atk.clone.cloneNode(true);
  ghost.classList.add("enemy-attack-ghost");
  ghost.style.transform = atk.clone.style.transform;
  layer.appendChild(ghost);
  atk.ghosts.push(ghost);
  if (ghost.animate) {
    ghost.animate([{ opacity: 0.34 }, { opacity: 0 }],
      { duration: 280, easing: "ease-out" }).onfinish = function () {
        ghost.remove();
      };
  } else setTimeout(function () { ghost.remove(); }, 280);
  // スピード線（クローンの左右を上へ流れる）
  for (var s = -1; s <= 1; s += 2) {
    var line = document.createElement("div");
    line.className = "atk-speedline";
    line.style.left = (atk.curX + s * atk.rect.width * atk.curScale * 0.44) + "px";
    line.style.top = (atk.curY - 30) + "px";
    layer.appendChild(line);
    atk.ghosts.push(line);
    (function (node) {
      if (node.animate) {
        node.animate([
          { transform: "translateY(26px)", opacity: 0.95 },
          { transform: "translateY(-96px)", opacity: 0 }
        ], { duration: 300, easing: "ease-out" }).onfinish = function () {
          node.remove();
        };
      } else setTimeout(function () { node.remove(); }, 300);
    })(line);
  }
};

ctx.battle.spawnProjTrail = function spawnProjTrail(atk) {
  if (ctx.battle.raidActive()) return;
  if (!atk.proj || ctx.state.prefersReduced) return;
  var layer = document.getElementById("fxLayer");
  if (!layer) return;
  var trail = document.createElement("div");
  trail.className = "enemy-proj enemy-proj-trail";
  trail.style.setProperty("--pc", atk.proj.style.getPropertyValue("--pc"));
  var size = 56 * atk.curScale * 0.62;
  trail.style.width = size + "px";
  trail.style.height = size + "px";
  trail.style.left = (atk.curX - size / 2) + "px";
  trail.style.top = (atk.curY - size / 2) + "px";
  layer.appendChild(trail);
  atk.trails.push(trail);
  if (trail.animate) {
    trail.animate([
      { transform: "scale(1)", opacity: 0.55 },
      { transform: "scale(0.35)", opacity: 0 }
    ], { duration: 320, easing: "ease-out" }).onfinish = function () {
      trail.remove();
    };
  } else setTimeout(function () { trail.remove(); }, 320);
};

ctx.battle.cleanupAttackFx = function cleanupAttackFx(idx) {
  var e = ctx.state.enemies[idx], atk = e && e.attack;
  var el = document.getElementById("enemy" + idx);
  if (ctx.battle.raidActive()) {
    var raidLayer = ctx.battle.pvRaidLayer(idx);
    if (raidLayer) {
      raidLayer.classList.remove("raid-attacking", "raid-front");
      raidLayer.style.transform = "";
    }
  }
  if (atk) {
    if (atk.clone) atk.clone.remove();
    if (atk.proj) atk.proj.remove();
    atk.ghosts.forEach(function (n) { n.remove(); });
    atk.trails.forEach(function (n) { n.remove(); });
    if (atk.aura) atk.aura.remove();
    if (atk.label) atk.label.remove();
  }
  if (el) {
    el.classList.remove("atk-charge", "atk-action");
    el.style.transform = "";
    el.querySelectorAll(".atk-aura, .atk-label").forEach(function (n) {
      n.remove();
    });
    ["img", ".enemy-name", ".target-marker"].forEach(function (sel) {
      var n = el.querySelector(sel);
      if (n) n.style.visibility = "";
    });
  }
};

/* 攻撃後のカウントリセット値。通常敵は初期値（14〜20）を基準に、
   他の生存敵の残りカウントと重ならず、できるだけ離れる値を選ぶ
   （全員のカウントは投入のたびに同時に減るため、リセット時に
   重なると後で同時に0になってしまう）。ボスは18固定で、重なる
   取り巻きがいたらそちらの残りを1〜2ずらして分散を保つ。
   extra は攻撃モーション中に受けたダークスロウ（+5）の繰り越し */
ctx.battle.dispersedResetTurn = function dispersedResetTurn(idx, extra) {
  var e = ctx.state.enemies[idx];
  if (!e) return 18;
  extra = extra || 0;
  /* 大ボス攻撃カウント間隔化：リセット値＝他生存部位の最大残
     ＋間隔。PVは腕24／本体28を完全維持し、緊急限定は
     Ver.-107で腕25／本体35（data EMERGENCY_RAID一元） */
  if (ctx.battle.raidActive()) {
    var maxOther = 0;
    ctx.state.enemies.forEach(function (o, oi) {
      if (oi !== idx && o && o.alive) {
        maxOther = Math.max(maxOther, o.turn || 0);
      }
    });
    if (ctx.battle.emergencyRaidActive()) {
      var R = D.EMERGENCY_RAID || {};
      return maxOther + (idx === 1
        ? (R.rechargeBody || 35) : (R.rechargeArm || 25)) + extra;
    }
    return maxOther + (idx === 1 ? 28 : 24) + extra;
  }
  var others = [];
  ctx.state.enemies.forEach(function (o, oi) {
    if (oi !== idx && o && o.alive && !o.isAttacking) others.push(o.turn);
  });
  if (e.boss) {
    var baseBossTurn = e.enraged
      ? ctx.battle.enragedBossTurn(e)
      : (ctx.battle.isExtremeBattle() ? (e.turnMax || 15) : 18);
    var bossTurn = baseBossTurn + extra; // 上級怒り14・極上級怒り12(雪11)へ短縮
    ctx.state.enemies.forEach(function (o, oi) {
      if (oi === idx || !o || !o.alive || o.boss || o.isAttacking) return;
      if (o.turn !== bossTurn) return;
      var cands = [17, 19, 16, 20, 15, 14];
      for (var ci = 0; ci < cands.length; ci++) {
        if (others.indexOf(cands[ci]) < 0 && cands[ci] !== bossTurn) {
          o.turn = cands[ci];
          ctx.battle.updateEnemyUi(oi);
          break;
        }
      }
    });
    return bossTurn;
  }
  var best = e.turnMax, bestScore = -Infinity;
  var candLo = 14, candHi = 20; // 確定仕様：全難易度14〜20で分散
  for (var cand = candLo; cand <= candHi; cand++) {
    var value = cand + extra, minDist = 99, clash = false;
    others.forEach(function (t) {
      if (t === value) clash = true;
      minDist = Math.min(minDist, Math.abs(value - t));
    });
    if (clash) continue;
    // 他と2以上離れることを優先し、その中で初期値に近い値を選ぶ
    var score = Math.min(minDist, 3) * 100 - Math.abs(cand - e.turnMax) * 10 + minDist;
    if (score > bestScore) { bestScore = score; best = cand; }
  }
  return best + extra;
};

ctx.battle.finishEnemyAttack = function finishEnemyAttack(idx) {
  var e = ctx.state.enemies[idx];
  if (!e) return;
  var extra = e.attack ? e.attack.extraTurn : 0;
  ctx.battle.cleanupAttackFx(idx);
  e.isAttacking = false;
  e.attack = null;
  if (e.alive) e.turn = ctx.battle.dispersedResetTurn(idx, extra); // 分散を保ってリセット
  ctx.battle.updateEnemyUi(idx);
  if (ctx.battle.raidActive()) ctx.battle.pvSyncRaidHud();
  ctx.battle.syncAttackLockUI();
  if (typeof ctx.battle.flushPendingArea58Gimmick === "function") {
    ctx.battle.flushPendingArea58Gimmick();
  }
};

ctx.battle.cancelEnemyAttack = function cancelEnemyAttack(idx) {
  var e = ctx.state.enemies[idx];
  if (!e) return;
  ctx.battle.cleanupAttackFx(idx);
  e.isAttacking = false;
  e.attack = null;
  if (e.alive && e.turn <= 0) e.turn = ctx.battle.dispersedResetTurn(idx, 0);
  ctx.battle.updateEnemyUi(idx);
  if (ctx.battle.raidActive()) ctx.battle.pvSyncRaidHud();
  ctx.battle.syncAttackLockUI(); // 撃破キャンセル等で全攻撃が消えたら即ロック解除
  if (typeof ctx.battle.flushPendingArea58Gimmick === "function") {
    ctx.battle.flushPendingArea58Gimmick();
  }
};

ctx.battle.cancelAllEnemyAttacks = function cancelAllEnemyAttacks() {
  if (typeof ctx.battle.cancelEnemyCutin === "function") ctx.battle.cancelEnemyCutin();
  for (var i = 0; i < 3; i++) {
    if (ctx.state.enemies[i] && (ctx.state.enemies[i].isAttacking || ctx.state.enemies[i].attack)) {
      ctx.battle.cancelEnemyAttack(i);
    }
  }
  // 念のため前面レイヤーに残った突進クローン・光球も破棄する
  var layer = document.getElementById("fxLayer");
  if (layer) {
    layer.querySelectorAll(
      ".enemy-attack-clone, .enemy-proj, .atk-speedline")
      .forEach(function (n) { n.remove(); });
  }
  ctx.battle.syncAttackLockUI(); // クリア・敗北・リセットでもロックを残さない
};

ctx.battle.enemyAttackImpact = function enemyAttackImpact(idx) {
  var e = ctx.state.enemies[idx], atk = e && e.attack;
  if (!e || !atk) return;
  if (atk.proj) { atk.proj.remove(); atk.proj = null; }
  /* ダメージは着弾時点の最新状態で確定する（モーション中に発動した
     リーフバリア・回復が反映される） */
  /* 満月中は敵ATK1.5倍（永続満月のルナフェンリルは780→1170。
     e.atkは書き換えないので周期満月と重なっても二重掛けしない） */
  var dmgTaken = (typeof ctx.battle.fullMoonActive === "function" && ctx.battle.fullMoonActive())
    ? Math.round(e.atk * 1.5) : e.atk, blocked = false;
  if (typeof ctx.state.moonVeilRemain !== "undefined" && ctx.state.moonVeilRemain > 0) {
    blocked = true; // ムーンベール：被ダメージ40%軽減（消費しない）
    dmgTaken = Math.floor(dmgTaken * 0.6);
  }
  if (ctx.state.guardRemain > 0) { // ガード系：残り秒間軽減（消費しない）
    blocked = true;
    dmgTaken = Math.floor(dmgTaken * (ctx.state.guardRate || 0.65));
  }
  if (ctx.state.barrierActive) { // リーフバリア：次の一撃を軽減して消費
    ctx.state.barrierActive = false;
    blocked = true;
    dmgTaken = Math.floor(dmgTaken * ctx.state.barrierRate);
    ctx.state.barrierRate = 0.5;
    ctx.audio.barrierSound();
    ctx.battle.refreshSkillDisplay();
  }
  ctx.audio.playerDamageSound(); // 被ダメージ音（se_13）：HPが減る瞬間
  ctx.audio.enemyImpactThump();  // 重い着弾の低音を重ねる
  /* チュートリアル安全ガード（Ver.-51）：HP1で止めて敗北させない */
  ctx.state.playerHp = Math.max(ctx.state.tutorial ? 1 : 0,
    ctx.state.playerHp - dmgTaken);
  ctx.battle.updatePlayerHp();
  var flash = document.getElementById("damageFlash");
  if (flash && flash.animate) {
    flash.animate([{ opacity: 0 }, { opacity: 1, offset: 0.22 }, { opacity: 0 }],
      { duration: 560, easing: "ease-out" });
  }
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, ctx.state.prefersReduced ? 0.03 : 0.095);
  ctx.phys.state.shakeUntil = performance.now() + 460;
  if (!ctx.state.prefersReduced) { // 画面全体の強いシェイク（盤面カメラとDOM両方）
    var app = document.getElementById("app");
    if (app && app.animate) {
      app.animate([
        { transform: "translate(0,0)" },
        { transform: "translate(-7px,4px)" },
        { transform: "translate(6px,-4px)" },
        { transform: "translate(-4px,-3px)" },
        { transform: "translate(3px,2px)" },
        { transform: "translate(0,0)" }
      ], { duration: 420, easing: "ease-out" });
    }
  }
  var wrap = document.getElementById("playerHp");
  if (wrap) {
    wrap.classList.remove("hurt"); void wrap.offsetWidth; wrap.classList.add("hurt");
    setTimeout(function () { wrap.classList.remove("hurt"); }, 480);
    // 被ダメージ数値をHPバー付近へ大きくポップ表示
    var layer = document.getElementById("fxLayer");
    if (layer) {
      var hr = wrap.getBoundingClientRect();
      var pop = document.createElement("div");
      pop.className = "dmg player-dmg" + (blocked ? " blocked" : "");
      pop.innerHTML = (blocked
        ? '<span class="dmg-label">ガード！</span>' : "") + "-" + dmgTaken;
      pop.style.left = (hr.left + hr.width / 2) + "px";
      pop.style.top = (hr.top - 16) + "px";
      layer.appendChild(pop);
      if (pop.animate) {
        pop.animate([
          { transform: "translate(-50%,-50%) scale(.55)", opacity: 0 },
          { transform: "translate(-50%,-95%) scale(1.3)", opacity: 1, offset: 0.28 },
          { transform: "translate(-50%,-185%) scale(1)", opacity: 0 }
        ], { duration: 980, easing: "ease-out" }).onfinish = function () {
          pop.remove();
        };
      } else setTimeout(function () { pop.remove(); }, 980);
    }
  }
  if (ctx.state.playerHp <= 0) {
    ctx.state.playerHp = 0;
    ctx.battle.updatePlayerHp();
    if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.inBattle) {
      ctx.ptm.ptmOnPlayerDown(); // PTMは即終了せず立て直し（-30秒・全回復・マップへ）
      return;
    }
    if (ctx.battle.emergencyRaidActive()) {
      /* 本戦HP0は専用失敗リザルトへ（同フレーム本体0は勝利優先） */
      ctx.battle.finishRaid("emergency", "down");
      return;
    }
    ctx.state.battleOver = true;
    ctx.battle.clearActiveBuffsAndSkillTimers({ clearStock: true });
    ctx.battle.endRound(); // ゲームオーバー後は計上・未消化攻撃とも止める
    ctx.battle.clearSleepSave(); // ゲームオーバーでスリープ保存は消去
    ctx.battle.cancelAllEnemyAttacks(); // 残りの攻撃・飛翔弾も即破棄（追撃ダメージなし）
    if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs();
    ctx.battle.hideHitCombo();
    ctx.battle.updateTargetMarker(-1);
    ctx.battle.showBattleBanner("GAME OVER", "WAVE " + ctx.state.wave + " で力尽きた…", true);
    // ゲームオーバー時：バトル曲（最終ラウンド曲含む）を止めて
    // メニュー曲へ切り替える。「もう一度遊ぶ」で通常バトル曲、
    // 「ミッション選択へ」ではメニュー曲をそのまま継続する
    ctx.audio.enterMenuBgm();
  }
};

/* 攻撃モーションの進行（フレームから呼ぶ）。カットイン・編成等の
   一時停止中はフレーム側で呼ばれず、WARNING／WAVE移行・開幕・
   クリア一掃・ゲームオーバー中はここで止める（演出中は攻撃タイマーも
   止まる）。着弾前に敵が倒れていれば即キャンセルする */
ctx.battle.updateEnemyAttacks = function updateEnemyAttacks(dt) {
  if (ctx.state.screen !== "battle" || ctx.state.battleOver || ctx.state.finishPhase > 0 ||
      ctx.state.waveTransition || ctx.state.warnSeqActive || ctx.state.openingActive) {
    ctx.battle.syncAttackLockUI(); // バトル外・クリア・敗北ではロックを残さない
    return;
  }
  for (var idx = 0; idx < 3; idx++) {
   try {
    var e = ctx.state.enemies[idx];
    if (!e || !e.isAttacking || !e.attack) continue;
    if (!e.alive) { ctx.battle.cancelEnemyAttack(idx); continue; }
    var atk = e.attack;
    var el = document.getElementById("enemy" + idx);
    /* 実時間クロックとの差で進行（dt＝固定ステップ加算はしない。
       フレームが間引かれても・低fpsでも約2.60秒で着弾し、ポーズ中の
       経過時間はクロックが止まるため含まれない）。フレーム停滞で
       一気に着弾時刻を過ぎた場合も下の着弾処理で即着弾させる */
    atk.t = Math.max(0, ctx.state.enemyAtkClock - (atk.startClock || 0));
    if (atk.impacted &&
        atk.t > atk.hitAt + ctx.battle.ENEMY_ATK_RETURN_SEC + 0.8) {
      ctx.battle.finishEnemyAttack(idx); continue;
    }
    /* Ver.-79：フェーズは t と hitAt から導出する（スリープ保存
       形式不変・旧保存互換）。launchAt/holdAt が無い旧状態は
       hitAt から逆算して補う */
    if (typeof atk.launchAt !== "number") {
      atk.launchAt = atk.hitAt - ctx.battle.ENEMY_ATK_RUSH_SEC;
      atk.holdAt = atk.launchAt - ctx.battle.ENEMY_ATK_HOLD_SEC;
    }
    if (ctx.battle.raidActive()) {
      /* Ver.-81：大ボス専用モーションを敵攻撃骨格
         （着弾hitAt=2.60秒＋stagger／戻り0.30秒）へ完全同期。
         複数部位同時攻撃でも各レイヤーが独立再生される。
         クローン・残像・光球・速度線は生成しない */
      var raidLayer = ctx.battle.pvRaidLayer(idx);
      if (raidLayer) {
        raidLayer.classList.add("raid-attacking");
        raidLayer.style.transform =
          ctx.battle.pvRaidAttackTransform(idx, atk.t, atk.hitAt);
        /* Ver.-85：本体は攻撃後半のみ z-index 前面強調 */
        if (idx === 1) {
          raidLayer.classList.toggle("raid-front",
            atk.t >= atk.hitAt - 0.52);
        }
      }
      if (atk.t >= atk.launchAt && !atk.launched) {
        ctx.battle.launchEnemyAttack(idx);
      }
      if (!atk.impacted) {
        if (atk.t >= atk.hitAt) {
          atk.impacted = true;
          ctx.battle.syncAttackLockUI();
          ctx.battle.pvRaidImpactFx(idx);
          ctx.battle.enemyAttackImpact(idx);
          ctx.battle.syncAttackLockUI();
          ctx.battle.pvSyncRaidHud();
          if (ctx.state.battleOver) return;
        }
      } else {
        var raidRp = Math.min(1, Math.max(0,
          (atk.t - atk.hitAt - ctx.battle.ENEMY_ATK_HITSTOP_SEC) /
          ctx.battle.ENEMY_ATK_RETURN_SEC));
        if (raidRp >= 1) ctx.battle.finishEnemyAttack(idx);
      }
      continue;
    }
    if (atk.t < atk.launchAt) {
      /* ①溜め（0〜holdAt）：smoothstepでジワッと引き込み・振り上げ
         （translateY 0→-24px・scale 1→0.92）。
         ②頂点ホールド（holdAt〜launchAt）：振り上げ頂点で静止。
         オーラが集まり、ATTACK!が点滅する。HPはまだ減らない。
         省エネ（prefersReduced）では震えを出さない */
      var rawP = Math.min(1, atk.t / Math.max(0.1, atk.holdAt));
      var p = rawP * rawP * (3 - 2 * rawP); // smoothstep
      if (el) {
        var jitter = ctx.state.prefersReduced ? 0
          : Math.sin(atk.t * 64 + idx * 2.1) * (0.5 + 1.6 * p);
        el.style.transform = "translate(" + jitter.toFixed(1) + "px," +
          (-24 * p).toFixed(1) + "px) scale(" + (1 - 0.08 * p).toFixed(3) + ")";
      }
      if (atk.aura) {
        atk.aura.style.opacity =
          (0.30 + 0.62 * p + 0.10 * Math.sin(atk.t * 15)).toFixed(3);
        atk.aura.style.transform = "translate(-50%,-50%) scale(" +
          (0.72 + 0.40 * p + 0.04 * Math.sin(atk.t * 15)).toFixed(3) + ")";
      }
      if (atk.label) {
        atk.label.style.opacity =
          (Math.sin(atk.t * 17) > -0.25 ? 1 : 0.22).toFixed(2);
        atk.label.style.transform = "translateX(-50%) rotate(-4deg) scale(" +
          (1 + 0.09 * Math.sin(atk.t * 17)).toFixed(3) + ")";
      }
      if (atk.proj) { // 光球が敵の前で育ち、脈打つ
        var grow = 0.30 + 0.78 * p + 0.07 * Math.sin(atk.t * 16);
        atk.proj.style.transform = "scale(" + grow.toFixed(3) + ")";
        atk.curX = atk.fromX;
        atk.curY = atk.fromY - atk.rect.height * 0.04;
        atk.curScale = grow;
      }
      continue;
    }
    if (!atk.launched) ctx.battle.launchEnemyAttack(idx);
    /* ③強襲（launchAt〜hitAt・0.46秒固定）：全員同じ尺・同じ
       急加速で「ガッ！」と突っ込む（着弾だけ stagger 分ずれる） */
    var span = Math.max(0.1, atk.hitAt - atk.launchAt);
    var ap = Math.min(1, (atk.t - atk.launchAt) / span);
    if (atk.aura) {
      atk.aura.style.opacity = Math.max(0, 0.92 - ap * 1.5).toFixed(3);
    }
    if (!atk.impacted) {
      /* ②攻撃アクション：突進は手前へ急接近して拡大、光球は
         奥から手前HPバーへ拡大しながら飛んでくる */
      if (atk.pattern === "rush" && atk.clone) {
        var ease = Math.pow(ap, 2.8); // 急加速で一気に叩きつける（Ver.-79）
        atk.curX = atk.fromX + (atk.toX - atk.fromX) * ease;
        atk.curY = atk.fromY + (atk.toY - atk.fromY) * ease -
          Math.sin(ap * Math.PI) * 16 - 24 * (1 - ease);
        atk.curScale = 0.92 + ((ctx.state.prefersReduced ? 1.35 : 1.85) - 0.92) * ease;
        atk.clone.style.transform = "translate(" +
          (atk.curX - atk.fromX).toFixed(1) + "px," +
          (atk.curY - atk.fromY).toFixed(1) + "px) scale(" +
          atk.curScale.toFixed(3) + ") rotate(" +
          ((idx - 1) * -4 * ease).toFixed(1) + "deg)";
        if (atk.t - atk.ghostAt >= 0.07 && ap < 0.97) {
          atk.ghostAt = atk.t;
          ctx.battle.spawnAttackGhost(atk);
        }
      } else if (atk.pattern === "shot") {
        if (el) { // 振り上げ頂点（-24px・0.92）から前へ突き出して戻る
          var thrust = Math.sin(Math.min(1, ap * 3.2) * Math.PI);
          el.style.transform = "translateY(" + (-24 + 39 * thrust).toFixed(1) +
            "px) scale(" + (0.92 + 0.13 * thrust).toFixed(3) + ")";
        }
        if (atk.proj) {
          var ease2 = Math.pow(ap, 2.4); // rushと同じ急加速骨格（Ver.-79）
          var startY = atk.fromY - atk.rect.height * 0.04;
          atk.curX = atk.fromX + (atk.projToX - atk.fromX) * ease2;
          atk.curY = startY + (atk.projToY - startY) * ease2 -
            Math.sin(ap * Math.PI) * 26;
          atk.curScale = 1.12 + 1.68 * ease2;
          atk.proj.style.left = (atk.curX - 28) + "px";
          atk.proj.style.top = (atk.curY - 28) + "px";
          atk.proj.style.transform = "scale(" + atk.curScale.toFixed(3) + ")";
          if (atk.t - atk.trailAt >= 0.05 && ap < 0.97) {
            atk.trailAt = atk.t;
            ctx.battle.spawnProjTrail(atk);
          }
        }
      }
      if (atk.t >= atk.hitAt) {
        /* ③着弾：約2.60秒のタイミングで初めてダメージが確定する。
           全員の着弾が済んだ時点でコイン投入ロックを即解除する
           （敵が元の位置へ戻る間は投入してよい） */
        atk.impacted = true;
        ctx.battle.syncAttackLockUI();
        ctx.battle.enemyAttackImpact(idx);
        ctx.battle.syncAttackLockUI();
        if (ctx.state.battleOver) return; // ゲームオーバーで全攻撃破棄済み
      }
    } else {
      /* 着弾後：約0.07秒の軽いヒットストップ（着弾ポーズで一瞬
         静止）→0.30秒で高速戻り。射撃は姿勢を戻してから
         isAttacking を解除しカウントを初期値へリセットする */
      var rp = Math.min(1, Math.max(0,
        (atk.t - atk.hitAt - ctx.battle.ENEMY_ATK_HITSTOP_SEC) /
        ctx.battle.ENEMY_ATK_RETURN_SEC));
      var rq = 1 - Math.pow(1 - rp, 2);
      if (atk.pattern === "rush" && atk.clone) {
        var bx = atk.toX + (atk.fromX - atk.toX) * rq;
        var by = atk.toY + (atk.fromY - atk.toY) * rq -
          Math.sin(rp * Math.PI) * 22;
        var bs = (ctx.state.prefersReduced ? 1.35 : 1.85) +
          (1 - (ctx.state.prefersReduced ? 1.35 : 1.85)) * rq;
        atk.clone.style.transform = "translate(" +
          (bx - atk.fromX).toFixed(1) + "px," +
          (by - atk.fromY).toFixed(1) + "px) scale(" +
          bs.toFixed(3) + ") rotate(" +
          ((idx - 1) * -4 * (1 - rq)).toFixed(1) + "deg)";
      } else if (el) {
        el.style.transform = "";
      }
      if (rp >= 1) ctx.battle.finishEnemyAttack(idx);
    }
   } catch (err) {
     /* 例外時も攻撃とロックを確実に破棄してフリーズさせない */
     try { ctx.battle.cancelEnemyAttack(idx); } catch (err2) {
       if (ctx.state.enemies[idx]) {
         ctx.state.enemies[idx].isAttacking = false;
         ctx.state.enemies[idx].attack = null;
       }
     }
     ctx.battle.syncAttackLockUI();
   }
  }
  ctx.battle.syncAttackLockUI();
};

ctx.battle.onCoinFallen = function onCoinFallen(lane) {
  if (ctx.battle.emergencyClearCollectionBlocked()) return;
  if (ctx.state.finishSeMuted) { ctx.battle.updateHud(); return; } // リザルト表示後は数えない
  ctx.state.fallenCount++;
  ctx.state.laneCounts[lane]++;
  ctx.battle.flashLane(lane, false);
  ctx.phys.laneFlashUntil[lane] = performance.now() + 480; // レーン床が属性カラーにフラッシュ
  if (ctx.state.finishPhase > 0) {
    // 全回収フィニッシュ中：カウンターと獲得SE（通常の60%）だけ。
    // 表示コンボ・チャージ・攻撃は更新せず、SEピッチだけ回収枚数で音階上昇させる
    ctx.state.finishSeCombo++;
    ctx.audio.chime(ctx.state.finishSeCombo);
    ctx.battle.updateHud();
    return;
  }
  /* 除外区間（敵全滅〜次WAVE登場完了／DANGER中〜ボス正式開始／
     開幕配置中／クリア確定後）は味方攻撃カウントへ一切加算しない。
     既存の攻撃ドット／スキルチャージは維持し、銀コイン所持・
     落下コンボ・チャリンSE（下）は通常通り活かす */
  /* ダブルカウント中は攻撃チャージ・スキルゲージ・コンボ加算を
     2倍分として計上する。所持コイン（fallenCount）・リザルト
     獲得コインは等倍のまま（経済インフレ防止）。全レーン連動中は
     落ちたレーンに関わらず全5レーンの攻撃チャージが進行するが、
     スキルゲージは落ちたレーン分だけ（通常1倍／ダブル時のみ
     2倍）で、5レーン分に5倍化しない。どちらも roundActive ===
     false の除外区間では計上しない（この if の外では通常通り） */
  var counting = ctx.battle.roundCountingActive();
  if (counting) {
    var countMult = ctx.battle.doubleCountActive() ? 2 : 1;
    for (var gt = 0; gt < countMult; gt++) {
      ctx.battle.chargeLane(lane); // ゲージは落ちたレーンのみ（最大2倍）
    }
    var atkLanes = ctx.battle.allLaneActive() ? [0, 1, 2, 3, 4] : [lane];
    atkLanes.forEach(function (al) {
      ctx.state.laneAtkCount[al] += countMult;
      var need = ctx.save.partyMonster(al).need;
      while (ctx.state.laneAtkCount[al] >= need) {
        ctx.state.laneAtkCount[al] -= need;
        ctx.battle.shootLight(al, 1.0);
      }
    });
  }
  // コイン落下コンボ（獲得SEピッチ・フィーバー用）。
  // 画面表示のコンボはヒット式（registerHitCombo）が担う。
  // コンボブースト中は落下1枚で+2・維持約2.5秒、ダブルカウントと
  // 重複した場合は 2×2=+4（除外区間では通常の+1に戻す）
  var now = performance.now();
  var comboGain = counting
    ? (ctx.battle.comboBoostActive() ? 2 : 1) *
      (ctx.battle.doubleCountActive() ? 2 : 1)
    : 1;
  var comboWindow = ctx.battle.comboWindowMs();
  ctx.state.combo = (now - ctx.state.lastFallAt < comboWindow)
    ? ctx.state.combo + comboGain : comboGain;
  ctx.state.lastFallAt = now;
  // 維持時間内に落下がなければ途切れて0に戻り、獲得SEのピッチも
  // 1.00倍（元の高さ）へリセットされる
  clearTimeout(ctx.state.comboResetTimer);
  ctx.state.comboResetTimer = setTimeout(function () {
    ctx.state.combo = 0;
    document.body.classList.remove("fever");
  }, comboWindow);
  /* コンボ数ではスキルBOXを補充しない（撃破ドロップのみ） */
  ctx.audio.chime(ctx.state.combo);
  document.body.classList.toggle("fever", ctx.state.combo >= 10); // 10コンボ以上で筐体が虹色に点滅
  ctx.battle.updateHud();
};


/* ================= 両端ウォール（レーン1「両壁」で10秒） ================= */
/* スキルBOXが手前に落ちた時の適用範囲（Ver.-56で通常ルール統一）：
   通常・PTMともBOXが落ちたレーンのモンスターだけスキルストックを
   1（発動可能）にする。すでにストック1のキャラには上乗せしない。
   スキルは自動では発動しない。ゲージは0へ戻して次回分を貯め直す。
   PTM部屋クリア後の自動回収中に落ちたBOXも該当レーン分を
   ストックし、次の部屋・次の階へ引き継ぐ */
ctx.battle.onBoxFallen = function onBoxFallen(lane, silent) {
  if (ctx.battle.emergencyClearCollectionBlocked()) return;
  ctx.state.laneBoxCounts[lane]++;
  ctx.battle.flashLane(lane, true);
  ctx.phys.laneFlashUntil[lane] = performance.now() + 650;
  var ptmCollect = !!(ctx.state.finishMode && ctx.state.finishMode.ptmCollect);
  if (ctx.state.finishPhase > 0 && !ptmCollect) {
    // 通常フィナーレ一掃中：ストックは増やさず、獲得SE（60%）だけ鳴らす
    // （タイムアウトまとめ回収では silent で重ね鳴りを防ぐ）
    ctx.battle.updateHud();
    if (!silent) ctx.audio.boxFanfare();
    return;
  }
  var ptmBox = (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.inBattle);
  ctx.battle.addStock(lane); // 通常・PTMとも落ちたレーンのモンスターだけ
  /* 強制演出は無効化：割り込みポップアップ・光柱・硬直なし。
     SKILL!!点灯（addStock→updateHud）と軽い既存SEのみで処理する。
     通常ステージでは説明トーストも出さない（PTMのみ案内表示） */
  if (ptmBox) {
    ctx.battle.showBallToast("スキルBOXゲット！L" + (lane + 1) + "の仲間がスキルOK！",
      "blue", 2200);
  }
  ctx.battle.updateHud();
  ctx.audio.boxFanfare();
};

/* 覚醒の結晶を手前へ落として回収（ソロPTM専用）。横落ちは完全ロスト */
ctx.battle.onCrystalFallen = function onCrystalFallen(lane) {
  /* PTM部屋クリア後の自動回収（ptmCollect）中は手前落下で正常に
     獲得する（Ver.-56）。通常フィナーレ／時間切れ一掃では獲得しない */
  if (ctx.state.finishPhase > 0 &&
      !(ctx.state.finishMode && ctx.state.finishMode.ptmCollect)) return;
  ctx.battle.flashLane(lane, true);
  ctx.phys.laneFlashUntil[lane] = performance.now() + 650;
  if (typeof ctx.state.ptmRun === "undefined" || !ctx.state.ptmRun || !ctx.state.ptmRun.inBattle) return;
  ctx.state.ptmRun.crystals++;
  ctx.state.ptmRun.crystalsBoard = (ctx.state.ptmRun.crystalsBoard || 0) + 1;
  ctx.battle.spawnPillar(lane, true, ctx.state.laneEls[lane].getBoundingClientRect(),
    ctx.phys.container.getBoundingClientRect());
  ctx.battle.showBallToast("💎 CRYSTAL GET!! 覚醒の結晶+1", "crystal", 2400);
  ctx.audio.boxFanfare(); // 既存の獲得SE（se_05）
  if (typeof ctx.ptm.ptmUpdateHud === "function") ctx.ptm.ptmUpdateHud();
  ctx.battle.updateHud();
};

/* 左壁・右壁・幻影壁・スリップと、バトル連動系4種（クリ率UP・
   コンボブースト・ダブルカウント・全レーン連動）の期限をまとめて
   解除する（リセット・クリア確定・撤退系の共通経路）。見た目の
   アニメ進行度も0へ戻し、次回 updateWalls で壁・幻影が消える */
ctx.battle.clearBoardSkillTimers = function clearBoardSkillTimers() {
  ctx.phys.releaseMagnetCore(false); // 磁力塊も解除用スロットで安全解除する
  ctx.phys.cancelSeaQuake(); // 大海震のプッシャー停止も解除する
  ctx.phys.state.leftWallUntil = 0; ctx.phys.state.rightWallUntil = 0;
  ctx.phys.state.phantomWallUntil = 0; ctx.phys.state.slipUntil = 0;
  ctx.phys.state.critBuffUntil = 0; ctx.phys.state.critBuffBonus = 0;
  ctx.phys.state.comboBoostUntil = 0; ctx.phys.state.doubleCountUntil = 0;
  ctx.phys.state.allLaneUntil = 0;
  ctx.phys.state.vineReliefUntil = 0; ctx.phys.state.tailwindUntil = 0;
  ctx.phys.state.leftWallAnim = 0; ctx.phys.state.rightWallAnim = 0;
  ctx.phys.state.phantomAnim = 0;
  ctx.phys.state.leftWallOffCur = ctx.phys.WALL_DOWN_OFF;
  ctx.phys.state.rightWallOffCur = ctx.phys.WALL_DOWN_OFF;
  ctx.phys.state.leftWallWasActive = false;
  ctx.phys.state.rightWallWasActive = false;
  if (typeof ctx.phys.syncWallVisuals === "function") ctx.phys.syncWallVisuals();
};

ctx.battle.updateWalls = function updateWalls(dt, now) {
  /* 壁は左右独立（leftWallUntil／rightWallUntil、simTime基準）。
     両壁スキルは両方の期限を更新する。クリア時全回収フィニッシュ
     中は両側を自動展開して横落ちを完全に防ぐ（従来通り）。
     歯車メニュー・カットイン・スリープ中はフレーム側で呼ばれず
     simTimeも止まるため、残り時間・アニメとも完全停止する */
  var sides = [
    { until: "leftWallUntil", anim: "leftWallAnim", off: "leftWallOffCur",
      was: "leftWallWasActive", group: ctx.phys.wallGroupL, side: -1 },
    { until: "rightWallUntil", anim: "rightWallAnim", off: "rightWallOffCur",
      was: "rightWallWasActive", group: ctx.phys.wallGroupR, side: 1 }
  ];
  sides.forEach(function (s) {
    /* 通常フィナーレは両壁自動展開。PTM部屋回収は横落ちロストの
       ルールを守るため自動展開しない（Ver.-56） */
    var active = ctx.phys.state.simTime < ctx.phys.state[s.until] ||
      (ctx.state.finishPhase > 0 &&
        !(ctx.state.finishMode && ctx.state.finishMode.ptmCollect));
    if (ctx.phys.state[s.was] && !active) ctx.audio.wallDownSound();
    ctx.phys.state[s.was] = active;
    var target = active ? 1 : 0;
    var rate = dt / (target ? 0.55 : 0.7); // 上がるのに約0.55秒、下がるのに約0.7秒
    if (ctx.phys.state[s.anim] < target) {
      ctx.phys.state[s.anim] = Math.min(target, ctx.phys.state[s.anim] + rate);
      ctx.phys.bodies.forEach(function (b) {
        if (b.p[0] * s.side > 2.0) { b.asleep = false; b.sleepT = 0; }
      });
    } else if (ctx.phys.state[s.anim] > target) {
      ctx.phys.state[s.anim] = Math.max(target, ctx.phys.state[s.anim] - rate);
    }
    var a = ctx.phys.state[s.anim];
    var e = a * a * (3 - 2 * a); // smoothstep
    // 上がり切るとずれ0で、常設バンクと断面・高さが一致して一続きになる
    ctx.phys.state[s.off] = ctx.phys.WALL_DOWN_OFF * (1 - e);
    s.group.position.y = ctx.phys.state[s.off];
    s.group.visible = a > 0.01;
  });
  ctx.phys.sideWallEnvs.forEach(function (env) {
    var left = env.side < 0;
    var off = left ? ctx.phys.state.leftWallOffCur : ctx.phys.state.rightWallOffCur;
    var anim = left ? ctx.phys.state.leftWallAnim : ctx.phys.state.rightWallAnim;
    env.c[1] = env.baseY + off;
    if (env.mode === "slope") env.slopeBaseY = ctx.phys.SLOPE_BASE_Y + off;
    env.disabled = anim <= 0.01;
  });
  /* 幻影壁：当たり判定なしの紫〜青白い半透明カーテン。simTimeで
     揺らめくためポーズ中は止まる。物理壁と重なった側は物理壁が
     弾き、隙間から横落ちした分だけ collectFallen がワープ還元する */
  var phantomActive = ctx.phys.state.simTime < ctx.phys.state.phantomWallUntil;
  var pTarget = phantomActive ? 1 : 0;
  var pRate = dt / 0.35;
  if (ctx.phys.state.phantomAnim < pTarget) {
    ctx.phys.state.phantomAnim = Math.min(pTarget, ctx.phys.state.phantomAnim + pRate);
  } else if (ctx.phys.state.phantomAnim > pTarget) {
    ctx.phys.state.phantomAnim = Math.max(pTarget, ctx.phys.state.phantomAnim - pRate);
  }
  var pa = ctx.phys.state.phantomAnim;
  [ctx.phys.phantomWallL, ctx.phys.phantomWallR].forEach(function (pw, i) {
    if (!pw) return;
    pw.group.visible = pa > 0.01;
    var pulse = 0.5 + 0.5 * Math.sin(ctx.phys.state.simTime * 6 + i * 2.1);
    pw.mat.opacity = pa * (0.20 + 0.13 * pulse);
    pw.matEdge.opacity = pa * (0.45 + 0.35 * pulse);
  });
};


/* 一番下のレーンをタップしたら、そのレーンのスキルが発動する。
   発動できるのはストックの分だけで、ストックがなければ何も起きない。
   発動するとストックが1つ減る。時間制のスキル（両壁10秒／
   神威衝10秒／時間凍結5秒）は発動中に
   再発動すると残り時間がリセットされる。終焉衝は2往復の単発
   扱いで持続表示（左上ピル・カード枠）を持たない（Ver.-76）。 */
/* WAVE移行・ボス突入（WARNING!!!!〜FINAL ROUND）演出中は、すべての
   スキル持続タイマー（両壁・神威衝・時間凍結）を
   一時停止する。物理（simTime）は止めず、発動中の期限だけを進行分
   後ろへずらすことで残り秒数を凍結し、バトル再開と同時にカウントを
   再開する。コンボ・バフ/デバフは updateBattleTimers 側で停止済み */
ctx.battle.shiftSkillDeadlines = function shiftSkillDeadlines(d) {
  if (d <= 0) return;
  // 左壁・右壁・幻影壁・スリップと連動系4種もWAVE遷移・WARNING中は
  // 残り時間を凍結する
  ["leftWallUntil", "rightWallUntil", "phantomWallUntil", "slipUntil",
   "critBuffUntil", "comboBoostUntil", "doubleCountUntil",
   "allLaneUntil", "vineReliefUntil", "tailwindUntil"].forEach(function (k) {
    if (ctx.phys.state[k] > ctx.phys.state.simTime) ctx.phys.state[k] += d;
  });
  ctx.phys.shiftMagnetDeadlines(d); // 磁力塊の吸着・持続も凍結する
  if (ctx.phys.state.godUntil > ctx.phys.state.simTime) ctx.phys.state.godUntil += d;
  if (ctx.phys.state.godPusherUntil > ctx.phys.state.simTime) ctx.phys.state.godPusherUntil += d;
  /* 台パンは1回一撃のため持続タイマーなし */
  if (ctx.phys.state.stopUntil > ctx.phys.state.simTime) ctx.phys.state.stopUntil += d;
};

/* 発動中なら残り秒数（時間制）か 0（一回きりで実行中）、
   発動していなければ -1 を返す。盤面一掃（sweepState）はスキルでは
   ないため、終焉衝の表示には一切含まれない（終焉衝自体も単発扱いで
   持続表示なし） */
ctx.battle.skillRemain = function skillRemain(lane) {
  var fx = ctx.save.partyMonster(lane).effect;
  if (fx === "wall") {
    // 両壁：両側とも生きている間だけ、短い側の残りを表示する
    var lRem = ctx.phys.state.leftWallUntil - ctx.phys.state.simTime;
    var rRem = ctx.phys.state.rightWallUntil - ctx.phys.state.simTime;
    return (lRem > 0 && rRem > 0) ? Math.min(lRem, rRem) : -1;
  }
  if (fx === "leftWall") return ctx.phys.state.simTime < ctx.phys.state.leftWallUntil ? ctx.phys.state.leftWallUntil - ctx.phys.state.simTime : -1;
  if (fx === "rightWall") return ctx.phys.state.simTime < ctx.phys.state.rightWallUntil ? ctx.phys.state.rightWallUntil - ctx.phys.state.simTime : -1;
  if (fx === "phantomWall") return ctx.phys.state.simTime < ctx.phys.state.phantomWallUntil ? ctx.phys.state.phantomWallUntil - ctx.phys.state.simTime : -1;
  if (fx === "slip" || fx === "frostBreak") return ctx.phys.state.simTime < ctx.phys.state.slipUntil ? ctx.phys.state.slipUntil - ctx.phys.state.simTime : -1;
  if (fx === "critBuff") return ctx.phys.state.simTime < ctx.phys.state.critBuffUntil ? ctx.phys.state.critBuffUntil - ctx.phys.state.simTime : -1;
  if (fx === "comboBoost") return ctx.phys.state.simTime < ctx.phys.state.comboBoostUntil ? ctx.phys.state.comboBoostUntil - ctx.phys.state.simTime : -1;
  if (fx === "abyssDouble") return ctx.phys.state.simTime < ctx.phys.state.doubleCountUntil ? ctx.phys.state.doubleCountUntil - ctx.phys.state.simTime : -1;
  if (fx === "infernoAll") return ctx.phys.state.simTime < ctx.phys.state.allLaneUntil ? ctx.phys.state.allLaneUntil - ctx.phys.state.simTime : -1;
  if (fx === "moonlightHowl") return ctx.phys.state.simTime < ctx.phys.state.slipUntil ? ctx.phys.state.slipUntil - ctx.phys.state.simTime : -1;
  /* 終焉衝は単発スキル扱い（Ver.2026-12-26-35、Ver.-76で2往復化）：
     2往復の実行中も左上ピル・カード枠の「発動中！」を出さない。
     物理と二重発火防止ガード（endState／endQueued）は内部状態
     としてそのまま維持する */
  if (fx === "endPusher") return -1;
  if (fx === "godPusher") return ctx.phys.state.simTime < ctx.phys.state.godUntil ? ctx.phys.state.godUntil - ctx.phys.state.simTime : -1;
  if (fx === "taipan") return -1; // 1回一撃（持続・再使用カウントダウンなし）
  if (fx === "stop") return ctx.phys.state.simTime < ctx.phys.state.stopUntil ? ctx.phys.state.stopUntil - ctx.phys.state.simTime : -1;
  if (fx === "moonVeil") return ctx.state.moonVeilRemain > 0 ? ctx.state.moonVeilRemain : -1;
  if (fx === "magnet") return ctx.phys.magnetRemain();
  if (fx === "leafHeal") return ctx.phys.state.simTime < ctx.phys.state.vineReliefUntil ? ctx.phys.state.vineReliefUntil - ctx.phys.state.simTime : -1;
  if (fx === "tailwind") return ctx.phys.state.simTime < ctx.phys.state.tailwindUntil ? ctx.phys.state.tailwindUntil - ctx.phys.state.simTime : -1;
  if (fx === "rootWall") {
    var rl = ctx.phys.state.leftWallUntil - ctx.phys.state.simTime;
    var rr = ctx.phys.state.rightWallUntil - ctx.phys.state.simTime;
    return (rl > 0 && rr > 0) ? Math.min(rl, rr) : -1;
  }
  if (fx === "worldTree") return ctx.phys.state.simTime < ctx.phys.state.allLaneUntil ? ctx.phys.state.allLaneUntil - ctx.phys.state.simTime : -1;
  if (fx === "sunRegalia" || fx === "eclipseEnd") return ctx.phys.state.simTime < ctx.phys.state.doubleCountUntil ? ctx.phys.state.doubleCountUntil - ctx.phys.state.simTime : -1;
  if (fx === "spark") return ctx.phys.state.simTime < ctx.phys.state.critBuffUntil ? ctx.phys.state.critBuffUntil - ctx.phys.state.simTime : -1;
  if (fx === "thunderHeart") return ctx.phys.state.simTime < ctx.phys.state.comboBoostUntil ? ctx.phys.state.comboBoostUntil - ctx.phys.state.simTime : -1;
  if (fx === "heavenThunder") return ctx.phys.state.simTime < ctx.phys.state.godUntil ? ctx.phys.state.godUntil - ctx.phys.state.simTime : -1;
  if (fx === "forestBreath" || fx === "lightningCheer") return ctx.state.atkBuffRemain > 0 ? ctx.state.atkBuffRemain : -1;
  if (fx === "hourglassCurse" || fx === "darkOrder") return ctx.state.takenDebuffRemain > 0 ? ctx.state.takenDebuffRemain : -1;
  if (fx === "sporeGuard" || fx === "stoneGuard") return ctx.state.guardRemain > 0 ? ctx.state.guardRemain : -1;
  if (fx === "seaQuake") return -1; // 単発扱い：ピル・カード「発動中！」なし
  return -1; // 即時効果・バフ系はステータスピル側で表示する
};

ctx.battle.refreshSkillDisplay = function refreshSkillDisplay() {
  /* スキルロック中はカードをタップ不可にする（見た目は変えず
     pointer-events のみ。発動可否の最終判定は activateSkill 側） */
  var locked = typeof ctx.battle.skillActivationLocked === "function" &&
    ctx.battle.skillActivationLocked();
  /* 左上バフピルの一元化（Ver.2026-12-26-34）：盤面系・ステータス系
     ピルで表示する効果はレーン別ピルを出さず、同一効果は必ず1ピルのみ。
     カード枠内の「残り◯.◯秒」は従来通り全レーンで表示する */
  var boardPillEffects = { wall: 1, leftWall: 1, rightWall: 1,
    phantomWall: 1, slip: 1, frostBreak: 1, moonlightHowl: 1,
    critBuff: 1, comboBoost: 1, abyssDouble: 1, infernoAll: 1,
    moonVeil: 1, magnet: 1, rootWall: 1, worldTree: 1,
    sunRegalia: 1, eclipseEnd: 1, spark: 1, thunderHeart: 1,
    forestBreath: 1, lightningCheer: 1, hourglassCurse: 1,
    darkOrder: 1, sporeGuard: 1, stoneGuard: 1 };
  var lanePillSeen = {};
  for (var i = 0; i < ctx.phys.LANE_COUNT; i++) {
    /* 残り秒数は1回だけ計算し、カード表示と左上バッジで
       同一のタイマー変数・同一の文字列を毎フレーム共有する
       （神威衝重ね掛けでも表示がズレない） */
    var rem = ctx.battle.skillRemain(i), active = rem >= 0;
    var secText = rem > 0 ? rem.toFixed(1) + "秒" : "発動中";
    ctx.state.laneEls[i].classList.toggle("active", active);
    ctx.state.laneEls[i].classList.toggle("skill-locked", locked);
    var ariaDis = locked ? "true" : "false";
    if (ctx.state.laneEls[i].getAttribute("aria-disabled") !== ariaDis) {
      ctx.state.laneEls[i].setAttribute("aria-disabled", ariaDis);
    }
    var text;
    if (active && rem > 0) text = "残り" + secText;
    else if (active) text = "発動中！";
    else {
      var laneMon2 = ctx.save.partyMonster(i);
      text = laneMon2 && laneMon2.noSkill ? "スキルなし"
        : ctx.state.laneStock[i] > 0 ? "タップで発動" : "ストックなし";
    }
    if (ctx.state.laneActionEls[i].textContent !== text) ctx.state.laneActionEls[i].textContent = text;
    var laneFx = ctx.save.partyMonster(i).effect;
    var showLanePill = active && !boardPillEffects[laneFx] &&
      !lanePillSeen[laneFx];
    if (showLanePill) lanePillSeen[laneFx] = 1;
    ctx.state.skillPillEls[i].classList.toggle("show", showLanePill);
    if (showLanePill) { // 編成変更後もピルのスキル名を現行パーティへ同期
      var pillLabel = ctx.state.skillPillEls[i].querySelector("span:nth-child(2)");
      var pillShort = ctx.save.partyMonster(i).short;
      if (pillLabel && pillLabel.textContent !== pillShort) {
        pillLabel.textContent = pillShort;
      }
    }
    if (showLanePill && ctx.state.skillPillSecEls[i].textContent !== secText) {
      ctx.state.skillPillSecEls[i].textContent = secText;
    }
  }
  if (ctx.state.atkBuffPillEl) {
    ctx.state.atkBuffPillEl.classList.toggle("show", ctx.state.atkBuffRemain > 0);
    if (ctx.state.atkBuffRemain > 0) {
      if (ctx.state.atkBuffPillLabelEl) {
        var bLabel = "攻撃UP×" + (ctx.state.atkBuffMult || 1.3);
        if (ctx.state.atkBuffPillLabelEl.textContent !== bLabel) {
          ctx.state.atkBuffPillLabelEl.textContent = bLabel;
        }
      }
      var bsec = ctx.state.atkBuffRemain.toFixed(1) + "秒";
      if (ctx.state.atkBuffPillSecEl.textContent !== bsec) ctx.state.atkBuffPillSecEl.textContent = bsec;
    }
  }
  if (ctx.state.takenPillEl) {
    ctx.state.takenPillEl.classList.toggle("show", ctx.state.takenDebuffRemain > 0);
    if (ctx.state.takenDebuffRemain > 0) {
      if (ctx.state.takenPillLabelEl) {
        var tLabel = "被ダメUP×" + (ctx.state.takenDebuffMult || 1.5);
        if (ctx.state.takenPillLabelEl.textContent !== tLabel) {
          ctx.state.takenPillLabelEl.textContent = tLabel;
        }
      }
      var tsec = ctx.state.takenDebuffRemain.toFixed(1) + "秒";
      if (ctx.state.takenPillSecEl.textContent !== tsec) ctx.state.takenPillSecEl.textContent = tsec;
    }
  }
  if (ctx.state.barrierPillEl) {
    ctx.state.barrierPillEl.classList.toggle("show", ctx.state.barrierActive);
    if (ctx.state.barrierActive && ctx.state.barrierPillSecEl) {
      /* ＋覚醒コノハは65%軽減（barrierRate=0.35）を正しく表示 */
      var barrierText = Math.round((1 - ctx.state.barrierRate) * 100) + "%軽減";
      if (ctx.state.barrierPillSecEl.textContent !== barrierText) {
        ctx.state.barrierPillSecEl.textContent = barrierText;
      }
    }
  }
  if (ctx.state.guardPillEl) {
    ctx.state.guardPillEl.classList.toggle("show", ctx.state.guardRemain > 0);
    if (ctx.state.guardRemain > 0) {
      if (ctx.state.guardPillLabelEl) {
        var gLabel = "ガード" +
          Math.round((1 - (ctx.state.guardRate || 0.65)) * 100) + "%軽減";
        if (ctx.state.guardPillLabelEl.textContent !== gLabel) {
          ctx.state.guardPillLabelEl.textContent = gLabel;
        }
      }
      var gsec = ctx.state.guardRemain.toFixed(1) + "秒";
      if (ctx.state.guardPillSecEl.textContent !== gsec) ctx.state.guardPillSecEl.textContent = gsec;
    }
  }
  if (ctx.state.moonVeilPillEl) {
    ctx.state.moonVeilPillEl.classList.toggle("show", ctx.state.moonVeilRemain > 0);
    if (ctx.state.moonVeilRemain > 0) {
      var msec = ctx.state.moonVeilRemain.toFixed(1) + "秒";
      if (ctx.state.moonVeilPillSecEl.textContent !== msec) {
        ctx.state.moonVeilPillSecEl.textContent = msec;
      }
    }
  }
  /* 盤面系持続ピル（左壁・右壁・両壁・幻影壁・スリップ）。
     期限は phys.state の simTime 基準なので、メニュー・カットイン・
     スリープ中は表示秒数も止まる。両側とも生きている間は「両壁」
     ピルにまとめ、片側だけの間は左壁／右壁ピルで示す */
  (function () {
    var nowT = ctx.phys.state.simTime;
    var lRem = ctx.phys.state.leftWallUntil - nowT;
    var rRem = ctx.phys.state.rightWallUntil - nowT;
    var both = lRem > 0 && rRem > 0;
    function boardPill(el, secEl, remain, show) {
      if (!el) return;
      el.classList.toggle("show", !!show);
      if (show && secEl) {
        var t = remain.toFixed(1) + "秒";
        if (secEl.textContent !== t) secEl.textContent = t;
      }
    }
    boardPill(ctx.state.leftWallPillEl, ctx.state.leftWallPillSecEl, lRem, lRem > 0 && !both);
    boardPill(ctx.state.rightWallPillEl, ctx.state.rightWallPillSecEl, rRem, rRem > 0 && !both);
    boardPill(ctx.state.bothWallPillEl, ctx.state.bothWallPillSecEl,
      Math.min(lRem, rRem), both);
    var phRem = ctx.phys.state.phantomWallUntil - nowT;
    boardPill(ctx.state.phantomPillEl, ctx.state.phantomPillSecEl, phRem, phRem > 0);
    var slRem = ctx.phys.state.slipUntil - nowT;
    boardPill(ctx.state.slipPillEl, ctx.state.slipPillSecEl, slRem, slRem > 0);
    /* バトル連動系持続ピル（クリ率UP／コンボ×2／2倍カウント／
       全レーン連動）。期限は同じ simTime 基準で、メニュー・
       カットイン・スリープ中は表示秒数も止まる */
    var crRem = ctx.phys.state.critBuffUntil - nowT;
    boardPill(ctx.state.critBuffPillEl, ctx.state.critBuffPillSecEl,
      crRem, crRem > 0);
    if (crRem > 0 && ctx.state.critBuffPillLabelEl) {
      var crLabel = "クリ率UP+" +
        Math.round(ctx.phys.state.critBuffBonus * 100) + "%";
      if (ctx.state.critBuffPillLabelEl.textContent !== crLabel) {
        ctx.state.critBuffPillLabelEl.textContent = crLabel;
      }
    }
    var cbRem = ctx.phys.state.comboBoostUntil - nowT;
    boardPill(ctx.state.comboBoostPillEl, ctx.state.comboBoostPillSecEl,
      cbRem, cbRem > 0);
    var dcRem = ctx.phys.state.doubleCountUntil - nowT;
    boardPill(ctx.state.doubleCountPillEl, ctx.state.doubleCountPillSecEl,
      dcRem, dcRem > 0);
    var alRem = ctx.phys.state.allLaneUntil - nowT;
    boardPill(ctx.state.allLanePillEl, ctx.state.allLanePillSecEl,
      alRem, alRem > 0);
    var mgRem = ctx.phys.magnetRemain();
    boardPill(ctx.state.magnetPillEl, ctx.state.magnetPillSecEl,
      mgRem, mgRem > 0);
  })();
  ctx.battle.updateSeaQuakeFx(); // 大海震の水演出をsimTime進行へ同期
  var stopFxEl = document.getElementById("stopFx");
  if (stopFxEl) stopFxEl.classList.toggle("show", ctx.phys.state.simTime < ctx.phys.state.stopUntil);
  // 時間凍結発動中は全敵のカウントバッジをシアン発光＋時間凍結ラベルでロック表示
  document.body.classList.toggle("stop-active", ctx.phys.state.simTime < ctx.phys.state.stopUntil);
};

/* 台パンの一撃衝撃（1回きり）。手前で落ちかけの銀コイン・引っかかった
   スキルBOX・時限ボム・マグマ玉を一気に前へ跳ねさせる詰めの一撃 */
ctx.battle.taipanShock = function taipanShock(scale) {
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  ctx.phys.state.shakeAmp = (reduced ? 0.04 : 0.16) * (0.55 + 0.45 * scale);
  ctx.phys.state.shakeUntil = performance.now() + 480;
  var ring = document.getElementById("shockRing");
  if (ring && !reduced) {
    ring.classList.remove("go"); void ring.offsetWidth; ring.classList.add("go");
  }
  var frontZ = ctx.phys.pusherFrontZ();
  ctx.phys.bodies.forEach(function (b) {
    if (b.dropping || b.shelfDrop || b.counted || b.sideFallen) return;
    if (b.p[1] < -0.15 || b.p[2] > 1.35) return; // 受け皿・レーンの中は対象外
    b.asleep = false; b.sleepT = 0;
    /* 台を叩いた衝撃で跳ね上がり、放物線を描いて手前へ飛ぶ。
       奥のコインほど高く・遠くへ、手前のコインは低く短く跳ねる。
       着地先を台の範囲内（手前の縁の少し手前まで）に収めるよう、
       上向きの初速から滞空時間を求め、それで手前向きの初速を決める。
       横は中央寄りに戻す向きだけ付けて、横から落ちにくくする。 */
    var z = b.p[2];
    var backness = Math.max(0, Math.min(1, (0.9 - z) / 4.6)); // 一番奥で1、手前で0
    var vy, targetZ;
    if (b.kind === "ball") {
      vy = (3.0 + 0.9 * backness) * (0.62 + 0.38 * scale); // 球は弾んで転がり、手前へ寄る
      targetZ = Math.min(z + (0.45 + 1.15 * backness) * scale, 1.05);
    } else if (b.kind === "box") {
      /* スキルBOX・時限ボム・マグマ玉・黒曜石：引っかかりを外して
         手前へ大きく跳ねさせる（手前寄りなら落下口を越える位置まで） */
      vy = (3.0 + 0.7 * backness) * (0.65 + 0.35 * scale);
      targetZ = Math.min(z + (0.55 + 0.75 * backness) * scale, 1.28);
      if (z > 0.35) targetZ = Math.max(targetZ, 1.22);
    } else {
      vy = (4.6 + 2.0 * backness + Math.random() * 0.35) * (0.62 + 0.38 * scale); // 頂点は約0.45〜0.95（コインの直径弱）
      var travel = (0.75 + 2.55 * Math.pow(backness, 1.15)) * (0.55 + 0.45 * scale);
      targetZ = Math.min(z + travel, 0.95); // 落下口の少し手前に着地して雪崩につなげる
      if (z > 0.35) targetZ = Math.max(targetZ, Math.min(z + 0.85, 1.28)); // 落ちかけは一気に落とす
    }
    targetZ = Math.max(targetZ, z + 0.30);
    // 着地する高さの見積もり：プッシャーの上から下の台へ移る分は段差を引く
    var crossing = z < frontZ && targetZ > frontZ;
    var yLand = Math.max(0.10, Math.min(1.15, b.p[1] - (crossing ? ctx.phys.shelfTop() : 0)));
    var dropH = Math.max(0, b.p[1] - yLand);
    var flyT = (vy + Math.sqrt(vy * vy + 2 * (-ctx.phys.GRAV) * dropH)) / (-ctx.phys.GRAV);
    var vz = Math.min(5.0, (targetZ - z) / flyT);
    var targetX = Math.max(-1.95, Math.min(1.95, b.p[0]));
    var vx = (targetX - b.p[0]) / flyT * 0.85 + (Math.random() - 0.5) * 0.15;
    b.v = [vx, vy, vz];
    b.w = [(Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8];
    b.taipanFlyUntil = ctx.phys.state.simTime + flyT * 0.92;
    b.taipanQ = b.kind === "coin" ? ctx.phys.flatQuat(b) : null;
  });
};
 // 現在再生中のカットイン長（スリープ残り計算用）
/* 透過立ち絵＋属性別CSSアニメ合成カットイン（Ver.2026-12-26-26）。
   1体計約1.0秒（スライドイン0.15→タメ0.7→スライドアウト0.15）、
   通常クエスト・ソロPTM共通。画面タップで即スキップできるため
   PTMでもテンポを損なわない。カットイン中のPTMタイマー停止は維持 */
ctx.battle.cutinDurationMs = function cutinDurationMs() {
  return 1000;
};

ctx.battle.cancelCutin = function cancelCutin() {
  ctx.state.cutinToken++;
  if (ctx.state.cutinTimer) { clearTimeout(ctx.state.cutinTimer); ctx.state.cutinTimer = null; }
  ctx.state.cutinAnims.forEach(function (a) { a.cancel(); });
  ctx.state.cutinAnims = [];
  var wrap = document.getElementById("cutin");
  if (wrap && !ctx.state.enemyCutinActive) {
    wrap.classList.remove("play", "short", "el-fire", "el-water",
      "el-wood", "el-light", "el-dark");
  }
  ctx.state.cutinActive = false;
  if (typeof ctx.state.isSkillCutinActive !== "undefined") ctx.state.isSkillCutinActive = false;
  ctx.state.cutinLane = -1;
  ctx.state.cutinComboRemain = 0;
  if (typeof ctx.state.pendingSkillTimers !== "undefined") {
    ctx.state.pendingSkillTimers.forEach(function (t) { clearTimeout(t); });
    ctx.state.pendingSkillTimers.length = 0;
  }
};

ctx.battle.playCutin = function playCutin(lane, token, durMs) {
  if (ctx.state.enemyCutinActive) ctx.battle.cancelEnemyCutin();
  var wrap = document.getElementById("cutin");
  var img = document.getElementById("cutinImg");
  var mon = ctx.save.partyMonster(lane);
  ctx.state.cutinAnims.forEach(function (a) { try { a.cancel(); } catch (e) {} });
  ctx.state.cutinAnims = [];
  var labelEl = wrap && wrap.querySelector ? wrap.querySelector(".cp-label") : null;
  if (labelEl) labelEl.textContent = "SKILL!!";
  // 立ち絵＋テキストはデータ定義から自動描画（全エリア共通）
  img.src = mon.battleSprite;
  img.alt = mon.name + " " + mon.skillName;
  img.style.filter = "";
  var fb = document.getElementById("cutinFallback");
  if (fb) {
    fb.querySelector(".cf-name").textContent = mon.name;
    fb.querySelector(".cf-skill").textContent = mon.skillName;
    fb.style.display = "none";
  }
  img.style.visibility = "visible";
  img.onerror = function () { // 立ち絵が読めない時だけ名前＋スキル名枠へ
    img.style.visibility = "hidden";
    if (fb) fb.style.display = "grid";
  };
  document.getElementById("cutinName").textContent = mon.name;
  document.getElementById("cutinRarity").textContent = ctx.save.rarityLabel(mon);
  document.getElementById("cutinSkillName").textContent = mon.skillName;
  document.getElementById("cutinSkillDesc").textContent = ctx.save.skillDescEff(mon);
  wrap.style.setProperty("--ci-dur", (durMs || 1000) + "ms");
  wrap.classList.remove("play", "short", "enemy-cutin", "enemy-area5", "enemy-area6",
    "enemy-area7", "enemy-area8", "el-fire", "el-water",
    "el-wood", "el-light", "el-dark");
  void wrap.offsetWidth; // CSSアニメーションを最初から再生する
  /* 大海震は水・蒼、獄炎引力は赤・橙の演出色（属性自体は現行維持） */
  var cutinEl = mon.effect === "seaQuake" ? "water"
    : mon.effect === "magnet" ? "fire" : mon.element;
  wrap.classList.add("el-" + cutinEl, "play");
  void wrap.offsetWidth; // アニメーション生成を確定してから収集する
  ctx.audio.cutinSound(); // カットイン出現の瞬間にスキル発動SE（se_01）
  /* メニュー完全一時停止・スリープ凍結で止められるよう、CSSアニメも
     WAAPI Animation として一括収集する（pause/play/cancel 共通経路） */
  if (wrap.getAnimations) {
    ctx.state.cutinAnims = wrap.getAnimations({ subtree: true });
  }
};

/* カットイン終了と同時にスキル効果を発動し、バトルを再開する。
   実時間で進む表示系タイマー（コンボ途切れ・レーン発光・ポケットへ
   沈む動き・長押し判定）は停止していた分だけ後ろへずらす */
ctx.battle.endCutin = function endCutin(token, lane) {
  if (token !== ctx.state.cutinToken) return;
  if (ctx.state.cutinTimer) { clearTimeout(ctx.state.cutinTimer); }
  ctx.state.cutinTimer = null;
  ctx.state.cutinAnims = [];
  /* 戻すのはカットイン側のフラグだけ。WAVE遷移・クリア進行の
     フラグやタイマーには触れず、進行中の遷移を上書きしない */
  ctx.state.cutinActive = false;
  ctx.state.isSkillCutinActive = false;
  ctx.state.cutinLane = -1;
  var wrap = document.getElementById("cutin");
  if (wrap && !ctx.state.enemyCutinActive) {
    wrap.classList.remove("play", "short", "enemy-cutin", "enemy-area5", "enemy-area6",
      "enemy-area7", "enemy-area8", "el-fire", "el-water",
      "el-wood", "el-light", "el-dark");
    var lbl = wrap.querySelector ? wrap.querySelector(".cp-label") : null;
    if (lbl) lbl.textContent = "SKILL!!";
  }
  var dur = Math.max(0, performance.now() - ctx.state.cutinStartedAt);
  if (ctx.state.combo > 0 && ctx.state.cutinComboRemain > 0) {
    ctx.state.lastFallAt = performance.now() -
      (ctx.battle.comboWindowMs() - ctx.state.cutinComboRemain);
    clearTimeout(ctx.state.comboResetTimer);
    ctx.state.comboResetTimer = setTimeout(function () {
      ctx.state.combo = 0;
      document.body.classList.remove("fever");
    }, ctx.state.cutinComboRemain);
  }
  // ヒットコンボ・バフの残り時間はフレーム側で止まっていた分、そのまま再開する
  ctx.state.cutinComboRemain = 0;
  ctx.phys.laneFlashUntil.forEach(function (v, i) { ctx.phys.laneFlashUntil[i] = v ? v + dur : v; });
  ctx.phys.bodies.forEach(function (b) {
    if (b.countedAt) b.countedAt += dur;
    if (b.removeAt) b.removeAt += dur;
  });
  for (var pid in ctx.state.activePointers) {
    ctx.state.activePointers[pid].startAt += dur;
    ctx.state.activePointers[pid].lastDropAt += dur;
  }
  if (ctx.phys.state.shakeUntil > ctx.state.cutinStartedAt) ctx.phys.state.shakeUntil += dur;
  if (ctx.phys.state.pusherGlowUntil > ctx.state.cutinStartedAt) ctx.phys.state.pusherGlowUntil += dur;
  ctx.audio.skillSe(lane); // スキル別SEは効果発動と同時
  ctx.battle.applySkillEffect(lane);
  ctx.battle.refreshSkillDisplay();
};

/* ===== 敵カウント0スキル暗転カットイン（通常エリア5〜8限定） =====
   味方スキル（cutinActive / cutinLane）とはJSステートを完全分離する */
ctx.battle.ENEMY_SKILL_META = {
  5: { name: "大樹の根の突上げ", code: "ROOT SURGE!!",
       desc: "中央付近のコインが左右外向きへ押し出される！" },
  6: { name: "流砂の渦", code: "QUICKSAND!!",
       desc: "中央帯が奥へ逆流！黄金の宝玉を手前に落とそう！" },
  7: { name: "天空の突風", code: "SKY GALE!!",
       desc: "落下中のコインだけが横へ流される！終了後は帯電タイム！" },
  8: { name: "暗黒の引力", code: "DARK MAGNET!!",
       desc: "左右交互2列を横端へ吸引！物理壁・幻影壁で対策！" }
};

ctx.battle.cancelEnemyCutin = function cancelEnemyCutin() {
  ctx.state.enemyCutinToken = (ctx.state.enemyCutinToken || 0) + 1;
  if (ctx.state.enemyCutinTimer) {
    clearTimeout(ctx.state.enemyCutinTimer);
    ctx.state.enemyCutinTimer = null;
  }
  if (ctx.state.enemyCutinAnims && ctx.state.enemyCutinAnims.length) {
    ctx.state.enemyCutinAnims.forEach(function (a) { try { a.cancel(); } catch (e) {} });
  }
  ctx.state.enemyCutinAnims = [];
  ctx.state.enemyCutinActive = false;
  ctx.state.enemyCutinPending = null;
  ctx.state.pendingArea58Gimmick = null;
  ctx.state.enemyCutinComboRemain = 0;
  ctx.state.menuEnemyCutinRemain = null;
  ctx.state.sleepEnemyCutinRemain = 0;
  var wrap = document.getElementById("cutin");
  if (wrap && !ctx.state.cutinActive) {
    wrap.classList.remove("play", "short", "enemy-cutin", "enemy-area5", "enemy-area6",
      "enemy-area7", "enemy-area8", "el-fire", "el-water",
      "el-wood", "el-light", "el-dark");
    var lbl = wrap.querySelector ? wrap.querySelector(".cp-label") : null;
    if (lbl) lbl.textContent = "SKILL!!";
  }
};

ctx.battle.playEnemyCutin = function playEnemyCutin(area, leaderIdx, token, durMs) {
  var wrap = document.getElementById("cutin");
  var img = document.getElementById("cutinImg");
  var e = ctx.state.enemies[leaderIdx];
  var mon = e && ctx.save.MONSTERS[e.id];
  var meta = ctx.battle.ENEMY_SKILL_META[area];
  if (!wrap || !e || !meta) return;
  if (ctx.state.enemyCutinAnims) {
    ctx.state.enemyCutinAnims.forEach(function (a) { try { a.cancel(); } catch (err) {} });
  }
  ctx.state.enemyCutinAnims = [];
  var labelEl = wrap.querySelector ? wrap.querySelector(".cp-label") : null;
  if (labelEl) labelEl.textContent = "ENEMY SKILL!!";
  var fb = document.getElementById("cutinFallback");
  if (fb) {
    fb.querySelector(".cf-name").textContent = e.name;
    fb.querySelector(".cf-skill").textContent = meta.name;
    fb.style.display = "none";
  }
  if (img) {
    img.style.filter = "none";
    img.style.visibility = "visible";
    img.src = (mon && mon.battleSprite) || "";
    img.alt = e.name + " " + meta.name;
    img.onerror = function () {
      img.style.visibility = "hidden";
      if (fb) fb.style.display = "grid";
    };
  }
  var nEl = document.getElementById("cutinName");
  var rEl = document.getElementById("cutinRarity");
  var sEl = document.getElementById("cutinSkillName");
  var dEl = document.getElementById("cutinSkillDesc");
  if (nEl) nEl.textContent = e.name;
  if (rEl) rEl.textContent = e.boss ? "BOSS" : e.midboss ? "LEADER" : "LEADER";
  if (sEl) sEl.textContent = meta.name + "（" + meta.code + "）";
  if (dEl) dEl.textContent = meta.desc;
  wrap.style.setProperty("--ci-dur", (durMs || 900) + "ms");
  wrap.classList.remove("play", "short", "enemy-cutin", "enemy-area5", "enemy-area6",
    "enemy-area7", "enemy-area8", "el-fire", "el-water",
    "el-wood", "el-light", "el-dark");
  void wrap.offsetWidth;
  wrap.classList.add("enemy-cutin", "enemy-area" + area, "play");
  void wrap.offsetWidth;
  if (typeof ctx.audio.curseSound === "function") ctx.audio.curseSound();
  if (wrap.getAnimations) {
    ctx.state.enemyCutinAnims = wrap.getAnimations({ subtree: true });
  }
};

ctx.battle.startEnemyCutin = function startEnemyCutin(area, leaderIdx, attackers) {
  var e = ctx.state.enemies[leaderIdx];
  if (!e || !e.alive || !e.isWaveLeader) return false;
  if (ctx.state.enemyCutinActive || ctx.state.cutinActive) return false;
  ctx.state.enemyCutinActive = true;
  ctx.state.enemyCutinStartedAt = performance.now();
  ctx.state.enemyCutinDurMs = 900;
  ctx.state.enemyCutinPending = {
    area: area,
    leaderIdx: leaderIdx,
    leaderId: e.id,
    attackers: attackers.slice(),
    gen: ctx.state.battleGeneration,
    wave: ctx.state.wave
  };
  ctx.state.enemyCutinComboRemain = ctx.state.combo > 0
    ? Math.max(0, ctx.battle.comboWindowMs() -
        (ctx.state.enemyCutinStartedAt - ctx.state.lastFallAt)) : 0;
  clearTimeout(ctx.state.comboResetTimer);
  clearTimeout(ctx.state.comboTimer);
  ctx.phys.guide.visible = false;
  ctx.phys.impactQueue.length = 0;
  var token = ++ctx.state.enemyCutinToken;
  ctx.battle.playEnemyCutin(area, leaderIdx, token, ctx.state.enemyCutinDurMs);
  ctx.state.enemyCutinTimer = setTimeout(function () {
    ctx.battle.endEnemyCutin(token);
  }, ctx.state.enemyCutinDurMs);
  return true;
};

ctx.battle.endEnemyCutin = function endEnemyCutin(token) {
  if (!ctx.state.enemyCutinActive || token !== ctx.state.enemyCutinToken) return;
  if (ctx.state.enemyCutinTimer) {
    clearTimeout(ctx.state.enemyCutinTimer);
    ctx.state.enemyCutinTimer = null;
  }
  var pending = ctx.state.enemyCutinPending;
  var startedAt = ctx.state.enemyCutinStartedAt || performance.now();
  var comboRem = ctx.state.enemyCutinComboRemain || 0;
  ctx.state.enemyCutinAnims = [];
  ctx.state.enemyCutinActive = false;
  ctx.state.enemyCutinPending = null;
  ctx.state.enemyCutinComboRemain = 0;
  ctx.state.menuEnemyCutinRemain = null;
  ctx.state.sleepEnemyCutinRemain = 0;
  var wrap = document.getElementById("cutin");
  if (wrap && !ctx.state.cutinActive) {
    wrap.classList.remove("play", "short", "enemy-cutin", "enemy-area5", "enemy-area6",
      "enemy-area7", "enemy-area8", "el-fire", "el-water",
      "el-wood", "el-light", "el-dark");
    var lbl = wrap.querySelector ? wrap.querySelector(".cp-label") : null;
    if (lbl) lbl.textContent = "SKILL!!";
  }
  var dur = Math.max(0, performance.now() - startedAt);
  if (ctx.state.combo > 0 && comboRem > 0) {
    ctx.state.lastFallAt = performance.now() - (ctx.battle.comboWindowMs() - comboRem);
    clearTimeout(ctx.state.comboResetTimer);
    ctx.state.comboResetTimer = setTimeout(function () {
      ctx.state.combo = 0;
      document.body.classList.remove("fever");
    }, comboRem);
  }
  ctx.phys.laneFlashUntil.forEach(function (v, i) { ctx.phys.laneFlashUntil[i] = v ? v + dur : v; });
  ctx.phys.bodies.forEach(function (b) {
    if (b.countedAt) b.countedAt += dur;
    if (b.removeAt) b.removeAt += dur;
  });
  for (var pid in ctx.state.activePointers) {
    ctx.state.activePointers[pid].startAt += dur;
    ctx.state.activePointers[pid].lastDropAt += dur;
  }
  if (ctx.phys.state.shakeUntil > startedAt) ctx.phys.state.shakeUntil += dur;
  if (ctx.phys.state.pusherGlowUntil > startedAt) ctx.phys.state.pusherGlowUntil += dur;
  if (ctx.state.gimmickSignUntil > startedAt) ctx.state.gimmickSignUntil += dur;
  if (ctx.state.eruptionSignUntil > startedAt) ctx.state.eruptionSignUntil += dur;
  if (ctx.state.area56State && ctx.state.area56State.toastUntil > startedAt) ctx.state.area56State.toastUntil += dur;
  if (ctx.state.area78State && ctx.state.area78State.toastUntil > startedAt) ctx.state.area78State.toastUntil += dur;
  if (ctx.state.snowState && ctx.state.snowState.toastUntil > startedAt) ctx.state.snowState.toastUntil += dur;

  if (!pending || pending.gen !== ctx.state.battleGeneration || pending.wave !== ctx.state.wave) return;
  if (ctx.state.battleOver || ctx.state.finishPhase > 0 || ctx.state.waveTransition ||
      ctx.state.screen !== "battle" || ctx.battle.normalArea58Number() !== pending.area) return;
  var leader = ctx.state.enemies[pending.leaderIdx];
  if (!leader || !leader.alive || !leader.isWaveLeader) return; // 同フレーム撃破時は勝利優先で破棄
  /* 案A（Ver.-115）：敵攻撃完了＆ロック解除後に満額スタートするため予約のみ行う */
  ctx.state.pendingArea58Gimmick = {
    area: pending.area,
    leaderIdx: pending.leaderIdx,
    leaderId: pending.leaderId || leader.id || null,
    gen: ctx.state.battleGeneration,
    wave: ctx.state.wave
  };
  var startedAny = false;
  pending.attackers.forEach(function (idx, n) {
    var ae = ctx.state.enemies[idx];
    if (ae && ae.alive && !ae.isAttacking) {
      ctx.battle.startEnemyAttack(idx, n);
      startedAny = true;
    }
  });
  if (!startedAny && typeof ctx.battle.flushPendingArea58Gimmick === "function") {
    ctx.battle.flushPendingArea58Gimmick();
  }
};

ctx.battle.triggerEnemyTurnZero = function triggerEnemyTurnZero(attackers) {
  if (!attackers || !attackers.length) return false;
  var area = ctx.battle.normalArea58Number();
  if (area > 0 && !ctx.state.battleOver && ctx.state.finishPhase === 0 && !ctx.state.waveTransition) {
    var leaderIdx = -1;
    for (var i = 0; i < attackers.length; i++) {
      var idx = attackers[i], e = ctx.state.enemies[idx];
      if (e && e.alive && e.isWaveLeader) { leaderIdx = idx; break; }
    }
    if (leaderIdx >= 0 && ctx.battle.startEnemyCutin(area, leaderIdx, attackers)) {
      return true;
    }
  }
  attackers.forEach(function (idx, n) { ctx.battle.startEnemyAttack(idx, n); });
  return false;
};

/* 画面座標に浮かぶ文字（回復量・バフ・バリア等のフィードバック） */
ctx.battle.floatFx = function floatFx(text, x, y, color) {
  var layer = document.getElementById("fxLayer");
  if (!layer) return;
  /* 端レーン（1・5レーン）でも文字が見切れないよう、文字幅の半分＋
     余白を確保して画面幅内へクランプする（拡大アニメ分も見込む） */
  var vw = document.documentElement.clientWidth || window.innerWidth || 375;
  var half = Math.min(vw / 2 - 6, (String(text).length * 12.5 + 10) * 1.15);
  x = Math.max(half + 6, Math.min(vw - half - 6, x));
  var el = document.createElement("div");
  el.className = "dmg heal";
  el.textContent = text;
  el.style.left = x + "px";
  el.style.top = y + "px";
  if (color) el.style.color = color;
  layer.appendChild(el);
  if (el.animate) {
    el.animate([
      { transform: "translate(-50%,-50%) scale(.7)", opacity: 0 },
      { transform: "translate(-50%,-110%) scale(1.15)", opacity: 1, offset: 0.3 },
      { transform: "translate(-50%,-200%) scale(1)", opacity: 0 }
    ], { duration: 950, easing: "ease-out" }).onfinish = function () { el.remove(); };
  } else setTimeout(function () { el.remove(); }, 950);
};

ctx.battle.floatOverCard = function floatOverCard(lane, text, color) {
  var r = ctx.state.laneEls[lane].getBoundingClientRect();
  ctx.battle.floatFx(text, r.left + r.width / 2, r.top - 4, color);
};

ctx.battle.floatOverEnemy = function floatOverEnemy(idx, text, color) {
  var el = document.getElementById("enemy" + idx);
  if (!el) return;
  var r = el.getBoundingClientRect();
  ctx.battle.floatFx(text, r.left + r.width / 2, r.top + r.height * 0.3, color);
};

/* パーティ回復（最大HPに対する割合）。回復量をHPバー上に表示 */
ctx.battle.healParty = function healParty(rate) {
  var amount = Math.floor(ctx.save.PARTY_MAX_HP * rate);
  var actual = Math.min(amount, ctx.save.PLAYER_MAX_HP - ctx.state.playerHp);
  ctx.state.playerHp += actual;
  ctx.battle.updatePlayerHp();
  var wrap = document.getElementById("playerHp");
  if (wrap) {
    var r = wrap.getBoundingClientRect();
    ctx.battle.floatFx(actual > 0 ? "+" + ctx.battle.fmtNum(actual) : "HP MAX",
      r.left + r.width / 2, r.top - 6, "#69f0ae");
  }
};

/* スキルで盤面のランダム位置へコインを降らせる（敵カウントは減らない） */
ctx.battle.rainSkillCoins = function rainSkillCoins(lane, n) {
  var r = ctx.state.laneEls[lane].getBoundingClientRect();
  var origin = { x: r.left + r.width / 2, y: r.top };
  for (var i = 0; i < n; i++) {
    ctx.state.pendingBonusCoins++; // 落下待ちとして記録（スリープ復元で降らせ直す）
    (function (k) {
      ctx.battle.battleLater(function () {
        ctx.state.pendingBonusCoins = Math.max(0, ctx.state.pendingBonusCoins - 1);
        if (!ctx.state.battleOver) ctx.battle.dropCoin(-2.2 + Math.random() * 4.4, true, origin);
      }, k * 110);
    })(i);
  }
};

/* ミニシェイクの弱めの台揺らし：軽いシェイク＋コインが少し跳ねる
   （覚醒は scale で揺れ強化） */
ctx.battle.weakTableShake = function weakTableShake(scale) {
  scale = scale || 1;
  var reduced = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp,
    (reduced ? 0.02 : 0.06) * scale);
  ctx.phys.state.shakeUntil = performance.now() + 420;
  var ring = document.getElementById("shockRing");
  if (ring && !reduced) {
    ring.classList.remove("go"); void ring.offsetWidth; ring.classList.add("go");
  }
  ctx.phys.bodies.forEach(function (b) {
    if (b.dropping || b.shelfDrop || b.counted || b.sideFallen) return;
    if (b.p[1] < -0.15 || b.p[2] > 1.35) return;
    b.asleep = false; b.sleepT = 0;
    b.v[1] += (1.3 + Math.random() * 0.5) * scale;
    b.v[2] += (0.3 + Math.random() * 0.2) * scale;
  });
};

/* カットイン終了と同時に炸裂する盤面効果。時間制スキルの残り時間は
   すべて simTime 基準で、カットイン終了時点から数える。
   バフ・デバフ（10秒）は残り秒数カウンタで、カットイン・WAVE移行中は
   フレーム側で止まる。重ねがけは10秒にリセット */
/* アビス・ダブルの大波動：盤面のコインを手前へ押し出す
   （覚醒は scale で波動強化。バレルプッシュの代替波動は既定1） */
ctx.battle.anchorWave = function anchorWave(scale) {
  scale = scale || 1;
  var reduced = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp,
    (reduced ? 0.03 : 0.09) * scale);
  ctx.phys.state.shakeUntil = performance.now() + 500;
  var ring = document.getElementById("shockRing");
  if (ring && !reduced) {
    ring.classList.remove("go"); void ring.offsetWidth; ring.classList.add("go");
  }
  ctx.phys.bodies.forEach(function (b) {
    if (b.dropping || b.shelfDrop || b.counted || b.sideFallen) return;
    if (b.p[1] < -0.15 || b.p[2] > 1.35) return;
    b.asleep = false; b.sleepT = 0;
    b.v[1] += (b.kind === "box" ? 0.9 : 1.7) * scale;
    b.v[2] += (b.kind === "box" ? 0.7 : 1.5) * scale;
    b.v[0] += -b.p[0] * 0.18; // 中央へ寄せて横落ちを防ぐ
  });
};

/* 大海震の水・蒼・白波演出（Ver.2026-12-26-39）：黄色い波紋は使わず、
   simTime 進行に連動して蒼い大波が手前→奥へ駆け上がり、引き潮で
   蒼白い水流が奥→手前へ戻る。メニュー・カットイン・スリープ・
   敵攻撃ロック中は simTime／開始時刻が止まるため演出位置も凍結する */
ctx.battle.updateSeaQuakeFx = function updateSeaQuakeFx() {
  var el = document.getElementById("seaQuakeFx");
  if (!el) return;
  var sq = ctx.phys.state.seaQuake;
  if (!sq || ctx.phys.state.simTime >= sq.until) {
    if (el.style.opacity !== "0") el.style.opacity = "0";
    return;
  }
  var reduced = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var t = ctx.phys.state.simTime - sq.startAt;
  var band = el.firstElementChild, foam = el.lastElementChild;
  if (t < sq.waveDur) {
    var u = t / sq.waveDur;
    el.style.opacity = String((reduced ? 0.35 : 0.85) *
      Math.sin(Math.PI * Math.min(1, u * 1.05)));
    if (band) band.style.bottom = (u * 78 - 8) + "%";
    if (foam) foam.style.bottom = (u * 78 - 2) + "%";
  } else {
    var eu = Math.min(1, (t - sq.waveDur) / (sq.until - sq.waveUntil));
    el.style.opacity = String((reduced ? 0.35 : 0.9) *
      Math.min(1, eu / 0.12) * (1 - eu * 0.55));
    if (band) band.style.bottom = (70 - eu * 82) + "%";
    if (foam) foam.style.bottom = (76 - eu * 82) + "%";
  }
};


/* ===== 盤面・連動系スキル基盤（Ver.2026-12-26-31 / A-1） =====
   新規持続（左壁・右壁・幻影壁・スリップ）の期限はすべて
   phys.state の simTime 基準で一元管理する。歯車メニュー・
   カットイン・スリープ中は simTime が止まり、WAVE遷移・WARNING中は
   shiftSkillDeadlines が期限をずらすため、残り時間は巻き戻らない。
   重ね掛けは Math.max で延長保護（短い時間で上書きしない） */
ctx.battle.extendBoardTimer = function extendBoardTimer(key, dur) {
  ctx.phys.state[key] = Math.max(ctx.phys.state[key],
    ctx.phys.state.simTime + dur);
};
ctx.battle.wakeEdgeBodies = function wakeEdgeBodies(side) {
  ctx.phys.bodies.forEach(function (b) {
    if (side === 0 ? Math.abs(b.p[0]) > 1.9 : b.p[0] * side > 1.9) {
      b.asleep = false; b.sleepT = 0;
    }
  });
};
/* お宝ポン！：珠・スキルBOX・結晶を摩擦1.10と周囲コインの重みに
   負けない上＋手前インパルスで跳ねさせ、1〜2枚分手前へ前進させる
   （覚醒は跳ね上げ強化。Ver.2026-12-26-34で力不足を解消）。
   着地目標から滞空時間を逆算して手前速度を決め、速度クランプと
   境界ガードで盤面外・横穴へ吹き飛ばないようにする。
   埋もれたお宝の逃げ道を作るため、近くの銀コインも軽く跳ねさせる */
ctx.battle.treasurePon = function treasurePon(awk) {
  var scale = awk ? 1.30 : 1;
  var reduced = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp, reduced ? 0.015 : 0.04);
  ctx.phys.state.shakeUntil = performance.now() + 360;
  var targets = ctx.phys.bodies.filter(function (b) {
    var target = b.kind === "ball" || ctx.battle.isSkillBoxBody(b) || b.isCrystal || b.isTreasureOrb;
    return target && !b.magnetMember && !b.ponHop && !b.dropping && !b.shelfDrop &&
      !b.counted && !b.sideFallen && b.p[1] >= -0.15 && b.p[2] <= 1.35;
  });
  // 周囲のコインを軽く浮かせて、お宝が山に押し戻されないようにする
  ctx.phys.bodies.forEach(function (b) {
    if (b.kind !== "coin" || b.magnetMember || b.dropping || b.shelfDrop ||
        b.counted || b.sideFallen) return;
    var near = targets.some(function (t) {
      var dx = b.p[0] - t.p[0], dz = b.p[2] - t.p[2];
      return dx * dx + dz * dz < 1.15;
    });
    if (!near) return;
    b.asleep = false; b.sleepT = 0;
    b.v[1] = Math.max(b.v[1], 2.25 * scale);
    b.v[2] = Math.max(b.v[2], 1.25 * scale);
  });
  targets.forEach(function (b) {
    var dz = (1.30 + Math.random() * 0.25) * (awk ? 1.32 : 1);
    ctx.phys.startPonHop(b, dz, awk);
  });
  return targets.length;
};
/* ギミックその場コイン化：時限ボム／マグマ玉を各3枚（覚醒5枚）の
   銀コインへその位置で変換し、生成コインを返す（大海震は直後の
   揺らし、獄炎引力は直後の吸着へそのまま含めるため）。盤面160枚
   上限を守る */
ctx.battle.convertGimmickInPlace = function convertGimmickInPlace(lane, magma, per) {
  var targets = ctx.battle.activeBombs().filter(function (x) {
    if (x.isTreasureOrb) return false;
    return (magma ? !!x.isMagma
      : (!x.isMagma && !x.isSporePod && !x.isScarab && !x.isDarkOrb)) && !x.magnetMember;
  });
  var born = [];
  var coinCount = ctx.phys.bodies.filter(function (x) {
    return x.kind === "coin" && !x.counted; // Ver.-95：ゴーストは160枠外
  }).length;
  targets.forEach(function (t) {
    var bx = t.p[0], by = Math.max(t.p[1], 0.35), bz = t.p[2];
    var idx = ctx.phys.bodies.indexOf(t);
    if (idx >= 0) ctx.phys.bodies.splice(idx, 1);
    ctx.phys.scene.remove(t.mesh);
    for (var i = 0; i < per && coinCount < ctx.phys.MAX_COINS; i++) {
      var ang = i / per * Math.PI * 2;
      var c = ctx.phys.spawnCoin(
        Math.max(-2.55, Math.min(2.55, bx + Math.cos(ang) * 0.34)),
        by + 0.12 + i * 0.05,
        Math.max(-2.60, Math.min(1.30, bz + Math.sin(ang) * 0.34)), 0.4);
      born.push(c); coinCount++;
    }
  });
  if (targets.length) {
    if (!ctx.battle.activeBombs().length) ctx.battle.hideGimmickSign();
    ctx.battle.floatOverCard(lane,
      (magma ? "マグマ一掃×" : "ボム解除×") + targets.length,
      magma ? "#ff8a65" : "#7df9ff"); // 大海震は水・蒼、獄炎引力は赤・橙
    if (typeof ctx.audio.playInsertSound === "function") {
      ctx.audio.playInsertSound();
    }
  }
  return born;
};
/* 獄炎引力（立体球体マグネット）：まずマグマ玉を一掃してコイン化し、
   その直後に生成コイン・銀コイン・3色珠・スキルBOX・結晶を炎の
   コアへ吸着させる（マグマ玉は塊へ混入しない） */
ctx.battle.magnetPull = function magnetPull(awk, lane) {
  var born = ctx.battle.convertGimmickInPlace(lane, true, awk ? 5 : 3);
  return ctx.phys.startMagnetCore(awk, born);
};
/* エリアギミック特効：盤面の時限ボム／マグマ玉をすべて消去し、
   1個につき指定枚数の銀コインを盤面へ降らせる。対象が無い
   ステージでもエラーにせず0を返し、通常効果だけが発動する */
ctx.battle.convertGimmickToCoins = function convertGimmickToCoins(lane, magma, per) {
  var targets = ctx.battle.activeBombs().filter(function (b) {
    if (b.isTreasureOrb) return false;
    return magma ? !!b.isMagma
      : (!b.isMagma && !b.isSporePod && !b.isScarab && !b.isDarkOrb);
  });
  if (!targets.length) return 0;
  targets.forEach(function (b) {
    var idx = ctx.phys.bodies.indexOf(b);
    if (idx >= 0) ctx.phys.bodies.splice(idx, 1);
    ctx.phys.scene.remove(b.mesh);
  });
  if (!ctx.battle.activeBombs().length) ctx.battle.hideGimmickSign();
  ctx.battle.rainSkillCoins(lane, targets.length * per);
  ctx.battle.floatOverCard(lane,
    (magma ? "マグマ消去×" : "ボム解除×") + targets.length, "#ffe95e");
  return targets.length;
};
/* スリップ発動：期限を延長保護で更新し、眠った山も滑り出せるよう起こす */
ctx.battle.startSlip = function startSlip(dur) {
  ctx.battle.extendBoardTimer("slipUntil", dur);
  ctx.battle.wakeBoardBodies();
};
/* クリ率UP発動：期限とボーナスとも Math.max 保護で、長い残時間・
   大きいボーナスを短い／弱い再発動で上書きしない */
ctx.battle.startCritBuff = function startCritBuff(dur, bonus) {
  if (ctx.battle.critBuffActive()) {
    ctx.phys.state.critBuffBonus =
      Math.max(ctx.phys.state.critBuffBonus, bonus);
  } else {
    ctx.phys.state.critBuffBonus = bonus;
  }
  ctx.battle.extendBoardTimer("critBuffUntil", dur);
};
/* ボム導火線延長：盤面の全時限ボム（マグマ玉は対象外）の残り
   導火線を指定秒数延ばす。ボムが無いステージでは0を返す */
ctx.battle.extendBombFuses = function extendBombFuses(lane, sec) {
  var targets = ctx.battle.activeBombs().filter(function (b) {
    if (b.isTreasureOrb) return false;
    return !b.isMagma && !b.isSporePod && !b.isScarab;
  });
  targets.forEach(function (b) { b.bombRemain += sec; });
  if (targets.length) {
    ctx.battle.floatOverCard(lane, "導火線+" + sec + "秒", "#7df9ff");
  }
  return targets.length;
};
/* 胞子ポッド破裂タイマー延長（ツタマル専用・後方互換） */
ctx.battle.extendPodFuses = function extendPodFuses(lane, sec) {
  var targets = ctx.battle.activeBombs().filter(function (b) {
    if (b.isTreasureOrb) return false;
    return !!b.isSporePod;
  });
  targets.forEach(function (b) { b.bombRemain += sec; });
  if (targets.length) {
    ctx.battle.floatOverCard(lane, "破裂+" + sec + "秒", "#a5d6a7");
  }
  return targets.length;
};
/* 種別指定のギミック解除コイン化（スカラベ玉／暗黒オーブ系）。
   黄金の宝玉は当たり玉のため明示的に除外する。対象なしでも0を返す */
ctx.battle.convertGimmickKind = function convertGimmickKind(lane, kind, per) {
  var targets = ctx.battle.activeBombs().filter(function (b) {
    if (b.isTreasureOrb) return false;
    if (kind === "scarab") return !!b.isScarab;
    if (kind === "orb") return !!b.isDarkOrb;
    if (kind === "orbScarab") return !!b.isDarkOrb || !!b.isScarab;
    return !!b.isSporePod;
  });
  if (!targets.length) return 0;
  targets.forEach(function (b) {
    var idx = ctx.phys.bodies.indexOf(b);
    if (idx >= 0) ctx.phys.bodies.splice(idx, 1);
    ctx.phys.scene.remove(b.mesh);
  });
  if (!ctx.battle.activeBombs().length) ctx.battle.hideGimmickSign();
  ctx.battle.rainSkillCoins(lane, targets.length * per);
  ctx.battle.floatOverCard(lane,
    (kind === "scarab" ? "スカラベ解除×"
      : kind === "orb" ? "オーブ解除×"
      : kind === "orbScarab" ? "ギミック解除×" : "ポッド解除×") +
      targets.length,
    "#ffe95e");
  return targets.length;
};
/* 穏やかな前方寄せ衝撃（スナッチ「砂かき」） */
ctx.battle.gentleForwardPush = function gentleForwardPush(scale) {
  ctx.battle.weakTableShake(0.8 * scale);
  ctx.phys.bodies.forEach(function (b) {
    if (b.dropping || b.shelfDrop || b.counted || b.sideFallen) return;
    if (b.p[1] < -0.15 || b.p[2] > 1.35) return;
    b.asleep = false; b.sleepT = 0;
    var targetVz = 0.85 * scale;
    if (b.v[2] < targetVz) b.v[2] = targetVz;
    b.v[0] += -b.p[0] * 0.10; // わずかな中央寄せ
  });
};
/* 中央寄せ（スフィンクスァ「王の砂嵐」） */
ctx.battle.centerPull = function centerPull(scale) {
  ctx.battle.weakTableShake(0.7 * scale);
  ctx.phys.bodies.forEach(function (b) {
    if (b.kind !== "coin" || b.dropping || b.shelfDrop ||
        b.counted || b.sideFallen) return;
    if (b.p[1] < -0.15 || b.p[2] > 1.35) return;
    b.asleep = false; b.sleepT = 0;
    var targetVx = -Math.sign(b.p[0]) * 0.70 * scale;
    if (Math.abs(b.p[0]) > 0.25 &&
        b.v[0] * Math.sign(targetVx) < Math.abs(targetVx)) {
      b.v[0] = targetVx;
    }
    b.v[2] += 0.30 * scale;
  });
};
/* 凍結クラッシュ進捗加算：凍結中のみ進捗を指定枚数加算し、必要
   枚数（6枚）に到達したら即座に氷結クラッシュを発動する */
ctx.battle.addFreezeProgress = function addFreezeProgress(lane, n) {
  if (!ctx.battle.freezeActive()) return false;
  ctx.state.snowState.freezeInserts += n;
  if (ctx.state.snowState.freezeInserts >= 6) {
    ctx.battle.iceCrash(lane);
  } else {
    ctx.battle.floatOverCard(lane,
      "凍結進捗 " + ctx.state.snowState.freezeInserts + "/6", "#bffcff");
  }
  return true;
};
/* 敵全体の攻撃カウント延長（攻撃モーション中は着弾後のリセット値
   へ繰り越して無効化しない） */
ctx.battle.delayAllEnemies = function delayAllEnemies(n) {
  for (var di = 0; di < 3; di++) {
    var e = ctx.state.enemies[di];
    if (!e || !e.alive) continue;
    if (e.isAttacking && e.attack) e.attack.extraTurn += n;
    else e.turn += n;
    ctx.battle.updateEnemyUi(di);
    ctx.battle.floatOverEnemy(di, "カウント+" + n, "#ce93d8");
  }
};

ctx.battle.applySkillEffect = function applySkillEffect(lane) {
  var mon = ctx.save.partyMonster(lane), fx = mon.effect;
  /* ＋覚醒のスキル性能UP（汎用ルール）：持続+1.5秒／
     コイン生成+2枚／台パン衝撃+25%／カウント遅延+1／回復+20%。
     確定値を持つ効果は duration／awakenDuration 等の個別値が優先。
     全37体ともスキルから直接ダメージは与えない（Ver.2026-12-26-32） */
  var awk = ctx.save.isAwakened(mon.id);
  var durB = ctx.save.awakenDurBonus(mon), delayB = ctx.save.awakenDelayBonus(mon);
  var sCoins = ctx.save.effSkillCoins(mon);
  var sHeal = ctx.save.effHealRate(mon);
  var sDur = (awk && mon.awakenDuration) ? mon.awakenDuration
    : (mon.duration || 0);
  if (fx === "wall") {            // 両壁：左右両方の期限を更新（10.5秒、覚醒12秒）
    var wallDur = sDur || (10.5 + durB);
    ctx.battle.extendBoardTimer("leftWallUntil", wallDur);
    ctx.battle.extendBoardTimer("rightWallUntil", wallDur);
    ctx.battle.wakeEdgeBodies(0);
  } else if (fx === "endPusher") { // 終焉衝：一番奥まで引き込んでから一気に貫く×2往復（Ver.-76）
    // プッシャー先端の黄金発光は、引き込みから2往復目の押し出し終わりまで続ける
    if (ctx.phys.state.endState) { ctx.phys.state.endQueued++; ctx.phys.state.endQueuedPower = awk ? 1.2 : 1;
      ctx.phys.state.pusherGlowUntil = performance.now() + 15000; }
    else ctx.phys.state.pusherGlowUntil = performance.now() + ctx.phys.startEndPusher(awk ? 1.2 : 1);
    ctx.phys.state.shakeAmp = 0.05; ctx.phys.state.shakeUntil = performance.now() + 320;
    ctx.battle.floatOverCard(lane, "終焉衝！", "#b388ff");
  } else if (fx === "godPusher") { // 神威衝：6.5秒（覚醒8秒）、速さ2倍＋手前へ大きく出る
    var gpDur = sDur || (6.5 + durB);
    ctx.phys.state.godUntil = ctx.phys.state.simTime + gpDur;
    /* Ver.-76：神威衝由来の期限を分離管理（天雷降臨は godUntil
       のみ更新）。終焉衝の同時発動高速化はこの期限で判定する */
    ctx.phys.state.godPusherUntil = ctx.phys.state.simTime + gpDur;
    ctx.phys.state.pusherGlowUntil = performance.now() + gpDur * 1000;
    ctx.phys.state.shakeAmp = 0.04; ctx.phys.state.shakeUntil = performance.now() + 320;
    ctx.battle.floatOverCard(lane, "神威衝！", "#ffe082");
  } else if (fx === "taipan") {    // 台パン：1回きりの一撃衝撃（持続なし）
    ctx.phys.state.taipanUntil = -1;
    ctx.phys.state.taipanNextShock = -1;
    ctx.battle.taipanShock(1.15 * (awk ? 1.25 : 1)); // 台パン衝撃+25%
    ctx.battle.floatOverCard(lane, "台パン!!", "#ff8a80");
    if (typeof ctx.battle.iceCrash === "function") ctx.battle.iceCrash(lane); // 凍結中は氷結クラッシュ
  } else if (fx === "stop") {      // 時間凍結：5秒間、敵の攻撃カウント停止＋長押し自動連打解禁（プッシャーは通常通り）
    ctx.phys.state.stopUntil = ctx.phys.state.simTime + 5 + durB;
    ctx.battle.floatOverCard(lane, "時間凍結！", "#7df9ff");
  } else if (fx === "critBuff") {  // ひのこヒート：8.0秒（覚醒9.5秒）クリ率+30%（覚醒+35%）＋コイン2枚（覚醒4枚）
    ctx.battle.startCritBuff(awk ? mon.awakenDuration : mon.duration,
      awk ? mon.awakenCritBonus : mon.critBonus);
    ctx.battle.floatOverCard(lane,
      "クリ率UP+" + Math.round((awk ? mon.awakenCritBonus : mon.critBonus) * 100) + "%",
      "#ff8a65");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "comboBoost") { // コンボブースト：10.0秒（覚醒12.0秒＋コイン2枚）維持約2.5秒・落下+2
    ctx.battle.extendBoardTimer("comboBoostUntil",
      awk ? mon.awakenDuration : mon.duration);
    ctx.battle.floatOverCard(lane, "コンボ×2！", "#ffb74d");
    if (ctx.state.combo > 0) { // 進行中のコンボも約2.5秒維持へ延ばす
      ctx.state.lastFallAt = performance.now();
      clearTimeout(ctx.state.comboResetTimer);
      ctx.state.comboResetTimer = setTimeout(function () {
        ctx.state.combo = 0;
        document.body.classList.remove("fever");
      }, ctx.battle.comboWindowMs());
    }
    if (sCoins > 0) ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "heal") {      // しずくヒール
    ctx.battle.healParty(sHeal);
  } else if (fx === "healCoins") { // タイダルヒール：回復＋コイン3枚
    ctx.battle.healParty(sHeal);
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "coinRain") {  // コインドロップ／ゴールドシャワー
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "barrier") {   // リーフバリア（覚醒は65%軽減）
    ctx.state.barrierActive = true;
    ctx.state.barrierRate = awk ? 0.35 : 0.5;
    ctx.battle.floatOverCard(lane, "バリア！", "#69f0ae");
  } else if (fx === "atkBuff") {   // クラッシュエール（ココガニ）
    ctx.state.atkBuffRemain = 10 + durB;
    ctx.state.atkBuffMult = 1.3;
    ctx.battle.floatOverCard(lane, "クラッシュエール！", "#a5d6a7");
  } else if (fx === "takenDebuff") { // シャドウカース
    ctx.state.takenDebuffRemain = 10 + durB;
    ctx.state.takenDebuffMult = 1.5;
    ctx.battle.floatOverCard(lane, "被ダメージUP!", "#ce93d8");
  } else if (fx === "treasurePon") { // お宝ポン！：珠・BOX・結晶を跳ね上げ＋コイン3枚（覚醒は跳ね強化＋5枚）
    ctx.battle.treasurePon(awk);
    ctx.battle.floatOverCard(lane, "お宝ポン！", "#7df9ff");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "leftWall") { // 左壁：9秒（覚醒10.5秒・コインなし）
    ctx.battle.extendBoardTimer("leftWallUntil", awk ? mon.awakenDuration : mon.duration);
    ctx.battle.wakeEdgeBodies(-1);
    ctx.battle.floatOverCard(lane, "左壁！", "#69f0ae");
    if (sCoins > 0) ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "magnet") { // 獄炎引力：マグマ一掃→炎コアへ集めて一体塊で押し出す（1個3枚、覚醒は範囲・上限拡大＋5枚）
    ctx.battle.magnetPull(awk, lane);
    ctx.battle.floatOverCard(lane, "獄炎引力！", "#ff8a65");
  } else if (fx === "abyssDouble") { // アビス・ダブル：5.0秒（覚醒6.5秒）2倍カウント＋大波動（覚醒は波動強化）
    ctx.battle.extendBoardTimer("doubleCountUntil",
      awk ? mon.awakenDuration : mon.duration);
    ctx.battle.floatOverCard(lane, "2倍カウント！", "#4dd0e1");
    ctx.battle.anchorWave(awk ? 1.3 : 1);
  } else if (fx === "bombPeck") {  // ボムつつき：コイン3枚（覚醒5枚）＋導火線+4秒（覚醒+6秒）
    ctx.battle.rainSkillCoins(lane, sCoins);
    ctx.battle.extendBombFuses(lane, awk ? 6 : 4);
  } else if (fx === "barrelPush") { // バレルプッシュ：プッシャー1回前進（覚醒は強化）＋コイン2枚（覚醒4枚）
    if (ctx.phys.state.endState || ctx.phys.state.sweepState) {
      ctx.battle.anchorWave(); // エンド／一掃制御中は波動で代替し、制御を壊さない
    } else {
      ctx.phys.state.barrelPushAmp = awk ? 0.48 : 0.38;
      ctx.phys.state.barrelPushStart = ctx.phys.state.simTime;
      ctx.phys.state.pusherGlowUntil = performance.now() + 900;
      ctx.battle.floatOverCard(lane, "プッシャー前進！", "#ffb74d");
    }
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "miniShake") { // ミニシェイク：軽い揺らし（覚醒は強化）＋コイン2枚（覚醒4枚）
    ctx.battle.weakTableShake(awk ? 1.3 : 1);
    ctx.battle.floatOverCard(lane, "ミニシェイク！", "#ffab91");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "sumiHide") {  // スミかくし：敵全体カウント+2（覚醒+3）
    ctx.battle.delayAllEnemies(2 + delayB);
    ctx.battle.floatOverCard(lane, "スミかくし！", "#ce93d8");
  } else if (fx === "magmaCool") { // マグマクール：最大HP25%回復（覚醒32%）＋マグマ消去コイン化（1個3枚、覚醒5枚）
    ctx.battle.healParty(sHeal);
    ctx.battle.convertGimmickToCoins(lane, true,
      awk ? mon.awakenConvertCoins : mon.convertCoins);
  } else if (fx === "rightWall") { // 右壁：12秒（覚醒14秒）＋コイン3枚（覚醒5枚）
    ctx.battle.extendBoardTimer("rightWallUntil", awk ? mon.awakenDuration : mon.duration);
    ctx.battle.wakeEdgeBodies(1);
    ctx.battle.floatOverCard(lane, "右壁！", "#7df9ff");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "seaQuake") { // 大海震：ボム即解除（1個3枚／覚醒5枚）→専用状態でプッシャー停止→大波タメ→引き潮（追加コインなし・単発扱い）
    ctx.battle.convertGimmickInPlace(lane, false,
      awk ? mon.awakenConvertCoins : mon.convertCoins);
    ctx.phys.startSeaQuake(awk);
    var sqReduced = window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ctx.phys.state.shakeAmp = Math.max(ctx.phys.state.shakeAmp,
      sqReduced ? 0.02 : 0.055);
    ctx.phys.state.shakeUntil = performance.now() + 650;
    ctx.battle.floatOverCard(lane, "大海震！", "#4dd0e1");
    ctx.battle.updateSeaQuakeFx();
  } else if (fx === "infernoAll") { // インフェルノ・オール：コイン12枚（覚醒15枚）＋6.0秒（覚醒7.5秒）全レーン連動
    ctx.battle.extendBoardTimer("allLaneUntil",
      awk ? mon.awakenDuration : mon.duration);
    ctx.battle.floatOverCard(lane, "全レーン連動！", "#ff8a80");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "snowRoll") {  // スノーロール：コイン4枚（覚醒6枚）＋凍結進捗+3枚（覚醒+4枚、到達で即クラッシュ）
    ctx.battle.rainSkillCoins(lane, sCoins);
    ctx.battle.addFreezeProgress(lane, awk ? 4 : 3);
  } else if (fx === "slip") { // アイシクルスリップ：6秒（覚醒7.5秒）摩擦低下。凍結中はさらに滑る
    ctx.battle.startSlip(awk ? mon.awakenDuration : mon.duration);
    ctx.battle.floatOverCard(lane, "スリップ！", "#bffcff");
  } else if (fx === "frostBreak") { // フロストブレイク：軽台パン＋凍結中クラッシュ＋4秒スリップ（覚醒は衝撃強化＋5.5秒）
    ctx.battle.taipanShock(awk ? 0.95 : 0.75);
    ctx.battle.floatOverCard(lane, "フロストブレイク!!", "#bffcff");
    if (typeof ctx.battle.iceCrash === "function") ctx.battle.iceCrash(lane); // 凍結中は即クラッシュ
    ctx.battle.startSlip(awk ? mon.awakenDuration : mon.duration);
  } else if (fx === "moonVeil") {  // ムーンベール：8.0秒（覚醒9.5秒）被ダメ40%軽減＋最大HP12%（覚醒15%）回復
    ctx.state.moonVeilRemain = 8 + durB;
    ctx.battle.floatOverCard(lane, "ムーンベール!", "#ffe95e");
    ctx.battle.healParty(sHeal);
  } else if (fx === "phantomWall") { // 幻影壁：10秒（覚醒12秒＋コイン3枚）横落ちワープ還元＋凍結解除
    ctx.battle.extendBoardTimer("phantomWallUntil", awk ? mon.awakenDuration : mon.duration);
    ctx.battle.wakeEdgeBodies(0);
    ctx.battle.floatOverCard(lane, "幻影壁！", "#d1c4e9");
    if (typeof ctx.battle.freezeActive === "function" && ctx.battle.freezeActive()) {
      ctx.battle.endFreeze(false); // 凍結解除（周期は通常通り次回へ）
    }
    if (awk && mon.awakenCoins) ctx.battle.rainSkillCoins(lane, mon.awakenCoins);
  } else if (fx === "moonlightHowl") { // ムーンライト・ハウル：雪崩級大押し出し（覚醒は強化）＋敵全体+3（覚醒+4）＋凍結即クラッシュ＆6.0秒（覚醒7.5秒）スリップ
    if (typeof ctx.battle.avalanchePush === "function") {
      ctx.battle.avalanchePush(awk ? 1.32 : 1.15, true);
    }
    ctx.battle.delayAllEnemies(3 + delayB);
    if (typeof ctx.battle.iceCrash === "function") ctx.battle.iceCrash(lane); // 凍結中は即クラッシュ
    ctx.battle.startSlip(awk ? mon.awakenDuration : mon.duration);
    ctx.battle.floatOverCard(lane, "ムーンライト・ハウル！", "#ffe95e");
  } else if (fx === "leafHeal") { // モスリン：回復＋根の突上げ軽減
    ctx.battle.healParty(sHeal);
    ctx.battle.extendBoardTimer("vineReliefUntil", sDur);
    ctx.battle.syncVineFx();
    ctx.battle.floatOverCard(lane, "リーフヒール！", "#a5d6a7");
  } else if (fx === "podPeck") { // ツタマル：コイン＋敵全体カウント延長
    ctx.battle.rainSkillCoins(lane, sCoins);
    var addTurn = awk ? 3 : 2;
    ctx.battle.delayAllEnemies(addTurn);
    ctx.battle.floatOverCard(lane, "ツタつつき！カウント+" + addTurn, "#a5d6a7");
  } else if (fx === "sandDig") { // スナッチ：前方寄せ＋コイン
    ctx.battle.gentleForwardPush(awk ? 1.25 : 1);
    ctx.battle.floatOverCard(lane, "砂かき！", "#ffe082");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "thornGuard") { // サボテンダ：次の攻撃45%軽減＋コイン
    ctx.state.barrierActive = true;
    ctx.state.barrierRate = awk ? 0.40 : 0.55;
    ctx.battle.floatOverCard(lane, "とげガード！", "#69f0ae");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "sporeGuard") { // キノキング：35%軽減＋コイン
    ctx.state.guardRemain = sDur;
    ctx.state.guardRate = 0.65;
    ctx.battle.floatOverCard(lane, "胞子ガード！", "#a5d6a7");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "forestBreath") { // ドリアード：回復＋攻撃1.2倍
    ctx.battle.healParty(sHeal);
    ctx.state.atkBuffRemain = sDur;
    ctx.state.atkBuffMult = 1.2;
    ctx.battle.floatOverCard(lane, "フォレストブレス！", "#a5d6a7");
  } else if (fx === "rootWall") { // トレントロード：両壁＋コイン＋根の突上げ即解除
    ctx.battle.extendBoardTimer("leftWallUntil", sDur);
    ctx.battle.extendBoardTimer("rightWallUntil", sDur);
    ctx.battle.wakeEdgeBodies(0);
    if (ctx.state.area56State && ctx.state.area56State.rootSurgeRemain > 0) {
      ctx.state.area56State.rootSurgeRemain = 0;
      ctx.battle.syncVineFx();
      ctx.battle.area56Toast("🌿 大樹の根を鎮めた！", "vine", 1800);
    }
    ctx.battle.floatOverCard(lane, "大樹の根張り！", "#69f0ae");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "worldTree") { // ユグドラシルン：回復＋全レーン連動＋コイン
    ctx.battle.healParty(sHeal);
    ctx.battle.extendBoardTimer("allLaneUntil", sDur);
    ctx.battle.floatOverCard(lane, "世界樹の恵み！", "#a5d6a7");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "goldenRoll") { // スカラベウス：流砂の渦即解除＋お宝寄せ（黄金の宝玉含む・非消去）＋コイン2枚（覚醒4枚）
    if (ctx.state.area56State && ctx.state.area56State.quicksandRemain > 0) {
      ctx.state.area56State.quicksandRemain = 0;
      ctx.state.area56State.quicksandPulse = 0;
      ctx.battle.syncSandFx();
      ctx.battle.hideGimmickSign();
      ctx.battle.area56Toast("🏜 流砂の渦を解除！", "sand", 1800);
    }
    ctx.battle.treasurePon(awk);
    ctx.battle.floatOverCard(lane, "黄金転がし！", "#ffe082");
    if (sCoins > 0) ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "hourglassCurse") { // アヌビオン：カウント+3＋被ダメ1.3倍
    ctx.battle.delayAllEnemies(3 + delayB);
    ctx.state.takenDebuffRemain = sDur;
    ctx.state.takenDebuffMult = 1.3;
    ctx.battle.floatOverCard(lane, "砂時計の呪い！", "#ce93d8");
  } else if (fx === "kingSandstorm") { // スフィンクスァ：カウント+2＋中央寄せ＋コイン
    ctx.battle.delayAllEnemies(2 + delayB);
    ctx.battle.centerPull(awk ? 1.25 : 1);
    ctx.battle.floatOverCard(lane, "王の砂嵐！", "#ffe082");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "sunRegalia") { // ファラオドラ：2倍カウント＋コイン
    ctx.battle.extendBoardTimer("doubleCountUntil", sDur);
    ctx.battle.floatOverCard(lane, "サン・レガリア！", "#ffe082");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "spark") { // ピカボット：コイン＋クリ率UP
    ctx.battle.rainSkillCoins(lane, sCoins);
    ctx.battle.startCritBuff(sDur, awk ? 0.25 : 0.20);
    ctx.battle.floatOverCard(lane,
      "クリ率UP+" + (awk ? 25 : 20) + "%", "#ff8a65");
  } else if (fx === "tailwind") { // クモッピ：押し出し補助＋コイン
    ctx.battle.extendBoardTimer("tailwindUntil", sDur);
    ctx.state.tailwindPower = awk ? 0.70 : 0.55;
    ctx.battle.floatOverCard(lane, "追い風！", "#bffcff");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "lightningCheer") { // ヴァルキリア：攻撃1.3倍＋クリ率UP
    ctx.state.atkBuffRemain = sDur;
    ctx.state.atkBuffMult = 1.3;
    ctx.battle.startCritBuff(sDur, awk ? 0.25 : 0.20);
    ctx.battle.floatOverCard(lane, "ライトニングエール！", "#ffe082");
  } else if (fx === "thunderShock") { // サンダードレイク：中規模台パン＋コイン
    ctx.battle.taipanShock(awk ? 1.19 : 0.95);
    ctx.battle.floatOverCard(lane, "サンダーショック!!", "#ffe082");
    if (typeof ctx.battle.iceCrash === "function") ctx.battle.iceCrash(lane);
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "thunderHeart") { // ライジンガー：弾き出し＋コンボ維持延長
    ctx.battle.avalanchePush(awk ? 1.30 : 1.05, true);
    ctx.battle.extendBoardTimer("comboBoostUntil", sDur);
    ctx.battle.floatOverCard(lane, "雷神の鼓動！", "#ffe082");
  } else if (fx === "heavenThunder") { // ゼウスドラグ：プッシャー加速＋カウント+2
    ctx.phys.state.godUntil = ctx.phys.state.simTime + sDur;
    ctx.phys.state.pusherGlowUntil = performance.now() + sDur * 1000;
    ctx.battle.delayAllEnemies(2 + delayB);
    ctx.battle.floatOverCard(lane, "天雷降臨！", "#ffe082");
  } else if (fx === "shadowStitch") { // シャドビット：ターゲット+4＋コイン
    var st2 = ctx.battle.currentTarget();
    if (st2 >= 0) {
      if (ctx.state.enemies[st2].isAttacking && ctx.state.enemies[st2].attack) {
        ctx.state.enemies[st2].attack.extraTurn += 4 + delayB;
      } else {
        ctx.state.enemies[st2].turn += 4 + delayB;
      }
      ctx.battle.updateEnemyUi(st2);
      ctx.battle.floatOverEnemy(st2, "カウント+" + (4 + delayB), "#ce93d8");
    }
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "stoneGuard") { // ガーゴイム：30%軽減（覚醒40%）＋コイン
    ctx.state.guardRemain = sDur;
    ctx.state.guardRate = awk ? 0.60 : 0.70;
    ctx.battle.floatOverCard(lane, "石の守り！", "#b0bec5");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "darkOrder") { // デスナイト：被ダメ1.5倍＋コイン
    ctx.state.takenDebuffRemain = sDur;
    ctx.state.takenDebuffMult = 1.5;
    ctx.battle.floatOverCard(lane, "ダークオーダー！", "#ce93d8");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "chaosShower") { // カオスウィッチ：暗黒の引力／流砂の渦を即解除（isTreasureOrb非干渉）＋コイン7枚（覚醒9枚）
    if (ctx.state.area78State && ctx.state.area78State.magnetRemain > 0) {
      ctx.state.area78State.magnetRemain = 0;
      ctx.state.area78State.magnetBlocked = false;
      ctx.battle.syncGravityFx();
      if (typeof ctx.phys.releaseDarkMagnetClamped === "function") ctx.phys.releaseDarkMagnetClamped();
      if (ctx.phys.darkMagnetGroup) ctx.phys.darkMagnetGroup.visible = false;
      ctx.battle.hideGimmickSign();
      ctx.battle.area78Toast("🌌 暗黒の引力を解除！", "gravity", 1800);
    }
    if (ctx.state.area56State && ctx.state.area56State.quicksandRemain > 0) {
      ctx.state.area56State.quicksandRemain = 0;
      ctx.state.area56State.quicksandPulse = 0;
      ctx.battle.syncSandFx();
      ctx.battle.hideGimmickSign();
      ctx.battle.area56Toast("🏜 流砂の渦を解除！", "sand", 1800);
    }
    ctx.battle.floatOverCard(lane, "カオスシャワー！", "#ff8a80");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "miniEclipse") { // エクリプティ：暗黒の引力即解除（isTreasureOrb非干渉）＋中波動＋コイン4枚（覚醒6枚）
    if (ctx.state.area78State && ctx.state.area78State.magnetRemain > 0) {
      ctx.state.area78State.magnetRemain = 0;
      ctx.state.area78State.magnetBlocked = false;
      ctx.battle.syncGravityFx();
      if (typeof ctx.phys.releaseDarkMagnetClamped === "function") ctx.phys.releaseDarkMagnetClamped();
      if (ctx.phys.darkMagnetGroup) ctx.phys.darkMagnetGroup.visible = false;
      ctx.battle.hideGimmickSign();
      ctx.battle.area78Toast("🌌 暗黒の引力を解除！", "gravity", 1800);
    }
    ctx.battle.anchorWave(awk ? 1.05 : 0.85);
    ctx.battle.floatOverCard(lane, "ミニ・エクリプス！", "#b388ff");
    ctx.battle.rainSkillCoins(lane, sCoins);
  } else if (fx === "eclipseEnd") { // エクリプスドラグ：大押し出し＋カウント+3＋2倍
    ctx.battle.avalanchePush(awk ? 1.60 : 1.35, true);
    ctx.battle.delayAllEnemies(3 + delayB);
    ctx.battle.extendBoardTimer("doubleCountUntil", sDur);
    ctx.battle.floatOverCard(lane, "終焉の蝕！", "#b388ff");
  } else if (fx === "slowTurn") {  // ダークスロウ：ターゲットの攻撃ターン+5
    var t = ctx.battle.currentTarget();
    if (t >= 0) {
      if (ctx.state.enemies[t].isAttacking && ctx.state.enemies[t].attack) {
        // 攻撃モーション中は着弾後のリセット値へ+5を繰り越す（無効化しない）
        ctx.state.enemies[t].attack.extraTurn += 5 + delayB;
      } else {
        ctx.state.enemies[t].turn += 5 + delayB;
      }
      ctx.battle.updateEnemyUi(t);
      ctx.battle.floatOverEnemy(t, "ターン+" + (5 + delayB), "#ce93d8");
    }
  }
  ctx.battle.updateHud();
  var el = ctx.state.laneEls[lane];
  el.classList.remove("skill-fire");
  void el.offsetWidth;
  el.classList.add("skill-fire");
  setTimeout(function () { el.classList.remove("skill-fire"); }, 750);
};

ctx.battle.activateSkill = function activateSkill(lane) {
  ctx.audio.ensureAudio();
  /* WAVE遷移中（敵全滅〜WAVE CLEAR!〜次WAVE開始完了）・別スキル
     カットイン中・MISSION COMPLETE!!〜一掃〜リザルト遷移中・
     敵攻撃モーション中は全スキルをタップ不可にして割り込みを
     根本防止する（獄炎引力含む全スキル共通） */
  if (ctx.battle.skillActivationLocked()) return;
  if (ctx.state.tutorial && ctx.state.tutorial.inputLock) return; // ガイド説明中は発動停止（Ver.-48）
  var actMon = ctx.save.partyMonster(lane);
  if (actMon && actMon.noSkill) return; // スキルなしは発動しない
  if (ctx.state.laneStock[lane] <= 0) return;
  ctx.state.laneStock[lane]--;
  ctx.battle.updateHud();
  if (ctx.state.tutorial && typeof ctx.ui.tutorialOnSkill === "function") {
    ctx.ui.tutorialOnSkill(lane); // チュートリアル進行通知（Ver.-48）
  }
  ctx.state.cutinActive = true; // 物理・プッシャー・敵カウントを一時停止（frame側）
  ctx.state.isSkillCutinActive = true;
  ctx.state.cutinLane = lane;
  ctx.state.cutinStartedAt = performance.now();
  // コンボ途切れタイマーも止め、終了時に残り時間から再開する
  ctx.state.cutinComboRemain = ctx.state.combo > 0
    ? Math.max(0, ctx.battle.comboWindowMs() -
        (ctx.state.cutinStartedAt - ctx.state.lastFallAt)) : 0;
  clearTimeout(ctx.state.comboResetTimer);
  clearTimeout(ctx.state.comboTimer);
  ctx.phys.guide.visible = false;
  ctx.phys.impactQueue.length = 0;
  var token = ++ctx.state.cutinToken;
  ctx.state.cutinDurMs = ctx.battle.cutinDurationMs();
  ctx.battle.playCutin(lane, token, ctx.state.cutinDurMs); // 出現の瞬間にスキル発動SE（se_01）
  ctx.state.cutinTimer = setTimeout(function () { ctx.battle.endCutin(token, lane); }, ctx.state.cutinDurMs);
};

ctx.battle.pointerToX = function pointerToX(e) {
  var rect = ctx.phys.renderer.domElement.getBoundingClientRect();
  var nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  var ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  ctx.state.raycaster.setFromCamera(new THREE.Vector2(nx, ny), ctx.phys.camera);
  if (ctx.state.raycaster.ray.intersectPlane(ctx.state.dropPlane, ctx.state.hitPoint)) {
    return Math.max(-2.75, Math.min(2.75, ctx.state.hitPoint.x));
  }
  return nx * 2.75;
};

ctx.battle.endHold = function endHold(e) { delete ctx.state.activePointers[e.pointerId]; };

ctx.battle.updateHoldMeter = function updateHoldMeter(now) {
  var pids = Object.keys(ctx.state.activePointers);
  if (!ctx.phys.stopActive() || pids.length !== 1 || ctx.battle.enemyAttackLockActive()) {
    // 敵の攻撃中は投入ロックのため「連打中」メーターも出さない
    ctx.state.holdMeterEl.style.visibility = "hidden";
    ctx.phys.guide.material.color.setHex(0x7df9ff); ctx.phys.guide.scale.set(1, 1, 1);
    return;
  }
  var ap = ctx.state.activePointers[pids[0]];
  var p = Math.min(1, (now - ap.startAt) / ctx.battle.RAPID_AFTER);
  ctx.state.holdMeterEl.style.visibility = "visible";
  ctx.state.holdBarEl.style.width = (p * 100) + "%";
  ctx.state.holdLabelEl.textContent = p >= 1 ? "連打中" : "";
  ctx.phys.guide.visible = true; ctx.phys.guide.position.x = ap.x;
  ctx.phys.guide.material.color.setHex(p >= 1 ? 0xff9d2e : 0x7df9ff);
  var gs = 1 + p * 0.18; ctx.phys.guide.scale.set(gs, gs, 1);
};


/* ================= メインループ ================= */

/* 幻影壁のワープ還元対象：銀コイン・3色珠・スキルBOX・結晶のみ。
   時限ボム・マグマ玉・黒曜石は対象外で通常通り横落ち消去される */
ctx.battle.isPhantomRescueBody = function isPhantomRescueBody(b) {
  return (b.kind === "coin" && b.color !== "emerald") ||
    b.kind === "ball" ||
    ctx.battle.isSkillBoxBody(b) || !!b.isCrystal || !!b.isTreasureOrb;
};
/* 横落ちしたか（幻影壁判定用）。物理壁がある側は壁が弾くため通常
   ここへ来ず、隙間から横落ちした分だけが救出される（物理壁優先） */
ctx.battle.isSideFallenBody = function isSideFallenBody(b) {
  if (b.counted || b.dropping) return false;
  var edgeX = ctx.phys.halfWAt(Math.max(ctx.phys.BACK_WALL_Z,
    Math.min(ctx.phys.FLOOR_FRONT, b.p[2])));
  if (b.sideFallen && (b.dropKind === "sideL" || b.dropKind === "sideR")) {
    // 平らなコインの専用横落下：縁を十分抜けてからワープする
    return Math.abs(b.p[0]) > edgeX + 0.55 || b.p[1] < -0.10;
  }
  if (b.sideFallen) return false;
  return b.p[1] < 0.30 &&
    ((Math.abs(b.p[0]) > edgeX + 0.30 && b.p[2] > ctx.phys.SLOPE_Z1 &&
      b.p[2] < ctx.phys.FLOOR_FRONT + 0.45) ||
     (Math.abs(b.p[0]) > 2.95 && b.p[2] >= ctx.phys.FLOOR_FRONT + 0.45 &&
      b.p[2] < 3.4) ||
     Math.abs(b.p[0]) > 3.55) ||
    (b.p[1] < -0.6 && Math.abs(b.p[0]) > 2.80 &&
     b.p[2] < ctx.phys.FLOOR_FRONT + 0.4);
};
/* 既存オブジェクトのまま上段中央寄りランダム位置へワープ再投入する。
   エリア8「暗黒の引力」中は中央帯 |x|<=0.45 へ還元する。
   新規生成はしないため総数は増殖せず、コイン160枚上限も不変。
   同一オブジェクトの連続ワープは0.5秒クールダウンで防ぐ */
ctx.battle.phantomWarp = function phantomWarp(b) {
  var inMagnet = ctx.battle.normalArea58Number() === 8 &&
    ctx.state.area78State && ctx.state.area78State.magnetRemain > 0;
  var x = inMagnet
    ? (-0.45 + Math.random() * 0.90)
    : (-1.15 + Math.random() * 2.3); // 上段中央寄り
  b.p = [x, 3.0, ctx.phys.DROP_Z];
  b.v = [0, -1.2, 0];
  b.w = [0, 0, 0];
  b.pv = [0, 0, 0]; b.pw = [0, 0, 0];
  if (b.kind === "coin") b.q = ctx.phys.flatQuat(b);
  else if (b.kind === "box") b.q = [0, 0, 0, 1];
  b.dropping = true; b.dropX = x; b.dropZ = ctx.phys.DROP_Z;
  b.dropQ = b.q.slice();
  b.galeDrifted = 0;
  b.magnetClamped = 0; b.magnetReleaseDelay = 0;
  b.shelfDrop = 0; b.dropKind = null;
  b.sideFallen = false; b.counted = false;
  b.countedAt = 0; b.removeAt = 0;
  b.asleep = false; b.sleepT = 0;
  b.taipanFlyUntil = 0; b.taipanQ = null;
  if (b.initialUpper) delete b.initialUpper; // 上段ガードへ戻さない
  b.phantomWarpUntil = ctx.phys.state.simTime + 0.5;
  b.mesh.visible = true;
  if (b.kind !== "coin") {
    ctx.battle.showBallToast("幻影壁ワープ！上段へ還元", "blue", 1800);
  }
  ctx.battle.updateHud();
};

ctx.battle.collectFallen = function collectFallen() {
  /* 雪崩・一掃で1フレームに大量回収されても重くならないよう、
     HUD反映はフレーム末に1回へまとめ、近くの眠ったコイン起こしも
     落下位置を集めてから最後に1回だけ走査する（結果は従来と同一） */
  ctx.battle.beginHudBatch();
  var wakeCenters = [];
  var clearBlocked = ctx.battle.emergencyClearCollectionBlocked();
  for (var i = ctx.phys.bodies.length - 1; i >= 0; i--) {
    var b = ctx.phys.bodies[i];
    if (clearBlocked &&
        !(b.kind === "coin" && b.color === "emerald")) {
      ctx.phys.scene.remove(b.mesh);
      ctx.phys.bodies.splice(i, 1);
      continue;
    }
    if (b.magnetMember || b.ponHop || b.magnetClamped) continue; // 磁力吸着・お宝ポン・暗黒引力へばりつき中は回収・横落ち判定をしない
    /* 幻影壁発動中：横落ちした銀コイン・珠・BOX・結晶は消去せず
       既存オブジェクトのまま上段へワープ還元する。ボム・マグマは
       対象外で下の通常横落ち消去へ進む。クールダウン中は還元しない */
    /* 翠龍貨専用回収：手前落下は視覚回収数だけを増やして
       countedゴースト化し、銀所持・laneIndexAt・スキルゲージ・
       コンボ・通常報酬へ一切接続しない。横落ちも総数保証の
       一括吸収対象として記録するだけにする */
    if (b.kind === "coin" && b.color === "emerald") {
      var rewardSession = ctx.state.emergencyRaid;
      if (!b.counted && !b.sideFallen && !b.dropping) {
        var emeraldFront = b.p[2] > ctx.phys.FLOOR_FRONT - 0.15 &&
          Math.abs(b.p[0]) <= 2.75 && b.p[1] < -0.2;
        var emeraldSide = (Math.abs(b.p[0]) > 3.1 || b.p[1] < -0.6) &&
          b.p[2] < ctx.phys.FLOOR_FRONT + 0.4;
        if (emeraldFront) {
          b.counted = true; b.countedAt = performance.now();
          b.removeAt = b.countedAt + 800;
          if (rewardSession) {
            rewardSession.rewardVisualCollected =
              (rewardSession.rewardVisualCollected || 0) + 1;
          }
          wakeCenters.push(b.p[0], b.p[2]);
        } else if (emeraldSide) {
          b.sideFallen = true;
          b.removeAt = performance.now() + 800;
          if (rewardSession) {
            rewardSession.rewardVisualLost =
              (rewardSession.rewardVisualLost || 0) + 1;
          }
        }
      }
      if ((b.removeAt && performance.now() > b.removeAt) ||
          (b.p[1] < -2.3 && !b.sideFallen) || b.p[2] > 6.2 ||
          Math.abs(b.p[0]) > 6) {
        ctx.phys.scene.remove(b.mesh);
        ctx.phys.bodies.splice(i, 1);
        ctx.battle.updateHud();
      }
      continue; // 翠龍貨を通常コイン回収へ落とさない
    }
    if (ctx.phys.state.simTime < ctx.phys.state.phantomWallUntil &&
        ctx.battle.isPhantomRescueBody(b) &&
        ctx.phys.state.simTime >= (b.phantomWarpUntil || 0) &&
        ctx.battle.isSideFallenBody(b)) {
      ctx.battle.phantomWarp(b);
      continue;
    }
    /* モンスターボールの判定：手前のレーンへ落ち切ったらゲット
       （保持数を増やすだけで中身は開けない）、左右へ落ちたら失敗で消える。
       ボール直径1.24はレーン幅1.1より大きい（Ver.-91仕切り撤廃で
       橋渡し引っかかりは解消）。中心が落下口を越えて下がった時点で
       ゲットとし、レーンはその時点のX座標で確定する。
       全回収フィニッシュ中に手前へ回収された場合も同じくゲット */
    if (b.kind === "ball" && !b.counted && !b.sideFallen && !b.dropping) {
      var ballGot = b.p[2] > ctx.phys.FLOOR_FRONT + 0.38 && Math.abs(b.p[0]) <= 2.80 && b.p[1] < 0.55;
      var edgeX = ctx.phys.halfWAt(Math.max(ctx.phys.BACK_WALL_Z, Math.min(ctx.phys.FLOOR_FRONT, b.p[2])));
      var ballLost = b.p[1] < 0.30 &&
        ((Math.abs(b.p[0]) > edgeX + 0.30 && b.p[2] > ctx.phys.SLOPE_Z1 && b.p[2] < ctx.phys.FLOOR_FRONT + 0.45) ||
         (Math.abs(b.p[0]) > 2.95 && b.p[2] >= ctx.phys.FLOOR_FRONT + 0.45 && b.p[2] < 3.4) ||
         Math.abs(b.p[0]) > 3.55);
      if (ballGot) {
        b.counted = true; b.countedAt = performance.now();
        b.removeAt = b.countedAt + 850; // Ver.-95：珠もゴースト化し1250→850ms（落下＋沈み込み）
        ctx.state.heldBallColors.push(b.ballColor);
        ctx.battle.updateBallHud(true);
        var laneB = ctx.phys.laneIndexAt(b.p[0]);
        ctx.battle.flashLane(laneB, true);
        ctx.phys.laneFlashUntil[laneB] = performance.now() + 650;
        ctx.battle.spawnPillar(laneB, true, ctx.state.laneEls[laneB].getBoundingClientRect(),
          ctx.phys.container.getBoundingClientRect());
        /* 青・赤を問わず、通常バトル中でも盤面一掃中でも、回収の
           たびに中央へ大型「？」ボール＋GET!!を必ず再生する
           （上部の小さい「ボールゲット！」バナーは重複のため出さない。
           獲得SEはポップ開始時に鳴る） */
        ctx.battle.showBallGetPop(b.ballColor);
        wakeCenters.push(b.p[0], b.p[2]);
        ctx.battle.updateHud();
      } else if (ballLost) {
        b.sideFallen = true; // 横落ちは失敗。そのまま落ちて消える
        b.removeAt = performance.now() + 1000;
        ctx.battle.showBallToast("珠が横に落ちてしまった…", "lost", 2600);
        ctx.audio.ballLostSound();
        ctx.battle.updateHud();
      }
    }
    // 手前の落下口（5レーン）に落ちたものだけ数える。
    // 横から落ちたコイン・Boxはカウントしない（合計もレーン分だけ）。
    var inLaneMouth = b.p[2] > ctx.phys.FLOOR_FRONT - 0.15 && Math.abs(b.p[0]) <= 2.75;
    var fellIn = b.kind === "box"
      ? (b.p[1] < 0.42 && b.p[2] > ctx.phys.FLOOR_FRONT + 0.05) // 幅1.0のBoxがレーンへ入った時点
      : (b.p[1] < -0.2);
    if (b.kind !== "ball" && !b.counted && !b.sideFallen && inLaneMouth && fellIn) {
      // ポケットへ落ち切る前に消えないよう、回収は落下完了後まで待つ。
      // 着地後はカード上端へ吸い込まれるように沈んでから消える（syncMeshes）
      b.counted = true; b.countedAt = performance.now();
      b.removeAt = b.countedAt + 800; // Ver.-95：即物理除外ゴースト化＋見た目落下・沈み込みで1280→800ms
      var lane = ctx.phys.laneIndexAt(b.p[0]); // 落ちた横位置でレーンを判定
      if (b.isCrystal) ctx.battle.onCrystalFallen(lane); // 結晶を手前へ＝獲得+1（PTM専用）
      else if (b.isTreasureOrb) ctx.battle.collectTreasureOrb(b, lane); // 黄金の宝玉（エリア6当たり玉）
      else if (b.isSporePod) ctx.battle.sporeBurst(b, lane); // 胞子ポッド破裂（ストック+1）
      else if (b.isDarkOrb) ctx.battle.orbBurst(b, lane); // 暗黒オーブ浄化（ストック+1）
      else if (b.isScarab) ctx.battle.scarabBurst(b, lane); // スカラベ解除（ボーナスコイン）
      else if (b.isMagma) ctx.battle.magmaBurst(b, lane); // 熱いうちに手前へ＝MAGMA BURST!!
      else if (b.isBomb) ctx.battle.defuseBomb(b, lane); // 手前に落として解除（ストック+1）
      else if (b.isObsidian) ctx.battle.obsidianShatter(b); // 砕けて消滅（報酬なし）
      else if (b.kind === "coin") ctx.battle.onCoinFallen(lane);
      else ctx.battle.onBoxFallen(lane); // Boxが落ちたらそのレーンにストック（スキルはタップ発動時だけ）
      // 手前が空いた分、後ろの山が雪崩れて循環するよう近くの眠った
      // コインを起こす（位置だけ集め、走査はフレーム末に1回）。
      // 無操作時は落ちないので起こすこともなく、初期配置の安定は保たれる
      wakeCenters.push(b.p[0], b.p[2]);
    }
    if (b.isTreasureOrb && !b.counted && !b.sideFallen &&
        (Math.abs(b.p[0]) > 3.1 || b.p[1] < -0.6) && b.p[2] < ctx.phys.FLOOR_FRONT + 0.4) {
      b.sideFallen = true;
      b.removeAt = performance.now() + 800;
      ctx.battle.showGimmickSign("黄金の宝玉が横へ落ちた…", "sand", 1800);
    }
    if (b.isBomb && !b.counted && !b.sideFallen &&
        (Math.abs(b.p[0]) > 3.1 || b.p[1] < -0.6) && b.p[2] < ctx.phys.FLOOR_FRONT + 0.4) {
      b.sideFallen = true; // 横へ落としても無効化できる
      b.removeAt = performance.now() + 800;
      if (b.isSporePod) ctx.battle.showGimmickSign("胞子ポッドが横へ落ちて不発…", "vine", 2200);
      else if (b.isDarkOrb) ctx.battle.showGimmickSign("暗黒オーブが横へ落ちて不発…", "orb", 2200);
      else if (b.isScarab) ctx.battle.showGimmickSign("スカラベ玉が横へ落ちて不発…", "sand", 2200);
      else if (b.isMagma) ctx.battle.showGimmickSign("マグマ玉が横へ落ちて不発…", "magma", 2200);
      else ctx.battle.showGimmickSign("ボムを横へ落として無効化！", "", 2200);
    }
    if (b.isObsidian && !b.counted && !b.sideFallen &&
        (Math.abs(b.p[0]) > 3.1 || b.p[1] < -0.6) && b.p[2] < ctx.phys.FLOOR_FRONT + 0.4) {
      b.sideFallen = true; // 横へ落としても砕けて消滅（報酬なし）
      b.removeAt = performance.now() + 800;
      ctx.battle.obsidianShatter(b);
    }
    if (b.isCrystal && !b.counted && !b.sideFallen &&
        (Math.abs(b.p[0]) > 3.1 || b.p[1] < -0.6) && b.p[2] < ctx.phys.FLOOR_FRONT + 0.4) {
      b.sideFallen = true; // 横落ちは完全ロスト（救済なし）
      b.removeAt = performance.now() + 800;
      ctx.battle.showBallToast("💎 結晶が横へ落ちてしまった…", "lost", 1800);
      if (typeof ctx.ptm.ptmLog === "function") ctx.ptm.ptmLog("💎 覚醒の結晶が横へ落ちてロスト…");
    }
    if ((b.removeAt && performance.now() > b.removeAt) || (b.p[1] < -2.3 && !b.sideFallen) || b.p[2] > 6.2 || Math.abs(b.p[0]) > 6) {
      ctx.phys.scene.remove(b.mesh);
      ctx.phys.bodies.splice(i, 1);
      ctx.battle.updateHud();
    }
  }
  if (wakeCenters.length) {
    for (var wi = 0; wi < ctx.phys.bodies.length; wi++) {
      var wo = ctx.phys.bodies[wi];
      if (!wo.asleep || wo.counted || wo.sideFallen || wo.p[1] >= 1.2) continue;
      for (var ci = 0; ci < wakeCenters.length; ci += 2) {
        var wdx = wo.p[0] - wakeCenters[ci];
        var wdz = wo.p[2] - wakeCenters[ci + 1];
        if (wdx * wdx + wdz * wdz < 2.6) {
          wo.asleep = false; wo.sleepT = 0; break;
        }
      }
    }
  }
  ctx.battle.endHudBatch();
};


/* Ver.-82：DEV仮モード／PV撮影スタジオ中はスリープ保存の
   スナップショット生成・「つづきから再開」表示を完全抑止する。
   通常モードの保存・再開挙動は不変（事前残存セーブも消さない） */
ctx.battle.sleepDialogSuppressed = function sleepDialogSuppressed() {
  return !!((typeof ctx.save.devTestActive === "function" &&
             ctx.save.devTestActive()) ||
            (typeof ctx.battle.pvStudioActive === "function" &&
             ctx.battle.pvStudioActive()));
};

ctx.battle.sleepSaveEligible = function sleepSaveEligible() {
  if (ctx.battle.emergencyRaidActive()) return false; // 本戦はスリープ不保存
  if (ctx.state.tutorial) return false; // チュートリアルはスリープ保存を汚染しない（Ver.-48）
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun) return false; // PTMはタイマー停止＋再開画面で対応
  return ctx.state.screen === "battle" && !ctx.state.battleOver && ctx.state.finishPhase === 0 && !ctx.state.sleepPaused;
};

ctx.battle.clearSleepSave = function clearSleepSave() {
  if (ctx.state.tutorial) return; // チュートリアル中は既存スリープ保存に触れない（Ver.-48）
  /* DEV仮解放中はSLEEP_SAVE_KEYを削除もしない（元の途中保存を
     1バイトも変えない。メモリ側スナップショットだけ破棄する） */
  if (!(typeof ctx.save.devTestActive === "function" &&
        ctx.save.devTestActive())) {
    try { localStorage.removeItem(ctx.save.SLEEP_SAVE_KEY); } catch (e) {}
  }
  ctx.state.lastSleepSnapshot = null;
  ctx.state.bootSleepSnapshot = null;
};

ctx.battle.sleepRound = function sleepRound(x) { return Math.round(x * 10000) / 10000; };

ctx.battle.sleepVec = function sleepVec(a) {
  return a ? a.map(function (v) { return ctx.battle.sleepRound(v); }) : null;
};

ctx.battle.sleepNum = function sleepNum(x, def) {
  return (typeof x === "number" && isFinite(x)) ? x : def;
};

ctx.battle.sleepVecOk = function sleepVecOk(x, n) {
  if (!Array.isArray(x) || x.length !== n) return null;
  for (var i = 0; i < n; i++) {
    if (typeof x[i] !== "number" || !isFinite(x[i])) return null;
  }
  return x.slice();
};

ctx.battle.buildSleepSnapshot = function buildSleepSnapshot() {
  if (ctx.battle.emergencyRaidActive()) return null; // 本戦はスリープ不保存
  if (ctx.battle.sleepDialogSuppressed()) return null;
  var now = performance.now();
  var present = 0, alive = 0;
  ctx.state.enemies.forEach(function (e) {
    if (e && !e.absent) { present++; if (e.alive) alive++; }
  });
  /* WAVE遷移・WARNING演出の途中で止まった場合は、次WAVE開始時点へ
     正規化して保存する（遷移演出の途中状態は再構築しない）。
     次WAVEの敵が既に出現済みなら、そのWAVEの通常状態として保存する */
  var pendingNextWave = 0, hp = ctx.state.playerHp;
  if ((ctx.state.waveTransition || ctx.state.warnSeqActive) && present > 0 && alive === 0 &&
      ctx.state.wave < ctx.save.totalWaves()) {
    pendingNextWave = ctx.state.wave + 1;
    if (!ctx.state.waveClearHealApplied) { // 回復がまだなら次WAVE開始時点のHPにする
      var healRate = ctx.save.currentDifficulty().waveClearHealRate || 0.2;
      hp = Math.min(ctx.save.PLAYER_MAX_HP, hp + Math.floor(ctx.save.PLAYER_MAX_HP * healRate));
    }
  }
  var opening = !!(ctx.state.openingActive && ctx.state.wave === 1 && !pendingNextWave);
  return {
    v: 1, savedAt: Date.now(),
    missionIndex: ctx.state.currentMissionIndex, wave: ctx.state.wave,
    pendingNextWave: pendingNextWave,
    wasTransition: !!(ctx.state.waveTransition || ctx.state.warnSeqActive),
    opening: opening,
    party: ctx.save.PARTY_IDS.slice(),
    playerHp: hp, targetEnemy: ctx.state.targetEnemy,
    enemies: ctx.state.enemies.map(function (e) {
      if (!e || e.absent) return { absent: true };
      return {
        id: e.id, hp: e.hp, maxHp: e.maxHp, turn: e.turn, turnMax: e.turnMax,
        atk: e.atk, alive: !!e.alive, boss: !!e.boss, midboss: !!e.midboss,
        isWaveLeader: !!e.isWaveLeader,
        bombLeft: e.bombLeft || 0, bombTimer: ctx.battle.sleepRound(e.bombTimer || 0),
        enrageCapable: !!e.enrageCapable, enraged: !!e.enraged,
        /* Ver.-76 2段階ドロップ状態（旧保存に無い場合は復元側で
           false／null／0 のデフォルトへ正規化） */
        halfCoinDropped: !!e.halfCoinDropped,
        halfCoinSkip: !!e.halfCoinSkip,
        coinDropTotal: (typeof e.coinDropTotal === "number" &&
          isFinite(e.coinDropTotal)) ? e.coinDropTotal : null,
        coinDropped: e.coinDropped || 0,
        attack: (e.isAttacking && e.attack) ? {
          t: ctx.battle.sleepRound(e.attack.t), hitAt: ctx.battle.sleepRound(e.attack.hitAt),
          pattern: e.attack.pattern, extraTurn: e.attack.extraTurn || 0,
          launched: !!e.attack.launched, impacted: !!e.attack.impacted
        } : null
      };
    }),
    fallenCount: ctx.state.fallenCount, maxCombo: ctx.state.maxCombo,
    heldBallColors: ctx.state.heldBallColors.slice(),
    laneCounts: ctx.state.laneCounts.slice(), laneBoxCounts: ctx.state.laneBoxCounts.slice(),
    laneStock: ctx.state.laneStock.slice(), laneCharge: ctx.state.laneCharge.slice(),
    laneAtkCount: ctx.state.laneAtkCount.slice(),
    combo: ctx.state.combo,
    comboAgoMs: ctx.state.combo > 0
      ? Math.max(0, ctx.state.cutinActive
          ? ctx.battle.comboWindowMs() - ctx.state.cutinComboRemain
          : ctx.state.enemyCutinActive
          ? ctx.battle.comboWindowMs() - ctx.state.enemyCutinComboRemain
          : now - ctx.state.lastFallAt) : 0,
    hitCombo: ctx.state.hitCombo, hitComboRemain: Math.round(ctx.state.hitComboRemain),
    atkBuffRemain: ctx.battle.sleepRound(ctx.state.atkBuffRemain),
    takenDebuffRemain: ctx.battle.sleepRound(ctx.state.takenDebuffRemain),
    barrierActive: !!ctx.state.barrierActive, barrierRate: ctx.battle.sleepRound(ctx.state.barrierRate),
    guardRemain: ctx.battle.sleepRound(ctx.state.guardRemain),
    moonVeilRemain: ctx.battle.sleepRound(ctx.state.moonVeilRemain),
    atkBuffMult: ctx.battle.sleepRound(ctx.state.atkBuffMult || 1.3),
    takenDebuffMult: ctx.battle.sleepRound(ctx.state.takenDebuffMult || 1.5),
    guardRate: ctx.battle.sleepRound(ctx.state.guardRate || 0.65),
    /* エリア5・6ギミック状態（大樹の根の突上げ・流砂の渦・ボス覚醒）。
       旧保存に無い場合は復元側で初期状態として扱う */
    area56: ctx.state.area56State ? {
      rootSurgeRemain: ctx.battle.sleepRound(ctx.state.area56State.rootSurgeRemain || 0),
      rootSurgeDur: ctx.battle.sleepRound(ctx.state.area56State.rootSurgeDur || 4.5),
      rootSurgePower: ctx.battle.sleepRound(ctx.state.area56State.rootSurgePower || 1),
      rootSurgePhase: ctx.battle.sleepRound(ctx.state.area56State.rootSurgePhase || 0),
      overgrowth: !!ctx.state.area56State.overgrowth,
      quicksandRemain: ctx.battle.sleepRound(ctx.state.area56State.quicksandRemain || 0),
      quicksandDur: ctx.battle.sleepRound(ctx.state.area56State.quicksandDur || 4.5),
      quicksandPower: ctx.battle.sleepRound(ctx.state.area56State.quicksandPower || 1),
      sandstorm: !!ctx.state.area56State.sandstorm
    } : null,
    /* エリア7・8ギミック状態（天空の突風・帯電・暗黒の引力・ボス覚醒）。
       旧保存に無い場合は復元側で初期状態として扱う */
    area78: ctx.state.area78State ? {
      galeRemain: ctx.battle.sleepRound(ctx.state.area78State.galeRemain || 0),
      galeDur: ctx.battle.sleepRound(ctx.state.area78State.galeDur || 5.5),
      galeDir: ctx.state.area78State.galeDir < 0 ? -1 : 1,
      galeNextDir: ctx.state.area78State.galeNextDir < 0 ? -1 : 1,
      galeDrift: ctx.battle.sleepRound(ctx.state.area78State.galeDrift || 0.92),
      chargeRemain: ctx.battle.sleepRound(ctx.state.area78State.chargeRemain || 0),
      overdrive: !!ctx.state.area78State.overdrive,
      magnetRemain: ctx.battle.sleepRound(ctx.state.area78State.magnetRemain || 0),
      magnetDur: ctx.battle.sleepRound(ctx.state.area78State.magnetDur || 5.0),
      magnetSide: ctx.state.area78State.magnetSide > 0 ? 1 : -1,
      magnetNextSide: ctx.state.area78State.magnetNextSide > 0 ? 1 : -1,
      magnetPower: ctx.battle.sleepRound(ctx.state.area78State.magnetPower || 1),
      magnetPhase: ctx.battle.sleepRound(ctx.state.area78State.magnetPhase || 0),
      eclipse: !!ctx.state.area78State.eclipse
    } : null,
    enemyCutinPending: (ctx.state.enemyCutinActive && ctx.state.enemyCutinPending) ? {
      area: ctx.state.enemyCutinPending.area,
      leaderIdx: ctx.state.enemyCutinPending.leaderIdx,
      leaderId: ctx.state.enemyCutinPending.leaderId || null,
      attackers: (ctx.state.enemyCutinPending.attackers || []).slice()
    } : null,
    pendingArea58Gimmick: ctx.state.pendingArea58Gimmick ? {
      area: ctx.state.pendingArea58Gimmick.area,
      leaderIdx: ctx.state.pendingArea58Gimmick.leaderIdx,
      leaderId: ctx.state.pendingArea58Gimmick.leaderId || null
    } : null,
    vineReliefRemain: ctx.phys.state.vineReliefUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.vineReliefUntil - ctx.phys.state.simTime) : -1,
    tailwindRemain: ctx.phys.state.tailwindUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.tailwindUntil - ctx.phys.state.simTime) : -1,
    tailwindPower: ctx.battle.sleepRound(ctx.state.tailwindPower || 0.55),
    snow: ctx.state.snowState ? {
      freezeNext: ctx.battle.sleepRound(ctx.state.snowState.freezeNext),
      freezeRemain: ctx.battle.sleepRound(ctx.state.snowState.freezeRemain),
      freezeInserts: ctx.state.snowState.freezeInserts,
      moonT: ctx.battle.sleepRound(ctx.state.snowState.moonT),
      permMoon: !!ctx.state.snowState.permMoon,
      avalancheNext: ctx.battle.sleepRound(ctx.state.snowState.avalancheNext),
      avalancheWarn: ctx.battle.sleepRound(ctx.state.snowState.avalancheWarn),
      avalancheCount: ctx.state.snowState.avalancheCount
    } : null,
    cutinLane: ctx.state.cutinActive ? ctx.state.cutinLane : -1,
    pendingBallColors: ctx.state.pendingBallColors.slice(),
    pendingBonusCoins: ctx.state.pendingBonusCoins, pendingRainCoins: ctx.state.pendingRainCoins,
    simTime: ctx.battle.sleepRound(ctx.phys.state.simTime), pusherPhase: ctx.battle.sleepRound(ctx.phys.state.pusherPhase),
    pusherOff: ctx.battle.sleepRound(ctx.phys.state.pusherOff), pusherVel: ctx.battle.sleepRound(ctx.phys.state.pusherVelCur),
    godRemain: ctx.phys.state.godUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.godUntil - ctx.phys.state.simTime) : -1,
    godPusherRemain: ctx.phys.state.godPusherUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.godPusherUntil - ctx.phys.state.simTime) : -1,
    godBlend: ctx.battle.sleepRound(ctx.phys.state.godBlend),
    stopRemain: ctx.phys.state.stopUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.stopUntil - ctx.phys.state.simTime) : -1,
    /* 左壁・右壁・幻影壁・スリップ：残り秒数と見た目のアニメ進行度を
       保存し、復元時に巻き戻らず続きから再開する。旧wallRemainは
       旧版スリープ保存の読み取り互換のため書かない（読む側で両側へ） */
    leftWallRemain: ctx.phys.state.leftWallUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.leftWallUntil - ctx.phys.state.simTime) : -1,
    rightWallRemain: ctx.phys.state.rightWallUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.rightWallUntil - ctx.phys.state.simTime) : -1,
    phantomWallRemain: ctx.phys.state.phantomWallUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.phantomWallUntil - ctx.phys.state.simTime) : -1,
    slipRemain: ctx.phys.state.slipUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.slipUntil - ctx.phys.state.simTime) : -1,
    /* バトル連動系4種：残り秒数（クリ率UPはボーナス値も）を保存し、
       復元時に巻き戻らず続きから再開する。旧版保存に無い場合は
       復元側で無効（-1）として扱う */
    critBuffRemain: ctx.phys.state.critBuffUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.critBuffUntil - ctx.phys.state.simTime) : -1,
    critBuffBonus: ctx.battle.sleepRound(ctx.phys.state.critBuffBonus || 0),
    comboBoostRemain: ctx.phys.state.comboBoostUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.comboBoostUntil - ctx.phys.state.simTime) : -1,
    doubleCountRemain: ctx.phys.state.doubleCountUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.doubleCountUntil - ctx.phys.state.simTime) : -1,
    allLaneRemain: ctx.phys.state.allLaneUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.allLaneUntil - ctx.phys.state.simTime) : -1,
    leftWallAnim: ctx.battle.sleepRound(ctx.phys.state.leftWallAnim),
    rightWallAnim: ctx.battle.sleepRound(ctx.phys.state.rightWallAnim),
    phantomAnim: ctx.battle.sleepRound(ctx.phys.state.phantomAnim),
    taipanRemain: ctx.phys.state.taipanUntil > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.taipanUntil - ctx.phys.state.simTime) : -1,
    taipanNextIn: ctx.phys.state.taipanNextShock > ctx.phys.state.simTime ? ctx.battle.sleepRound(ctx.phys.state.taipanNextShock - ctx.phys.state.simTime) : -1,
    endState: ctx.phys.state.endState ? JSON.parse(JSON.stringify(ctx.phys.state.endState)) : null,
    endQueued: ctx.phys.state.endQueued,
    endQueuedPower: ctx.phys.state.endQueuedPower,
    barrelElapsed: ctx.phys.state.barrelPushStart >= 0 ? ctx.battle.sleepRound(ctx.phys.state.simTime - ctx.phys.state.barrelPushStart) : -1,
    swellT: ctx.battle.sleepRound(ctx.state.swellT), swellDir: ctx.state.swellDir,
    swellAnnouncedCycle: ctx.state.swellAnnouncedCycle,
    battleInserted: !!ctx.state.battleInserted,
    upperGuardReleased: !!ctx.phys.state.upperGuardReleased,
    bombSeen: !!ctx.state.bombSeen,
    magmaSeen: !!ctx.state.magmaSeen,
    sporeSeen: !!ctx.state.sporeSeen,
    scarabSeen: !!ctx.state.scarabSeen,
    orbSeen: !!ctx.state.orbSeen, tremorT: ctx.battle.sleepRound(ctx.state.tremorT),
    battleElapsedMs: (ctx.state.battleStartAt > 0 && !ctx.state.clearTimeFrozen)
      ? Math.round(now - ctx.state.battleStartAt) : -1,
    P: { thick: ctx.phys.P.thick, coinWeight: ctx.phys.P.coinWeight, friction: ctx.phys.P.friction,
         landSlide: ctx.phys.P.landSlide, pusherSpeed: ctx.phys.P.pusherSpeed,
         stroke: ctx.phys.P.stroke, slope: ctx.phys.P.slope },
    /* 珠確率は本番固定（旧保存互換のためキーだけ本番値で残す。
       珠ドロップ強制はメモリ保持のみで保存しない） */
    ballChance: ctx.save.BALL_DEFAULTS.chance,
    ballRedRate: ctx.save.BALL_DEFAULTS.redRate,
    /* Ver.-95：countedゴーストは報酬計上済みのためスリープ保存へ
       含めず、復元へ混入させない（旧保存に残る counted は復元側で
       ゴーストとして安全に消える） */
    bodies: opening ? [] : ctx.phys.bodies.filter(function (b) {
      return !b.counted && b.color !== "emerald";
    }).map(function (b) {
      /* 獄炎引力球体塊のメンバーは回転した球面姿勢ではなく解除用
         スロット姿勢で保存する（磁力は復元せず、めり込み・吹き飛び
         なしに個別アイテムとして再開。生きている塊は解除しない） */
      var mp = (typeof ctx.phys.magnetSleepPose === "function")
        ? ctx.phys.magnetSleepPose(b) : null;
      return {
        k: b.kind, c: b.kind === "ball" ? b.ballColor : b.color,
        bomb: b.isBomb ? 1 : 0,
        magma: b.isMagma ? 1 : 0, obsidian: b.isObsidian ? 1 : 0,
        spore: b.isSporePod ? 1 : 0, scarab: b.isScarab ? 1 : 0,
        orb: b.isDarkOrb ? 1 : 0,
        treasureOrb: b.isTreasureOrb ? 1 : 0,
        treasureOrbRemain: b.isTreasureOrb ? ctx.battle.sleepRound(b.treasureOrbRemain || 0) : 0,
        bombRemain: b.isBomb ? ctx.battle.sleepRound(b.bombRemain || 0) : 0,
        p: ctx.battle.sleepVec(mp ? mp.p : b.p), v: ctx.battle.sleepVec(mp ? mp.v : b.v),
        q: ctx.battle.sleepVec(mp ? mp.q : b.q), w: ctx.battle.sleepVec(mp ? [0, 0, 0] : b.w),
        asleep: mp ? 0 : (b.asleep ? 1 : 0), sleepT: mp ? 0 : ctx.battle.sleepRound(b.sleepT || 0),
        dropping: b.dropping ? 1 : 0, dropX: ctx.battle.sleepRound(b.dropX || 0),
        dropZ: ctx.battle.sleepRound(b.dropZ || 0), dropQ: ctx.battle.sleepVec(b.dropQ),
        shelfDrop: b.shelfDrop || 0, dropKind: b.dropKind || null,
        shelfVx: ctx.battle.sleepRound(b.shelfVx || 0), shelfVz: ctx.battle.sleepRound(b.shelfVz || 0),
        laneX: ctx.battle.sleepRound(b.laneX || 0), wasOnPusher: b.wasOnPusher ? 1 : 0,
        lastOnPusher: ctx.battle.sleepRound(b.lastOnPusher || -10),
        counted: b.counted ? 1 : 0, sideFallen: b.sideFallen ? 1 : 0,
        phantomWarpRemain: (b.phantomWarpUntil || 0) > ctx.phys.state.simTime
          ? ctx.battle.sleepRound(b.phantomWarpUntil - ctx.phys.state.simTime) : 0,
        countedAgo: b.countedAt ? Math.round(now - b.countedAt) : 0,
        removeIn: b.removeAt ? Math.round(b.removeAt - now) : null,
        taipanFlyUntil: ctx.battle.sleepRound(b.taipanFlyUntil || 0),
        taipanQ: ctx.battle.sleepVec(b.taipanQ),
        landSlideUntil: ctx.battle.sleepRound(b.landSlideUntil || 0),
        landSlideK: ctx.battle.sleepRound(b.landSlideK || 0),
        edgeTilt: ctx.battle.sleepRound(b.edgeTilt || 0),
        tiltExit: ctx.battle.sleepRound(b.tiltExit || 0),
        dropFallH: ctx.battle.sleepRound(b.dropFallH || 0),
        half: b.kind === "box" ? ctx.battle.sleepVec(b.half) : null,
        iu: b.initialUpper ? 1 : 0,
        iuHome: b.initialUpper ? [ctx.battle.sleepRound(b.upperHomeX),
          ctx.battle.sleepRound(b.upperHomeY),
          ctx.battle.sleepRound(b.upperHomeRelZ)] : null,
        iuHomeQ: b.initialUpper ? ctx.battle.sleepVec(b.upperHomeQ) : null
      };
    })
  };
};

ctx.battle.saveSleepSnapshot = function saveSleepSnapshot() {
  /* DEV仮解放中はスリープ保存を書かない（凍結・再開画面自体は
     メモリ上のスナップショットで従来通り働く） */
  if (ctx.battle.sleepDialogSuppressed()) return null;
  if (!ctx.battle.sleepSaveEligible()) return null;
  try {
    var snap = ctx.battle.buildSleepSnapshot();
    if (!snap) return null;
    localStorage.setItem(ctx.save.SLEEP_SAVE_KEY, JSON.stringify(snap));
    ctx.state.lastSleepSnapshot = snap;
    ctx.state.lastSleepSaveAt = performance.now();
    return snap;
  } catch (e) { return null; }
};

ctx.battle.sanitizeSleepSnapshot = function sanitizeSleepSnapshot(raw) {
  if (!raw || typeof raw !== "object" || raw.v !== 1) return null;
  var mi = Math.floor(ctx.battle.sleepNum(raw.missionIndex, -1));
  if (mi < 0 || mi >= ctx.save.MISSIONS.length) return null;
  var total = ctx.save.STAGE_DIFFICULTY[ctx.save.MISSIONS[mi].difficulty].waves.length;
  var w = Math.floor(ctx.battle.sleepNum(raw.wave, 0));
  if (w < 1 || w > 5) return null; // 旧版の最大5WAVEまで許容
  var pending = Math.floor(ctx.battle.sleepNum(raw.pendingNextWave, 0));
  if (pending !== 0 && pending !== w + 1) pending = 0;
  /* 3WAVE固定化の安全移行（Ver.-73）：旧版でW4／W5（wave>=4）や
     次WAVE待ち（pendingNextWave>=4）で保存された途中保存は、
     破棄せずW3（最終WAVE）へ丸めて復元する。戦闘中保存は
     保存時の敵構成・HPをそのままW3として引き継ぎ、遷移待ち
     保存はW3開始時点（敵は新構成で出現）へ正規化する */
  if (pending > total) { pending = total; if (w >= total) w = total - 1; }
  else if (w > total) { w = total; pending = 0; }
  if (!Array.isArray(raw.party) || raw.party.length !== 5) return null;
  for (var i = 0; i < 5; i++) if (!ctx.save.MONSTERS[raw.party[i]]) return null;
  if (!(ctx.battle.sleepNum(raw.playerHp, 0) > 0)) return null;
  if (!Array.isArray(raw.enemies) || raw.enemies.length !== 3) return null;
  if (!Array.isArray(raw.bodies) || raw.bodies.length > 280) return null;
  for (var bi = 0; bi < raw.bodies.length; bi++) {
    var b = raw.bodies[bi];
    if (!b || (b.k !== "coin" && b.k !== "box" && b.k !== "ball")) return null;
    if (!ctx.battle.sleepVecOk(b.p, 3) || !ctx.battle.sleepVecOk(b.v, 3) ||
        !ctx.battle.sleepVecOk(b.q, 4) || !ctx.battle.sleepVecOk(b.w, 3)) return null;
    if (b.k === "ball" && b.c !== "blue" && b.c !== "red" && b.c !== "gold") return null;
  }
  raw.missionIndex = mi; raw.wave = w; raw.pendingNextWave = pending;
  return raw;
};

ctx.battle.loadSleepSnapshot = function loadSleepSnapshot() {
  var raw = null;
  try { raw = JSON.parse(localStorage.getItem(ctx.save.SLEEP_SAVE_KEY) || "null"); }
  catch (e) { raw = null; }
  var snap = ctx.battle.sanitizeSleepSnapshot(raw);
  /* Ver.-83：合言葉照合中／検証セッション中は壊れた保存でも
     削除しない（通常セーブを1バイトも変更・削除しない） */
  var devAuth = window.CPC_DEV_AUTH;
  if (!snap && raw &&
      !(devAuth && (devAuth.devAuthPending || devAuth.devSession))) {
    try { localStorage.removeItem(ctx.save.SLEEP_SAVE_KEY); } catch (e) {}
  }
  return snap;
};

ctx.battle.showSleepOverlay = function showSleepOverlay(snap) {
  if (ctx.battle.sleepDialogSuppressed()) {
    ctx.battle.hideSleepOverlay();
    return;
  }
  if (!snap) return;
  var mission = ctx.save.MISSIONS[snap.missionIndex];
  var total = ctx.save.STAGE_DIFFICULTY[mission.difficulty].waves.length;
  var waveShown = snap.pendingNextWave || snap.wave;
  var balls = Array.isArray(snap.heldBallColors) ? snap.heldBallColors.length : 0;
  var d = new Date(ctx.battle.sleepNum(snap.savedAt, Date.now()));
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  var info = document.getElementById("sleepResumeInfo");
  if (info) {
    info.innerHTML = "";
    var line1 = document.createElement("span");
    line1.textContent = mission.name + "・" + mission.level +
      "　WAVE " + waveShown + "/" + total;
    var line2 = document.createElement("span");
    line2.className = "sleep-when";
    line2.textContent = "獲得コイン " + ctx.battle.fmtNum(ctx.battle.sleepNum(snap.fallenCount, 0)) + "枚" +
      (balls ? "　ボール×" + balls : "") +
      "　保存 " + (d.getMonth() + 1) + "/" + d.getDate() + " " +
      pad(d.getHours()) + ":" + pad(d.getMinutes());
    info.appendChild(line1); info.appendChild(line2);
  }
  document.getElementById("sleepResumeOverlay").classList.add("show");
  ctx.state.sleepOverlayOpen = true;
  ctx.audio.pauseBgmForHide();
};

ctx.battle.hideSleepOverlay = function hideSleepOverlay() {
  document.getElementById("sleepResumeOverlay").classList.remove("show");
  ctx.state.sleepOverlayOpen = false;
};

ctx.battle.resetSleepFreezeState = function resetSleepFreezeState() {
  ctx.state.sleepPaused = false;
  ctx.state.sleepOpeningRestart = false;
  ctx.state.sleepGetPopColor = null;
  ctx.state.sleepCutinRemain = 0;
  ctx.state.sleepEnemyCutinRemain = 0;
  ctx.state.sleepComboRemain = 0;
};

/* スリープ／非表示／離脱時：保存して進行を完全停止し、再開待ちにする */
ctx.battle.freezeForSleep = function freezeForSleep() {
  if (ctx.state.sleepPaused) return true;
  if (!ctx.battle.sleepSaveEligible()) return false;
  var snap = ctx.battle.saveSleepSnapshot(); // まず保存（再読み込みされても続きから）
  ctx.state.sleepPaused = true;
  ctx.state.sleepFreezeAt = performance.now();
  ctx.state.activePointers = {};
  ctx.phys.guide.visible = false;
  ctx.state.holdMeterEl.style.visibility = "hidden";
  ctx.battle.pauseBattleTimers(); // WAVE遷移・ボール落下・ボーナス等の遅延処理を止める
  if (ctx.state.cutinActive) {
    clearTimeout(ctx.state.cutinTimer); ctx.state.cutinTimer = null;
    /* 歯車メニューで既に止まっている場合はメニュー側の残り時間が正 */
    ctx.state.sleepCutinRemain = ctx.state.menuCutinRemain != null
      ? ctx.state.menuCutinRemain
      : Math.max(0, ctx.state.cutinDurMs - (ctx.state.sleepFreezeAt - ctx.state.cutinStartedAt));
    ctx.state.cutinAnims.forEach(function (a) { try { a.pause(); } catch (e) {} });
  } else if (ctx.state.enemyCutinActive) {
    clearTimeout(ctx.state.enemyCutinTimer); ctx.state.enemyCutinTimer = null;
    ctx.state.sleepEnemyCutinRemain = ctx.state.menuEnemyCutinRemain != null
      ? ctx.state.menuEnemyCutinRemain
      : Math.max(0, (ctx.state.enemyCutinDurMs || 900) - (ctx.state.sleepFreezeAt - ctx.state.enemyCutinStartedAt));
    ctx.state.enemyCutinAnims.forEach(function (a) { try { a.pause(); } catch (e) {} });
  } else if (ctx.state.combo > 0) {
    clearTimeout(ctx.state.comboResetTimer);
    ctx.state.sleepComboRemain = ctx.state.menuComboRemain != null
      ? ctx.state.menuComboRemain
      : Math.max(0, ctx.battle.comboWindowMs() -
          (ctx.state.sleepFreezeAt - ctx.state.lastFallAt));
  }
  ctx.battle.clearTreasurePop(); // スリープ中にお宝発見ポップを残さない
  if (typeof ctx.audio.cancelCoinClicks === "function") {
    ctx.audio.cancelCoinClicks(); // 一時停止・スリープ時は予約／余韻SEを止める
  }
  if (ctx.state.openingActive) { // 開幕演出は再開時に最初から再生する
    ctx.battle.clearOpeningTimers();
    ctx.state.sleepOpeningRestart = true;
  }
  ctx.battle.pauseBallToastTimer(); // 復帰時に残り時間から再開する
  clearTimeout(ctx.state.ballGetPopTimer);
  if (ctx.state.ballGetPopPlaying) {
    var popEl = document.getElementById("ballGetPop");
    ctx.state.sleepGetPopColor = popEl && popEl.classList.contains("gold") ? "gold"
      : popEl && popEl.classList.contains("red") ? "red" : "blue";
    ctx.state.ballGetPopPlaying = false;
    if (popEl) popEl.classList.remove("show", "blue", "red", "gold");
  } else ctx.state.sleepGetPopColor = null;
  /* DEV／PV中は凍結（進行停止）だけ行い、ダイアログも
     フォールバックのスナップショット生成も行わない */
  if (!ctx.battle.sleepDialogSuppressed()) {
    ctx.battle.showSleepOverlay(snap || ctx.state.lastSleepSnapshot ||
      ctx.battle.buildSleepSnapshot());
  }
  ctx.battle.syncBattleLoop(); // スリープ再開待ち中は描画ループ完全停止
  return true;
};

/* 同じページが生きていた場合の凍結解除：実時間基準の期限を停止分だけ
   後ろへずらし、タイマー類を残り時間から再開する */
ctx.battle.unfreezeFromSleep = function unfreezeFromSleep() {
  if (!ctx.state.sleepPaused) return;
  var now = performance.now();
  var dur = Math.max(0, now - ctx.state.sleepFreezeAt);
  ctx.state.sleepPaused = false;
  if (ctx.state.battleStartAt > 0 && !ctx.state.clearTimeFrozen) ctx.state.battleStartAt += dur;
  if (ctx.state.bannerShownAt) ctx.state.bannerShownAt += dur;
  if (ctx.state.waveTransitionSince) ctx.state.waveTransitionSince += dur;
  if (ctx.state.allDownSince) ctx.state.allDownSince += dur;
  if (ctx.phys.state.shakeUntil > ctx.state.sleepFreezeAt) ctx.phys.state.shakeUntil += dur;
  if (ctx.phys.state.pusherGlowUntil > ctx.state.sleepFreezeAt) ctx.phys.state.pusherGlowUntil += dur;
  if (ctx.state.gimmickSignUntil > ctx.state.sleepFreezeAt) ctx.state.gimmickSignUntil += dur;
  if (ctx.state.eruptionSignUntil > ctx.state.sleepFreezeAt) ctx.state.eruptionSignUntil += dur;
  if (ctx.state.area56State && ctx.state.area56State.toastUntil > ctx.state.sleepFreezeAt) ctx.state.area56State.toastUntil += dur;
  if (ctx.state.area78State && ctx.state.area78State.toastUntil > ctx.state.sleepFreezeAt) ctx.state.area78State.toastUntil += dur;
  if (ctx.state.snowState && ctx.state.snowState.toastUntil > ctx.state.sleepFreezeAt) ctx.state.snowState.toastUntil += dur;
  ctx.phys.laneFlashUntil.forEach(function (v, i) {
    ctx.phys.laneFlashUntil[i] = v > ctx.state.sleepFreezeAt ? v + dur : v;
  });
  ctx.phys.bodies.forEach(function (b) {
    if (b.countedAt) b.countedAt += dur;
    if (b.removeAt) b.removeAt += dur;
  });
  var menuStillOpen = typeof ctx.ui.isMenuModalOpen === "function" &&
    ctx.ui.isMenuModalOpen();
  if (menuStillOpen && ctx.state.menuOpenedAt) {
    ctx.state.menuOpenedAt += dur; // スリープ分を先にずらし、メニュー閉時の二重加算を防ぐ
  }
  if (ctx.state.cutinActive) {
    ctx.state.cutinStartedAt += dur;
    if (menuStillOpen) {
      /* メニューが開いたままなら残り時間をメニュー側へ戻し、
         閉じた瞬間に resumeFromMenu が再開する */
      ctx.state.menuCutinRemain = ctx.state.sleepCutinRemain;
    } else {
      ctx.state.cutinAnims.forEach(function (a) { try { a.play(); } catch (e) {} });
      var token = ctx.state.cutinToken, lane = ctx.state.cutinLane;
      ctx.state.cutinTimer = setTimeout(function () { ctx.battle.endCutin(token, lane); },
        ctx.state.sleepCutinRemain);
    }
  } else if (ctx.state.enemyCutinActive) {
    ctx.state.enemyCutinStartedAt += dur;
    if (menuStillOpen) {
      ctx.state.menuEnemyCutinRemain = ctx.state.sleepEnemyCutinRemain;
    } else {
      ctx.state.enemyCutinAnims.forEach(function (a) { try { a.play(); } catch (e) {} });
      var eToken = ctx.state.enemyCutinToken;
      ctx.state.enemyCutinTimer = setTimeout(function () { ctx.battle.endEnemyCutin(eToken); },
        ctx.state.sleepEnemyCutinRemain);
    }
  } else if (ctx.state.combo > 0 && ctx.state.sleepComboRemain > 0) {
    ctx.state.lastFallAt += dur;
    if (menuStillOpen) {
      ctx.state.menuComboRemain = ctx.state.sleepComboRemain;
    } else {
      clearTimeout(ctx.state.comboResetTimer);
      ctx.state.comboResetTimer = setTimeout(function () {
        ctx.state.combo = 0;
        document.body.classList.remove("fever");
      }, ctx.state.sleepComboRemain);
    }
  }
  ctx.state.sleepCutinRemain = 0; ctx.state.sleepEnemyCutinRemain = 0; ctx.state.sleepComboRemain = 0;
  if (ctx.state.sleepOpeningRestart) {
    ctx.state.sleepOpeningRestart = false;
    ctx.battle.startOpeningSetup(); // 盤面は初期配置で即再開
  }
  ctx.battle.resumeBattleTimers();
  if (ctx.state.sleepGetPopColor) {
    ctx.state.ballGetPopQueue.unshift({ color: ctx.state.sleepGetPopColor, dur: 1000, replays: 0 });
    ctx.state.sleepGetPopColor = null;
  }
  ctx.battle.playNextBallGetPop();
  var toast = document.getElementById("ballToast");
  if (menuStillOpen) {
    /* メニューが開いたままなら残り時間を保持し、閉じた瞬間に
       resumeFromMenu が再開する */
  } else if (ctx.state.ballToastRemain != null && ctx.state.ballToastPhase) {
    ctx.battle.resumeBallToastTimer();
  } else if (toast && toast.classList.contains("show")) {
    ctx.battle.armBallToastTimer(1400, "show");
  } else {
    ctx.battle.flushBallToastQueue();
  }
  ctx.state.lastT = performance.now(); // 復帰直後の大きなdtで物理が跳ばないように
  ctx.state.lastSleepSaveAt = performance.now();
  ctx.battle.syncBattleLoop(); // 凍結解除：描画ループ再開
};

ctx.battle.spawnRestoredBody = function spawnRestoredBody(sb) {
  var b;
  // 旧-112以前の廃止ギミック玉（胞子ポッド／スカラベ／暗黒オーブ）は安全に無視
  if (sb.spore || sb.scarab || sb.orb) return null;
  if (sb.treasureOrb) {
    b = ctx.battle.spawnTreasureOrb(sb.p[0], Math.max(0.5, ctx.battle.sleepNum(sb.treasureOrbRemain, 12)), true);
  } else if (sb.magma) {
    b = ctx.battle.spawnMagma(sb.p[0]);
    b.bombRemain = Math.max(0.1, ctx.battle.sleepNum(sb.bombRemain, 1));
  } else if (sb.obsidian) {
    b = ctx.battle.spawnMagma(sb.p[0]);
    ctx.battle.petrifyMagma(b); // 黒曜石ブロックとして復元
    ctx.battle.hideGimmickSign();
  } else if (sb.bomb) {
    b = ctx.battle.spawnBomb(sb.p[0]);
    b.bombRemain = Math.max(0.1, ctx.battle.sleepNum(sb.bombRemain, 1));
  } else if (sb.k === "ball") {
    b = ctx.phys.spawnBall(sb.c, sb.p[0], sb.p[1], sb.p[2]);
  } else if (sb.k === "box") {
    /* 旧版の保存（1.0角）から復元しても現行の0.92角・軽量仕様へ
       揃える。保存されたhalfは使わない */
    b = ctx.phys.markSkillBox(ctx.phys.spawnBox(sb.p[0], sb.p[1], sb.p[2]));
  } else {
    b = ctx.phys.spawnCoin(sb.p[0], sb.p[1], sb.p[2], 0);
  }
  b.p = sb.p.slice(); b.v = sb.v.slice(); b.q = sb.q.slice(); b.w = sb.w.slice();
  b.asleep = !!sb.asleep; b.sleepT = ctx.battle.sleepNum(sb.sleepT, 0);
  b.dropping = !!sb.dropping;
  b.dropX = ctx.battle.sleepNum(sb.dropX, sb.p[0]); b.dropZ = ctx.battle.sleepNum(sb.dropZ, sb.p[2]);
  b.dropQ = ctx.battle.sleepVecOk(sb.dropQ, 4);
  b.shelfDrop = ctx.battle.sleepNum(sb.shelfDrop, 0); b.dropKind = sb.dropKind || null;
  b.shelfVx = ctx.battle.sleepNum(sb.shelfVx, 0); b.shelfVz = ctx.battle.sleepNum(sb.shelfVz, 0);
  b.laneX = ctx.battle.sleepNum(sb.laneX, 0); b.wasOnPusher = !!sb.wasOnPusher;
  b.lastOnPusher = ctx.battle.sleepNum(sb.lastOnPusher, -10);
  b.counted = !!sb.counted; b.sideFallen = !!sb.sideFallen;
  b.phantomWarpUntil = ctx.phys.state.simTime +
    Math.max(0, ctx.battle.sleepNum(sb.phantomWarpRemain, 0));
  var now = performance.now();
  b.countedAt = b.counted ? now - ctx.battle.sleepNum(sb.countedAgo, 0) : 0;
  b.removeAt = (typeof sb.removeIn === "number") ? now + sb.removeIn : 0;
  b.taipanFlyUntil = ctx.battle.sleepNum(sb.taipanFlyUntil, 0);
  b.taipanQ = ctx.battle.sleepVecOk(sb.taipanQ, 4);
  b.landSlideUntil = ctx.battle.sleepNum(sb.landSlideUntil, 0);
  b.landSlideK = ctx.battle.sleepNum(sb.landSlideK, 0);
  b.edgeTilt = ctx.battle.sleepNum(sb.edgeTilt, 0);
  b.tiltExit = ctx.battle.sleepNum(sb.tiltExit, 0);
  b.dropFallH = ctx.battle.sleepNum(sb.dropFallH, 0);
  if (b.shelfDrop) {
    /* 縁落下中（shelfDrop）の復元：flatQ / shelfT / shelfY は保存対象外
       のため、復元した姿勢・位置から再構築する（欠けたままだと
       advanceShelfDrop が undefined を読んで物理ループが落ちる。
       Step 3検証で発見した分離前からの潜在バグの最小修正） */
    b.flatQ = ctx.phys.flatQuat(b);
    b.shelfT = Math.min(0.24, Math.max(0, (b.edgeTilt / 0.23) * 0.24));
    b.shelfY = b.p[1];
  }
  if (sb.iu && Array.isArray(sb.iuHome) && sb.iuHome.length === 3) {
    /* 上段初期コインの無操作ガード対象とホーム位置を復元する */
    b.initialUpper = true;
    b.upperHomeX = ctx.battle.sleepNum(sb.iuHome[0], sb.p[0]);
    b.upperHomeY = ctx.battle.sleepNum(sb.iuHome[1], sb.p[1]);
    b.upperHomeRelZ = ctx.battle.sleepNum(sb.iuHome[2], sb.p[2] + 0.30);
    b.upperHomeQ = ctx.battle.sleepVecOk(sb.iuHomeQ, 4) || sb.q.slice();
  }
  if (b.openingFall) delete b.openingFall;
  b.mesh.visible = true;
  return b;
};

/* 再読み込み後の復元：保存データからバトル状態を再構築する */
ctx.battle.restoreSleepBattle = function restoreSleepBattle(snap) {
  /* 調整パラメータも保存時点へ戻す（盤面の手触りを一致させる） */
  if (snap.P) {
    ["thick", "coinWeight", "friction", "landSlide", "pusherSpeed",
     "stroke", "slope"].forEach(function (key) {
      if (typeof snap.P[key] === "number" && isFinite(snap.P[key])) ctx.phys.P[key] = snap.P[key];
    });
    ctx.phys.rebuildSlabs();
  }
  /* 珠確率は本番値（100%出現・蒼88%／紅10%／金2%）へ固定する。
     旧スリープ保存のテスト割合を引き継がない。保持／盤面／
     落下待ち珠の色（蒼／紅／金）は従来どおり復元する */
  ctx.ui.applyParamsToUI();
  ctx.ui.updateAreaBallRate();
  ctx.state.currentMissionIndex = snap.missionIndex;
  ctx.state.selectedArea = ctx.save.MISSIONS[snap.missionIndex].area || 1;
  ctx.save.applyParty(snap.party.slice());
  if (snap.opening) { // 開幕演出中だった場合は開幕から
    ctx.ui.startMission(snap.missionIndex, true); // スリープ再開はロードなし
    return;
  }
  ctx.state.screen = "battle";
  ctx.state.resultCounted = false;
  document.getElementById("homeScreen").classList.remove("show");
  ctx.ui.setBottomNav(false);
  document.getElementById("missionScreen").classList.remove("show");
  document.getElementById("resultScreen").classList.remove("show");
  ctx.ui.closeMenuModal();
  ctx.ui.closePartyGachaScreens();
  ctx.state.battleGeneration++;
  ctx.battle.endRound(); // 復元前の未消化攻撃を持ち込まない（下で正式開始へ戻す）
  ctx.battle.clearBattleTimers();
  ctx.battle.cancelCutin();
  ctx.battle.cancelEnemyCutin();
  ctx.battle.cancelOpeningSetup();
  ctx.battle.cancelCoinRain();
  ctx.battle.hideBattleBanner();
  ctx.battle.hideWarningFx();
  ctx.battle.clearBallGetPop();
  ctx.battle.clearBallToastQueue();
  ctx.battle.stopClearSparkles(true);
  ctx.state.finishPhase = 0; ctx.state.isStageClearing = false; ctx.state.finishMode = null;
  ctx.state.finishCollectionFinalized = false;
  ctx.state.battleOver = false;
  ctx.state.waveTransition = false; ctx.state.isWaveTransitioning = false;
  ctx.state.warnSeqActive = false;
  ctx.state.waveTransitionSince = 0; ctx.state.allDownSince = 0;
  ctx.state.finishSeMuted = false; ctx.phys.state.sweepState = null;
  ctx.state.comboEl.classList.remove("warn-hidden");
  document.body.classList.remove("swell-active");
  var fd = document.getElementById("finishDark");
  if (fd) fd.classList.remove("show");
  document.body.classList.toggle("area2", ctx.save.isArea2());
  document.body.classList.toggle("area3", ctx.save.isArea3());
  document.body.classList.toggle("area4", ctx.save.isArea4());
  document.body.classList.toggle("area5", ctx.save.isArea5());
  document.body.classList.toggle("area6", ctx.save.isArea6());
  document.body.classList.toggle("area7", ctx.save.isArea7());
  document.body.classList.toggle("area8", ctx.save.isArea8());
  if (ctx.save.isArea2()) ctx.battle.preloadPirateBg();
  if (ctx.save.isArea3()) ctx.battle.preloadVolcanoBg();
  if (ctx.save.isArea4()) ctx.battle.preloadSnowBg();
  if (ctx.save.isArea5()) ctx.battle.preloadForestBg();
  if (ctx.save.isArea6()) ctx.battle.preloadDesertBg();
  if (ctx.save.isArea7()) ctx.battle.preloadSkyBg();
  if (ctx.save.isArea8()) ctx.battle.preloadCastleBg();
  ctx.phys.applyAreaBoardTheme(ctx.save.currentMission().area);
  ctx.battle.preloadBossWarning();
  ctx.ui.prefetchPartyCutinImages();
  ctx.battle.resetGimmicks();
  ctx.state.swellT = ctx.battle.sleepNum(snap.swellT, 0);
  ctx.state.swellDir = ctx.battle.sleepNum(snap.swellDir, 1);
  ctx.state.swellAnnouncedCycle = ctx.battle.sleepNum(snap.swellAnnouncedCycle, -1);
  ctx.state.battleInserted = !!snap.battleInserted;
  /* 旧保存（upperGuardReleasedなし）は投入済みなら解除済みとみなす */
  ctx.phys.state.upperGuardReleased =
    typeof snap.upperGuardReleased === "boolean"
      ? snap.upperGuardReleased : !!snap.battleInserted;
  ctx.state.bombSeen = !!snap.bombSeen;
  ctx.state.magmaSeen = !!snap.magmaSeen;
  ctx.state.sporeSeen = !!snap.sporeSeen;
  ctx.state.scarabSeen = !!snap.scarabSeen;
  ctx.state.orbSeen = !!snap.orbSeen;
  ctx.state.tremorT = ctx.battle.sleepNum(snap.tremorT, 0); ctx.state.tremorWarned = false;
  ctx.phys.state.simTime = ctx.battle.sleepNum(snap.simTime, 0);
  ctx.state.fallenCount = ctx.battle.sleepNum(snap.fallenCount, 0);
  ctx.state.maxCombo = ctx.battle.sleepNum(snap.maxCombo, 0);
  ctx.state.heldBallColors = (Array.isArray(snap.heldBallColors)
    ? snap.heldBallColors.filter(function (c) { return c === "blue" || c === "red" || c === "gold"; })
    : []);
  ctx.battle.updateBallHud(false);
  function laneArr(x) {
    var a = [0, 0, 0, 0, 0];
    if (Array.isArray(x)) for (var i = 0; i < 5; i++) a[i] = ctx.battle.sleepNum(x[i], 0);
    return a;
  }
  ctx.state.laneCounts = laneArr(snap.laneCounts);
  ctx.state.laneBoxCounts = laneArr(snap.laneBoxCounts);
  ctx.state.laneStock = laneArr(snap.laneStock).map(function (v, i) {
    var m = ctx.save.partyMonster(i);
    if (m && m.noSkill) return 0; // スキルなしはストックを持たない
    return Math.max(0, Math.min(ctx.battle.STOCK_MAX, Math.floor(v))); // 旧保存の×2は1へ
  });
  ctx.state.laneCharge = laneArr(snap.laneCharge).map(function (v, i) {
    return ctx.state.laneStock[i] >= ctx.battle.STOCK_MAX ? 0
      : Math.max(0, Math.min(ctx.battle.chargeNeedForLane(i) - 1, Math.floor(v)));
  });
  ctx.state.laneAtkCount = laneArr(snap.laneAtkCount);
  ctx.state.hitCombo = ctx.battle.sleepNum(snap.hitCombo, 0);
  ctx.state.hitComboRemain = ctx.battle.sleepNum(snap.hitComboRemain, 0);
  ctx.state.atkBuffRemain = ctx.battle.sleepNum(snap.atkBuffRemain, 0);
  ctx.state.takenDebuffRemain = ctx.battle.sleepNum(snap.takenDebuffRemain, 0);
  ctx.state.barrierActive = !!snap.barrierActive;
  ctx.state.barrierRate = ctx.battle.sleepNum(snap.barrierRate, 0.5);
  ctx.state.guardRemain = ctx.battle.sleepNum(snap.guardRemain, 0);
  ctx.state.moonVeilRemain = ctx.battle.sleepNum(snap.moonVeilRemain, 0);
  ctx.state.atkBuffMult = ctx.battle.sleepNum(snap.atkBuffMult, 1.3);
  ctx.state.takenDebuffMult = ctx.battle.sleepNum(snap.takenDebuffMult, 1.5);
  ctx.state.guardRate = ctx.battle.sleepNum(snap.guardRate, 0.65);
  ctx.state.tailwindPower = ctx.battle.sleepNum(snap.tailwindPower, 0.55);
  ctx.state.combo = ctx.battle.sleepNum(snap.combo, 0);
  document.body.classList.toggle("fever", ctx.state.combo >= 10);
  ctx.state.playerHp = Math.min(ctx.battle.sleepNum(snap.playerHp, ctx.save.PLAYER_MAX_HP), ctx.save.PLAYER_MAX_HP);
  ctx.battle.updatePlayerHp();
  ctx.state.clearTimeMs = 0; ctx.state.clearTimeFrozen = false;
  ctx.state.battleStartAt = ctx.battle.sleepNum(snap.battleElapsedMs, -1) >= 0
    ? performance.now() - snap.battleElapsedMs : performance.now();
  ctx.phys.state.pusherPhase = ctx.battle.sleepNum(snap.pusherPhase, -Math.PI / 2);
  ctx.phys.state.godBlend = ctx.battle.sleepNum(snap.godBlend, 0);
  ctx.phys.state.godUntil = ctx.battle.sleepNum(snap.godRemain, -1) >= 0 ? ctx.phys.state.simTime + snap.godRemain : -1;
  /* Ver.-76：神威衝由来期限。旧保存（キーなし）は -1（高速化なし）
     へ正規化し、天雷降臨由来の godUntil と混同しない */
  ctx.phys.state.godPusherUntil = ctx.battle.sleepNum(snap.godPusherRemain, -1) >= 0 ? ctx.phys.state.simTime + snap.godPusherRemain : -1;
  ctx.phys.state.stopUntil = ctx.battle.sleepNum(snap.stopRemain, -1) >= 0 ? ctx.phys.state.simTime + snap.stopRemain : -1;
  /* 左壁・右壁・幻影壁・スリップの復元。旧版保存（wallRemain／
     wallAnimのみ）は両壁として左右両方へ引き継ぐ */
  var legacyWallRemain = ctx.battle.sleepNum(snap.wallRemain, -1);
  var leftRemain = ctx.battle.sleepNum(snap.leftWallRemain, legacyWallRemain);
  var rightRemain = ctx.battle.sleepNum(snap.rightWallRemain, legacyWallRemain);
  ctx.phys.state.leftWallUntil = leftRemain >= 0 ? ctx.phys.state.simTime + leftRemain : -1;
  ctx.phys.state.rightWallUntil = rightRemain >= 0 ? ctx.phys.state.simTime + rightRemain : -1;
  var phantomRemain = ctx.battle.sleepNum(snap.phantomWallRemain, -1);
  ctx.phys.state.phantomWallUntil = phantomRemain >= 0 ? ctx.phys.state.simTime + phantomRemain : -1;
  var slipRemain = ctx.battle.sleepNum(snap.slipRemain, -1);
  ctx.phys.state.slipUntil = slipRemain >= 0 ? ctx.phys.state.simTime + slipRemain : -1;
  /* バトル連動系4種の復元。旧版保存（キーなし）は無効として扱い、
     クリ率ボーナスも残時間が無い場合は0へ戻す */
  var critBuffRemain = ctx.battle.sleepNum(snap.critBuffRemain, -1);
  ctx.phys.state.critBuffUntil = critBuffRemain >= 0 ? ctx.phys.state.simTime + critBuffRemain : -1;
  ctx.phys.state.critBuffBonus = critBuffRemain >= 0
    ? Math.max(0, Math.min(1, ctx.battle.sleepNum(snap.critBuffBonus, 0))) : 0;
  var comboBoostRemain = ctx.battle.sleepNum(snap.comboBoostRemain, -1);
  ctx.phys.state.comboBoostUntil = comboBoostRemain >= 0 ? ctx.phys.state.simTime + comboBoostRemain : -1;
  var doubleCountRemain = ctx.battle.sleepNum(snap.doubleCountRemain, -1);
  ctx.phys.state.doubleCountUntil = doubleCountRemain >= 0 ? ctx.phys.state.simTime + doubleCountRemain : -1;
  var allLaneRemain = ctx.battle.sleepNum(snap.allLaneRemain, -1);
  ctx.phys.state.allLaneUntil = allLaneRemain >= 0 ? ctx.phys.state.simTime + allLaneRemain : -1;
  var vineReliefRemain = ctx.battle.sleepNum(snap.vineReliefRemain, -1);
  ctx.phys.state.vineReliefUntil = vineReliefRemain >= 0 ? ctx.phys.state.simTime + vineReliefRemain : -1;
  var tailwindRemain = ctx.battle.sleepNum(snap.tailwindRemain, -1);
  ctx.phys.state.tailwindUntil = tailwindRemain >= 0 ? ctx.phys.state.simTime + tailwindRemain : -1;
  var legacyWallAnim = ctx.battle.sleepNum(snap.wallAnim, 0);
  ctx.phys.state.leftWallAnim = ctx.battle.sleepNum(snap.leftWallAnim, legacyWallAnim);
  ctx.phys.state.rightWallAnim = ctx.battle.sleepNum(snap.rightWallAnim, legacyWallAnim);
  ctx.phys.state.phantomAnim = ctx.battle.sleepNum(snap.phantomAnim,
    phantomRemain > 0 ? 1 : 0);
  ctx.phys.state.leftWallWasActive = leftRemain > 0;
  ctx.phys.state.rightWallWasActive = rightRemain > 0;
  ctx.phys.state.taipanUntil = -1; ctx.phys.state.taipanNextShock = -1; // 台パンは1回一撃（旧保存の持続は復元しない）
  ctx.phys.state.seaQuake = null; // 大海震は保存せず安全解除（プッシャーは通常往復へ）
  /* Ver.-76：endState の2往復目状態（stroke／fastBlend／power）を
     含め正規化。旧保存（1往復仕様）は stroke=1／fastBlend=0／
     power=1 のデフォルトで、残りの1往復目完了後に2往復目へ進む。
     数値が壊れた endState は安全に破棄して通常往復へ戻す */
  ctx.phys.state.endState = null;
  if (snap.endState && typeof snap.endState === "object") {
    var ses = snap.endState;
    var esNums = ["t", "off", "vel", "minOff", "target", "resumeOff",
      "vCap", "aRetract", "thrustDur", "returnDur"];
    var esOk = ["retract", "thrust", "return"].indexOf(ses.phase) >= 0 &&
      esNums.every(function (k) {
        return typeof ses[k] === "number" && isFinite(ses[k]);
      }) && ses.vCap > 0 && ses.aRetract > 0 &&
      ses.thrustDur > 0 && ses.returnDur > 0;
    if (esOk) {
      ses.stroke = ses.stroke >= 2 ? 2 : 1;
      ses.fastBlend = Math.max(0, Math.min(1,
        ctx.battle.sleepNum(ses.fastBlend, 0)));
      ses.power = Math.max(0.5, Math.min(2,
        ctx.battle.sleepNum(ses.power, 1)));
      if (typeof ses.from !== "number" || !isFinite(ses.from)) ses.from = ses.off;
      ctx.phys.state.endState = ses;
    }
  }
  ctx.phys.state.endQueued = Math.max(0,
    Math.floor(ctx.battle.sleepNum(snap.endQueued, 0)));
  /* Ver.-76：endQueuedPower 未保存の既存穴を修正。旧保存は1へ */
  ctx.phys.state.endQueuedPower = Math.max(0.5, Math.min(2,
    ctx.battle.sleepNum(snap.endQueuedPower, 1)));
  ctx.phys.state.barrelPushStart = ctx.battle.sleepNum(snap.barrelElapsed, -1) >= 0
    ? ctx.phys.state.simTime - snap.barrelElapsed : -1;
  ctx.phys.platformTopEnv.muScaleZ = 1.90;
  ctx.phys.syncPusherEnv(ctx.battle.sleepNum(snap.pusherOff, -0.30), ctx.battle.sleepNum(snap.pusherVel, 0));
  var targetWave = snap.pendingNextWave || snap.wave;
  ctx.battle.initWave(targetWave, !!snap.pendingNextWave, true, false);
  /* エリア4ギミック状態の復元（凍結中なら摩擦倍率も戻し、解除後は
     必ず通常へ。永続満月は敵のenraged復元と合わせて整合させる） */
  if (snap.snow && typeof snap.snow === "object") {
    if (!ctx.state.snowState) ctx.state.snowState = ctx.battle.freshSnowState();
    ctx.state.snowState.freezeNext = ctx.battle.sleepNum(snap.snow.freezeNext, 15);
    ctx.state.snowState.freezeRemain = Math.max(0, ctx.battle.sleepNum(snap.snow.freezeRemain, 0));
    ctx.state.snowState.freezeInserts = Math.max(0,
      Math.floor(ctx.battle.sleepNum(snap.snow.freezeInserts, 0)));
    ctx.state.snowState.moonT = ctx.battle.sleepNum(snap.snow.moonT, 0);
    ctx.state.snowState.permMoon = !!snap.snow.permMoon;
    ctx.state.snowState.avalancheNext = ctx.battle.sleepNum(snap.snow.avalancheNext, 30);
    ctx.state.snowState.avalancheWarn = Math.max(0, ctx.battle.sleepNum(snap.snow.avalancheWarn, 0));
    ctx.state.snowState.avalancheCount = Math.max(0,
      Math.floor(ctx.battle.sleepNum(snap.snow.avalancheCount, 0)));
    ctx.state.snowState.lastClock = ctx.state.enemyAtkClock;
    ctx.phys.state.freezeMuScale = ctx.state.snowState.freezeRemain > 0 ? 0.5 : 1;
    document.body.classList.toggle("freeze-active",
      ctx.state.snowState.freezeRemain > 0);
    document.body.classList.toggle("fullmoon", ctx.battle.fullMoonActive());
    document.body.classList.toggle("avalanche-warn",
      ctx.state.snowState.avalancheWarn > 0);
  }
  /* エリア5・6ギミック状態の復元（旧-112保存のvine/sandキーも安全に無視・
     次WAVE正規化保存では持ち込まない） */
  if (!snap.pendingNextWave && snap.area56 &&
      typeof snap.area56 === "object") {
    if (!ctx.state.area56State) ctx.state.area56State = ctx.battle.freshArea56State();
    var a56 = ctx.state.area56State;
    a56.rootSurgeRemain = Math.max(0, ctx.battle.sleepNum(snap.area56.rootSurgeRemain, 0));
    a56.rootSurgeDur = Math.max(0.5, ctx.battle.sleepNum(snap.area56.rootSurgeDur, 4.5));
    a56.rootSurgePower = Math.max(0.5, Math.min(2, ctx.battle.sleepNum(snap.area56.rootSurgePower, 1)));
    a56.rootSurgePhase = Math.max(0, ctx.battle.sleepNum(snap.area56.rootSurgePhase, 0));
    a56.overgrowth = !!snap.area56.overgrowth;
    a56.quicksandRemain = Math.max(0, ctx.battle.sleepNum(snap.area56.quicksandRemain, 0));
    a56.quicksandDur = Math.max(0.5, ctx.battle.sleepNum(snap.area56.quicksandDur, 4.5));
    a56.quicksandPower = Math.max(0.5, Math.min(2, ctx.battle.sleepNum(snap.area56.quicksandPower, 1)));
    a56.sandstorm = !!snap.area56.sandstorm;
    ctx.battle.syncVineFx();
    ctx.battle.syncSandFx();
  }
  /* エリア7・8ギミック状態の復元（旧-112保存のbolt/gravキーも安全に無視・
     次WAVE正規化保存では持ち込まない） */
  if (!snap.pendingNextWave && snap.area78 &&
      typeof snap.area78 === "object") {
    if (!ctx.state.area78State) ctx.state.area78State = ctx.battle.freshArea78State();
    var a78 = ctx.state.area78State;
    a78.galeRemain = Math.max(0, ctx.battle.sleepNum(snap.area78.galeRemain, 0));
    a78.galeDur = Math.max(0.5, ctx.battle.sleepNum(snap.area78.galeDur, 5.5));
    a78.galeDir = snap.area78.galeDir < 0 ? -1 : 1;
    a78.galeNextDir = (snap.area78.galeNextDir === -1 || snap.area78.galeNextDir === 1)
      ? snap.area78.galeNextDir
      : (typeof snap.area78.galeDir === "number" ? (snap.area78.galeDir < 0 ? 1 : -1) : 1);
    a78.galeDrift = Math.max(0.2, Math.min(1.5, ctx.battle.sleepNum(snap.area78.galeDrift, 0.92)));
    a78.chargeRemain = Math.max(0, ctx.battle.sleepNum(snap.area78.chargeRemain, 0));
    a78.overdrive = !!snap.area78.overdrive;
    a78.magnetRemain = Math.max(0, ctx.battle.sleepNum(snap.area78.magnetRemain, 0));
    a78.magnetDur = Math.max(0.5, ctx.battle.sleepNum(snap.area78.magnetDur, 5.0));
    a78.magnetSide = snap.area78.magnetSide > 0 ? 1 : -1;
    a78.magnetNextSide = (snap.area78.magnetNextSide === -1 || snap.area78.magnetNextSide === 1)
      ? snap.area78.magnetNextSide
      : (typeof snap.area78.magnetSide === "number" ? (snap.area78.magnetSide > 0 ? -1 : 1) : -1);
    a78.magnetPower = Math.max(0.5, Math.min(2, ctx.battle.sleepNum(snap.area78.magnetPower, 1)));
    a78.magnetPhase = Math.max(0, ctx.battle.sleepNum(snap.area78.magnetPhase, 0));
    a78.eclipse = !!snap.area78.eclipse;
    ctx.battle.syncLightningFx();
    ctx.battle.syncGravityFx();
  }
  if (!snap.pendingNextWave) {
    var hasLeaderFlag = false;
    var na58Rest = ctx.battle.normalArea58Number();
    for (var i = 0; i < 3; i++) {
      var se = snap.enemies[i], e = ctx.state.enemies[i];
      if (!se || se.absent || !e || e.absent) continue;
      e.hp = ctx.battle.sleepNum(se.hp, e.hp); e.maxHp = ctx.battle.sleepNum(se.maxHp, e.maxHp);
      e.turn = ctx.battle.sleepNum(se.turn, e.turn); e.turnMax = ctx.battle.sleepNum(se.turnMax, e.turnMax);
      e.atk = ctx.battle.sleepNum(se.atk, e.atk); e.alive = !!se.alive;
      if (typeof se.isWaveLeader === "boolean") {
        e.isWaveLeader = se.isWaveLeader;
        if (se.isWaveLeader) hasLeaderFlag = true;
      } else {
        e.isWaveLeader = false;
      }
      /* 旧W4／W5保存をW3へ丸めた場合も保存時の敵をそのまま出す */
      if (se.id && ctx.save.MONSTERS[se.id]) {
        var smon = ctx.save.MONSTERS[se.id];
        e.id = se.id; e.name = smon.name; e.rarity = smon.rarity;
        e.element = smon.element; e.boss = !!se.boss;
        e.midboss = !!se.midboss;
        if (typeof se.enrageCapable === "boolean") {
          e.enrageCapable = se.enrageCapable;
        }
        var eimg = document.querySelector("#enemy" + i + " img");
        if (eimg) { eimg.src = smon.battleSprite; eimg.alt = se.id; }
        var ename = document.querySelector("#enemy" + i + " .enemy-name");
        if (ename) ename.textContent = smon.name + "・" + smon.rarity;
      }
      e.bombLeft = na58Rest > 0 ? 0 : ctx.battle.sleepNum(se.bombLeft, 0);
      e.bombTimer = ctx.battle.sleepNum(se.bombTimer, 7);
      e.enraged = !!se.enraged;
      /* Ver.-76 2段階ドロップ復元。旧保存は halfCoinDropped=false／
         halfCoinSkip=false／coinDropTotal=null／coinDropped=0 へ
         正規化（HP50%以下で保存された旧敵は次の被弾で半分が出る） */
      e.halfCoinDropped = !!se.halfCoinDropped;
      e.halfCoinSkip = !!se.halfCoinSkip;
      e.coinDropTotal = (typeof se.coinDropTotal === "number" &&
        isFinite(se.coinDropTotal))
        ? Math.max(0, Math.floor(se.coinDropTotal)) : null;
      e.coinDropped = Math.max(0,
        Math.floor(ctx.battle.sleepNum(se.coinDropped, 0)));
      if (e.coinDropTotal != null) {
        e.coinDropped = Math.min(e.coinDropped, e.coinDropTotal);
      }
      var el = document.getElementById("enemy" + i);
      if (el) {
        el.classList.toggle("dead", !e.alive);
        el.classList.toggle("enraged", e.enraged);
        el.classList.toggle("moonraged", !!(e.enraged && e.moonrageCapable));
      }
      if (e.enraged && e.moonrageCapable && ctx.state.snowState) {
        ctx.state.snowState.permMoon = true; // 永続満月を復元（ATK二重掛けなし）
        document.body.classList.add("fullmoon");
      }
      if (e.enraged && (e.overdriveCapable || e.eclipseCapable)) {
        if (!ctx.state.area78State) ctx.state.area78State = ctx.battle.freshArea78State();
        if (e.overdriveCapable) ctx.state.area78State.overdrive = true;
        if (e.eclipseCapable) ctx.state.area78State.eclipse = true;
      }
      if (e.enraged && (e.overgrowthCapable || e.sandstormCapable)) {
        if (!ctx.state.area56State) ctx.state.area56State = ctx.battle.freshArea56State();
        if (e.overgrowthCapable) ctx.state.area56State.overgrowth = true;
        if (e.sandstormCapable) ctx.state.area56State.sandstorm = true;
      }
      ctx.battle.updateEnemyUi(i);
      if (e.alive && se.attack) {
        var stagger = Math.max(0, Math.round(
          (ctx.battle.sleepNum(se.attack.hitAt, ctx.battle.ENEMY_ATK_HIT_SEC) - ctx.battle.ENEMY_ATK_HIT_SEC) / 0.25));
        ctx.battle.startEnemyAttack(i, stagger);
        if (e.attack) {
          e.attack.t = ctx.battle.sleepNum(se.attack.t, 0);
          e.attack.startClock = ctx.state.enemyAtkClock - e.attack.t; // 実時間基準を逆算し巻き戻し防止
          e.attack.hitAt = ctx.battle.sleepNum(se.attack.hitAt, ctx.battle.ENEMY_ATK_HIT_SEC);
          /* Ver.-79：フェーズは t と hitAt から導出（保存形式不変）。
             旧保存（hitAt=3.0系）も launchAt=hitAt-0.46 で破綻しない */
          e.attack.launchAt = e.attack.hitAt - ctx.battle.ENEMY_ATK_RUSH_SEC;
          e.attack.holdAt = e.attack.launchAt - ctx.battle.ENEMY_ATK_HOLD_SEC;
          e.attack.extraTurn = ctx.battle.sleepNum(se.attack.extraTurn, 0);
          if (se.attack.impacted) {
            e.attack.launched = true;
            e.attack.impacted = true;
            if (e.attack.proj) { e.attack.proj.remove(); e.attack.proj = null; }
            if (e.attack.label) e.attack.label.style.opacity = "0";
          } else if (e.attack.t >= e.attack.launchAt) {
            ctx.battle.launchEnemyAttack(i); // 突進クローン／光球を再構築
          }
        }
        ctx.battle.updateEnemyUi(i);
      }
    }
    var anyLeaderProp = snap.enemies.some(function (se) {
      return se && !se.absent && typeof se.isWaveLeader === "boolean";
    });
    if (na58Rest > 0 && !anyLeaderProp && !hasLeaderFlag) {
      // 旧-112保存互換：初期最大HP敵をWAVEリーダーとして補完（撃破済みでも引継なし）
      ctx.battle.assignWaveLeader(ctx.state.enemies, true);
    }
    /* Ver.-79：復元した敵構成（bossフラグ含む）で duo 配置を
       再計算し、初期2体戦の真ん中詰めを崩さない */
    ctx.battle.applyDuoLayout();
    ctx.state.targetEnemy = ctx.battle.sleepNum(snap.targetEnemy, -1);
    if (ctx.state.targetEnemy < 0 || !ctx.state.enemies[ctx.state.targetEnemy] || !ctx.state.enemies[ctx.state.targetEnemy].alive) {
      ctx.state.targetEnemy = ctx.battle.leftmostAlive();
    }
    ctx.battle.updateTargetMarker(-1);
  }
  ctx.phys.clearBodies();
  snap.bodies.forEach(function (sb) { ctx.battle.spawnRestoredBody(sb); });
  ctx.battle.updateWalls(0, performance.now());
  /* コイン落下コンボの途切れタイマーを残り時間から再開 */
  clearTimeout(ctx.state.comboResetTimer);
  if (ctx.state.combo > 0) {
    var comboWindow2 = ctx.battle.comboWindowMs();
    var ago = Math.min(comboWindow2 - 1,
      Math.max(0, ctx.battle.sleepNum(snap.comboAgoMs, 0)));
    ctx.state.lastFallAt = performance.now() - ago;
    ctx.state.comboResetTimer = setTimeout(function () {
      ctx.state.combo = 0;
      document.body.classList.remove("fever");
    }, comboWindow2 - ago);
  }
  ctx.battle.updateHitComboDisplay(false);
  /* スリープ復元は「通常バトル中」または「次WAVE開始時点」へ正規化
     済みのため、生存敵がいればそのままラウンド正式開始として計上
     再開する（移行・DANGER途中状態は保存側で正規化され残らない）。
     全滅状態で復元された異常系は beginRound せず、ウォッチドッグの
     全滅判定が beginWaveClear へ進める */
  if (ctx.state.enemies.some(function (e) { return e && !e.absent && e.alive; })) {
    ctx.battle.beginRound();
  }
  ctx.battle.updateHud();
  ctx.battle.refreshSkillDisplay();
  ctx.phys.syncMeshes();
  ctx.phys.guide.visible = false;
  if (ctx.state.fallenCount > 0) ctx.ui.hideGuide();
  /* 落下待ちだった「？」ボールとボーナス／演出中コインを降らせ直す */
  ctx.state.pendingBallColors = (Array.isArray(snap.pendingBallColors)
    ? snap.pendingBallColors.filter(function (c) { return c === "blue" || c === "red" || c === "gold"; })
    : []);
  ctx.state.pendingBallColors.slice().forEach(function (color, idx) {
    ctx.battle.battleLater(function () { ctx.battle.dropMonsterBall(color); }, 700 + idx * 450);
  });
  ctx.state.pendingBonusCoins = 0;
  var bonusN = Math.min(30, ctx.battle.sleepNum(snap.pendingBonusCoins, 0) +
    ctx.battle.sleepNum(snap.pendingRainCoins, 0));
  for (var bn = 0; bn < bonusN; bn++) {
    (function (n) {
      ctx.battle.battleLater(function () {
        if (!ctx.state.battleOver) ctx.battle.dropCoin(-1.9 + Math.random() * 3.8, true);
      }, 350 + n * 60);
    })(bn);
  }
  /* カットイン中に止まっていたスキルは効果だけ即発動する
     （ストックは発動時に消費済み） */
  if (ctx.battle.sleepNum(snap.cutinLane, -1) >= 0 && snap.cutinLane < 5) {
    ctx.audio.skillSe(snap.cutinLane);
    ctx.battle.applySkillEffect(snap.cutinLane);
  }
  /* 敵カウント0カットイン中／攻撃中予約のスリープ復元（Ver.-115 案A＋旧-114互換） */
  ctx.state.pendingArea58Gimmick = null;
  if (!snap.pendingNextWave && snap.enemyCutinPending &&
      typeof snap.enemyCutinPending === "object" &&
      ctx.battle.normalArea58Number() === snap.enemyCutinPending.area) {
    var ep = snap.enemyCutinPending;
    var eldr = ctx.state.enemies[ep.leaderIdx];
    if (eldr && eldr.alive && eldr.isWaveLeader &&
        !ctx.state.battleOver && ctx.state.finishPhase === 0 && !ctx.state.waveTransition) {
      ctx.state.pendingArea58Gimmick = {
        area: ep.area,
        leaderIdx: ep.leaderIdx,
        leaderId: ep.leaderId || eldr.id || null,
        gen: ctx.state.battleGeneration,
        wave: ctx.state.wave
      };
      var restoredAnyAtk = false;
      (Array.isArray(ep.attackers) ? ep.attackers : []).forEach(function (idx, n) {
        var ae = ctx.state.enemies[idx];
        if (ae && ae.alive && !ae.isAttacking) {
          ctx.battle.startEnemyAttack(idx, n);
          restoredAnyAtk = true;
        }
      });
      if (!restoredAnyAtk && typeof ctx.battle.flushPendingArea58Gimmick === "function") {
        ctx.battle.flushPendingArea58Gimmick();
      }
    }
  } else if (!snap.pendingNextWave && snap.pendingArea58Gimmick &&
      typeof snap.pendingArea58Gimmick === "object" &&
      ctx.battle.normalArea58Number() === snap.pendingArea58Gimmick.area) {
    var spg = snap.pendingArea58Gimmick;
    var sldr = ctx.state.enemies[spg.leaderIdx];
    if (sldr && sldr.alive && sldr.isWaveLeader &&
        !ctx.state.battleOver && ctx.state.finishPhase === 0 && !ctx.state.waveTransition) {
      ctx.state.pendingArea58Gimmick = {
        area: spg.area,
        leaderIdx: spg.leaderIdx,
        leaderId: spg.leaderId || sldr.id || null,
        gen: ctx.state.battleGeneration,
        wave: ctx.state.wave
      };
      if (typeof ctx.battle.flushPendingArea58Gimmick === "function") {
        ctx.battle.flushPendingArea58Gimmick();
      }
    }
  }
  if (snap.pendingNextWave || snap.wasTransition) {
    var boss = null;
    ctx.state.enemies.forEach(function (e) { if (e && e.boss) boss = e; });
    if (targetWave >= ctx.save.totalWaves()) {
      ctx.battle.showBattleBanner("FINAL ROUND",
        boss ? boss.name + "が立ちはだかる！" : "", false, "bb-final");
    } else {
      ctx.battle.showBattleBanner("ROUND " + targetWave, "FIGHT!!", false, "bb-round");
    }
    ctx.battle.battleLater(function () { ctx.battle.hideBattleBanner(); }, 1100, true);
  }
  ctx.audio.setBgm(targetWave >= ctx.save.totalWaves() ? ctx.battle.finalWaveBgmId() : ctx.battle.battleBgmId());
  ctx.state.lastSleepSaveAt = performance.now();
  ctx.state.lastT = performance.now();
  ctx.battle.syncBattleLoop();
};


ctx.battle.battleWatchdog = function battleWatchdog(now) {
  if (ctx.state.sleepPaused || ctx.ui.isMenuModalOpen()) return; // スリープ／歯車メニュー中はフェイルセーフも進めない
  ctx.battle.syncStateFlags();
  if (ctx.state.cutinActive && ctx.state.cutinLane >= 0 && now - ctx.state.cutinStartedAt > 2600) {
    ctx.battle.endCutin(ctx.state.cutinToken, ctx.state.cutinLane); // 効果も発動して通常再開
  }
  if (ctx.state.enemyCutinActive && now - ctx.state.enemyCutinStartedAt > 2600) {
    ctx.battle.endEnemyCutin(ctx.state.enemyCutinToken); // 敵カットイン停止保険
  }
  if (ctx.state.bannerIsRound && ctx.state.bannerShownAt &&
      now - ctx.state.bannerShownAt >= 1200 && ctx.state.finishPhase === 0 && !ctx.state.battleOver) {
    ctx.battle.hideBattleBanner();
    if (ctx.state.waveTransition || ctx.state.warnSeqActive) {
      ctx.state.warnSeqActive = false;
      ctx.state.waveTransition = false; ctx.state.isWaveTransitioning = false;
      ctx.state.waveTransitionSince = 0;
      ctx.state.comboEl.classList.remove("warn-hidden");
      ctx.battle.updateHitComboDisplay(false);
      ctx.battle.flushBallToastQueue();
    }
  }
  if (ctx.state.waveTransition && ctx.state.finishPhase === 0) {
    if (!ctx.state.waveTransitionSince) ctx.state.waveTransitionSince = now;
    else if (now - ctx.state.waveTransitionSince > 8000 && !ctx.state.battleOver) {
      ctx.battle.hideBattleBanner();
      ctx.battle.hideWarningFx();
      ctx.state.warnSeqActive = false;
      ctx.state.waveTransition = false; ctx.state.isWaveTransitioning = false;
      ctx.state.waveTransitionSince = 0;
      ctx.state.comboEl.classList.remove("warn-hidden");
      ctx.battle.updateHitComboDisplay(false);
      ctx.battle.flushBallToastQueue();
    }
  } else if (!ctx.state.waveTransition) {
    ctx.state.waveTransitionSince = 0;
  }
  var inNormalBattle = ctx.state.screen === "battle" && !ctx.state.battleOver &&
    ctx.state.finishPhase === 0 && !ctx.state.waveTransition && !ctx.state.warnSeqActive &&
    !ctx.state.openingActive && !ctx.state.cutinActive && !ctx.state.enemyCutinActive &&
    ctx.state.enemies && ctx.state.enemies.length;
  if (inNormalBattle) {
    var present = 0, alive = 0, lastDown = -1;
    for (var i = 0; i < ctx.state.enemies.length; i++) {
      if (!ctx.state.enemies[i] || ctx.state.enemies[i].absent) continue;
      present++;
      if (ctx.state.enemies[i].alive) alive++;
      else lastDown = i;
    }
    if (present > 0 && alive === 0) {
      if (!ctx.state.allDownSince) ctx.state.allDownSince = now;
      else if (now - ctx.state.allDownSince >= 500) {
        ctx.state.allDownSince = 0;
        ctx.battle.beginWaveClear(lastDown);
      }
    } else {
      ctx.state.allDownSince = 0;
    }
  } else {
    ctx.state.allDownSince = 0;
  }
  /* roundActive 固まり防止（歯車・敵攻撃ロック・スリープ復元・遷移
     タイマー消失の保険）。通常バトル中と判定できる時だけ正式開始へ */
  ctx.battle.syncRoundActiveFailsafe(now);
};

ctx.battle.battleLoopShouldRun = function battleLoopShouldRun() {
  return !document.hidden && ctx.state.screen === "battle" &&
    !ctx.state.overlayScreenOpen && !ctx.state.sleepPaused &&
    !ctx.state.ptmTutorialPause &&
    !(typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.sleepHold);
};

ctx.battle.syncBattleLoop = function syncBattleLoop() {
  ctx.save.updateEcoTestBadge(); // 画面遷移ごとにTESTバッジのPTM限定表示を同期
  if (ctx.battle.battleLoopShouldRun()) {
    if (ctx.state.battleRafId === null) {
      ctx.state.lastT = performance.now(); // 停止中の経過時間を物理へ持ち込まない
      ctx.state.logicAcc = 0;
      ctx.state.lastRenderAt = 0;
      ctx.state.battleRafId = requestAnimationFrame(ctx.battle.frame);
    }
  } else if (ctx.state.battleRafId !== null) {
    cancelAnimationFrame(ctx.state.battleRafId);
    ctx.state.battleRafId = null;
  }
};

ctx.battle.frame = function frame(now) {
  ctx.state.battleRafId = null; // このコールバックは消費済み
  if (!ctx.battle.battleLoopShouldRun()) return; // 非バトル／非表示では完全停止
  ctx.state.battleRafId = requestAnimationFrame(ctx.battle.frame);
  try {
    var rawDt = Math.max(0, (now - ctx.state.lastT) / 1000);
    ctx.state.lastT = now;
    /* 敵攻撃の実時間クロック：固定ステップの実行回数（1フレーム
       最大2回）に引っ張られず、実経過時間をそのまま積算する。
       省エネ描画間引き・低fpsでも攻撃は約2.60秒で着弾する。
       カットイン・編成／歯車メニュー・スリープ・WAVE移行等の
       ポーズ／演出中は進めず、その経過時間を除外する（ループ
       停止中は syncBattleLoop が lastT をリセットするため、
       停止していた時間も持ち込まれない） */
    var atkClockPaused = ctx.state.cutinActive || ctx.state.enemyCutinActive ||
      ctx.state.overlayScreenOpen || ctx.state.sleepPaused ||
      ctx.state.ptmTutorialPause ||
      ctx.state.battleOver || ctx.state.finishPhase > 0 || ctx.state.waveTransition || ctx.state.warnSeqActive ||
      ctx.state.openingActive || ctx.ui.isMenuModalOpen();
    if (!atkClockPaused) ctx.state.enemyAtkClock += Math.min(rawDt, 5);
    ctx.state.logicAcc += Math.min(rawDt, 0.05); // deltaクランプ最大0.05秒
    var steps = 0;
    while (ctx.state.logicAcc >= ctx.battle.LOGIC_STEP && steps < 2) {
      ctx.battle.battleLogicStep(now, ctx.battle.LOGIC_STEP);
      ctx.state.logicAcc -= ctx.battle.LOGIC_STEP;
      steps++;
    }
    if (steps === 2 && ctx.state.logicAcc >= ctx.battle.LOGIC_STEP) ctx.state.logicAcc = 0; // 溜まり過ぎは捨てる
    if (ctx.state.ecoMode && now - ctx.state.lastRenderAt < 1000 / 30 - 0.5) return; // 描画30fps間引き
    ctx.state.lastRenderAt = now;
    ctx.battle.renderBattleFrame(now);
  } catch (e) { ctx.save.showErr(e && e.stack || e); }
};

ctx.battle.battleLogicStep = function battleLogicStep(now, dt) {
    var attackDt = dt;
    ctx.battle.updateEmergencyRaidTimer(dt); // 決戦120秒（内部ガード付き） // ギミック用（敵攻撃は実時間クロック enemyAtkClock で進行）
    /* スリープ保存の自動保存：バトル中は約4秒ごとに直近状態を保存し、
       突然ページが終了しても続きから再開できるようにする */
    if (ctx.battle.sleepSaveEligible() && now - ctx.state.lastSleepSaveAt > 4000) ctx.battle.saveSleepSnapshot();
    ctx.battle.battleWatchdog(now); // 遷移・バナー・全滅判定のフェイルセーフ
    ctx.battle.syncAttackLockUI(); // 毎フレーム同期し、ロック残りを防ぐ
    /* スキルカットイン（約1.0秒）中は、3D物理演算・プッシャー・敵の
       行動カウントを一時停止する。simTimeが進まないため、発動中スキル
       （両壁・神威衝・時間凍結）の残り時間も止まり、新しい
       スキルの効果時間はカットイン終了時点から数える。描画と
       カットイン自体のアニメーションだけが進む。
       開幕整列演出（約1.0〜1.15秒）中も同様に物理・プッシャーを凍結する：
       演出で落としたコインが着地後に滑ったり転がったりせず、確定した
       配置位置でピタッと静止する（あくまで演出。完了後の最終盤面は
       空洞ゼロ・無操作タダ落ち0〜1枚の確定状態のまま通常物理へ移る） */
    var paused = ctx.state.cutinActive || ctx.state.enemyCutinActive ||
      ctx.state.overlayScreenOpen || ctx.state.sleepPaused ||
      ctx.state.ptmTutorialPause ||
      ctx.state.openingActive || ctx.ui.isMenuModalOpen();
    if (paused) {
      ctx.state.acc = 0;
      ctx.state.holdMeterEl.style.visibility = "hidden";
      ctx.phys.guide.visible = false;
    } else {
      // 時間凍結発動中だけ指一本の0.5秒長押しで90ms間隔の高速自動連打。
      // 通常時は長押し連投を封止し、タップ／マルチタップ連打だけで降る
      // （クールダウンなし）。敵の攻撃中は自動連打もロックされる
      var stopNow = ctx.phys.stopActive();
      if (stopNow && !ctx.state.wasStopActive) {
        // 発動前から押し続けていた指も、発動時点から0.5秒を数え直す
        for (var pid0 in ctx.state.activePointers) {
          ctx.state.activePointers[pid0].startAt = now;
          ctx.state.activePointers[pid0].lastDropAt = now;
        }
      }
      ctx.state.wasStopActive = stopNow;
      if (ctx.state.finishPhase === 0 && !ctx.state.openingActive &&
          !ctx.state.waveTransition && !ctx.state.warnSeqActive && ctx.state.screen === "battle" &&
          !ctx.battle.enemyAttackLockActive()) { // 一掃・開幕・WAVE移行・WARNING・敵攻撃中は連続投入もロック
        if (stopNow) {
          var pids = Object.keys(ctx.state.activePointers);
          if (pids.length === 1) {
            var ap = ctx.state.activePointers[pids[0]];
            if (now - ap.startAt >= ctx.battle.RAPID_AFTER &&
                now - ap.lastDropAt >= ctx.battle.RAPID_INTERVAL) {
              if (ctx.battle.dropCoin(ap.x)) ap.lastDropAt = now;
            }
          }
        }
        // 通常時は押し続けている指から再投入しない（長押し連投封止）
      }
      ctx.battle.updateHoldMeter(now);
      ctx.battle.updateWalls(dt, now);
      ctx.state.acc += dt;
      // 物理は1/180秒の細かいステップで回す。1ステップで沈む量が小さくなり、
      // めり込みと震えが減る（反復数を抑えて総計算量はほぼ同じに保つ）
      var step = 1/180, n = 0;
      var simBefore = ctx.phys.state.simTime;
      /* 緊急攻撃ロック中の数値バフ停止は物理前に単一判定し、
         有効な連動4期限だけを控える。盤面制御系は対象外 */
      var emergencyBuffPause =
        ctx.battle.emergencyNumericBuffPauseActive();
      var emergencyBuffKeys = emergencyBuffPause
        ? ctx.battle.EMERGENCY_NUMERIC_BUFF_KEYS.filter(function (k) {
            return ctx.phys.state[k] > simBefore;
          })
        : [];
      while (ctx.state.acc >= step && n < 9) { ctx.phys.stepPhysics(step); ctx.state.acc -= step; n++; }
      if (n === 9) ctx.state.acc = 0;
      /* WAVE移行・ボス突入演出中はスキル持続タイマーを一時停止する：
         simTime が進んだ分だけ期限を後ろへずらし、残り秒数を凍結する
         （クリア後の盤面一掃中はスキル自体が終了済みなので対象外）。
         緊急攻撃ロック中は連動4期限だけを選択的にずらす。両条件が
         重なっても else-if の単一分岐で二重ずらししない */
      if (ctx.state.finishPhase === 0 && (ctx.state.waveTransition || ctx.state.warnSeqActive)) {
        ctx.battle.shiftSkillDeadlines(ctx.phys.state.simTime - simBefore);
      } else if (emergencyBuffPause) {
        ctx.battle.shiftEmergencyNumericBuffDeadlines(
          ctx.phys.state.simTime - simBefore, emergencyBuffKeys);
      }
      if (ctx.phys.impactQueue.length) {
        ctx.audio.clink(Math.max.apply(null, ctx.phys.impactQueue), ctx.phys.impactQueue.length);
        ctx.phys.impactQueue.length = 0;
      }
      ctx.battle.collectFallen();
      ctx.battle.updateBattleTimers(dt); // ヒットコンボ・バフ・デバフの残り時間
      ctx.battle.updateEnemyAttacks(attackDt); // 敵攻撃モーションは実時間で約2.60秒（カットイン中はここへ来ず止まる）
      /* ギミック（噴火周期・マグマ投下／冷却・ボム導火線・うねり）は
         updateGimmicks 内で enemyAtkClock 差分の実時間で進める
         （固定ステップdtだと低fps端末で周期が間延びするため） */
      ctx.battle.updateGimmicks(attackDt);
      ctx.battle.updateStageClearFinish(now); // クリア時全回収フィニッシュの進行
      /* 台パンは1回一撃のため、フレーム側の繰り返し衝撃は行わない */
    }
};

ctx.battle.renderBattleFrame = function renderBattleFrame(now) {
    var menuOpen = ctx.ui.isMenuModalOpen();
    var paused = ctx.state.cutinActive || ctx.state.enemyCutinActive ||
      ctx.state.overlayScreenOpen || ctx.state.sleepPaused || menuOpen;
    var fxNow = ctx.state.sleepPaused ? ctx.state.sleepFreezeAt
      : menuOpen && ctx.state.menuOpenedAt ? ctx.state.menuOpenedAt
      : ctx.state.enemyCutinActive ? ctx.state.enemyCutinStartedAt
      : paused ? ctx.state.cutinStartedAt : now; // 発光・開幕落下も停止中は凍結する
    for (var lf = 0; lf < ctx.phys.LANE_COUNT; lf++) {
      var remain = (ctx.phys.laneFlashUntil[lf] - fxNow) / 480;
      ctx.phys.laneFloorMats[lf].emissiveIntensity = remain > 0 ? 0.34 + Math.min(1, remain) * 0.95 : 0.34;
    }
    ctx.phys.matPusherTrim.emissiveIntensity = fxNow < ctx.phys.state.pusherGlowUntil
      ? 1.5 + Math.sin(fxNow / 90) * 0.5 : 0.25;
    if (document.body.classList.contains("fever")) {
      var hue = (fxNow / 1400) % 1;
      ctx.phys.matNeon.emissive.setHSL(hue, 1, 0.62);
      ctx.phys.matNeonPink.emissive.setHSL((hue + 0.5) % 1, 1, 0.62);
    } else if (typeof ctx.phys.syncThemeNeon === "function") {
      ctx.phys.syncThemeNeon();
    } else if (document.body.classList.contains("raid-emergency") ||
               document.body.classList.contains("raid-pv")) {
      ctx.phys.matNeon.emissive.setHex(0xff2a2a);
      ctx.phys.matNeonPink.emissive.setHex(0xff7a1a);
    } else if (document.body.classList.contains("ptm-battle")) {
      ctx.phys.matNeon.emissive.setHex(0x8c52ff);
      ctx.phys.matNeonPink.emissive.setHex(0xd49a35);
    } else if (document.body.classList.contains("area8")) {
      ctx.phys.matNeon.emissive.setHex(0x9a4dff);     // ダークパープル
      ctx.phys.matNeonPink.emissive.setHex(0xd04dff); // マゼンタ紫
    } else if (document.body.classList.contains("area7")) {
      ctx.phys.matNeon.emissive.setHex(0x35c8ff);     // ライトニングブルー
      ctx.phys.matNeonPink.emissive.setHex(0xffe95e); // 稲妻イエロー
    } else if (document.body.classList.contains("area6")) {
      ctx.phys.matNeon.emissive.setHex(0xffc93a);     // ゴールド
      ctx.phys.matNeonPink.emissive.setHex(0xff8a2a); // アンバー
    } else if (document.body.classList.contains("area5")) {
      ctx.phys.matNeon.emissive.setHex(0x2affa8);     // エメラルド
      ctx.phys.matNeonPink.emissive.setHex(0x9dff57); // ライム
    } else if (document.body.classList.contains("area4")) {
      ctx.phys.matNeon.emissive.setHex(0x54d8ff);     // 氷晶シアン
      ctx.phys.matNeonPink.emissive.setHex(0x2affc4); // オーロラグリーン
    } else if (document.body.classList.contains("area3")) {
      ctx.phys.matNeon.emissive.setHex(0xff6a00);     // 溶岩オレンジ
      ctx.phys.matNeonPink.emissive.setHex(0xff3d00); // 赤熱
    } else {
      ctx.phys.matNeon.emissive.setHex(0x37e6ff);
      ctx.phys.matNeonPink.emissive.setHex(0xff4fd8);
    }
    ctx.battle.refreshSkillDisplay(); // 描画フレームでカード／バッジを同期
    ctx.phys.syncMeshes(fxNow);
    if (!paused) ctx.phys.updateCameraShake(now);
    ctx.phys.renderer.render(ctx.phys.scene, ctx.phys.camera);
};

ctx.battle.init = function () {
ctx.state.openingActive = true;
ctx.state.openingToken = 0;
ctx.state.openingTimers = [];
ctx.state.openingStartedAt = 0;
ctx.state.treasureDoneAt = 0;
ctx.state.menuCutinRemain = null; // 歯車メニュー完全一時停止の残り時間
ctx.state.menuComboRemain = null;
ctx.state.menuOpeningStartedAt = 0;

ctx.state.openingBannerUntil = 0;
 // 開幕バナー表示中（PTMタイマー一時停止用）
ctx.state.ptmRun = null;
ctx.state.ptmMissionDef = null;
ctx.state.ptmDiffDef = null;
 // ソロPTMの進行状態（未出撃時はnull）
ctx.state.cutinActive = false;
ctx.state.cutinStartedAt = 0;
ctx.state.cutinComboRemain = 0;
ctx.state.enemyCutinActive = false;
ctx.state.enemyCutinToken = 0;
ctx.state.enemyCutinStartedAt = 0;
ctx.state.enemyCutinDurMs = 900;
ctx.state.enemyCutinTimer = null;
ctx.state.enemyCutinAnims = [];
ctx.state.enemyCutinComboRemain = 0;
ctx.state.enemyCutinPending = null;
ctx.state.pendingArea58Gimmick = null;
ctx.state.menuEnemyCutinRemain = null;
ctx.state.sleepEnemyCutinRemain = 0;

ctx.state.sleepPaused = false;
ctx.state.sleepOverlayOpen = false;

ctx.state.ballToastTimer = null;
ctx.state.ballToastPhase = null; // "show"（表示中）／"flush"（次表示待ち）
ctx.state.ballToastRemain = null; // メニュー／スリープ停止中の残り時間
ctx.state.ballToastEndsAt = 0;
ctx.state.finishCollectionFinalized = false; // スイープ確定済み（リザルト1回描画）

ctx.state.ballToastQueue = [];


/* ===== 上空からの銀コイン落下演出（2Dレイヤー＋3D物理スポーン連携） =====
   通常投入（タップ／マルチタップ／時間凍結中自動連打）も敵撃破ボーナスも、
   バトルエリアとコイン台の両方を覆う前面オーバーレイ
   （#coinRainLayer、pointer-events:none）で上空から降らせ、着地点へ
   到達したタイミングで実際の3D物理コインへ切り替える。コインはすべて銀。
   通常投入はタップした横位置の真上（バトルエリア中段〜下部）から
   0.15〜0.20秒で真下へ落とし、連打テンポを損なわない。
   着地位置・平らな姿勢・枚数・敵カウント（投入確定＝タップ時に減る）の
   扱いは従来通りで、バランスは変えない。 */
ctx.state.pendingRainCoins = 0;
   // 演出中でまだ物理化していないコイン（上限判定に含める）
ctx.state.pendingBonusCoins = 0;
  // 遅延予約中でまだ降っていないボーナス／スキルコイン（スリープ保存用）
ctx.state.rainGeneration = 0;


/* スキルBOXの撃破ドロップ（バランス調整パッケージ）。
   枚数経過・時間経過・WAVE切替・コンボによる自動補充は行わない。
   モンスター撃破時に通常25%／門番・ボス50%で、盤面奥〜中段へ1個落とす。
   盤面上の同時存在上限は2個（時限ボム・マグマ玉・黒曜石は数えない）。
   手前へ落とすと、通常・PTMとも落ちたレーンの味方だけ
   スキルストックが1（発動可能）になる（Ver.-56） */
ctx.battle.SKILL_BOX_MAX = 2;

ctx.state.skillBoxDryKills = 0;


/* ================= エリア2ギミック =================
   ①時限ボム：クラーケス（上級最終WAVEはレヴィアード）が盤面奥へ
     ボムを投げ込む。制限時間は初級11.0秒（バトル中1回だけ）／
     中級9.0秒／上級7.5秒で、同時最大数は初級・中級1個／上級2個。
     爆発したら周囲のコインを横へ吹き飛ばすだけで、味方HPへの
     直接ダメージはなし（確定仕様）。手前のレーンへ落とせば解除
     （そのレーンにスキルストック+1＋敵全体へ解除ダメージ
     初級550／中級590／上級1080。設計上の1200／2500／4500を
     敵HPと同じスケールで現行水準へ換算した値）、横へ落としても
     無効化できる（解除ダメージ・ストックなし）。
     物理はBox扱い（kind:"box"＋isBomb）で既存の接触・落下判定を
     そのまま使い、回収処理だけ collectFallen で分岐する。
   ②ボス怒り：上級レヴィアードHP50%以下でENRAGED!!（攻撃力×1.3・
     カウントリセット18→14＝確定範囲14〜20の最短・赤く発光）。
   ③波のうねり：エリア2で14秒周期・4.5秒間、コインがはっきり
     左右へ流れる（向きは交互、背景の傾きと連動）。無操作の初期
     配置を崩さないよう最初のコイン投入後から発動し、最下層と
     端のコイン・Box・ボールは流さない歯止め付き。 */
/* 難易度別のボム数値（fuse=制限時間秒／max=同時最大数／
   defuseDmg=手前落とし解除時の敵全体ダメージ／
   interval=次の投下までの秒。上級は2個同時を成立させるため
   制限時間7.5秒より短い4.5秒間隔で投げる） */
ctx.battle.BOMB_PARAMS = D.BOMB_PARAMS;

/* エリア3マグマ玉の難易度別数値（fuse=冷却までの秒／max=同時最大数／
   burstDmg=手前落とし解除時の敵全体ダメージ／interval=次の投下まで）。
   初級は1バトル総数1個（敵側 bomb:1）。
   噴火揺れは難易度によらず全クラス共通の30秒サイクル
   （10秒・20秒に小揺れ、30秒に大噴火。updateGimmicks参照） */
/* burstDmg は敵強化係数（初級×1.45／中級×1.3／上級×1.2）に合わせ
   設計値480／580／1150から底上げし、敵HPに対する割合を保つ */
ctx.battle.MAGMA_PARAMS = D.MAGMA_PARAMS;
ctx.battle.SPORE_PARAMS = D.SPORE_PARAMS;
ctx.battle.SCARAB_PARAMS = D.SCARAB_PARAMS;
ctx.battle.ORB_PARAMS = D.ORB_PARAMS;

ctx.state.bombSeen = false;
      // 初回だけ解除方法を長めに説明する
ctx.state.magmaSeen = false;
ctx.state.sporeSeen = false;
ctx.state.scarabSeen = false;
ctx.state.orbSeen = false;
ctx.state.area56State = null;
ctx.state.area78State = null;

ctx.state.tremorT = 0;
ctx.state.tremorWarned = false;
 // 噴火揺れの周期タイマー
ctx.state.swellT = 0;
ctx.state.swellDir = 1;
ctx.state.swellAnnouncedCycle = -1;

ctx.state.gimmickLastClock = null;
 // エリア2〜3ギミック実時間化の基準（enemyAtkClock差分）
ctx.state.battleInserted = false;
 // 最初の投入でうねり解禁（初期配置の安定維持）
ctx.state.swellCamX = 0;

ctx.state.swellRotDeg = 0;

ctx.state.gimmickSignUntil = 0;


/* ================= エリア4ギミック（凍結／満月／雪崩） =================
   ①凍結（全難易度）：最初の投入から約15秒後、以降約22秒周期で
     約10.5秒、盤面摩擦を通常の約50%へ低下（freezeMuScale=0.5。
     P.friction自体は不変で、解除・クラッシュ・WAVE移行・リセット
     で必ず1へ戻る）。凍結中にコイン6枚投入 or 台パン系／
     スノウハンマースキルで氷結クラッシュ（即解除＋敵全体固定
     ダメージ 初級450／中級650／上級1050＋軽い前方衝撃）。
   ②満月（初級W3のみ／中級・上級全WAVE）：約25秒周期で12.0秒、
     敵ATK1.5倍（着弾時に計算し二重掛けを防ぐ）・撃破コイン
     1.3倍。月齢アイコン（三日月→半月→満月）で進行を表示。
     上級W5ルナフェンリルHP50%以下で永続満月（ATK×1.5・
     カウント14）。
   ③雪崩（中級・上級のみ）：WAVE開始から約28〜35秒ごと最大2回。
     2.0秒予兆（振動＋吹雪＋⚠バナー）→雪の波で全コイン・BOXへ
     プッシャー約2往復分の前方推進＋わずかな左右散らばり。
   タイマーは敵攻撃と同じ実時間クロック（enemyAtkClock）の差分で
   進めるため、省エネ30fps・低fpsでも周期が狂わず、敵攻撃ロック中・
   カットイン・メニュー・WAVE移行・スリープ中は一時停止する。PTM強制ギミック
   「snow」でも同じ3ギミックが発動する（検証用・全ギミック有効） */
ctx.state.snowState = null;

ctx.state.bombGeo = null;
ctx.state.bombCapGeo = null;
ctx.state.bombFuseGeo = null;

/* マグマ玉：一回り大きく（半径0.42→0.48、直径はコイン1枚分）した
   ゴツゴツの溶岩塊。頂点を方向ごとに不規則へ膨らませた岩塊形状に、
   黒い地殻と赤熱する亀裂のテクスチャを貼り、表面には小さな岩の
   突起を付ける。物理はボムと同じBox扱い（isBomb＋isMagma）で
   接触・落下判定を共用し、回収・時間切れだけ分岐する。残り秒数は
   盤面上部のサイン表示（読みやすさ優先で従来通り） */
ctx.battle.MAGMA_R = 0.48;

ctx.state.magmaGeo = null;
ctx.state.obsidianGeo = null;
ctx.state.magmaTex = null;

/* ボス怒り発動（hitEnemy から呼ばれる） */
ctx.state.enrageBannerToken = 0;

/* ================= HUD・コンボ ================= */
ctx.state.fallenEl = document.getElementById("fallen");

ctx.state.onTableEl = document.getElementById("onTable");

ctx.state.comboEl = document.getElementById("combo");

ctx.state.comboNumEl = document.getElementById("comboNum");

ctx.state.fallenCount = 0;
ctx.state.combo = 0;
ctx.state.lastFallAt = 0;
ctx.state.comboTimer = null;
ctx.state.comboResetTimer = null;

ctx.state.laneCounts = [0,0,0,0,0];
ctx.state.laneBoxCounts = [0,0,0,0,0];
ctx.state.laneStock = [0,0,0,0,0];

/* スキル再チャージ（バランス調整パッケージ）：ストック上限は1回分。
   ゲージはレア度別の必要落下枚数（案B：N12／R16／SR24／SSR30、
   覚醒後N10／R14／SR21／SSR27。定数はdata.js SKILL_CHARGE_NEED）で満タンになり、
   ストック1回分が貯まる。スキル効果時間中に落ちたコインも例外なく
   そのレーンのゲージへ加算する（効果中はストック消費済みのため次回分が
   貯まる）。すでにストック1回分がある間は上乗せせず満タン表示にする。
   スキルBOXを手前に落とすと、通常・PTMとも落ちたレーンの
   味方だけストックが1になる（onBoxFallen、Ver.-56）。
   通常攻撃の必要コイン（1〜3・超過分繰り越し）は別管理で不変 */
ctx.battle.CHARGE_NEED_BY_RARITY = D.CHARGE_NEED_BY_RARITY;

ctx.battle.STOCK_MAX = D.STOCK_MAX;

ctx.state.laneCharge = [0,0,0,0,0];

ctx.save.CRIT_RATE = D.CRIT_RATE;

/* レーン連動チャージ：そのレーンに落ちたコインだけが真下のキャラを数える */
ctx.state.laneAtkCount = [0,0,0,0,0];

/* ヒットコンボ：味方の攻撃が敵に1回ヒットごとに+1（全体攻撃は敵の数だけ）。
   最後のヒットから4.0秒でリセット。カットイン・WAVE移行中はタイマー停止。
   倍率 = min(2.0, 1.0 + floor(combo/5)*0.1)。
   コイン落下コンボ（combo：獲得SEピッチ・フィーバー用）とは別管理。
   表示だけは別管理で、最後のヒットから約1.3秒（実時間）で自動消去し、
   敵の攻撃開始時は即消す（「● 敵の攻撃中」バナーと重ならない。
   実機で表示が7〜20秒居座ったため、フレームdtではなく実時間で消す） */
ctx.state.hitCombo = 0;
ctx.state.hitComboRemain = 0;
 // 残り時間ms
ctx.battle.HIT_COMBO_DISPLAY_MS = 1300;
 // COMBO表示の自動消去（実時間）
ctx.state.hitComboDisplayUntil = 0;
ctx.state.hitComboHideTimer = null;

ctx.state.atkBuffRemain = 0;
ctx.state.takenDebuffRemain = 0;
 // 残り秒（重ねがけで10秒リセット）
ctx.state.barrierActive = false;
 // リーフバリア：次の敵ダメージを軽減して消費
ctx.state.barrierRate = 0.5;
 // 被ダメージ倍率（通常0.5＝50%軽減／＋覚醒0.35＝65%軽減）
ctx.state.guardRemain = 0;
 // トレジャーガード：残り秒間、被ダメージ35%軽減
ctx.state.atkBuffMult = 1.3;    // 攻撃UP倍率（ドリアード1.2等）
ctx.state.takenDebuffMult = 1.5; // 被ダメUP倍率（アヌビオン1.3等）
ctx.state.guardRate = 0.65;      // ガード被ダメ倍率（ガーゴイム0.70等）
ctx.state.tailwindPower = 0.55;  // 追い風の手前速度目標
ctx.state.moonVeilRemain = 0;
 // ムーンベール：残り秒間、被ダメージ40%軽減
ctx.state.comboPctEl = document.getElementById("comboPct");

ctx.state.comboBarFillEl = document.getElementById("comboBarFill");

ctx.state.laneEls = [];
ctx.state.laneBoxEls = [];
ctx.state.laneActionEls = [];
ctx.state.laneFlashTimers = [];

ctx.state.laneGaugeEls = [];
ctx.state.laneNeedDotsEls = [];

for (var li = 0; li < ctx.phys.LANE_COUNT; li++) {
  var laneEl = document.getElementById("lane" + li);
  ctx.state.laneEls.push(laneEl);
  ctx.state.laneBoxEls.push(laneEl.querySelector(".lane-box"));
  ctx.state.laneActionEls.push(laneEl.querySelector(".lane-action"));
  ctx.state.laneGaugeEls.push(laneEl.querySelector(".gauge-fill"));
  var needDots = document.createElement("span");
  needDots.className = "need-dots";
  needDots.setAttribute("aria-hidden", "true");
  laneEl.appendChild(needDots);
  ctx.state.laneNeedDotsEls.push(needDots);
  /* ×2バッジは廃止（ストック上限1。再使用カウントダウンとの重なりも解消） */
  ctx.state.laneFlashTimers.push(null);
}

/* レーンフラッシュは雪崩時に1フレームで何十回も呼ばれるため、
   60ms以内の連続呼び出しはタイマーを作り直さず時刻だけ更新し、
   消灯タイマー側で残り時間を測り直す（見た目の点灯時間は同じ） */
ctx.state.laneFlashAt = [0, 0, 0, 0, 0];

/* HUD更新のフレーム単位まとめ。コイン雪崩・盤面一掃では1フレームに
   何十枚も回収され、そのたびに updateHud（全レーンのDOM書き換え＋
   スキル表示更新）が走ると処理落ちする。回収処理のあいだは
   beginHudBatch/endHudBatch で挟み、最後に1回だけ反映する
   （表示される最終状態は従来と同一） */
ctx.state.hudBatchDepth = 0;
ctx.state.hudDirty = false;

ctx.state.lastReadySeAt = 0;

/* 敵の立ち絵は battleSprite（背景透過）を使う。カード・カットインも
   同じ立ち絵に統一（Ver.2026-12-26-26）。属性は名前ラベルの縁色と
   属性アイコンで分かるようにする（旧色替えフィルタは廃止） */
ctx.state.wave = 1;
ctx.state.enemies = [];
ctx.state.playerHp = ctx.save.PLAYER_MAX_HP;

ctx.state.battleOver = false;
ctx.state.waveTransition = false;
ctx.state.roundActive = false;
 // ラウンド正式開始中のみ true（移行・DANGER・開幕・クリア中は false）
ctx.state.roundSeq = 0;
 // ラウンド世代番号（endRoundで進み、遅延ダメージを持ち越さない）
ctx.state.pendingAllyAttacks = [];
 // 未消化の味方攻撃キュー（飛行中shootLight。全滅時に一括クリア）

ctx.state.waveClearHealApplied = false;
 // WAVEクリア回復が済んだか（スリープ保存の正規化用）
ctx.state.warnSeqActive = false;
 // WARNING!!!!〜FINAL ROUNDロゴ中は投入・スキルもロック
ctx.state.battleGeneration = 0;
 // リトライ／リセットで進み、飛行中の攻撃を旧バトル限りで捨てる
/* ターゲット指定：WAVE開始時は生存敵の中で一番左を自動ターゲット。
   敵タップで手動指定でき、ターゲットを倒したらその時点で生存している
   一番左の敵へ自動移行する。光弾とダメージは必ず現在のターゲットへ向かう */
ctx.state.targetEnemy = -1;

/* 最終ラウンド（3/3）クリア時の流れ：
   トドメの余韻（約0.45秒）→ MISSION COMPLETE!!特大ロゴを中央で
   約1.7秒 → ロゴが上部へ縮小スライドしながら盤面一掃 → 回収完了＋
   最後のGET!!＋約0.75秒の余韻 → 約0.45秒フェード → リザルト。
   finishPhase 0=通常 / 1=入力ロック＋両壁自動展開＋一掃専用の高速
   プッシャー制御（sweepState。終焉衝スキルとは分離し、
   「エンド 発動中」等のスキル表示は出ない）で台上のコイン・Box・
   ボールをすべて手前へ回収中（獲得SEは通常の60%）。一掃開始から
   最大2.8秒で上限タイムアウトとし、残存分はまとめて回収加算する
   （ボールが残っていればGET扱い） /
   2=暗転フェード（約0.45秒）→ STAGE CLEAR! リザルトへフェードイン。
   暗転完了（finishSeMuted）で獲得SE完全ミュート＆カウント凍結する */
ctx.state.finishPhase = 0;
ctx.state.finishStartAt = 0;
ctx.state.finishSeMuted = false;

/* PTMクリア演出モード（null=通常クエスト）。ROOM/FLOOR CLEAR・
   フィナーレは通常の一掃機構を流用し、ロゴ保持・一掃上限・余韻・
   暗転後の遷移先だけを差し替える */
ctx.state.finishMode = null;
 // {kind, sweepTimeout, linger, fade, onDone}
ctx.battle.FINISH_TODOME_MS = 450;
    // トドメの余韻（ロゴを出すまでの間）
ctx.battle.FINISH_LOGO_HOLD_MS = 1700;
 // 特大ロゴを中央で見せる時間（一掃は始めない）
ctx.battle.FINISH_LINGER_MS = 750;
    // 回収完了・最後のGET!!後の余韻
ctx.battle.FINISH_FADE_MS = 450;
      // リザルトへのフェード（アウト／イン各）
ctx.state.finishSweepAt = 0;
 // 盤面一掃を開始する時刻（トドメ＋ロゴ表示の後）
ctx.battle.FINISH_SWEEP_TIMEOUT_MS = 2800;
 // 一掃開始からの上限（約2.5〜3.0秒）
ctx.state.finishEmptyAt = 0;
 // 回収が終わった時刻（余韻の起点）
ctx.state.finishSparkleTimer = null;
 // キラキラ光粒の継続スポーン用タイマー
/* ===== 状態フラグの分離（WAVE遷移中スキル発動フリーズ対策） =====
   スキルカットインの一時停止・WAVE遷移・ステージクリア進行は
   原因別に独立したフラグで管理し、互いを上書き・キャンセルしない。
   既存コードが参照する cutinActive / waveTransition / finishPhase とは
   syncStateFlags() で毎フレーム同期する（どちらか一方だけが残って
   タイマーが止まり続ける事故を防ぐ）。カットイン終了時は
   isSkillCutinActive だけを戻し、WAVE CLEAR!〜ROUND FIGHT!! の
   遷移タイマー・ステート復帰には一切触れない */
ctx.state.isSkillCutinActive = false;
  // 味方スキルカットイン再生中（約1.0秒）
ctx.state.isWaveTransitioning = false;
 // 敵全滅〜次WAVE開始完了まで
ctx.state.isStageClearing = false;

ctx.state.bannerShownAt = 0;
ctx.state.bannerIsRound = false;
 // ROUND/FINALバナー自動非表示の監視用
ctx.state.waveTransitionSince = 0;
 // WAVE遷移が長引いた時のフェイルセーフ用
ctx.state.allDownSince = 0;
        // 生存敵0が続いた時の進行不能フェイルセーフ用
ctx.state.cutinLane = -1;
          // カットイン強制終了ウォッチドッグ用
ctx.state.finishSeCombo = 0;
 // 全回収中の獲得SEピッチ上昇用（回収枚数で音階が上がる）
ctx.state.maxCombo = 0;

ctx.state.battleTimers = [];

/* ボス突入エンブレム画像と唸り声（se_11）をバトル開始時に
   先読みする（演出で遅れないよう） */
/* エリア2専用バトル背景（海賊船の甲板）。エリア1では読み込まず、
   エリア2タブ選択時／エリア2開始時に初めて src を付けて取得する */
ctx.state.pirateBgLoaded = false;

/* エリア3専用バトル背景（溶岩神殿）。エリア1・2では読み込まず、
   エリア3タブ選択時／エリア3開始時に初めて src を付けて取得する */
ctx.state.volcanoBgLoaded = false;

/* エリア4専用バトル背景（月夜の雪原）。エリア1〜3では読み込まず、
   エリア4タブ選択時／エリア4開始時に初めて src を付けて取得する */
ctx.state.snowBgLoaded = false;

ctx.state.bossWarningPreloaded = false;

/* ボールを回収した瞬間の「？ボール＋GET!!」ポップアップ。
   青・赤を問わず、通常バトル中の回収でも盤面一掃（タイムアウト
   強制回収含む）でも、1個獲得するたびに必ず中央へ再生する。
   表示時間は通常約1.0秒、一掃中でも約0.9秒を保証し、連続回収では
   前の演出を途中で切り捨てずキューで順番に最後まで見せる（他タイマー
   による強制キャンセルなし）。カットイン／WARNING演出に重なって
   見逃す場合も、演出終了後に再生し直して表示時間を確保する。
   獲得SEはポップ開始と同時に鳴らす。最後のGET!!が見終わる予定時刻
   （lastBallGetPopEndAt、キュー分を含む）を更新し続け、クリア後の
   遷移はその時刻＋余韻まで待つ */
ctx.state.ballGetPopTimer = null;

ctx.state.ballGetPopQueue = [];

ctx.state.ballGetPopPlaying = false;

ctx.state.lastBallGetPopEndAt = 0;

/* クリア演出のキラキラ光粒（紙吹雪は処理落ち要因のため撤廃）。
   MISSION COMPLETE!!登場で少し舞わせ、その後は盤面一掃〜余韻まで
   控えめに降らせ続ける。同時表示は最大36個まで（旧・紙吹雪は
   最大120個）で、落ち切ったら消す。華やかさはロゴの放射光と
   この光粒で保つ */
ctx.battle.CLEAR_SPARK_COLORS = D.CLEAR_SPARK_COLORS;

/* 落下＝白い光柱＋ミニキャラ飛び出し（原作風フィードバック）。
   コインが手前ポケットへ落ちた瞬間、落ちたレーンのカード上端から
   盤面上部へ白〜属性色の光柱が0.20〜0.28秒立ち昇り、同時に小さな
   正方形モンスターアイコンが光柱に沿って飛び上がってターゲット敵へ
   攻撃ヒットする。雪崩時も軽快に連発できるよう、光柱は各レーン
   同時2本まで、ミニキャラは各レーン同時3個まで＋0.12秒クールダウン。
   上限で演出を省いた分もダメージ自体は必ず発生させる（バランス維持） */
ctx.state.pillarActive = [0,0,0,0,0];
ctx.state.miniActive = [0,0,0,0,0];
ctx.state.miniLastAt = [0,0,0,0,0];

ctx.state.miniTotal = 0;

ctx.state.prefersReduced = !!(window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches);

/* ===== 敵の攻撃モーション（合計約2.60秒で着弾・Ver.-79刷新） =====
   「ゆっくり溜め → 頂点ホールド → 一気にガッ！」の緩急へ刷新し、
   全体テンポも少し時短した（旧3.0秒着弾・戻り0.35秒）。
   カウント0 → ①溜め（0〜1.92秒：smoothstepでジワッと引き込み・
   振り上げ translateY 0→-24px・scale 1→0.92＋赤い警告オーラ＋
   頭上ATTACK!点滅＋チャージSE、HPは減らない）
   → ②頂点ホールド（1.92〜2.14秒・0.22秒：振り上げ頂点で一瞬
   静止し「来るぞ！」のタメを強調）
   → ③強襲（2.14〜2.60秒・0.46秒：ease=ap^2.8の急加速で一気に
   突進 scale0.92→約1.85＋赤い残像・スピード線・風切りSE／
   ボス・ドラゴン系（shot）も同じ時間骨格で光球・ブレスが奥から
   手前HPバーへ拡大飛行＋発射SE）
   → ④着弾（2.60秒：ダメージ・被ダメSE・赤フラッシュ・画面揺れを
   同一フレーム発火＋ロック解除。バリア・回復は着弾時点の最新
   状態で計算）→ 約0.07秒の軽いヒットストップ → 0.30秒で高速
   戻りしてカウント初期値へ。複数同時攻撃は launchAt = hitAt -
   0.46秒で逆算し、全員同じ強襲速度のまま着弾だけ0.25秒ずらす。
   進行は固定ステップのフレーム数ではなく実時間クロック
   （enemyAtkClock：frame の実経過ミリ秒を積算）で駆動する。
   省エネモードや低fps端末では1フレーム内のロジック実行回数が
   上限（2回）で頭打ちになり、固定ステップ加算だと実時間より
   遅れて着弾まで12〜15秒に間延びしていたため、モーション・
   弾道・着弾・ロック解除をすべてこの実時間で判定し、eco
   ON/OFFともカウント0から約2.60秒で着弾させる。
   カットイン（約1.0秒）・編成／歯車メニュー等の一時停止中は
   クロックを進めず、その間の経過時間を除外する
   モーション中はコイン投入と全スキル発動をロックする
   （Ver.2026-12-26-39）。
   着弾前に倒し切れば cancelEnemyAttack で即キャンセルされ、
   ロックもその場で解除される。時間凍結はカウント停止が役割で、
   発動済みの攻撃そのものは止まらない（他の敵のカウントは止まる）。
   スリープ保存は従来通り t と hitAt のみで、フェーズ（溜め／
   ホールド／強襲）はこの2値から導出するため保存形式は不変
   （旧保存の hitAt=3.0 系も launchAt=hitAt-0.46 で破綻しない） */
ctx.battle.ENEMY_ATK_HIT_SEC = 2.60;
    // カウント0から着弾まで（旧3.0秒から0.4秒時短）
ctx.battle.ENEMY_ATK_RUSH_SEC = 0.46;
    // 強襲（発射〜着弾）。launchAt = hitAt - 0.46 で逆算する
ctx.battle.ENEMY_ATK_HOLD_SEC = 0.22;
    // 頂点ホールド（launchAt の直前0.22秒は振り上げ頂点で静止）
ctx.battle.ENEMY_ATK_CHARGE_SEC =
  ctx.battle.ENEMY_ATK_HIT_SEC - ctx.battle.ENEMY_ATK_RUSH_SEC;
    // 溜め＋ホールド終了＝強襲開始（stagger 0 の launchAt＝2.14秒）
ctx.battle.ENEMY_ATK_HITSTOP_SEC = 0.07;
    // 着弾後の軽いヒットストップ（戻り開始をこの分だけ遅らせる）
ctx.battle.ENEMY_ATK_RETURN_SEC = 0.30;
 // 着弾後に元の位置へ戻る時間（ロックは着弾で解除）
/* 敵攻撃専用の実時間クロック（秒）。frame が実経過時間を積算し、
   ポーズ中（カットイン・編成／歯車メニュー・スリープ・演出遷移）は
   進めない。各攻撃は開始時のクロック値（atk.startClock）との差で
   進行し、フレーム間引き・低fpsでも約2.60秒で着弾する */
ctx.state.enemyAtkClock = 0;

ctx.state.attackLockUiOn = false;

/* スキル残り時間ピル（盤面左上に縦積み。右上のCOMBOと絶対に被らない） */
ctx.state.skillPillEls = [];
ctx.state.skillPillSecEls = [];

ctx.state.atkBuffPillEl = null;
ctx.state.atkBuffPillSecEl = null;

ctx.state.takenPillEl = null;
ctx.state.takenPillSecEl = null;
ctx.state.barrierPillEl = null;
ctx.state.barrierPillSecEl = null;

ctx.state.guardPillEl = null;
ctx.state.guardPillSecEl = null;

ctx.state.moonVeilPillEl = null;
ctx.state.moonVeilPillSecEl = null;

ctx.state.leftWallPillEl = null; ctx.state.leftWallPillSecEl = null;
ctx.state.rightWallPillEl = null; ctx.state.rightWallPillSecEl = null;
ctx.state.bothWallPillEl = null; ctx.state.bothWallPillSecEl = null;
ctx.state.phantomPillEl = null; ctx.state.phantomPillSecEl = null;
ctx.state.slipPillEl = null; ctx.state.slipPillSecEl = null;
ctx.state.critBuffPillEl = null; ctx.state.critBuffPillSecEl = null;
ctx.state.critBuffPillLabelEl = null;
ctx.state.comboBoostPillEl = null; ctx.state.comboBoostPillSecEl = null;
ctx.state.doubleCountPillEl = null; ctx.state.doubleCountPillSecEl = null;
ctx.state.allLanePillEl = null; ctx.state.allLanePillSecEl = null;
ctx.state.magnetPillEl = null; ctx.state.magnetPillSecEl = null;

(function buildSkillPills() {
  var wrap = document.getElementById("skillTimers");
  for (var i = 0; i < ctx.phys.LANE_COUNT; i++) {
    var pill = document.createElement("div");
    pill.className = "skill-pill";
    pill.style.setProperty("--c", ctx.save.LANE_CSS_COLORS[i]);
    pill.innerHTML = "<span class=\"dot\"></span><span>" + ctx.save.SKILLS[i].short +
      "</span><span class=\"sec\"></span>";
    wrap.appendChild(pill);
    ctx.state.skillPillEls.push(pill);
    ctx.state.skillPillSecEls.push(pill.querySelector(".sec"));
  }
  // バフ・デバフ・バリアのステータスピル（残り秒数付き）
  function statusPill(color, label) {
    var pill = document.createElement("div");
    pill.className = "skill-pill";
    pill.style.setProperty("--c", color);
    pill.innerHTML = "<span class=\"dot\"></span><span>" + label +
      "</span><span class=\"sec\"></span>";
    wrap.appendChild(pill);
    return pill;
  }
  ctx.state.atkBuffPillEl = statusPill("#2ecc71", "攻撃UP×1.3");
  ctx.state.atkBuffPillSecEl = ctx.state.atkBuffPillEl.querySelector(".sec");
  ctx.state.atkBuffPillLabelEl =
    ctx.state.atkBuffPillEl.querySelector("span:nth-child(2)");
  ctx.state.takenPillEl = statusPill("#ab47bc", "被ダメUP×1.5");
  ctx.state.takenPillSecEl = ctx.state.takenPillEl.querySelector(".sec");
  ctx.state.takenPillLabelEl =
    ctx.state.takenPillEl.querySelector("span:nth-child(2)");
  ctx.state.barrierPillEl = statusPill("#69f0ae", "バリア");
  ctx.state.barrierPillSecEl = ctx.state.barrierPillEl.querySelector(".sec");
  ctx.state.barrierPillSecEl.textContent = "50%軽減";
  ctx.state.guardPillEl = statusPill("#2ecc71", "ガード35%軽減");
  ctx.state.guardPillSecEl = ctx.state.guardPillEl.querySelector(".sec");
  ctx.state.guardPillLabelEl =
    ctx.state.guardPillEl.querySelector("span:nth-child(2)");
  ctx.state.moonVeilPillEl = statusPill("#ffca28", "ムーンベール40%軽減");
  ctx.state.moonVeilPillSecEl = ctx.state.moonVeilPillEl.querySelector(".sec");
  // 盤面系持続（Ver.2026-12-26-31）：左壁・右壁・両壁・幻影壁・スリップ
  ctx.state.leftWallPillEl = statusPill("#2ecc71", "左壁");
  ctx.state.leftWallPillSecEl = ctx.state.leftWallPillEl.querySelector(".sec");
  ctx.state.rightWallPillEl = statusPill("#29b6f6", "右壁");
  ctx.state.rightWallPillSecEl = ctx.state.rightWallPillEl.querySelector(".sec");
  ctx.state.bothWallPillEl = statusPill("#ffd54f", "両壁");
  ctx.state.bothWallPillSecEl = ctx.state.bothWallPillEl.querySelector(".sec");
  ctx.state.phantomPillEl = statusPill("#b388ff", "幻影壁");
  ctx.state.phantomPillSecEl = ctx.state.phantomPillEl.querySelector(".sec");
  ctx.state.slipPillEl = statusPill("#7df9ff", "スリップ");
  ctx.state.slipPillSecEl = ctx.state.slipPillEl.querySelector(".sec");
  // バトル連動系持続（Ver.2026-12-26-32）：クリ率UP・コンボ×2・
  // 2倍カウント・全レーン連動（既存ピルと同デザイン）
  ctx.state.critBuffPillEl = statusPill("#ff8a65", "クリ率UP+30%");
  ctx.state.critBuffPillSecEl = ctx.state.critBuffPillEl.querySelector(".sec");
  ctx.state.critBuffPillLabelEl =
    ctx.state.critBuffPillEl.querySelector("span:nth-child(2)");
  ctx.state.comboBoostPillEl = statusPill("#ffb74d", "コンボ×2");
  ctx.state.comboBoostPillSecEl = ctx.state.comboBoostPillEl.querySelector(".sec");
  ctx.state.doubleCountPillEl = statusPill("#4dd0e1", "2倍カウント");
  ctx.state.doubleCountPillSecEl = ctx.state.doubleCountPillEl.querySelector(".sec");
  ctx.state.allLanePillEl = statusPill("#ff5252", "全レーン連動");
  ctx.state.allLanePillSecEl = ctx.state.allLanePillEl.querySelector(".sec");
  // 獄炎引力一体塊（赤・橙の炎コアと同系色）
  ctx.state.magnetPillEl = statusPill("#ff7043", "獄炎引力");
  ctx.state.magnetPillSecEl = ctx.state.magnetPillEl.querySelector(".sec");
})();

/* スキルカットイン：透過立ち絵＋属性別CSSアニメ合成、合計約1.0秒
   （スライドイン0.15→表示タメ0.7→スライドアウト0.15、タップ即スキップ）。
   表示中は3D物理・プッシャー・敵の行動カウントを一時停止し（frame側）、
   終了（またはスキップ）と同時にスキル効果が発動してバトルが再開する。
   効果時間（両壁10秒・神威衝10秒・時間凍結5秒）はすべて
   カットイン終了時点（simTime基準）から数える。
   カットイン中に別スキルをタップした場合は操作ロックとし、
   上書き再生もストック消費もしない。 */
ctx.state.cutinAnims = [];
ctx.state.cutinToken = 0;
ctx.state.cutinTimer = null;

ctx.state.cutinDurMs = 1000;

ctx.battle.CUTIN_IMGS = ctx.save.PARTY.map(function (m) { return m.battleSprite; });

ctx.battle.CUTIN_ALTS = ctx.save.PARTY.map(function (m) { return m.name + " " + m.skillName; });

/* カットイン中は画面タップで即スキップして効果発動へ進む。
   発動タップ自体の pointerdown と取り違えないよう開始直後220msは無視。
   メニュー開放中（完全一時停止中）はスキップしない */
(function () {
  var wrap = document.getElementById("cutin");
  if (!wrap) return;
  wrap.addEventListener("pointerdown", function (e) {
    if (ctx.state.enemyCutinActive) {
      e.preventDefault(); e.stopPropagation();
      if (performance.now() - ctx.state.enemyCutinStartedAt < 220) return;
      if (ctx.state.overlayScreenOpen ||
          (ctx.ui && typeof ctx.ui.isMenuModalOpen === "function" &&
           ctx.ui.isMenuModalOpen())) return;
      ctx.battle.endEnemyCutin(ctx.state.enemyCutinToken);
      return;
    }
    if (!ctx.state.cutinActive) return;
    e.preventDefault(); e.stopPropagation();
    if (performance.now() - ctx.state.cutinStartedAt < 220) return;
    if (ctx.state.overlayScreenOpen) return;
    ctx.battle.endCutin(ctx.state.cutinToken, ctx.state.cutinLane);
  });
})();

ctx.state.pendingSkillTimers = [];

ctx.state.laneEls.forEach(function (el, lane) {
  el.addEventListener("pointerdown", function (e) {
    e.preventDefault(); e.stopPropagation();
    ctx.battle.activateSkill(lane);
  });
  el.addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ctx.battle.activateSkill(lane); }
  });
});


/* ================= 入力 ================= */
ctx.state.raycaster = new THREE.Raycaster();

ctx.state.dropPlane = new THREE.Plane(new THREE.Vector3(0,1,0), -ctx.phys.shelfTop());

ctx.state.hitPoint = new THREE.Vector3();

/* コイン投入：タップした指の横位置から降る。クールダウンはなく、
   マルチタップ連打した回数だけ即座に降る。通常時の長押しでは
   連続投入されない（封止）。投入のたびに敵カウントが減る。
   敵カウントが0になってから攻撃が着弾し終わるまでは投入ロックで、
   タップしても「敵の攻撃中」サインが弾むだけ（スキルカードも
   全て発動ロック）。時間凍結発動中はカウントが減らないので
   リスクなしで連打でき、指一本の時は0.5秒長押しで90ms間隔の
   高速自動連打になる（攻撃ロック中は時間凍結中でも降らない） */
ctx.battle.RAPID_AFTER = 500;
ctx.battle.RAPID_INTERVAL = 90;
 // 時間凍結中のみ：0.5秒長押しで自動連打、90ms間隔
ctx.state.activePointers = {};
 // pointerId -> { x, startAt, lastDropAt }
ctx.phys.container.addEventListener("pointerdown", function (e) {
  // キャンバスは山積み表示のためバトルエリアへ52px重なっているが、
  // 盤面のクリック領域は従来通り中央エリア内だけに保つ
  if (e.clientY < ctx.phys.container.parentElement.getBoundingClientRect().top) return;
  /* 同時タップ本数に上限は設けない（3本目以降も投入対象）。
     同一 pointerId の二重登録だけを防ぎ、iOS 3本指ジェスチャー
     抑止は initBattleGestureGuard 側で維持する */
  if (ctx.state.activePointers[e.pointerId]) return;
  ctx.audio.ensureAudio(true); // 開幕・カットイン中のタップでも音（BGM・着地SE）は開始できる
  if (ctx.state.sleepPaused) return; // スリープ再開待ち中は投入しない
  if (ctx.state.screen !== "battle") return; // ミッション選択・リザルト中は投入しない
  if (ctx.state.finishPhase > 0 || ctx.state.openingActive || ctx.state.cutinActive ||
      ctx.state.enemyCutinActive || ctx.state.warnSeqActive ||
      ctx.state.waveTransition || ctx.state.battleOver ||
      (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.transitioning)) {
    /* 全回収・開幕・カットイン・WARNING・WAVE間・ゲームオーバー後・
       PTM演出中は投入ロック。指を登録しないため、ロック解除後に
       押しっぱなしの指から自動投入されることもない */
    ctx.phys.guide.visible = false; return;
  }
  if (ctx.battle.enemyAttackLockActive()) {
    // 敵の攻撃中は投入ロック。指は登録せず、着弾後に押し直してもらう
    ctx.phys.guide.visible = false;
    ctx.battle.pulseAttackLockSign();
    return;
  }
  var now = performance.now();
  var x = ctx.battle.pointerToX(e);
  ctx.battle.dropCoin(x); // タップした指の位置から1枚（連打した回数だけ降る）
  // 押し続けている指は通常時には再投入しない。lastDropAt は
  // 時間凍結中の長押し自動連打の間隔判定にだけ使う
  ctx.state.activePointers[e.pointerId] = { x: x, startAt: now, lastDropAt: now };
  ctx.phys.guide.visible = true; ctx.phys.guide.position.x = x;
});

ctx.phys.container.addEventListener("contextmenu", function (e) { e.preventDefault(); });

/* Ver.-85 iOSジェスチャー抑止：バトル画面限定で盤面周辺
   （.battle／.stage／.cards）の touchstart／touchmove／
   gesturestart を preventDefault し、3本指「取り消す／
   やり直す」バーやピンチ等のOS割り込みを抑える。
   ボタン・入力欄等の通常操作要素は対象外とし、敵タップ・
   スキルは pointerdown 駆動のため操作性は落とさない */
(function initBattleGestureGuard() {
  /* Ver.-86補強：documentキャプチャフェーズで、バトル画面表示中
     かつ3本指以上の touchstart／touchmove を一律 preventDefault
     し、ボタン等のガード対象外要素に3本目の指が触れる穴を塞ぐ
     （iOS「取り消す／やり直す」バー抑止）。1〜2本指のタップ・
     ボタン・スキル・敵ターゲット操作には一切干渉しない */
  var threeFingerGuard = function (e) {
    if (ctx.state.screen !== "battle") return;
    if (!e.touches || e.touches.length < 3) return;
    if (e.cancelable) e.preventDefault();
  };
  document.addEventListener("touchstart", threeFingerGuard,
    { passive: false, capture: true });
  document.addEventListener("touchmove", threeFingerGuard,
    { passive: false, capture: true });
  var guard = function (e) {
    if (ctx.state.screen !== "battle") return;
    var t = e.target;
    if (t && t.closest &&
        t.closest("button, input, select, textarea, a, [contenteditable]")) {
      return;
    }
    if (e.cancelable) e.preventDefault();
  };
  [".battle", ".stage", ".cards"].forEach(function (sel) {
    var el = document.querySelector(sel);
    if (!el) return;
    el.addEventListener("touchstart", guard, { passive: false });
    el.addEventListener("touchmove", guard, { passive: false });
    el.addEventListener("gesturestart", guard, { passive: false });
  });
})();

window.addEventListener("pointermove", function (e) {
  var ap = ctx.state.activePointers[e.pointerId];
  if (ctx.battle.enemyAttackLockActive()) {
    ctx.phys.guide.visible = false;
    if (ap) ap.x = ctx.battle.pointerToX(e); // ロック解除後に備えて位置だけ追従
    return;
  }
  if (ctx.state.openingActive || ctx.state.cutinActive || ctx.state.enemyCutinActive) {
    ctx.phys.guide.visible = false;
    if (ap) ap.x = ctx.battle.pointerToX(e); // 押し続けている指の位置だけ追従する
    return;
  }
  if (!ap && e.target !== ctx.phys.renderer.domElement) {
    if (!Object.keys(ctx.state.activePointers).length) ctx.phys.guide.visible = false;
    return;
  }
  var x = ctx.battle.pointerToX(e);
  ctx.phys.guide.visible = true; ctx.phys.guide.position.x = x;
  if (ap) ap.x = x; // 指を滑らせたら、その位置から降るよう追従する
});

window.addEventListener("pointerup", ctx.battle.endHold);

/* Ver.-87 タッチ回収補強（通常・PV共通）：OS横取り等で
   touchcancel／pointercancel が発火したら、アクティブな
   タッチ／ポインター管理状態を確実に
   全リセットし、押しっぱなし・操作不能の二次バグを防ぐ */
ctx.battle.resetActivePointers = function resetActivePointers() {
  ctx.state.activePointers = {};
  if (ctx.phys && ctx.phys.guide) ctx.phys.guide.visible = false;
};
window.addEventListener("pointercancel", function () {
  ctx.battle.resetActivePointers();
});
window.addEventListener("touchcancel", function () {
  ctx.battle.resetActivePointers();
}, { passive: true });



/* 長押しメーター：時間凍結発動中に指一本で押している時だけ表示し、
   0.5秒で満タンになって自動連打が始まる。通常時は表示しない */
ctx.state.holdMeterEl = document.getElementById("holdMeter");

ctx.state.holdBarEl = document.getElementById("holdBar");

ctx.state.holdLabelEl = document.getElementById("holdLabel");

/* ===== スリープ保存・再開 =====
   バトル中に画面スリープ／ロック・タブ非表示・ページ離脱
   （visibilitychange hidden / pagehide）になったら、その時点の
   バトル状態を localStorage へ保存し、進行を完全停止する
   （物理・プッシャー・敵カウント・攻撃モーション・各種タイマー・
   battleLater の遅延処理すべて）。復帰時（visibility visible /
   pageshow）および再読み込み時は「再開」オーバーレイを表示し、
   再開ボタンを押すまで一切進行しない。同じページが生きていれば
   その場の状態から凍結解除し、再読み込みされていたら保存データ
   から盤面（コイン・Box・ボール・ボムの位置／向き／速度）・敵・
   味方HP・編成・スキルストック／チャージ・コンボ・バフ／デバフ
   残り・獲得コイン／ボール・経過時間・プッシャー位置を再構築
   して続きから始める。クリア／ゲームオーバー／ミッション選択へ
   戻る／最初から始める場合は保存を消去し、古い続きが出ない
   ようにする。保存データが壊れている場合は破棄して通常起動
   する。音声は再開ボタン押下（ユーザー操作）でアンロックし、
   BGMはその場面の曲から再開する（排他制御は従来通り）。
   念のためバトル中は約4秒ごとに自動保存し、突然ページが終了
   しても直近の状態から再開できる */
ctx.save.SLEEP_SAVE_KEY = "koinwu-li-shi-zuo-sleep-battle-v1";

ctx.state.sleepFreezeAt = 0;
ctx.state.sleepCutinRemain = 0;
ctx.state.sleepComboRemain = 0;

ctx.state.sleepOpeningRestart = false;
ctx.state.sleepGetPopColor = null;

ctx.state.lastSleepSaveAt = -10000;
ctx.state.lastSleepSnapshot = null;
ctx.state.bootSleepSnapshot = null;

document.getElementById("sleepResumeBtn").addEventListener("click", function () {
  ctx.battle.hideSleepOverlay();
  if (ctx.state.sleepPaused) {
    ctx.audio.ensureAudio(true); // 再開ボタン押下で音声アンロック＋その場面のBGM再開
    ctx.battle.unfreezeFromSleep();
  } else if (ctx.state.bootSleepSnapshot) {
    /* 再起動→つづきから再開：メニュー曲を挟まないよう、先に
       restoreSleepBattle でバトル曲を setBgm して即時再生開始し、
       その後で音声アンロックを確定する（同一タップ内。
       ensureAudio を先に呼ぶとメニュー曲が一瞬鳴り始め、直後の
       バトル曲が旧曲フェードアウト待ちに回ってiOSのジェスチャーが
       切れる。Ver.2026-12-27-61） */
    var snap = ctx.state.bootSleepSnapshot;
    ctx.state.bootSleepSnapshot = null;
    try {
      ctx.battle.restoreSleepBattle(snap);
    } catch (e) {
      ctx.battle.clearSleepSave();
      ctx.ui.goMissionSelect();
    }
    ctx.audio.ensureAudio(true);
  } else {
    ctx.audio.ensureAudio(true);
  }
});

document.getElementById("sleepRestartBtn").addEventListener("click", function () {
  ctx.battle.hideSleepOverlay();
  var idx = ctx.state.sleepPaused ? ctx.state.currentMissionIndex
    : (ctx.state.bootSleepSnapshot ? ctx.state.bootSleepSnapshot.missionIndex : ctx.state.currentMissionIndex);
  ctx.battle.resetSleepFreezeState();
  ctx.battle.clearSleepSave();
  ctx.ui.startMission(idx, true); // 再開画面からの再スタートはロードなし
});

document.getElementById("sleepDiscardBtn").addEventListener("click", function () {
  ctx.battle.hideSleepOverlay();
  ctx.battle.resetSleepFreezeState();
  ctx.battle.clearSleepSave();
  ctx.ui.goMissionSelect();
});

/* スリープ時はPTMタイマー停止し、復帰時は再開画面を優先する */
document.addEventListener("visibilitychange", function () {
  if (document.hidden) {
    /* バックグラウンド移行：通常バトルは保存＋再開待ち（BGMも止まる）。
       復帰時に元の曲・状態へ再開する */
    ctx.battle.freezeForSleep();
    ctx.audio.onHidden();
    ctx.ptm.stopPtmTick(); // 探索タイマー・AI進行タイマーを完全停止
    if (ctx.state.ptmRun && !ctx.state.ptmRun.finished) ctx.state.ptmRun.sleepHold = true;
    ctx.battle.syncBattleLoop();
    return;
  }
  if (ctx.state.sleepPaused) { // 復帰時は再開ボタン待ち（BGM・ループは止めたまま）
    if (ctx.battle.sleepDialogSuppressed()) {
      /* DEV／PV中はダイアログなしでそのまま凍結解除して撮影へ戻る */
      ctx.battle.hideSleepOverlay();
      ctx.battle.unfreezeFromSleep();
      ctx.audio.onVisible();
      ctx.battle.syncBattleLoop();
      return;
    }
    ctx.battle.showSleepOverlay(ctx.state.lastSleepSnapshot);
    ctx.battle.syncBattleLoop();
    return;
  }
  if (!ctx.state.ptmRun || ctx.state.ptmRun.finished) { ctx.ptm.startPtmTick(); ctx.battle.syncBattleLoop(); ctx.audio.onVisible(); return; }
  if (ctx.state.ptmRun.sleepHold) {
    document.getElementById("ptmSleepText").textContent =
      ctx.state.ptmRun.floor + "F／残り時間 " + ctx.ptm.ptmFmtTime(ctx.state.ptmRun.timeLeft) +
      " で止まっています。再開ボタンを押すまで進行しません。";
    document.getElementById("ptmSleepModal").classList.add("open");
    ctx.state.overlayScreenOpen = true; // バトル物理も止める
    ctx.battle.syncBattleLoop();
  } else {
    ctx.ptm.startPtmTick();
  }
});

window.addEventListener("pagehide", function () {
  ctx.battle.freezeForSleep();
  ctx.audio.onHidden();
  ctx.ptm.stopPtmTick();
  if (ctx.state.ptmRun && !ctx.state.ptmRun.finished) ctx.state.ptmRun.sleepHold = true;
  ctx.battle.syncBattleLoop();
});

window.addEventListener("pageshow", function () {
  if (ctx.state.sleepPaused) {
    if (ctx.battle.sleepDialogSuppressed()) {
      ctx.battle.hideSleepOverlay();
      ctx.battle.unfreezeFromSleep();
      ctx.audio.onVisible();
    } else {
      ctx.battle.showSleepOverlay(ctx.state.lastSleepSnapshot);
    }
    ctx.battle.syncBattleLoop(); return;
  }
  ctx.battle.syncBattleLoop();
  ctx.audio.onVisible();
});

document.getElementById("ptmSleepResumeBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  document.getElementById("ptmSleepModal").classList.remove("open");
  if (ctx.state.ptmRun) ctx.state.ptmRun.sleepHold = false;
  if (!document.getElementById("partyScreen").classList.contains("show") &&
      !document.getElementById("gachaScreen").classList.contains("show") &&
      !document.getElementById("dexScreen").classList.contains("show")) {
    ctx.state.overlayScreenOpen = false;
  }
  ctx.state.ptmLastTickAt = performance.now();
  ctx.ptm.startPtmTick(); // 探索・AIタイマー再開
  ctx.battle.syncBattleLoop(); // バトル中なら描画ループ再開
  ctx.audio.startDesiredBgm(); // 止めていたBGMを元の曲から再開
});

ctx.state.lastT = performance.now();
ctx.state.acc = 0;
ctx.state.lastSkillRefresh = 0;
ctx.state.wasStopActive = false;

/* ===== バトル描画ループ管理（省電力・常時最適化） =====
   - 非バトル画面（TOP／ロード／ホーム／クエスト選択／編成・ガチャ・
     図鑑オーバーレイ／PTMロビー・マップ・リザルト／通常リザルト）や
     スリープ再開待ち・バックグラウンドでは requestAnimationFrame を
     cancelAnimationFrame で完全停止し、裏で物理・描画を空回ししない。
     画面遷移のたびに syncBattleLoop() で開始／停止を同期し、
     frame 自身も冒頭で条件を再確認して自己停止する。
   - 物理・ゲームロジックは固定タイムステップ 1/60秒（1フレーム内
     最大2回）のアキュムレータで進める。省電力モードでは描画だけを
     30fps（33.3ms間隔）に間引くため、コイン落下・プッシャー往復・
     敵カウント・攻撃モーション・PTM制限時間の速さは60fps時と一致する。
   - deltaTime は最大0.05秒でクランプし、復帰時の暴走を防ぐ */
ctx.state.battleRafId = null;
ctx.state.logicAcc = 0;
ctx.state.lastRenderAt = 0;

ctx.battle.LOGIC_STEP = 1 / 60;
};
return ctx.battle;
};
