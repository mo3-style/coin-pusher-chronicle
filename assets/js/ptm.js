/* COIN PUSHER CHRONICLE ソロPTM全ロジック（Step 3分離）
   index.html 本体から移したロビー・控え編成・ピッカー・チーム名・確認モーダル、出撃4秒・
   フロア生成・12マス・ログ・HUD、AI探索・門番・宝箱・特殊マス・
   階段・援護、PTMバトル連携・クリア演出・立て直し・リザルト・結晶。
   挙動・見た目・物理値・初期配置・バランス・ギミック・演出・音声・
   スリープ保存復元・セーブ互換性は分離前と完全同一。
   本体とは window.CPC.createPtm(ctx) で接続する。共通コンテキスト
   ctx（{ data, state, save, audio, phys, battle, ptm, ui }）は起動
   ブートストラップで生成され、createBattle / createPtm / createUi に
   同一の ctx が渡る。複数ファイルから読み書きするプリミティブ状態は
   ctx.state、セーブ・進行・覚醒計算・パーティ管理は ctx.save に集約し、
   本モジュールの関数は ctx.ptm.* として登録する（コピーによる
   参照ズレ防止）。初期化（変数初期値・イベント結線）は ctx.ptm.init()
   にまとめ、ブートストラップが battle → ptm → ui の順で呼ぶ。 */
window.CPC = window.CPC || {};
window.CPC.createPtm = function (ctx) {
"use strict";
var D = ctx.data;

ctx.ptm.preloadPtmBg = function preloadPtmBg() {
  if (ctx.state.ptmBgLoaded) return;
  ctx.state.ptmBgLoaded = true;
  ["battleBgPtmImg", "ptmLobbyBg", "ptmMapBg", "ptmResultBg"].forEach(function (id) {
    var img = document.getElementById(id);
    if (img && !img.getAttribute("src")) img.src = "assets/bg/bg_ptm_dungeon.webp";
  });
  ["closed", "boss", "treasure", "stairs"].forEach(function (k) { // 12マスの箱タイル
    var pre = new Image(); pre.src = "assets/ptm/ptm_box_" + k + ".webp";
  });
  Object.keys(ctx.save.MONSTERS).forEach(function (id) { // 全37体の立ち絵を先読み
    var pre = new Image(); pre.src = ctx.save.MONSTERS[id].battleSprite;
  });
};

ctx.ptm.ptmBestFloor = function ptmBestFloor() {
  return Math.max(0, Math.floor(ctx.save.saveData.ptmBestFloor || ctx.save.saveData.ptmDeepest || 0));
};

ctx.ptm.ptmCrystals = function ptmCrystals() {
  return Math.max(0, Math.floor(
    ctx.save.saveData.awakeningCrystals != null ? ctx.save.saveData.awakeningCrystals
      : (ctx.save.saveData.awakeningMaterials || 0)));
};

/* PTM解放（Ver.-124）：エリア4初級（snow_beginner）クリアで解放。
   既存セーブ既得権（RANK 10以上・既到達履歴あり）およびDEV仮RANK 10も維持 */
ctx.ptm.ptmUnlocked = function ptmUnlocked() {
  var missions = ctx.save && ctx.save.MISSIONS;
  if (Array.isArray(missions)) {
    for (var i = 0; i < missions.length; i++) {
      var m = missions[i];
      if (m && m.difficulty === "snow_beginner" && m.cleared === true) return true;
    }
  }
  if (ctx.save && ctx.save.profile && ctx.save.profile.rank >= 10) return true;
  if (ctx.save && ctx.save.saveData &&
      (Number(ctx.save.saveData.ptmBestFloor) > 0 || Number(ctx.save.saveData.ptmMaxFloor) > 0)) {
    return true;
  }
  return false;
};
/* 作戦ガイド（Ver.-54）：ロビー作戦ボタン直下の1行説明と、
   マップのチームバー常時タグ。内部効果の実値に合わせた文言 */
ctx.ptm.PTM_TACTIC_GUIDES = {
  explore: "探索が速くなり、40%で門番マスを直接狙います",
  treasure: "宝箱が出やすくなります（1チーム分のみ有効・重複なし）",
  vanguard: "門番をHP55%まで削って撤退します（トドメは1Pが担当）",
  balance: "探索完了時の援護コインが+2枚増えます"
};
ctx.ptm.PTM_TACTIC_TAGS = {
  explore: "階段", treasure: "トレハン", vanguard: "露払い", balance: "援護"
};
/* 初回到達報酬：B3Fココガニ／B6Fオブシナイト／B9Fルナオウル */
ctx.ptm.PTM_FLOOR_REWARDS = [
  { floor: 3, id: "cocogani" },
  { floor: 6, id: "obsiknight" },
  { floor: 9, id: "lunaowl" }
];
ctx.ptm.ptmClaimedFloors = function ptmClaimedFloors() {
  if (!Array.isArray(ctx.save.saveData.ptmClaimedFloors)) {
    ctx.save.saveData.ptmClaimedFloors = [];
  }
  return ctx.save.saveData.ptmClaimedFloors;
};
/* 到達済み階層の未受取報酬を付与し、新規付与分を返す。
   重複防止は ptmClaimedFloors、DEV仮解放中は一切書き込まない */
ctx.ptm.ptmClaimFloorRewards = function ptmClaimFloorRewards(reachedFloor) {
  var granted = [];
  if (typeof ctx.save.devTestActive === "function" &&
      ctx.save.devTestActive()) return granted;
  var claimed = ctx.ptm.ptmClaimedFloors();
  ctx.ptm.PTM_FLOOR_REWARDS.forEach(function (r) {
    if (reachedFloor < r.floor || claimed.indexOf(r.floor) >= 0) return;
    claimed.push(r.floor);
    ctx.save.grantMonster(r.id);
    granted.push(r);
  });
  if (granted.length) ctx.save.persistSave();
  return granted;
};
/* 龍玉到達実績（Ver.1.1 Phase 1）：1F〜20Fの各フロア
   初回到達ごとに龍玉300個を1回きり付与する（計6,000個）。
   既存R3体到達報酬と同じタイミング（ロビー入場時の未受取救済／
   ラン終了時）で判定し、重複防止は ptmRainbowClaimedFloors。
   DEV仮モード中は付与・保存しない。60秒テスト中とPTM
   チュートリアル再体験中のランは呼び出し側で除外する */
ctx.ptm.ptmRainbowClaimedFloors = function ptmRainbowClaimedFloors() {
  ctx.save.normalizeRainbowFields();
  return ctx.save.saveData.ptmRainbowClaimedFloors;
};
ctx.ptm.ptmClaimRainbowRewards = function ptmClaimRainbowRewards(reachedFloor) {
  var result = { floors: [], coins: 0 };
  if (typeof ctx.save.devTestActive === "function" &&
      ctx.save.devTestActive()) return result;
  var target = Math.min(20, Math.max(0, Math.floor(reachedFloor) || 0));
  var claimed = ctx.ptm.ptmRainbowClaimedFloors();
  for (var f = 1; f <= target; f++) {
    if (claimed.indexOf(f) >= 0) continue;
    claimed.push(f);
    result.floors.push(f);
  }
  if (result.floors.length) {
    claimed.sort(function (a, b) { return a - b; });
    result.coins = result.floors.length * 300;
    ctx.save.saveData.rainbowCoins = ctx.save.rainbowCoins() + result.coins;
    ctx.save.persistSave();
  }
  return result;
};
/* 到達実績の進捗1行（ロビー／リザルト共通）。rainbowInfo は
   今回新規獲得分 { floors, coins }（無ければ進捗のみ） */
ctx.ptm.ptmRainbowProgressHtml = function ptmRainbowProgressHtml(rainbowInfo) {
  var claimed = ctx.ptm.ptmRainbowClaimedFloors();
  var reached = claimed.length ? Math.max.apply(null, claimed) : 0;
  var fresh = rainbowInfo && rainbowInfo.coins
    ? '<b class="pfr-rainbow-new">今回 +' +
      ctx.battle.fmtNum(rainbowInfo.coins) + '個 GET!</b>'
    : "";
  return '<div class="pfr-rainbow">' + '<img class="orb-icon" src="assets/ui/dragon_orb.webp" alt="" draggable="false"> 到達実績 <b>' + reached +
    'F / 20F</b>・龍玉獲得済み ' + claimed.length +
    '/20フロア（所持 ' + ctx.battle.fmtNum(ctx.save.rainbowCoins()) +
    '個）' + fresh + '</div>';
};
/* 到達報酬3連アイコン（Ver.-37）：B3Fココガニ／B6Fオブシナイト／
   B9Fルナオウル。獲得済GET!／未獲得／初獲得NEW! 獲得！を表示し、
   タップで共通キャラ詳細カードを開く（data-mon-detail） */
ctx.ptm.ptmFloorRewardCardsHtml = function ptmFloorRewardCardsHtml(newFloors, rainbowInfo) {
  var claimed = ctx.ptm.ptmClaimedFloors();
  var fresh = {};
  (newFloors || []).forEach(function (f) { fresh[f] = true; });
  return '<div class="ptm-floor-rewards">' +
    '<div class="pfr-title">🎁 到達報酬<span>タップで詳細</span></div>' +
    '<div class="pfr-grid">' +
    ctx.ptm.PTM_FLOOR_REWARDS.map(function (r) {
      var mon = ctx.save.MONSTERS[r.id];
      var got = claimed.indexOf(r.floor) >= 0;
      var isNew = !!fresh[r.floor];
      return '<button type="button" class="pfr-card elem-' + mon.element +
        (got ? " got" : " locked") + (isNew ? " is-new" : "") +
        '" data-mon-detail="' + mon.id + '" data-mon-detail-reveal="1" aria-label="' + r.floor +
        'F到達報酬 ' + mon.name + "（" + mon.rarity + "）" +
        (isNew ? "初獲得" : got ? "獲得済み" : "未獲得") + '。タップで詳細">' +
        '<span class="pfr-floor">' + r.floor + 'F</span>' +
        '<span class="pfr-rarity">' + mon.rarity + '</span>' +
        '<img draggable="false" src="' + ctx.save.monsterArt(mon) + '" alt="' + mon.name +
        '" decoding="async">' +
        '<span class="pfr-name">' + mon.name + '</span>' +
        '<span class="pfr-state' + (isNew ? " new" : got ? " get" : "") +
        '">' + (isNew ? "NEW! 獲得！" : got ? "GET!" : "未獲得") +
        '</span></button>';
    }).join("") + '</div>' +
    ctx.ptm.ptmRainbowProgressHtml(rainbowInfo) + '</div>';
};

ctx.ptm.ptmSyncSaveFields = function ptmSyncSaveFields() { // 旧フィールドとも同期してホーム表示を保つ
  ctx.save.saveData.ptmBestFloor = ctx.ptm.ptmBestFloor();
  ctx.save.saveData.ptmDeepest = ctx.save.saveData.ptmBestFloor > 0 ? ctx.save.saveData.ptmBestFloor : null;
  ctx.save.saveData.awakeningCrystals = ctx.ptm.ptmCrystals();
  ctx.save.saveData.awakeningMaterials = ctx.save.saveData.awakeningCrystals;
  ctx.save.saveData.ptmMaxFloor = Math.max(
    Math.floor(ctx.save.saveData.ptmMaxFloor) || 0,
    ctx.save.saveData.ptmBestFloor);
};

ctx.ptm.ptmSubParties = function ptmSubParties() {
  if (!Array.isArray(ctx.save.saveData.ptmSubParties) || ctx.save.saveData.ptmSubParties.length !== 3) {
    ctx.save.saveData.ptmSubParties = [0, 1, 2].map(function () {
      return { mode: "npc", ids: [null, null, null, null, null],
               tactic: "balance", name: "" };
    });
  }
  return ctx.save.saveData.ptmSubParties;
};

/* 控え編成の正規化：未所持・1Pや他チームとの重複は空枠へ戻す。
   Ver.-57：options.autoRefill 指定時（編成画面で枠切替／保存により
   1Pが変わった時だけ）は、1Pと重複して外れた控え編成モードの枠を
   未使用所持キャラの実効ATK降順で自動補充する（AIはATKのみ有効）。
   元々空きだった枠・未所持・控え同士の重複は従来通り空枠のまま。
   NPCモードのチームは触らない（補充候補からも既存IDを除外して
   後段の通常正規化で空枠化されないようにする）。
   戻り値 { refilled, emptied } で呼び出し側がトースト通知する */
ctx.ptm.ptmNormalizeSubParties = function ptmNormalizeSubParties(options) {
  var autoRefill = !!(options && options.autoRefill);
  var subs = ctx.ptm.ptmSubParties(), used = {}, mainUsed = {};
  ctx.save.PARTY_IDS.forEach(function (id) {
    if (id) { used[id] = true; mainUsed[id] = true; }
  });
  var refillSlots = [];
  subs.forEach(function (sub, teamIdx) {
    if (sub.mode !== "sub") sub.mode = "npc";
    if (!ctx.ptm.PTM_TACTICS[sub.tactic]) sub.tactic = "balance";
    sub.name = typeof sub.name === "string" ? sub.name.trim().slice(0, 12) : "";
    if (!Array.isArray(sub.ids)) sub.ids = [null, null, null, null, null];
    sub.ids = sub.ids.slice(0, 5);
    while (sub.ids.length < 5) sub.ids.push(null);
    if (autoRefill && sub.mode !== "sub") {
      /* NPCチームは一切書き換えない。ただし保持IDは使用中として
         数え、補充候補が後で重複扱いにならないようにする */
      sub.ids.forEach(function (id) { if (id) used[id] = true; });
      return;
    }
    sub.ids = sub.ids.map(function (id, slotIdx) {
      if (!id || !ctx.save.MONSTERS[id] || !ctx.save.isOwned(id)) return null;
      if (used[id]) {
        if (autoRefill && mainUsed[id]) {
          refillSlots.push({ teamIdx: teamIdx, slotIdx: slotIdx });
        }
        return null;
      }
      used[id] = true;
      return id;
    });
  });
  var result = { refilled: 0, emptied: 0 };
  if (!autoRefill || !refillSlots.length) return result;
  var candidates = Object.keys(ctx.save.MONSTERS).filter(function (id) {
    return ctx.save.isOwned(id) && !used[id];
  }).sort(function (a, b) {
    return (ctx.save.effAtk(ctx.save.MONSTERS[b]) -
            ctx.save.effAtk(ctx.save.MONSTERS[a])) ||
      (ctx.save.effHp(ctx.save.MONSTERS[b]) -
       ctx.save.effHp(ctx.save.MONSTERS[a])) ||
      (a < b ? -1 : a > b ? 1 : 0);
  });
  refillSlots.forEach(function (slot) {
    var next = candidates.shift();
    if (next) {
      subs[slot.teamIdx].ids[slot.slotIdx] = next;
      used[next] = true;
      result.refilled++;
    } else {
      result.emptied++; // 未使用所持が足りない枠だけ空枠（重複は作らない）
    }
  });
  return result;
};

ctx.ptm.ptmTeamIds = function ptmTeamIds(teamIdx) { // 0=1P / 1〜3=2P〜4P
  if (teamIdx === 0) return ctx.save.PARTY_IDS.slice();
  var sub = ctx.ptm.ptmSubParties()[teamIdx - 1];
  if (sub.mode === "sub") return sub.ids.filter(Boolean);
  return ctx.ptm.PTM_NPC_TEAMS[teamIdx - 1].ids.slice();
};

/* 共通相棒プロフィール（Ver.-126）：塔2P/3P/4Pは
   ALLY_TEAM_PROFILES[0/1/2]＝colette／ares／mira に対応。
   取得口は検証オーバーライド対応の effectiveAllyProfile に
   一本化し、未定義時は resolveAllyProfile へフォールバック */
ctx.ptm.ptmAllyProfile = function ptmAllyProfile(teamIdx) {
  var def = (D.ALLY_TEAM_PROFILES || [])[teamIdx - 1];
  if (!def) return null;
  if (ctx.ui && typeof ctx.ui.effectiveAllyProfile === "function") {
    return ctx.ui.effectiveAllyProfile(def.id);
  }
  return ctx.save.resolveAllyProfile(def.id);
};

ctx.ptm.ptmTeamName = function ptmTeamName(teamIdx) {
  if (teamIdx === 0) return ctx.save.profile.name + "隊";
  var sub = ctx.ptm.ptmSubParties()[teamIdx - 1];
  if (sub.mode !== "sub") {
    /* NPC相棒モード：共通プロフィールの teamName が正
       （旧 ptmSubParties.name より優先。移行済みセーブ救済は
       sanitizeSaveData 側。Ver.-126） */
    var prof = ctx.ptm.ptmAllyProfile(teamIdx);
    if (prof) return prof.teamName;
    return ctx.ptm.PTM_NPC_TEAMS[teamIdx - 1].name;
  }
  /* 控え編成モードは現行維持：保存名→「控えNP隊」 */
  if (sub.name) return sub.name;
  return "控え" + (teamIdx + 1) + "P隊";
};

ctx.ptm.ptmDefaultTeamName = function ptmDefaultTeamName(teamIdx) {
  var sub = ctx.ptm.ptmSubParties()[teamIdx - 1];
  if (sub.mode === "sub") return "控え" + (teamIdx + 1) + "P隊";
  var prof = ctx.ptm.ptmAllyProfile(teamIdx);
  return prof ? prof.defaultTeamName
    : ctx.ptm.PTM_NPC_TEAMS[teamIdx - 1].name;
};

/* チームのリーダー顔アイコン（金縁丸枠 .ptm-face 維持・
   .m-slot 不使用 5.29）。1P=メイン編成リーダー、控え編成=
   その編成1枠目、NPC相棒=共通プロフィールの faceImage／
   facePos／faceScale（2Pコレット隊は colette_sensei.webp へ
   統一、3P/4Pはカスタムアイコン自動反映。Ver.-126） */
ctx.ptm.ptmTeamFaceHtml = function ptmTeamFaceHtml(teamIdx) {
  var src, style;
  if (teamIdx > 0) {
    var sub = ctx.ptm.ptmSubParties()[teamIdx - 1];
    if (sub.mode !== "sub") {
      var prof = ctx.ptm.ptmAllyProfile(teamIdx);
      if (prof && prof.faceImage) {
        return '<span class="ptm-face"><img draggable="false" src="' +
          prof.faceImage + '" alt="" decoding="async" style="' +
          "object-position:" + prof.facePos +
          ";transform:scale(" + prof.faceScale +
          ");transform-origin:" + prof.facePos + '"></span>';
      }
    }
  }
  var ids = ctx.ptm.ptmTeamIds(teamIdx);
  /* 1Pのリーダーは party[leaderIndex]（Ver.-51）。控え／NPCは先頭 */
  var leaderId = teamIdx === 0 ? ids[ctx.save.leaderIndex()] : ids[0];
  var mon = ctx.save.MONSTERS[leaderId] || ctx.save.leaderMonster();
  src = ctx.save.monsterArt(mon);
  style = mon.artPos
    ? "object-position:" + mon.artPos + ";transform:scale(" + mon.artScale +
      ");transform-origin:" + mon.artPos
    : "transform:scale(2.35);transform-origin:50% 40%";
  return '<span class="ptm-face"><img draggable="false" src="' + src + '" alt="" decoding="async"' +
    ' style="' + style + '"></span>';
};

ctx.ptm.ptmFmtTime = function ptmFmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  var m = Math.floor(sec / 60), s = sec % 60;
  return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
};

ctx.ptm.ptmGimmickForFloor = function ptmGimmickForFloor(floor) {
  // 強制ギミックテスト中はB1Fから全フロアで指定ギミックを発動
  if (ctx.state.ptmRun && ctx.state.ptmRun.forceGimmick) return ctx.state.ptmRun.forceGimmick;
  if (floor % 3 !== 0) return null;
  return ["bomb", "magma", "wave"][(floor / 3 - 1) % 3];
};

ctx.ptm.ptmGimmickKind = function ptmGimmickKind() {
  return (ctx.state.ptmRun && ctx.state.ptmRun.inBattle) ? ctx.state.ptmRun.gimmick : null;
};

ctx.ptm.isInBattle = function isInBattle() {
  return !!(ctx.state.ptmRun && ctx.state.ptmRun.inBattle);
};

ctx.ptm.ptmRewardMult = function ptmRewardMult() { // 3の倍数フロアは宝箱・撃破コイン報酬1.3倍
  return (ctx.state.ptmRun && ctx.state.ptmRun.gimmick) ? 1.3 : 1;
};

ctx.ptm.gimmickMagmaActive = function gimmickMagmaActive() { return ctx.save.isArea3() || ctx.ptm.ptmGimmickKind() === "magma"; };

ctx.ptm.gimmickSwellActive = function gimmickSwellActive() { return ctx.save.isArea2() || ctx.ptm.ptmGimmickKind() === "wave"; };

ctx.ptm.ptmBombParams = function ptmBombParams() {
  var f = ctx.state.ptmRun ? ctx.state.ptmRun.floor : 1;
  return { fuse: Math.max(7.5, 10.5 - f * 0.25), max: f >= 9 ? 2 : 1,
           defuseDmg: Math.round(500 * Math.pow(1.22, f - 1)),
           interval: Math.max(6, 15 - f) };
};

ctx.ptm.ptmMagmaParams = function ptmMagmaParams() {
  var f = ctx.state.ptmRun ? ctx.state.ptmRun.floor : 1;
  return { fuse: Math.max(7.5, 10.5 - f * 0.25), max: f >= 9 ? 2 : 1,
           burstDmg: Math.round(620 * Math.pow(1.22, f - 1)),
           interval: Math.max(6, 15 - f) };
};

ctx.ptm.ptmHideScreens = function ptmHideScreens() {
  ["ptmLobbyScreen", "ptmMapScreen", "ptmResultScreen"].forEach(function (id) {
    document.getElementById(id).classList.remove("show");
  });
};

/* ===== ロビー ===== */
ctx.ptm.openPtmLobby = function openPtmLobby() {
  if (!ctx.ptm.ptmUnlocked()) { // RANK 10未満は閲覧モードでランキングを開く（Ver.1.3 案A）
    ctx.audio.ensureAudio(true);
    ctx.battle.showBallToast(
      "エリア4初級クリアで古龍の塔が解放されます！まずはランキングをチェック！", "blue", 2800);
    if (ctx.ui && typeof ctx.ui.openTowerRankingModal === "function") {
      ctx.ui.openTowerRankingModal({ lockedView: true });
    }
    return;
  }
  /* 既存セーブで到達済みだが未受取の報酬をここで付与。
     PTMチュートリアル再体験中はセーブ非破壊のため付与を保留し、
     通常のロビー入場時に改めて付与する（Ver.-54） */
  ctx.state.ptmLobbyRainbowGrant = null;
  if (!(ctx.state.ptmTutorial && ctx.state.ptmTutorial.replay)) {
    var reachedFloor = Math.max(ctx.ptm.ptmBestFloor(),
      Math.floor(ctx.save.saveData.ptmMaxFloor) || 0);
    ctx.ptm.ptmClaimFloorRewards(reachedFloor);
    /* 既存セーブの未受取龍玉実績も同じ経路で一括付与する */
    var rainbowGrant = ctx.ptm.ptmClaimRainbowRewards(reachedFloor);
    if (rainbowGrant.coins) ctx.state.ptmLobbyRainbowGrant = rainbowGrant;
  }
  ctx.audio.ensureAudio(true);
  ctx.audio.enterMenuBgm(); // ロビーはメニュー曲を継続
  ctx.ptm.preloadPtmBg();
  ctx.ptm.ptmPreloadAngryColette();
  ctx.ptm.ptmNormalizeSubParties();
  ctx.ui.closePartyGachaScreens();
  document.getElementById("homeScreen").classList.remove("show");
  document.getElementById("missionScreen").classList.remove("show");
  document.getElementById("resultScreen").classList.remove("show");
  ctx.ptm.ptmHideScreens();
  document.getElementById("ptmLobbyScreen").classList.add("show");
  ctx.state.screen = "ptmLobby";
  ctx.state.openingActive = true; // メニュー系画面の間は投入・スキルをロック
  ctx.ptm.renderPtmLobby();
  ctx.ui.setBottomNav(true, "ptm");
  ctx.battle.syncBattleLoop(); // ロビー表示中は描画ループ完全停止
  /* PTMチュートリアル（Ver.-54）：ホームから来たらフェーズ2開始、
     未視聴で直接入ってもフェーズ2から、編成等から戻ったら再開 */
  if (typeof ctx.ui.ptmTutorialOnLobby === "function") {
    ctx.ui.ptmTutorialOnLobby();
  }
};

ctx.ptm.ptmSlotHtml = function ptmSlotHtml(id, teamIdx, slotIdx, editable) {
  if (!id) {
    return '<button type="button" class="ptm-slot" data-ptm-slot="' + teamIdx + ":" + slotIdx +
      '"' + (editable ? "" : " disabled") + ' aria-label="空き枠">' +
      '<span class="ptm-slot-empty">＋</span></button>';
  }
  var mon = ctx.save.MONSTERS[id];
  /* タップで共通詳細。控え編成の入替は右上＋バッジから（Ver.-37） */
  return '<button type="button" class="ptm-slot" data-ptm-slot="' + teamIdx + ":" + slotIdx +
    '" data-mon-detail="' + id + '" aria-label="' + mon.name +
    '。タップで詳細' + (editable ? '、＋で入替' : "") + '">' +
    ctx.ui.monCardHtml(mon, ctx.ui.monCompactFootHtml(mon), true) +
    (teamIdx === 0 && slotIdx === ctx.save.leaderIndex()
      ? '<span class="ptm-leader-badge" aria-hidden="true">★</span>' : "") +
    (editable ? '<span class="ptm-slot-plus" aria-hidden="true">＋</span>' : "") + "</button>";
};

ctx.ptm.renderPtmLobby = function renderPtmLobby() {
  ctx.ptm.ptmNormalizeSubParties();
  /* テスト検証スイッチの状態をロビー表示へ反映（制限時間・ギミック） */
  var rulesEl = document.getElementById("ptmRules");
  if (rulesEl) {
    rulesEl.innerHTML = "毎回 <b>1F</b> からスタート！ 制限時間 <b>" +
      (ctx.state.ptmTest60 ? "1:00（60秒テスト）" : "3:00") +
      "</b> 内にどこまで高く登れるか挑戦しよう！<br>" +
      "仲間AI3チームと12マスの部屋を同時探索。門番を倒して上り階段を見つけよう（<b>" +
      (ctx.state.ptmForceGimmick
        ? "強制ギミック：" + ctx.ptm.PTM_GIMMICK_INFO[ctx.state.ptmForceGimmick].label + "（1Fから発動）"
        : "3フロアごとにギミック発動") +
      "）。スタミナ消費なし・何度でも挑戦可能。<br>" +
      "💎<b>覚醒の結晶</b>は古龍の塔専用：敵全滅後はプッシャーが自動で押し出し、手前へ落ちれば回収（横落ちはロスト／急ぐ時は「残りを諦めて次へ」で切り上げ可）＋" +
      "フロア確定 <b>1-2F:2個／3-5F:3個／6F以降:4個</b>（3の倍数階は1.3倍・切り上げ）。<br>" +
      "スキルBOXは全階層の部屋にランダムレーンで1個。落ちたレーンの仲間だけ溜まり、個別ストックと力の泉は上の階へも引き継ぎます。" +
      (ctx.state.ptmTest60 ? "<br>※60秒テスト中は自己ベスト（最高到達記録）は更新されません。" : "");
    var rewardsEl = document.getElementById("ptmLobbyRewards");
    if (rewardsEl) {
      rewardsEl.innerHTML = ctx.ptm.ptmFloorRewardCardsHtml(null,
        ctx.state.ptmLobbyRainbowGrant);
    }
  }
  var startBtn = document.getElementById("ptmStartBtn");
  if (startBtn) {
    startBtn.innerHTML = "1Fから出撃！<small>制限時間 " +
      (ctx.state.ptmTest60 ? "1:00（テスト）" : "3:00") + " ／ 古龍の塔</small>";
  }
  var best = ctx.ptm.ptmBestFloor();
  document.getElementById("ptmLobbyBest").textContent = best ? best + "F" : "--F";
  var wallet = document.getElementById("ptmLobbyWallet");
  if (wallet) wallet.innerHTML =
    "<span>🪙 銀コイン <b>" + ctx.battle.fmtNum(ctx.save.profile.coins) + "</b></span>" +
    "<span>💎 覚醒の結晶 <b>" + ctx.battle.fmtNum(ctx.ptm.ptmCrystals()) + "</b></span>" +
    "<span>＋覚醒へ ›</span>";
  var subs = ctx.ptm.ptmSubParties();
  /* トレハン重複注意（Ver.-54）：宝箱UPは1隊分のみ有効なため、
     2隊以上が選択中なら該当チームのガイドへ注意を出す */
  var treasureCount = subs.filter(function (sub) {
    return sub.tactic === "treasure";
  }).length;
  var html = "";
  for (var t = 0; t < 4; t++) {
    var ids = ctx.ptm.ptmTeamIds(t);
    var totals = ctx.save.partyTotals(ids);
    var isSub = t > 0 && subs[t - 1].mode === "sub";
    /* 編集導線（Ver.-126）：NPC 2Pコレット隊（locked）は✎を
       DOMに出力しない。NPC 3P/4Pは共通脱<input>相棒カスタム
       モーダル、控え編成は従来どおり #ptmNameModal を開く */
    var nameHtml;
    if (t === 0 || (t === 1 && !isSub)) {
      nameHtml = '<span class="ptm-team-name">' +
        ctx.ui.escapeHtmlText(ctx.ptm.ptmTeamName(t)) + "</span>";
    } else if (!isSub) {
      nameHtml = '<button type="button" class="ptm-team-name-btn" data-ptm-ally="' + t +
        '" aria-label="' + (t + 1) + 'P相棒の名前・アイコンを変更"><span class="tn-text">' +
        ctx.ui.escapeHtmlText(ctx.ptm.ptmTeamName(t)) +
        '</span><span class="tn-pen" aria-hidden="true">✎</span></button>';
    } else {
      nameHtml = '<button type="button" class="ptm-team-name-btn" data-ptm-name="' + t +
        '" aria-label="' + (t + 1) + 'Pチーム名を変更"><span class="tn-text">' +
        ctx.ui.escapeHtmlText(ctx.ptm.ptmTeamName(t)) +
        '</span><span class="tn-pen" aria-hidden="true">✎</span></button>';
    }
    html += '<div class="ptm-team"><div class="ptm-team-head">' +
      '<span class="ptm-p-badge ptm-p' + (t + 1) + '">' + (t + 1) + 'P</span>' +
      nameHtml +
      /* 1PはHP引き継ぎが重要なので現状維持。AIチームは死亡判定が
         なくHPを使わないため攻撃主役表記へ（Ver.-54） */
      (t === 0
        ? '<span class="ptm-team-atk">HP ' + ctx.battle.fmtNum(totals.hp) +
          "／攻撃 " + ctx.battle.fmtNum(totals.atk) + "</span>"
        : '<span class="ptm-team-atk ai">ATK ' + ctx.battle.fmtNum(totals.atk) +
          "（探索・援護）</span>");
    if (t === 0) {
      html += '<button type="button" class="ptm-party-link" id="ptmLobbyPartyBtn">編成へ</button>';
    } else {
      html += '<button type="button" class="ptm-mode-btn' + (isSub ? " sub" : "") +
        '" data-ptm-mode="' + t + '">' + (isSub ? "控え編成" : "NPC") + " 切替</button>";
    }
    html += '</div><div class="ptm-slots">';
    for (var s = 0; s < 5; s++) {
      var slotId = t === 0 ? ctx.save.PARTY_IDS[s]
        : isSub ? subs[t - 1].ids[s] : ctx.ptm.PTM_NPC_TEAMS[t - 1].ids[s];
      html += ctx.ptm.ptmSlotHtml(slotId, t, s, isSub);
    }
    html += "</div>";
    if (t > 0) {
      html += '<div class="ptm-tactics" role="group" aria-label="作戦">';
      Object.keys(ctx.ptm.PTM_TACTICS).forEach(function (key) {
        var tac = ctx.ptm.PTM_TACTICS[key];
        html += '<button type="button" class="ptm-tactic' +
          (subs[t - 1].tactic === key ? " on" : "") + '" data-ptm-tactic="' + t + ":" + key +
          '" aria-pressed="' + (subs[t - 1].tactic === key) + '">' + tac.label +
          "<small>" + tac.sub + "</small></button>";
      });
      html += "</div>";
      /* 選択中作戦の1行ガイド（Ver.-54）。作戦切替は再描画で即更新 */
      html += '<div class="ptm-tactic-guide">' +
        ctx.ui.escapeHtmlText(
          ctx.ptm.PTM_TACTIC_GUIDES[subs[t - 1].tactic] || "") +
        (subs[t - 1].tactic === "treasure" && treasureCount >= 2
          ? '<span class="ptm-tactic-warn">※トレハン重複中（宝箱UP効果は1隊分のみ有効）</span>'
          : "") + "</div>";
    } else {
      html += '<div class="ptm-lobby-note" style="text-align:left;margin-top:6px">' +
        "自分が操作するメイン編成（L1〜L5）。HPは部屋をまたいで引き継ぎます。</div>";
    }
    html += "</div>";
  }
  document.getElementById("ptmLobbyTeams").innerHTML = html;
  var partyBtn = document.getElementById("ptmLobbyPartyBtn");
  if (partyBtn) partyBtn.addEventListener("click", function () {
    ctx.ui.openPartyScreen("ptmLobby");
  });
  /* 作戦切替等の再描画後もチュートリアル枠を対象へ追従させる */
  if (typeof ctx.ui.ptmTutorialRefresh === "function") {
    ctx.ui.ptmTutorialRefresh();
  }
};

ctx.ptm.openPtmPicker = function openPtmPicker(teamIdx, slotIdx) {
  ctx.state.ptmPickerTeam = teamIdx; ctx.state.ptmPickerSlot = slotIdx;
  document.getElementById("ptmPickerTitle").textContent =
    ctx.ptm.ptmTeamName(teamIdx) + " 枠" + (slotIdx + 1) + " のモンスター";
  var usedBy = {};
  ctx.save.PARTY_IDS.forEach(function (id) { usedBy[id] = "1P出撃中"; });
  ctx.ptm.ptmSubParties().forEach(function (sub, i) {
    if (sub.mode !== "sub") return;
    sub.ids.forEach(function (id, s) {
      if (!id) return;
      if (i + 1 === teamIdx && s === slotIdx) return; // 自分の枠は選択可
      usedBy[id] = (i + 1 === teamIdx) ? "編成中" : "他チーム出撃中";
    });
  });
  var rarityOrder = { SSR: 0, SR: 1, R: 2, N: 3 };
  var ids = Object.keys(ctx.save.MONSTERS).filter(ctx.save.isOwned).sort(function (a, b) {
    return (rarityOrder[ctx.save.MONSTERS[a].rarity] - rarityOrder[ctx.save.MONSTERS[b].rarity]) ||
      (ctx.save.effAtk(ctx.save.MONSTERS[b]) - ctx.save.effAtk(ctx.save.MONSTERS[a]));
  });
  document.getElementById("ptmPickerGrid").innerHTML = ids.map(function (id) {
    var mon = ctx.save.MONSTERS[id], tag = usedBy[id];
    return '<button type="button" class="ptm-pick" data-ptm-pick="' + id + '"' +
      (tag ? " disabled" : "") + ' aria-label="' + mon.name + (tag ? "（" + tag + "）" : "") + '">' +
      ctx.ui.monCardHtml(mon, ctx.ui.monFootHtml(mon)) +
      (tag ? '<span class="pick-tag">' + tag + "</span>" : "") + "</button>";
  }).join("");
  document.getElementById("ptmPickerModal").classList.add("open");
};

ctx.ptm.closePtmPicker = function closePtmPicker() {
  document.getElementById("ptmPickerModal").classList.remove("open");
  ctx.state.ptmPickerTeam = -1; ctx.state.ptmPickerSlot = -1;
};

ctx.ptm.openPtmNameEditor = function openPtmNameEditor(teamIdx) {
  ctx.state.ptmNameTeam = teamIdx;
  document.getElementById("ptmNameTitle").textContent =
    (teamIdx + 1) + "P チーム名を変更";
  var input = document.getElementById("ptmNameInput");
  input.value = ctx.ptm.ptmTeamName(teamIdx);
  input.placeholder = ctx.ptm.ptmDefaultTeamName(teamIdx);
  document.getElementById("ptmNameModal").classList.add("open");
  setTimeout(function () { input.focus(); input.select(); }, 60);
};

ctx.ptm.closePtmNameEditor = function closePtmNameEditor() {
  document.getElementById("ptmNameModal").classList.remove("open");
  ctx.state.ptmNameTeam = -1;
};

ctx.ptm.savePtmTeamName = function savePtmTeamName(name) {
  if (ctx.state.ptmNameTeam < 1) return;
  ctx.ptm.ptmSubParties()[ctx.state.ptmNameTeam - 1].name =
    (name || "").trim().slice(0, 12); // 空欄＝初期名に戻す
  ctx.save.persistSave();
  ctx.ptm.closePtmNameEditor();
  ctx.ptm.renderPtmLobby();
};

ctx.ptm.openPtmConfirm = function openPtmConfirm(title, text, okLabel, cb) {
  document.getElementById("ptmConfirmTitle").textContent = title;
  document.getElementById("ptmConfirmText").innerHTML = text;
  document.getElementById("ptmConfirmOk").textContent = okLabel || "OK";
  ctx.state.ptmConfirmCb = cb;
  document.getElementById("ptmConfirmModal").classList.add("open");
};

ctx.ptm.closePtmConfirm = function closePtmConfirm() {
  document.getElementById("ptmConfirmModal").classList.remove("open");
  ctx.state.ptmConfirmCb = null;
};

ctx.ptm.ptmModalOpen = function ptmModalOpen() {
  var allyPanel = document.getElementById("allyCustomPanel");
  return ctx.ui.isMenuModalOpen() ||
    !!(allyPanel && !allyPanel.hidden) ||
    document.getElementById("ptmConfirmModal").classList.contains("open") ||
    document.getElementById("ptmPickerModal").classList.contains("open") ||
    document.getElementById("ptmNameModal").classList.contains("open") ||
    document.getElementById("ptmSleepModal").classList.contains("open");
};

/* ===== 出撃・フロア生成 ===== */
ctx.ptm.ptmStartRun = function ptmStartRun() {
  if (!ctx.ptm.ptmUnlocked()) return; // RANK 10未満ガード
  ctx.audio.ensureAudio(true);
  ctx.ptm.ptmNormalizeSubParties();
  for (var t = 1; t < 4; t++) {
    var sub = ctx.ptm.ptmSubParties()[t - 1];
    if (sub.mode === "sub" && !sub.ids.some(Boolean)) {
      ctx.battle.showBallToast(ctx.ptm.ptmTeamName(t) + "の控え編成が空です。NPCに戻すか編成してください",
        "blue", 2600);
      return;
    }
  }
  ctx.ptm.preloadPtmBg();
  ctx.ptm.ptmPreloadAngryColette();
  var teams = [0, 1, 2, 3].map(function (i) {
    var ids = ctx.ptm.ptmTeamIds(i);
    return { idx: i, name: ctx.ptm.ptmTeamName(i), ids: ids,
             faceHtml: ctx.ptm.ptmTeamFaceHtml(i),
             tactic: i === 0 ? null : ctx.ptm.ptmSubParties()[i - 1].tactic,
             atk: ctx.save.partyTotals(ids).atk,
             state: "idle", room: -1, remain: 0, total: 1, waitT: 0,
             stats: { rooms: 0, chests: 0, supports: 0, gatekeepers: 0 } };
  });
  ctx.state.ptmRun = {
    floor: 1, maxFloor: 1,
    timeLeft: ctx.state.ptmTest60 ? 60 : 180, // 60秒テスト／通常3:00（Ver.-36）
    test60: ctx.state.ptmTest60, forceGimmick: ctx.state.ptmForceGimmick,
    hurryAt: ctx.state.ptmTest60 ? 20 : 60, // HURRY UP!! 発動の残り秒数
    coins: 0, rooms: 0, crystals: 0,
    crystalsBoard: 0, crystalsFloor: 0, crystalsAi: 0, // 結晶の内訳
    crystalLayout: null, // 現在の部屋の盤面結晶（入室時抽選）
    chestsOpened: 0, playerHp: ctx.save.PLAYER_MAX_HP, cells: [], teams: teams,
    log: [], inBattle: false, currentRoom: -1, pendingSupport: null,
    pendingPower: false, transitioning: false, finished: false,
    sortie: false, // 出撃演出中（タイマー・AI完全停止）
    finale: false,
    rewarded: false, sleepHold: false, gimmick: null,
    stockSnap: [0, 0, 0, 0, 0], chargeSnap: [0, 0, 0, 0, 0],
    atkSnap: [0, 0, 0, 0, 0], // 個別ストック・ゲージ・力の泉は階を跨いで持ち越し（Ver.-56）
    boxLane: 2, roomCollecting: false, pendingRoomClear: null,
    idleSec: 0, idleWarn1: false, idleWarn2: false, idlePausedAi: false
  };
  /* PTMチュートリアル（Ver.-54）：「準備する」で自由操作してからでも、
     直接出撃でも、出撃が確定したここでフェーズ3待ちへ繋ぐ。
     空編成で開始できなかった場合はここへ到達しない */
  if (typeof ctx.ui.ptmTutorialOnSortieStart === "function") {
    ctx.ui.ptmTutorialOnSortieStart();
  }
  ctx.ptm.ptmRestoreTimeUpText();
  ctx.ptm.ptmGenFloor(1);
  ctx.ptm.ptmStartSortie(); // 出撃演出（4隊カットイン→12マス波打ち＋READY GO）
};

ctx.ptm.ptmSortieClearTimers = function ptmSortieClearTimers() {
  if (ctx.state.ptmSortieTimerId !== null) clearInterval(ctx.state.ptmSortieTimerId);
  ctx.state.ptmSortieTimerId = null;
};

ctx.ptm.ptmSortieShowMap = function ptmSortieShowMap(wave) {
  ctx.ptm.ptmHideScreens();
  document.getElementById("ptmMapScreen").classList.add("show");
  ctx.state.screen = "ptmMap";
  ctx.state.openingActive = true;
  ctx.ui.setBottomNav(false); // マップ中は下部ナビ非表示
  ctx.audio.enterMenuBgm(); // マップはメニュー曲
  ctx.ptm.renderPtmMap();
  var grid = document.getElementById("ptmGrid");
  if (grid) {
    /* 波打ちは再描画のたびに付け直して必ず最初から再生する */
    grid.classList.remove("wave-in");
    if (wave) { void grid.offsetWidth; grid.classList.add("wave-in"); }
  }
  ctx.battle.syncBattleLoop(); // マップ表示中は描画ループ完全停止
};

ctx.ptm.ptmSortieLogs = function ptmSortieLogs() {
  if (ctx.state.ptmSortieLogged || !ctx.state.ptmRun) return;
  ctx.state.ptmSortieLogged = true;
  ctx.ptm.ptmLog("🚩全隊突入！散開して上り階段を探せ！");
  /* AI3隊それぞれ別の掛け声に書き分ける（作戦別＋同作戦が重なっても
     隊ごとに違うセリフになるよう順番でずらす） */
  var lines = {
    explore: ["階段は私が見つける！", "奥の扉から探るよ！", "マップは任せて！"],
    treasure: ["宝箱も見つけるよ！", "お宝の匂いがする！", "宝箱は私が開ける！"],
    vanguard: ["先陣は俺が切る！", "門番は私が削る！", "突っ込むぞ、続け！"],
    balance: ["援護は任せて！", "後ろは私が見てる！", "無理せず進もう！"]
  };
  var used = {};
  ctx.state.ptmRun.teams.forEach(function (team, i) {
    if (i === 0) return;
    var pool = lines[team.tactic] || lines.balance;
    var line = pool[(i - 1) % pool.length];
    if (used[line]) line = pool[(i) % pool.length];
    used[line] = true;
    ctx.ptm.ptmLog("【" + team.name + "】" + line);
  });
};

ctx.ptm.ptmFinishSortie = function ptmFinishSortie() {
  if (!ctx.state.ptmRun || !ctx.state.ptmRun.sortie) return;
  ctx.ptm.ptmSortieClearTimers();
  ctx.state.ptmSortieStep = 4;
  if (ctx.state.screen !== "ptmMap") ctx.ptm.ptmSortieShowMap(false);
  ctx.ptm.ptmSortieLogs();
  var ov = document.getElementById("ptmSortie");
  ov.classList.remove("show", "phase1", "phase2");
  ov.querySelector(".ps-logo").classList.remove("logo-on");
  ov.style.pointerEvents = "";
  var grid = document.getElementById("ptmGrid");
  if (grid) grid.classList.remove("wave-in");
  ctx.state.ptmRun.sortie = false; // GO!!／スキップの瞬間からタイマー・AI開始
  ctx.state.ptmLastTickAt = performance.now();
  ctx.ptm.renderPtmMap();
  /* PTMチュートリアル フェーズ3（Ver.-54）：スキップで出撃演出を
     終えた直後に専用停止ゲートを立ててマップ案内を開始する */
  if (typeof ctx.ui.ptmTutorialOnSortieDone === "function") {
    ctx.ui.ptmTutorialOnSortieDone();
  }
};

/* 経過時間でフェーズを進める（40ms間隔で確認。タイマーが間引かれても
   次の確認で現在時刻に合ったフェーズまで一気に進む） */
ctx.ptm.ptmSortieTick = function ptmSortieTick() {
  if (!ctx.state.ptmRun || (!ctx.state.ptmRun.sortie && ctx.state.ptmSortieStep < 6)) {
    ctx.ptm.ptmSortieClearTimers(); return;
  }
  var elapsed = performance.now() - ctx.state.ptmSortieStartAt;
  var ov = document.getElementById("ptmSortie");
  var ready = document.getElementById("ptmSortieReady");
  /* ①0.0〜1.6秒：四隅から1隊ずつ特大2×2へ順次着地（CSSアニメーション
     約0.46秒の着地ピークに合わせ、各隊の重厚決定音を鳴らす。
     1P→4Pで音程・エネルギー微増） */
  [330, 690, 1050, 1410].forEach(function (ms, i) {
    if (elapsed >= ms && ctx.state.ptmSortieSeStep <= i) {
      ctx.state.ptmSortieSeStep = i + 1;
      if (typeof ctx.audio.sortieTeamSound === "function") {
        ctx.audio.sortieTeamSound(i);
      }
    }
  });
  /* ②1.86秒：4隊勢揃いのため→MISSION START!!ドーン（表示はクラスで保証） */
  if (elapsed >= 1860 && ctx.state.ptmSortieStep < 4) {
    ctx.state.ptmSortieStep = 4;
    ov.querySelector(".ps-logo").classList.add("logo-on");
    /* 4人全員集合・出撃確定：厚いブラス和音＋サブベース＋
       シンバル風きらめきの「ジャーン！！」 */
    if (typeof ctx.audio.sortieFanfareSound === "function") {
      ctx.audio.sortieFanfareSound();
    }
  }
  /* ③2.5秒：12マス波打ち展開＋READY...のため（約0.9秒ホールド） */
  if (elapsed >= 2500 && ctx.state.ptmSortieStep < 5) {
    ctx.state.ptmSortieStep = 5;
    ctx.ptm.ptmSortieShowMap(true);
    ov.classList.remove("phase1");
    ov.classList.add("phase2");
    ready.textContent = "READY...";
    ready.className = "ps-ready";
    void ready.offsetWidth;
    ready.classList.add("pop");
    if (typeof ctx.audio.sortieReadySound === "function") ctx.audio.sortieReadySound();
  }
  /* ④3.4秒：GO!!炸裂＋AI個別掛け声ログ→探索開始。
     この瞬間からタイマー・AI探索を開始する */
  if (elapsed >= 3400 && ctx.state.ptmSortieStep < 6) {
    ctx.state.ptmSortieStep = 6;
    ready.textContent = "GO!!";
    ready.className = "ps-ready go";
    void ready.offsetWidth;
    ready.classList.add("pop");
    if (typeof ctx.audio.sortieGoSound === "function") ctx.audio.sortieGoSound();
    ctx.ptm.ptmSortieLogs();
    ov.style.pointerEvents = "none"; // GO以降はマップ操作可能
    /* PTMチュートリアル（Ver.-54）：GO!!の瞬間に専用停止ゲートを
       立て、タイマー・AIが1ミリも進まない状態で演出片付けを待つ。
       吹き出し自体はオーバーレイ消去直後（下の⑤）に出す */
    if (typeof ctx.ui.ptmTutorialOnSortieGo === "function") {
      ctx.ui.ptmTutorialOnSortieGo();
    }
    ctx.state.ptmRun.sortie = false;
    ctx.state.ptmLastTickAt = performance.now();
  }
  /* ⑤4.0秒：オーバーレイを片付けて演出終了 */
  if (elapsed >= 4000 && ctx.state.ptmSortieStep < 7) {
    ctx.state.ptmSortieStep = 7;
    ctx.ptm.ptmSortieClearTimers();
    ov.classList.remove("show", "phase1", "phase2");
    ov.querySelector(".ps-logo").classList.remove("logo-on");
    ov.style.pointerEvents = "";
    var grid = document.getElementById("ptmGrid");
    if (grid) grid.classList.remove("wave-in");
    /* PTMチュートリアル フェーズ3開始（Ver.-54） */
    if (typeof ctx.ui.ptmTutorialOnSortieDone === "function") {
      ctx.ui.ptmTutorialOnSortieDone();
    }
  }
};

ctx.ptm.ptmStartSortie = function ptmStartSortie() {
  var run = ctx.state.ptmRun;
  if (!run) return;
  run.sortie = true;
  ctx.state.ptmSortieSeStep = 0;
  ctx.state.ptmSortieLogged = false;
  ctx.ptm.ptmSortieClearTimers();
  ctx.state.ptmSortieStep = 0;
ctx.state.ptmSortieSeStep = 0; // 4隊登場SEの発火済み数（1P〜4P）
  var ov = document.getElementById("ptmSortie");
  document.getElementById("ptmSortieTeams").innerHTML =
    run.teams.map(function (team, i) {
      return '<div class="ps-team ps-c' + (i + 1) + '">' +
        (team.faceHtml || ctx.ptm.ptmTeamFaceHtml(i)) +
        '<span class="ptm-p-badge ptm-p' + (i + 1) + '">' + (i + 1) + 'P</span>' +
        '<span class="ps-name">' + ctx.ui.escapeHtmlText(team.name) +
        "<small>" + (i === 0 ? "PLAYER" : "AI TEAM") + "</small></span></div>";
    }).join("");
  var ready = document.getElementById("ptmSortieReady");
  ready.textContent = "READY...";
  ready.className = "ps-ready";
  ov.style.pointerEvents = "";
  /* 前回の演出クラスが残っていてもアニメーションを最初から再生する */
  ov.classList.remove("show", "phase1", "phase2");
  ov.querySelector(".ps-logo").classList.remove("logo-on");
  void ov.offsetWidth;
  ov.classList.add("show", "phase1");
  /* 1P登場SEは着地ピーク（約330ms）にptmSortieTick側で鳴らす */
  ctx.state.ptmSortieStartAt = performance.now();
  ctx.state.ptmSortieTimerId = setInterval(ctx.ptm.ptmSortieTick, 40);
};

ctx.ptm.ptmGenFloor = function ptmGenFloor(floor) {
  var run = ctx.state.ptmRun;
  run.floor = floor;
  run.maxFloor = Math.max(run.maxFloor, floor);
  run.gimmick = ctx.ptm.ptmGimmickForFloor(floor);
  var treasureTeams = run.teams.filter(function (t) {
    return t.tactic === "treasure";
  }).length;
  var chestRooms = 2 + (Math.random() < 0.45 + (treasureTeams ? 0.20 : 0) ? 1 : 0);
  var specialRooms = 1 + (Math.random() < 0.5 ? 1 : 0);
  var types = ["boss"];
  for (var i = 0; i < chestRooms; i++) types.push("chest");
  for (var j = 0; j < specialRooms; j++) types.push("special");
  while (types.length < 12) types.push("normal");
  for (var k = types.length - 1; k > 0; k--) { // シャッフル
    var r = Math.floor(Math.random() * (k + 1));
    var tmp = types[k]; types[k] = types[r]; types[r] = tmp;
  }
  var rareAssigned = false;
  var specialKinds = ["clock", "power", "heal"];
  run.cells = types.map(function (type) {
    var cell = { type: type, state: "unknown", aiTeam: -1, bossFrac: 1,
                 bossRevealed: false,
                 rare: false, special: null };
    if (type === "chest" && !rareAssigned) { cell.rare = true; rareAssigned = true; }
    if (type === "special") {
      cell.special = specialKinds[Math.floor(Math.random() * 3)];
    }
    return cell;
  });
  run.teams.forEach(function (team, i) {
    if (i === 0) return;
    team.state = "idle"; team.room = -1; team.remain = 0;
    team.waitT = 0.6 + i * 0.9; // 出遅れを少しずらして同時進行感を出す
  });
};

ctx.ptm.ptmLog = function ptmLog(text, alert) {
  if (!ctx.state.ptmRun) return;
  ctx.state.ptmRun.log.push(alert === "crystal" ? { text: text, crystal: true }
    : alert ? { text: text, alert: true } : text);
  if (ctx.state.ptmRun.log.length > 30) ctx.state.ptmRun.log.shift();
  ctx.ptm.renderPtmLog();
};

ctx.ptm.renderPtmLog = function renderPtmLog() {
  var el = document.getElementById("ptmLog");
  if (!el || !ctx.state.ptmRun) return;
  var lines = ctx.state.ptmRun.log.slice(-3);
  el.innerHTML = lines.map(function (line, i) {
    var isAlert = typeof line === "object" && line.alert;
    var isCrystal = typeof line === "object" && line.crystal;
    var text = typeof line === "object" ? line.text : line;
    var cls = i === lines.length - 1 ? "lg-new" : i === 0 && lines.length === 3 ? "lg-dim" : "";
    if (isAlert) cls += (cls ? " " : "") + "lg-alert";
    if (isCrystal) cls += (cls ? " " : "") + "lg-crystal";
    return '<div class="' + cls + '">' + ctx.ui.escapeHtmlText(text) + "</div>";
  }).join("");
};

/* 門番交戦の共通計算：AI進捗に比例して残りHPが100%→70%
   （露払い作戦は55%）へリアルタイムに減る */
ctx.ptm.ptmBossCut = function ptmBossCut(team) { return team.tactic === "vanguard" ? 0.45 : 0.30; };

ctx.ptm.ptmAiProgress = function ptmAiProgress(team) {
  if (!team || !(team.total > 0)) return 0;
  return Math.max(0, Math.min(1, 1 - team.remain / team.total));
};

ctx.ptm.ptmAiBossFrac = function ptmAiBossFrac(team, cell) {
  return Math.min(cell.bossFrac, 1 - ctx.ptm.ptmBossCut(team) * ctx.ptm.ptmAiProgress(team));
};

ctx.ptm.ptmIsBossFight = function ptmIsBossFight(team) {
  if (!ctx.state.ptmRun || !team || team.state !== "explore" || team.room < 0) return false;
  var cell = ctx.state.ptmRun.cells[team.room];
  return !!(cell && cell.state === "ai" && cell.type === "boss" && cell.bossRevealed);
};

ctx.ptm.ptmCellHtml = function ptmCellHtml(cell, idx) {
  var num = '<span class="pc-num">' + (idx + 1) + "</span>";
  var cls = "ptm-cell", bg = ctx.ptm.PTM_BOX_IMG.closed, inner = "";
  var label = "", labelCls = "pc-label", labelAttrs = "", ariaLabel = "";
  if (cell.state === "unknown") {
    cls += " unknown";
    inner = '<span class="pc-q" aria-hidden="true">？</span>';
    label = "未探索";
  } else if (cell.state === "ai") {
    cls += " ai";
    var team = ctx.state.ptmRun.teams[cell.aiTeam];
    if (cell.type === "boss" && cell.bossRevealed) {
      /* 門番交戦中：竜紋扉＋バッジ＋リアルタイム残りHPバー */
      cls += " boss-fight"; bg = ctx.ptm.PTM_BOX_IMG.boss;
      var fightHpPct = Math.round(ctx.ptm.ptmAiBossFrac(team, cell) * 100);
      inner = '<span class="pc-boss-badge">門番交戦中!!</span>' +
        '<span class="pc-face-wrap">' +
        (team.faceHtml || ctx.ptm.ptmTeamFaceHtml(cell.aiTeam)) + "</span>" +
        '<span class="pc-swords" aria-hidden="true">⚔</span>' +
        '<span class="pc-hpbar"><i data-ptm-boss-hp="' + idx +
        '" style="width:' + fightHpPct + '%"></i></span>';
      label = team.name + " HP " + fightHpPct + "%";
      labelAttrs = ' data-ptm-boss-label="' + idx + '"';
      ariaLabel = (idx + 1) + "番 門番交戦中 " + label;
    } else {
      inner = '<span class="pc-face-wrap">' +
        (team.faceHtml || ctx.ptm.ptmTeamFaceHtml(cell.aiTeam)) + "</span>" +
        '<span class="pc-swords" aria-hidden="true">⚔</span>' +
        '<span class="pc-gauge"><i data-ptm-gauge="' + idx + '"></i></span>';
      label = team.name + " 挑戦中";
    }
  } else if (cell.state === "bossFound") {
    cls += " boss-found"; bg = ctx.ptm.PTM_BOX_IMG.boss;
    var hpPct = Math.round(cell.bossFrac * 100);
    inner = '<span class="pc-ribbon">門番発見!!</span>' +
      '<span class="pc-hpbar"><i style="width:' + hpPct + '%"></i></span>';
    label = "門番 HP " + hpPct + "%";
  } else if (cell.state === "chest") {
    cls += " chest" + (cell.rare ? " rare" : ""); bg = ctx.ptm.PTM_BOX_IMG.treasure;
    inner = '<span class="pc-spark" style="left:12%;top:16%" aria-hidden="true">✦</span>' +
      '<span class="pc-spark" style="right:12%;top:26%;animation-delay:.5s" aria-hidden="true">✦</span>' +
      '<span class="pc-spark" style="left:20%;bottom:30%;animation-delay:1s" aria-hidden="true">✦</span>';
    label = cell.rare ? "レア宝箱 GET!!" : "宝箱 GET!!";
    labelCls += " gold";
  } else if (cell.state === "special") {
    cls += " special";
    inner = '<span class="pc-magic">' + ctx.ptm.PTM_ICONS[cell.special] + "</span>";
    label = cell.special === "clock" ? "時の時計 +20秒"
      : cell.special === "power" ? "力の泉 スキルMAX" : "癒しの泉 HP全快";
  } else if (cell.state === "stairs") {
    cls += " stairs"; bg = ctx.ptm.PTM_BOX_IMG.stairs;
    label = (ctx.state.ptmRun.floor + 1) + "Fへ ▲";
    labelCls += " gold";
  } else {
    /* クリア済み：下部ラベル帯なし・薄い CLEAR ✓ スタンプのみ */
    cls += " cleared";
    inner = '<span class="pc-clear-stamp" aria-hidden="true">CLEAR ✓</span>';
    ariaLabel = (idx + 1) + "番 探索済み";
  }
  return '<button type="button" class="' + cls + '" data-ptm-cell="' + idx +
    '" aria-label="' + ctx.ui.escapeHtmlText(ariaLabel || ((idx + 1) + "番 " + label)) + '">' +
    '<img class="pc-bg" draggable="false" src="' + bg + '" alt="" decoding="async">' +
    num + inner +
    (label ? '<span class="' + labelCls + '"' + labelAttrs + '>' +
      ctx.ui.escapeHtmlText(label) + "</span>" : "") + "</button>";
};

/* 12マスDOM差分更新（Ver.-56）：フロア生成時に12マスを1回だけ
   構築し、以降は状態が変わったマスのクラス・中身だけを同じ
   要素へ書き換える。ptmTick（100ms）やAI割当のたびにinnerHTMLを
   作り直すと、指が触れてから離す間に要素が破棄されclickが
   握りつぶされるため、要素自体は決して破棄・再生成しない。
   ゲージ幅・門番HPはptmTickが直接更新するので署名に含めない */
ctx.ptm.ptmCellSig = function ptmCellSig(cell) {
  return [cell.state, cell.type, cell.aiTeam, cell.rare ? 1 : 0,
    cell.special || "", cell.bossRevealed ? 1 : 0,
    cell.state === "bossFound" ? Math.round(cell.bossFrac * 100) : "",
    cell.state === "stairs" ? ctx.state.ptmRun.floor : ""].join("|");
};
ctx.ptm.renderPtmGrid = function renderPtmGrid() {
  var run = ctx.state.ptmRun;
  var grid = document.getElementById("ptmGrid");
  if (!run || !grid) return;
  var rebuild = ctx.state.ptmGridRun !== run ||
    ctx.state.ptmGridFloor !== run.floor ||
    grid.children.length !== run.cells.length;
  if (rebuild) {
    grid.innerHTML = run.cells.map(ctx.ptm.ptmCellHtml).join("");
    ctx.state.ptmGridRun = run;
    ctx.state.ptmGridFloor = run.floor;
    ctx.state.ptmGridSigs = run.cells.map(ctx.ptm.ptmCellSig);
    return;
  }
  run.cells.forEach(function (cell, idx) {
    var sig = ctx.ptm.ptmCellSig(cell);
    if (ctx.state.ptmGridSigs[idx] === sig) return;
    ctx.state.ptmGridSigs[idx] = sig;
    var el = grid.children[idx];
    if (!el) return;
    var tpl = document.createElement("template");
    tpl.innerHTML = ctx.ptm.ptmCellHtml(cell, idx).trim();
    var fresh = tpl.content.firstElementChild;
    if (!fresh) return;
    el.className = fresh.className;      // 要素は残し、見た目だけ差し替える
    el.setAttribute("aria-label", fresh.getAttribute("aria-label") || "");
    el.innerHTML = fresh.innerHTML;
  });
};

ctx.ptm.renderPtmMap = function renderPtmMap() {
  if (!ctx.state.ptmRun) return;
  var run = ctx.state.ptmRun;
  var badge = document.getElementById("ptmFloorBadge");
  badge.innerHTML = '<span class="pf-floor">' + run.floor + "F</span><small>" +
    (run.gimmick ? "⚠️ ギミック発動" : "塔を探索中") + "</small>";
  badge.classList.toggle("gimmick", !!run.gimmick);
  var gline = document.getElementById("ptmGimmickLine");
  if (run.gimmick) {
    gline.textContent = "⚠️ ギミック発動：" + ctx.ptm.PTM_GIMMICK_INFO[run.gimmick].label +
      "（報酬1.3倍）";
    gline.classList.add("show");
  } else {
    gline.classList.remove("show");
  }
  ctx.ptm.renderPtmGrid(); // 差分更新（タップ消失防止）
  ctx.ptm.renderPtmTeamsBar();
  ctx.ptm.renderPtmLog();
  ctx.ptm.ptmUpdateHud();
  /* マップ再描画後もチュートリアル枠を対象へ追従させる（Ver.-54） */
  if (typeof ctx.ui.ptmTutorialRefresh === "function") {
    ctx.ui.ptmTutorialRefresh();
  }
};

ctx.ptm.renderPtmTeamsBar = function renderPtmTeamsBar() {
  if (!ctx.state.ptmRun) return;
  var run = ctx.state.ptmRun;
  document.getElementById("ptmTeamsBar").innerHTML = run.teams.map(function (team, i) {
    var status, pct;
    if (i === 0) {
      status = "HP " + ctx.battle.fmtNum(Math.max(0, Math.round(run.playerHp)));
      pct = Math.max(0, Math.min(100, run.playerHp / ctx.save.PLAYER_MAX_HP * 100));
    } else if (team.state === "explore") {
      status = (team.room + 1) + "番 " +
        (ctx.ptm.ptmIsBossFight(team) ? "門番交戦中!!" : "探索中");
      pct = ctx.ptm.ptmAiProgress(team) * 100;
    } else {
      status = "待機中";
      pct = 0;
    }
    var low = i === 0 && run.playerHp / ctx.save.PLAYER_MAX_HP <= 0.3;
    var bossFight = i > 0 && ctx.ptm.ptmIsBossFight(team);
    /* 2段構成（Ver.-56）：上段=アイコン＋チーム名（全文）、
       下段=作戦バッジ＋探索ステータス。1行詰めで名が潰れるのを防ぐ */
    return '<div class="ptm-mini' + (i === 0 ? " player" : "") + (low ? " low" : "") +
      (bossFight ? " boss-fight" : "") + '" data-ptm-mini="' + i + '">' +
      '<div class="pm-top">' +
      (team.faceHtml || ctx.ptm.ptmTeamFaceHtml(i)) +
      '<span class="pm-name-text">' + ctx.ui.escapeHtmlText(team.name) +
      "</span></div>" +
      '<div class="pm-bottom">' +
      (i > 0 && ctx.ptm.PTM_TACTIC_TAGS[team.tactic]
        ? '<span class="ptm-tactic-tag tag-' + team.tactic + '">' +
          ctx.ptm.PTM_TACTIC_TAGS[team.tactic] + "</span>" : "") +
      '<span class="pm-status" data-ptm-team-status="' + i + '">' + status +
      "</span></div>" +
      '<span class="pm-bar"><i data-ptm-team-bar="' + i + '" style="width:' +
      pct.toFixed(1) + '%"></i></span></div>';
  }).join("");
};

ctx.ptm.ptmUpdateHud = function ptmUpdateHud() {
  if (!ctx.state.ptmRun) return;
  var run = ctx.state.ptmRun;
  var hurry = run.timeLeft <= (run.hurryAt || 60) && !run.finished && !run.finale;
  document.body.classList.toggle("ptm-hurry", hurry);
  var timerEl = document.getElementById("ptmMapTimer");
  if (timerEl) {
    timerEl.innerHTML = ctx.ptm.ptmFmtTime(run.timeLeft) +
      (hurry ? '<span class="ptm-hurry-badge">HURRY UP!!</span>'
             : "<small>⏳ TIME</small>");
    timerEl.classList.toggle("hurry", hurry);
  }
  var loot = document.getElementById("ptmLoot");
  if (loot) {
    loot.innerHTML = "<span>" + ctx.ptm.PTM_ICONS.chest + "<b>" + run.chestsOpened + "</b></span>" +
      '<span><img draggable="false" src="assets/coin-silver.webp" alt=""><b>' + ctx.battle.fmtNum(run.coins) + "</b></span>" +
      "<span>" + ctx.ptm.PTM_ICONS.crystal + "<b>" + run.crystals + "</b></span>" +
      /* 保留援護の待機バッジ（Ver.-54）：合算保持中だけ表示 */
      (run.pendingSupport && run.pendingSupport.coins > 0
        ? '<span class="ptm-support-wait">🪙 援護待機 +' +
          run.pendingSupport.coins + "枚</span>" : "");
  }
  var bh = document.getElementById("ptmBattleHud");
  if (bh) {
    bh.innerHTML = "<span>⏱ " + ctx.ptm.ptmFmtTime(run.timeLeft) + "</span>" +
      (hurry ? '<span class="ptm-hurry-badge">HURRY UP!!</span>' : "");
    bh.classList.toggle("hurry", hurry);
  }
};

ctx.ptm.ptmSupportToast = function ptmSupportToast(text) {
  var el = document.getElementById("ptmSupportToast");
  if (!el) return;
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(ctx.state.ptmToastTimer);
  ctx.state.ptmToastTimer = setTimeout(function () { el.classList.remove("show"); }, 2400);
};

/* ===== Ver.-135 放置対策 ===== */
ctx.ptm.ptmAngryColetteSrc = function ptmAngryColetteSrc() {
  return ctx.state.ptmAngryColetteFailed
    ? "assets/img/colette_sensei.webp" : "assets/img/colette_angry.WEBP";
};
ctx.ptm.ptmPreloadAngryColette = function ptmPreloadAngryColette() {
  if (ctx.state.ptmAngryColettePreloaded) return;
  ctx.state.ptmAngryColettePreloaded = true;
  var img = new Image();
  img.onerror = function () { ctx.state.ptmAngryColetteFailed = true; };
  img.src = "assets/img/colette_angry.WEBP";
  if (img.decode) img.decode().catch(function () {
    ctx.state.ptmAngryColetteFailed = true;
  });
};
ctx.ptm.ptmHideIdleWarn = function ptmHideIdleWarn() {
  clearTimeout(ctx.state.ptmIdleWarnTimer);
  var el = document.getElementById("ptmIdleWarn");
  if (el) { el.hidden = true; el.classList.remove("is-final", "in-battle"); }
};
ctx.ptm.ptmShowIdleWarn = function ptmShowIdleWarn(text, final, inBattle, autoHideMs, angry) {
  var el = document.getElementById("ptmIdleWarn");
  if (!el) return;
  clearTimeout(ctx.state.ptmIdleWarnTimer);
  document.getElementById("ptmIdleWarnName").textContent =
    final ? "コレット先生 💢" : "コレット先生";
  document.getElementById("ptmIdleWarnText").textContent = text;
  var face = el.querySelector(".piw-face");
  if (face) {
    face.onerror = function () { this.onerror = null; this.src = "assets/img/colette_sensei.webp"; };
    face.src = angry ? ctx.ptm.ptmAngryColetteSrc() : "assets/img/colette_sensei.webp";
  }
  el.classList.toggle("is-final", !!final);
  el.classList.toggle("in-battle", !!inBattle);
  el.hidden = false;
  if (autoHideMs) ctx.state.ptmIdleWarnTimer = setTimeout(function () {
    ctx.ptm.ptmHideIdleWarn();
  }, autoHideMs);
};
ctx.ptm.ptmRestoreTimeUpText = function ptmRestoreTimeUpText() {
  var el = document.getElementById("ptmTimeUp");
  if (el) {
    el.classList.remove("is-afk-forfeit");
    el.innerHTML = '<div class="tu-txt">TIME UP!!</div>';
  }
};
ctx.ptm.ptmResetIdle = function ptmResetIdle() {
  var run = ctx.state.ptmRun;
  if (!run || run.finished || run.finale) return;
  run.idleSec = 0; run.idleWarn1 = false; run.idleWarn2 = false;
  run.idlePausedAi = false;
  ctx.ptm.ptmHideIdleWarn();
};
ctx.ptm.ptmIdlePaused = function ptmIdlePaused() {
  var run = ctx.state.ptmRun;
  /* 共通停止条件（マップ・バトル共通） */
  if (!run || run.finished || run.finale || run.test60 || run.sortie ||
      run.sleepHold) return true;
  if (ctx.state.ptmTutorialPause || ctx.state.ptmTutorialReplay ||
      (ctx.state.ptmTutorial && ctx.state.ptmTutorial.replay)) return true;
  if (document.hidden || ctx.ptm.ptmModalOpen() ||
      document.getElementById("loadingScreen").classList.contains("show")) return true;
  if (!(run.inBattle || ctx.state.screen === "ptmMap")) return true;
  /* Ver.-136：バトル用フラグは部屋バトル中のみ評価する。マップ入場時は
     openingActive=true（入力ロック用）が常駐するため、マップで評価すると
     放置タイマーが永遠に進まなかった（実機132秒無発動の根本原因） */
  if (run.inBattle) {
    if (run.roomCollecting || run.transitioning) return true;
    if (ctx.state.cutinActive || ctx.state.enemyCutinActive ||
        ctx.state.warnSeqActive || ctx.state.waveTransition ||
        ctx.state.finishPhase > 0 || ctx.state.openingActive ||
        ctx.state.overlayScreenOpen || ctx.state.sleepPaused ||
        ctx.state.battleOver) return true;
    if (typeof ctx.battle.enemyAttackLockActive === "function" &&
        ctx.battle.enemyAttackLockActive()) return true;
  }
  return false;
};
ctx.ptm.ptmAfkForfeit = function ptmAfkForfeit() {
  var run = ctx.state.ptmRun;
  if (!run || run.finished || run.finale || run.afkForfeitShown) return;
  run.afkForfeitShown = true;
  run.finale = true; run.transitioning = true; run.idlePausedAi = true;
  ctx.ptm.ptmHideIdleWarn();
  document.body.classList.remove("ptm-hurry");
  document.body.classList.add("ptm-finale");
  if (run.inBattle) {
    ctx.state.battleOver = true;
    ctx.battle.cancelAllEnemyAttacks();
    ctx.battle.hideBattleBanner();
  }
  var el = document.getElementById("ptmTimeUp");
  el.innerHTML = '<div class="afk-wrap">' +
    '<div class="afk-title">💢 コレット先生 激怒！！ 💢</div>' +
    '<img draggable="false" class="afk-colette" src="' + ctx.ptm.ptmAngryColetteSrc() + '" onerror="this.onerror=null;this.src=\'assets/img/colette_sensei.webp\'" alt="" decoding="async">' +
    '<div class="afk-bubble">サボりすぎやで！ 今回のお宝はぜんぶ没収！ ロビーからやり直しや！！' +
    '<div class="afk-sub">（獲得コイン・結晶・記録はすべて破棄されました）</div></div></div>';
  el.classList.add("is-afk-forfeit", "show");
  if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
  setTimeout(function () {
    el.classList.remove("show");
    ctx.ptm.ptmRestoreTimeUpText();
    if (!ctx.state.ptmRun || ctx.state.ptmRun !== run || run.finished) return;
    ctx.ptm.ptmFinishRun("afk_forfeit");
  }, 3500);
};
ctx.ptm.ptmUpdateIdle = function ptmUpdateIdle(dt) {
  var run = ctx.state.ptmRun;
  if (!run || ctx.ptm.ptmIdlePaused()) return false;
  run.idleSec = (run.idleSec || 0) + dt;
  if (run.idleSec >= 45) { ctx.ptm.ptmAfkForfeit(); return true; }
  if (run.idleSec >= 35 && !run.idleWarn2) {
    run.idleWarn2 = true; run.idlePausedAi = true;
    var msg2 = "ほんまに怒るで！？ あと10秒動かんかったら、お宝ぜんぶ没収やからね！！";
    ctx.ptm.ptmShowIdleWarn(msg2, true, run.inBattle, 0, true);
    if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
  } else if (run.idleSec >= 20 && !run.idleWarn1) {
    run.idleWarn1 = true; run.idlePausedAi = true;
    ctx.ptm.ptmShowIdleWarn("ちょっと！ サボらんとコイン投げてや〜！ 動くまでみんな待機中やで！", false, run.inBattle);
    if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
  }
  return false;
};

/* ===== AI仲間の裏進行 ===== */
ctx.ptm.ptmAiDuration = function ptmAiDuration(team) {
  var run = ctx.state.ptmRun;
  if (run.test60) { // 60秒テスト：1分で門番発見・援護・階段まで確認できる速さ
    var tt = 13 * Math.pow(950 / Math.max(300, team.atk), 0.25) *
      (1 + (run.floor - 1) * 0.03);
    if (team.tactic === "explore") tt /= 1.15;
    tt *= 0.92 + Math.random() * 0.16;
    return Math.max(10, Math.min(16, tt)); // 約10〜16秒
  }
  var t = 33 * Math.pow(950 / Math.max(300, team.atk), 0.4) *
    (1 + (run.floor - 1) * 0.05);
  if (team.tactic === "explore") t /= 1.15; // 階段探し：探索速度+15%
  t *= 0.92 + Math.random() * 0.16;
  return Math.max(22, Math.min(42, t)); // 最短22秒〜最長42秒キャップ
};

ctx.ptm.ptmAiPickRoom = function ptmAiPickRoom(team) {
  var run = ctx.state.ptmRun;
  var unknown = [];
  run.cells.forEach(function (cell, idx) {
    if (cell.state === "unknown") unknown.push(idx);
  });
  if (!unknown.length) return -1;
  if (team.tactic === "explore") { // 門番の発見優先
    var bossIdx = unknown.filter(function (idx) {
      return run.cells[idx].type === "boss";
    })[0];
    if (bossIdx != null && Math.random() < 0.4) return bossIdx;
  }
  return unknown[Math.floor(Math.random() * unknown.length)];
};

ctx.ptm.ptmAiAssign = function ptmAiAssign(team) {
  var idx = ctx.ptm.ptmAiPickRoom(team);
  if (idx < 0) { // 空きなし→待機中へ確実に同期（探索中表示を残さない）
    team.state = "idle"; team.room = -1; team.remain = 0;
    if (ctx.state.screen === "ptmMap") ctx.ptm.renderPtmMap();
    return;
  }
  var cell = ctx.state.ptmRun.cells[idx];
  cell.state = "ai";
  cell.aiTeam = team.idx;
  cell.bossRevealed = false; // 門番でも突入直後は未発見（数秒後に判明）
  team.state = "explore";
  team.room = idx;
  team.total = team.remain = ctx.ptm.ptmAiDuration(team);
  if (ctx.state.screen === "ptmMap") ctx.ptm.renderPtmMap();
};

ctx.ptm.ptmSpawnChestOrSpecial = function ptmSpawnChestOrSpecial(cell, team) {
  var run = ctx.state.ptmRun;
  if (cell.type === "special") {
    cell.state = "special";
    return "special";
  }
  var chestChance = cell.type === "chest" ? 1
    : 0.25 + (team && team.tactic === "treasure" ? 0.20 : 0);
  if (Math.random() < chestChance) {
    cell.state = "chest";
    if (cell.type !== "chest" && run.floor >= 6 && Math.random() < 0.12) {
      cell.rare = true;
    }
    return "chest";
  }
  cell.state = "cleared";
  return "empty";
};

ctx.ptm.ptmAiCompleteRoom = function ptmAiCompleteRoom(team) {
  var run = ctx.state.ptmRun;
  var idx = team.room;
  var cell = run.cells[idx];
  team.state = "idle"; team.room = -1; team.waitT = 0.4;
  if (!cell || cell.state !== "ai") return;
  cell.aiTeam = -1;
  if (cell.type === "boss") {
    /* 門番削り完了を貢献度へ評価する（Ver.-54：gatekeepers×3） */
    team.stats.gatekeepers = (team.stats.gatekeepers || 0) + 1;
    var cut = ctx.ptm.ptmBossCut(team);
    cell.bossFrac = Math.min(cell.bossFrac, 1 - cut);
    cell.state = "bossFound";
    ctx.ptm.ptmLog("【" + team.name + "】" + (idx + 1) + "番で門番を発見！先制攻撃でHPを" +
      Math.round(cut * 100) + "%削って撤退！");
    if (run.inBattle) {
      ctx.ptm.ptmSupportToast("【" + team.name + "】門番を発見！HP" +
        Math.round(cut * 100) + "%削った！");
    }
    if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
  } else {
    var spawned = ctx.ptm.ptmSpawnChestOrSpecial(cell, team);
    team.stats.rooms++;
    run.rooms = (run.rooms || 0) + 1;
    if (spawned === "chest") {
      team.stats.chests++;
      ctx.ptm.ptmLog("【" + team.name + "】" + (idx + 1) + "番を突破！宝箱を発見！");
    } else if (spawned === "special") {
      ctx.ptm.ptmLog("【" + team.name + "】" + (idx + 1) + "番を突破！特殊マスが現れた！");
    } else {
      ctx.ptm.ptmLog("【" + team.name + "】" + (idx + 1) + "番を突破！");
    }
    /* AI仲間の超低確率発見（お楽しみ枠）：戦闘部屋クリア時3%で結晶+1 */
    if (Math.random() < 0.03) {
      run.crystals++;
      run.crystalsAi = (run.crystalsAi || 0) + 1;
      ctx.ptm.ptmLog("💎 " + team.name + "が「覚醒の結晶」を発見！（+1）", "crystal");
      if (run.inBattle) {
        ctx.ptm.ptmSupportToast("💎 " + team.name + "が覚醒の結晶を発見！（+1）");
      }
    }
    ctx.ptm.ptmSupportEvent(team);
  }
  if (ctx.state.screen === "ptmMap") ctx.ptm.renderPtmMap();
};

ctx.ptm.ptmSupportEvent = function ptmSupportEvent(team) {
  /* 仲間援護は銀コイン盤面ドロップのみ（確率でのスキルストック+1は廃止） */
  var run = ctx.state.ptmRun;
  var coins = Math.min(10, 4 + Math.round(team.atk / 450)) +
    (team.tactic === "balance" ? 2 : 0);
  coins = Math.min(12, coins);
  team.stats.supports++;
  if (run.inBattle && ctx.state.screen === "battle" && !run.transitioning &&
      !run.roomCollecting) { // 回収中の援護は次部屋へ保留（盤面へ足さない）
    ctx.ptm.ptmDropSupport(coins, team);
  } else {
    /* 保留援護は合算保持・上限24枚（Ver.-54）。従来は最大1件の
       置換で小さい保留分が消えていた。次の部屋の開幕完了時に
       合算枚数を物理コインとして落として0へ戻す */
    var prev = run.pendingSupport ? run.pendingSupport.coins : 0;
    var total = Math.min(24, prev + coins);
    run.pendingSupport = {
      coins: total,
      teamName: prev > 0 ? "仲間たち" : team.name
    };
    ctx.ptm.ptmLog("【" + team.name + "】応援準備！次のバトルで銀コイン援護！" +
      "（待機 +" + total + "枚）");
    ctx.ptm.ptmUpdateHud(); // 待機バッジを即反映
  }
};

ctx.ptm.ptmDropSupport = function ptmDropSupport(coins, team) {
  for (var i = 0; i < coins; i++) {
    (function (n) {
      ctx.battle.battleLater(function () {
        if (ctx.state.ptmRun && ctx.state.ptmRun.inBattle && !ctx.state.battleOver) {
          ctx.battle.dropCoin((Math.random() - 0.5) * 3.4, true);
        }
      }, n * 90);
    })(i);
  }
  ctx.ptm.ptmSupportToast("【" + team.name + "】援護！銀コイン＋" + coins + "枚");
  ctx.ptm.ptmLog("【" + team.name + "】応援発動！銀コイン援護" + coins + "枚！");
  if (typeof ctx.audio.coinRainSound === "function") ctx.audio.coinRainSound();
};

ctx.ptm.ptmOpenChest = function ptmOpenChest(idx) {
  var run = ctx.state.ptmRun, cell = run.cells[idx];
  var mult = ctx.ptm.ptmRewardMult();
  /* 宝箱からは覚醒の結晶は出ない（通常＝コイン／レア＝大量コインに特化） */
  var coins = cell.rare
    ? Math.round((180 + run.floor * 60) * mult)
    : Math.round((60 + run.floor * 25) * mult);
  run.coins += coins;
  run.chestsOpened++;
  cell.state = "cleared";
  if (typeof ctx.audio.boxFanfare === "function") ctx.audio.boxFanfare();
  if (typeof ctx.audio.coinRainSound === "function") ctx.audio.coinRainSound();
  ctx.battle.showBallToast((cell.rare ? "レア宝箱！" : "宝箱ゲット！") + " 銀コイン+" + coins,
    cell.rare ? "red" : "blue", 2400);
  ctx.ptm.ptmLog((idx + 1) + "番の" + (cell.rare ? "レア宝箱" : "宝箱") +
    "を開封！コイン+" + coins);
  ctx.ptm.renderPtmMap();
};

ctx.ptm.ptmUseSpecial = function ptmUseSpecial(idx) {
  var run = ctx.state.ptmRun, cell = run.cells[idx];
  if (cell.special === "clock") {
    run.timeLeft += 20;
    ctx.battle.showBallToast("時の時計！残り時間 +20秒", "blue", 2200);
    ctx.ptm.ptmLog("時の時計で残り時間+20秒！");
    if (typeof ctx.audio.boxFanfare === "function") ctx.audio.boxFanfare();
  } else if (cell.special === "power") {
    run.pendingPower = true;
    ctx.battle.showBallToast("力の泉！次戦開幕で全員スキルOK！", "red", 2400);
    ctx.ptm.ptmLog("力の泉！次のバトル開始時に全員スキルOK（ストック1回分）！");
    if (typeof ctx.audio.barrierSound === "function") ctx.audio.barrierSound();
  } else {
    run.playerHp = ctx.save.PLAYER_MAX_HP;
    ctx.battle.showBallToast("癒しの泉！HP全回復", "blue", 2200);
    ctx.ptm.ptmLog("癒しの泉でHP全回復！");
    if (typeof ctx.audio.healSound === "function") ctx.audio.healSound();
  }
  cell.state = "cleared";
  ctx.ptm.renderPtmMap();
};

ctx.ptm.ptmConfirmStairs = function ptmConfirmStairs() {
  var run = ctx.state.ptmRun;
  var chests = run.cells.filter(function (c) { return c.state === "chest"; }).length;
  var specials = run.cells.filter(function (c) { return c.state === "special"; }).length;
  var warn = "";
  if (chests) warn += "<br>※未回収の宝箱が" + chests + "個あります！";
  if (specials) warn += "<br>※未使用の特殊マスが" + specials + "個あります！";
  ctx.ptm.openPtmConfirm("上り階段",
    (run.floor + 1) + "Fへ登りますか？<br>（前のフロアへは戻れません）" + warn,
    "登る", function () { ctx.ptm.ptmResetIdle(); ctx.ptm.ptmDescend(); });
};

ctx.ptm.ptmDescend = function ptmDescend() {
  var run = ctx.state.ptmRun;
  /* Ver.-56：階段を降りても個別スキルストック・ゲージ・力の泉
     （次戦全員MAX）の予約はリセットせず次階へ引き継ぐ。
     力の泉は次階最初のバトル開幕で発動する */
  var clearedFloor = run.floor;
  var bonusCoins = 50 * clearedFloor;
  run.coins += bonusCoins;
  /* フロア確定の結晶は門番撃破（FLOOR CLEAR）時に付与済み。ここでは出さない */
  ctx.ptm.ptmGenFloor(clearedFloor + 1);
  ctx.ptm.ptmLog(run.floor + "Fへ到達！階層ボーナス コイン+" + bonusCoins +
    (run.gimmick ? "／⚠️ギミック発動：" + ctx.ptm.PTM_GIMMICK_INFO[run.gimmick].label + "！" : ""));
  if (typeof ctx.audio.waveClearSound === "function") ctx.audio.waveClearSound(false);
  ctx.ptm.renderPtmMap();
};

/* ===== PTMバトル（既存バトル流用） ===== */
ctx.ptm.ptmPickRarity = function ptmPickRarity(floor) {
  var r = Math.random();
  if (floor <= 3) return r < 0.70 ? "N" : "R";
  if (floor <= 6) return r < 0.45 ? "N" : r < 0.85 ? "R" : "SR";
  return r < 0.30 ? "N" : r < 0.70 ? "R" : "SR";
};

ctx.ptm.ptmRandomMonster = function ptmRandomMonster(rarity) {
  var pool = Object.keys(ctx.save.MONSTERS).filter(function (id) {
    // 箱専用N4体は味方専用（敵としては出さない）
    return ctx.save.MONSTERS[id].rarity === rarity && !ctx.save.MONSTERS[id].boxOnly;
  });
  return pool[Math.floor(Math.random() * pool.length)];
};

/* 敵スケーリング（Ver.1.1 Phase 1でB10F以降を緩和）：
   B1F〜B9Fは現行式（HP 1.25^(floor-1)／ATK 1.14^(floor-1)*1.5）。
   B10F以降はB9F基準から HP×1.09／ATK×1.05 ずつ緩やかに伸ばす */
ctx.ptm.ptmEnemyScale = function ptmEnemyScale(floor) {
  var f = Math.max(1, Math.floor(floor) || 1);
  if (f <= 9) {
    return { hp: Math.pow(1.25, f - 1),
             atk: Math.pow(1.14, f - 1) * 1.5 };
  }
  return { hp: Math.pow(1.25, 8) * Math.pow(1.09, f - 9),
           atk: Math.pow(1.14, 8) * Math.pow(1.05, f - 9) * 1.5 };
};
ctx.ptm.ptmBuildWaves = function ptmBuildWaves(cell) {
  var run = ctx.state.ptmRun, floor = run.floor;
  var enemyScale = ctx.ptm.ptmEnemyScale(floor);
  var hpScale = enemyScale.hp * (run.test60 ? 0.5 : 1); // 60秒テストは敵HP約50%
  var atkScale = enemyScale.atk; // 敵ATKは現行基準の1.5倍（通常・門番とも）
  var base = { N: [520, 150], R: [700, 215], SR: [950, 300], SSR: [1250, 370] };
  var turns = [14, 16, 18, 20];
  for (var i = turns.length - 1; i > 0; i--) {
    var r = Math.floor(Math.random() * (i + 1));
    var tmp = turns[i]; turns[i] = turns[r]; turns[r] = tmp;
  }
  var turnIdx = 0;
  function entry(slot, id, hp, atk, boss) {
    var e = { slot: slot, id: id,
              hp: Math.max(50, Math.round(hp * hpScale / 10) * 10),
              atk: Math.max(20, Math.round(atk * atkScale)),
              turn: boss ? 18 : turns[turnIdx++ % turns.length] };
    if (boss) e.boss = true;
    return e;
  }
  function normalWave(weaken) {
    var count = 2 + (Math.random() < 0.55 ? 1 : 0);
    var slots = count === 3 ? [0, 1, 2]
      : [[0, 2], [0, 1], [1, 2]][Math.floor(Math.random() * 3)];
    return slots.map(function (slot) {
      var rarity = ctx.ptm.ptmPickRarity(floor);
      var b = base[rarity];
      var jitter = 0.9 + Math.random() * 0.24;
      return entry(slot, ctx.ptm.ptmRandomMonster(rarity),
        b[0] * jitter * weaken, b[1] * jitter * weaken, false);
    });
  }
  var waves;
  if (cell.type === "boss") {
    /* Ver.-135 門番レア度段階化：序盤にSSRを出さず階層で解禁 */
    var bossRoll = Math.random(), bossRarity;
    if (floor <= 2) bossRarity = "R";
    else if (floor <= 4) bossRarity = bossRoll < 0.50 ? "R" : "SR";
    else if (floor <= 6) bossRarity = "SR";
    else if (floor <= 9) bossRarity = bossRoll < 0.25 ? "SSR" : "SR";
    else bossRarity = bossRoll < 0.55 ? "SSR" : "SR";
    /* 門番HPは現行基準の1.4倍。AI先制削り割合・途中合流の残りHPは
       この1.4倍後の最大HPを基準に bossFrac で計算される */
    var wave = [entry(1, ctx.ptm.ptmRandomMonster(bossRarity), 1850 * 1.4, 295, true)];
    if (floor >= 6 || (floor >= 4 && Math.random() < 0.35)) {
      var mRarity = Math.random() < 0.5 ? "N" : "R";
      var mb = base[mRarity];
      wave.push(entry(Math.random() < 0.5 ? 0 : 2,
        ctx.ptm.ptmRandomMonster(mRarity), mb[0], mb[1], false));
    }
    waves = [wave];
  } else {
    waves = [normalWave(1)];
    if (floor >= 5 && Math.random() < 0.30) waves.push(normalWave(0.85));
  }
  if (run.gimmick === "bomb" || run.gimmick === "magma" || run.gimmick === "wave") { // 波フロアもボム付き
    waves.forEach(function (wave) {
      var target = wave.filter(function (e) { return e.boss; })[0] ||
        wave.filter(function (e) { return e.slot === 1; })[0] || wave[0];
      target.bomb = (cell.type === "boss" ? 3 : 2) + (floor >= 9 ? 1 : 0);
      target.bombTimer = 4.5;
    });
  }
  return waves;
};

/* 盤面結晶の入室時抽選：通常部屋35%で1個（当選時の約18%で2個＝お宝盤面）、
   門番部屋は確定1個。敵撃破ドロップではなく開幕配置 */
ctx.ptm.ptmRollCrystalLayout = function ptmRollCrystalLayout(cell) {
  var count = 0, treasure = false;
  if (cell.type === "boss") {
    count = 1;
  } else if (Math.random() < 0.35) {
    count = 1;
    if (Math.random() < 0.18) { count = 2; treasure = true; }
  }
  return { count: count, treasure: treasure }; // 配置は常に盤面中央
};

/* フロア確定保証：B1-2F:2個／B3-5F:3個／B6F以降:4個。
   3の倍数階（ギミック階）は1.3倍・切り上げ（B3F=4個／B6F=6個） */
ctx.ptm.ptmFloorCrystalReward = function ptmFloorCrystalReward(floor) {
  var base = floor <= 2 ? 2 : floor <= 5 ? 3 : 4;
  return floor % 3 === 0 ? Math.ceil(base * 1.3) : base;
};

ctx.ptm.ptmStartBattle = function ptmStartBattle(cellIdx) {
  if (ctx.state.ptmTutorialPause) return; // フェーズ3案内中は突入不可（Ver.-54）
  var run = ctx.state.ptmRun;
  var cell = run.cells[cellIdx];
  run.inBattle = true;
  run.currentRoom = cellIdx;
  run.boxLane = Math.floor(Math.random() * 5); // 初期BOXのL1〜L5抽選（全階1個）
  run.transitioning = false;
  run.crystalLayout = ctx.ptm.ptmRollCrystalLayout(cell); // 盤面結晶を開幕配置
  cell.state = "player"; // AIが同じ部屋を拾わない（クリア/立て直しで上書き）
  ctx.ptm.preloadPtmBg();
  ctx.ptm.ptmPreloadAngryColette();
  ctx.state.ptmMissionDef = { name: "古龍の塔 " + run.floor + "F " + (cellIdx + 1) + "番",
                    level: "古龍の塔", difficulty: "ptm", area: 0, exp: 0,
                    cleared: false, recordCoins: 0, recordTimeMs: 0,
                    slots: [null, null, null] };
  ctx.state.ptmDiffDef = { label: "古龍の塔", hpScale: 1, atkScale: 1, waveClearHealRate: 0.05,
                 waves: ctx.ptm.ptmBuildWaves(cell) };
  ctx.state.screen = "battle";
  document.getElementById("ptmMapScreen").classList.remove("show");
  ctx.ui.setBottomNav(false);
  document.body.classList.add("ptm-battle");
  ctx.battle.clearSleepSave(); // PTMはスリープ保存対象外（タイマー停止＋再開画面で対応）
  ctx.battle.hideBattleBanner();
  ctx.battle.resetBattle(); // 敵・盤面初期化（BGMは通常部屋=通常曲／門番=ボス曲）
  ctx.state.playerHp = run.playerHp; // HP引き継ぎ
  ctx.battle.updatePlayerHp();
  if (cell.type === "boss" && cell.bossFrac < 1) {
    ctx.state.enemies.forEach(function (e, i) {
      if (e && e.boss) {
        e.hp = Math.max(1, Math.round(e.maxHp * cell.bossFrac));
        /* Ver.-76：門番が戦闘開始時点で既にHP50%以下の場合は
           半分ドロップ対象外とし、撃破時に満額をまとめて出す
           （coinDropped=0 のままなので残額＝合計全額になる） */
        if (e.hp <= e.maxHp * 0.5) {
          e.halfCoinSkip = true;
          e.halfCoinDropped = true;
        }
        ctx.battle.updateEnemyUi(i);
      }
    });
  }
  ctx.state.fallenCount = 0; ctx.state.combo = 0; ctx.state.activePointers = {};
  ctx.battle.cancelCoinRain();
  ctx.state.comboEl.classList.remove("show");
  document.body.classList.remove("fever");
  if (run.stockSnap) { // 部屋・階をまたいで個別ストックを引き継ぐ（Ver.-56）
    ctx.state.laneStock = run.stockSnap.map(function (v, i) {
      var m = ctx.save.partyMonster(i);
      if (m && m.noSkill) return 0; // スキルなしはストックを持たない
      return Math.max(0, Math.min(ctx.battle.STOCK_MAX, Math.floor(v || 0)));
    });
    ctx.state.laneCharge = run.chargeSnap.map(function (v, i) {
      return ctx.state.laneStock[i] >= ctx.battle.STOCK_MAX ? 0
        : Math.max(0, Math.min(ctx.battle.chargeNeedForLane(i) - 1, Math.floor(v || 0)));
    });
    ctx.state.laneAtkCount = run.atkSnap.slice();
  }
  if (run.pendingPower) {
    ctx.state.laneStock = [0, 1, 2, 3, 4].map(function (i) {
      var m = ctx.save.partyMonster(i);
      return m && m.noSkill ? 0 : ctx.battle.STOCK_MAX;
    });
    ctx.state.laneCharge = [0, 0, 0, 0, 0];
  }
  ctx.ui.prefetchPartyCutinImages();
  ctx.battle.startOpeningSetup();
  ctx.battle.updateHud();
  ctx.ptm.ptmUpdateHud();
  ctx.battle.syncBattleLoop(); // PTMバトル開始：描画ループ開始
};

/* 開幕バナー（文字整理）：部屋名は左上HUD（B1F 12番等）にあるため
   通常部屋・ギミック部屋では出さず、門番戦だけ短文「門番戦！」を
   出す。結晶あり部屋では呼び出し側（battle.js）が主役のお宝発見
   ポップと被らないようバナー自体を抑制する */
ctx.ptm.ptmOpeningBanner = function ptmOpeningBanner() {
  var run = ctx.state.ptmRun;
  var cell = run.cells[run.currentRoom];
  if (!cell || cell.type !== "boss") return null;
  return { title: "門番戦！", sub: "" };
};

/* 開幕完了後の通知（1画面1メッセージ）：青い長文帯（結晶案内）は
   廃止し、お宝発見ポップへ一本化。ここでは援護／ギミックを短い
   1行だけ約1.1秒出し、力の泉・援護ドロップのトーストはその後に
   直列で出す（同時表示しない） */
ctx.ptm.ptmOnOpeningDone = function ptmOnOpeningDone() {
  var run = ctx.state.ptmRun;
  if (!run || !run.inBattle) return;
  var cell = run.cells[run.currentRoom];
  var signMs = 0;
  var supportPct = run.joinBossPct != null ? run.joinBossPct
    : (cell && cell.type === "boss" && cell.bossFrac < 1
        ? Math.round(cell.bossFrac * 100) : null);
  run.joinBossPct = null;
  if (supportPct != null) {
    ctx.battle.showGimmickSign("仲間援護！敵HP" + supportPct + "%" +
      (run.gimmick ? "／⚠" + ctx.ptm.PTM_GIMMICK_INFO[run.gimmick].label : ""),
      run.gimmick === "magma" ? "magma" : run.gimmick ? "bomb" : "", 1100);
    signMs = 1150;
  } else if (run.gimmick) {
    ctx.battle.showGimmickSign("⚠" +
      ctx.ptm.PTM_GIMMICK_INFO[run.gimmick].label + "発動！",
      run.gimmick === "magma" ? "magma" : "bomb", 1100);
    signMs = 1150;
  }
  var after = function () {
    if (!ctx.state.ptmRun || ctx.state.ptmRun !== run || !run.inBattle ||
        ctx.state.battleOver) return;
    var powerShown = false;
    if (run.pendingPower) {
      run.pendingPower = false;
      powerShown = true;
      ctx.ptm.ptmSupportToast("力の泉！全員スキルOK！");
    }
    if (run.pendingSupport) {
      var sup = run.pendingSupport;
      run.pendingSupport = null; // 合算分を落として保留を0へ（Ver.-54）
      ctx.ptm.ptmUpdateHud();
      var drop = function () {
        if (ctx.state.ptmRun === run && run.inBattle && !ctx.state.battleOver) {
          ctx.ptm.ptmDropSupport(sup.coins, { name: sup.teamName });
        }
      };
      /* 力の泉トースト（同じ表示枠）と被らないよう直列化する。
         battleLater経由で歯車メニュー／スリープ中は止まる */
      if (powerShown) ctx.battle.battleLater(drop, 1250, true); else drop();
    }
  };
  if (signMs) ctx.battle.battleLater(after, signMs, true); else after();
};

ctx.ptm.ptmAfterInitWave = function ptmAfterInitWave() {
  if (!ctx.state.ptmRun || !ctx.state.ptmRun.inBattle) return;
  var badge = document.getElementById("waveBadge");
  if (badge) {
    badge.innerHTML = ctx.state.ptmRun.floor + "F&nbsp;" + (ctx.state.ptmRun.currentRoom + 1) + "番" +
      (ctx.save.totalWaves() > 1 ? "&nbsp;W" + ctx.state.wave + "/" + ctx.save.totalWaves() : "");
  }
};

ctx.ptm.ptmAfterResetBattle = function ptmAfterResetBattle() {
  if (!ctx.state.ptmRun || !ctx.state.ptmRun.inBattle) return;
  document.body.classList.add("ptm-battle");
  document.body.classList.remove("area2", "area3", "area4",
    "area5", "area6", "area7", "area8");
  ctx.ptm.preloadPtmBg();
  ctx.ptm.ptmPreloadAngryColette();
  ctx.phys.applyAreaBoardTheme("ptm"); // 古龍の塔専用テーマで統一
};

/* WAVEクリア（beginWaveClearからPTM時に呼ばれる） */
ctx.ptm.ptmOnWaveClear = function ptmOnWaveClear(lastIdx) {
  var run = ctx.state.ptmRun;
  ctx.battle.cancelAllEnemyAttacks();
  if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs();
  ctx.state.waveTransition = true;
  ctx.state.isWaveTransitioning = true;
  ctx.state.waveTransitionSince = performance.now();
  ctx.state.allDownSince = 0;
  if (!ctx.save.isFinalWave()) { // 通常部屋の2WAVE目へ（WARNINGなし・軽快に）
    var gen = ctx.state.battleGeneration;
    ctx.battle.battleLater(function () {
      if (gen !== ctx.state.battleGeneration || !ctx.state.ptmRun || !ctx.state.ptmRun.inBattle) return;
      ctx.battle.showBattleBanner("WAVE CLEAR!", "次の敵が現れる！", false);
      ctx.audio.waveClearSound(false);
    }, 500, true);
    ctx.battle.battleLater(function () {
      if (gen !== ctx.state.battleGeneration || !ctx.state.ptmRun || !ctx.state.ptmRun.inBattle) return;
      ctx.battle.hideBattleBanner();
      ctx.battle.initWave(ctx.state.wave + 1, true, false, true);
      /* PTMのWAVE切替でもスキルBOXは補充しない */
      ctx.battle.showBattleBanner("ROUND " + ctx.state.wave, "FIGHT!!", false, "bb-round");
    }, 1300, true);
    ctx.battle.battleLater(function () {
      if (gen !== ctx.state.battleGeneration || !ctx.state.ptmRun || !ctx.state.ptmRun.inBattle) return;
      ctx.battle.hideBattleBanner();
      ctx.state.waveTransition = false; ctx.state.isWaveTransitioning = false;
      ctx.state.waveTransitionSince = 0;
      ctx.battle.beginRound(); // PTM次WAVE登場完了＝正式開始、計上再開
      ctx.battle.flushBallToastQueue();
    }, 2100, true);
    return;
  }
  ctx.ptm.ptmRoomClear();
};

/* PTM限定「残りを諦めて次へ」ボタンの表示切替。通常クエストの
   BOSSフィナーレでは絶対に出さない（表示はptmCollect時のみ） */
ctx.ptm.ptmSetCollectSkipVisible = function ptmSetCollectSkipVisible(on) {
  var btn = document.getElementById("ptmCollectSkipBtn");
  if (btn) btn.hidden = !on;
};
/* 部屋クリア報酬の会計（1回だけ）：基礎コイン＋自動回収で手前へ
   落ちたコイン（swept）を加算する。結晶は落下時点で加算済み。
   全落ち・切り上げ・回収中タイムアップのどの経路でも二重加算しない */
ctx.ptm.ptmAccountRoomClear = function ptmAccountRoomClear() {
  var run = ctx.state.ptmRun;
  var pending = run && run.pendingRoomClear;
  if (!pending || pending.accounted) return 0;
  pending.accounted = true;
  var swept = Math.max(0, ctx.state.fallenCount - pending.fallenStart);
  run.coins += pending.coins + swept;
  if (pending.floorCrystals) {
    ctx.ptm.ptmLog("フロア制覇！銀コイン+" + (pending.coins + swept) +
      (swept ? "（自動回収" + swept + "枚）" : "") +
      "／💎覚醒の結晶+" + pending.floorCrystals + "（フロア確定）／HP5%回復",
      "crystal");
  } else if (swept) {
    ctx.ptm.ptmLog("自動回収 銀コイン+" + swept + "枚！");
  }
  return swept;
};
/* 回収完了（全落ち／切り上げ）後の行き先。暗転中にタイムアップが
   重なっていたらマップへ戻らず、回収済みを保持してリザルトへ */
ctx.ptm.ptmFinishRoomClear = function ptmFinishRoomClear() {
  var run = ctx.state.ptmRun;
  ctx.ptm.ptmAccountRoomClear();
  if (run && (run.finale || run.timeUpPending)) {
    ctx.ptm.ptmFinishRun("timeup");
  } else {
    ctx.ptm.ptmReturnToMap();
  }
};
/* 「残りを諦めて次へ」：PTM回収中のみ。盤面の未回収コイン・結晶を
   放棄して即クリア→マップ復帰（門番なら撃破完了扱い） */
ctx.ptm.ptmSkipRoomCollect = function ptmSkipRoomCollect() {
  var run = ctx.state.ptmRun;
  if (!run || !run.roomCollecting || run.finished || run.finale) return;
  if (ctx.state.finishPhase !== 1 ||
      !(ctx.state.finishMode && ctx.state.finishMode.ptmCollect)) return;
  ctx.audio.ensureAudio(true);
  ctx.ptm.ptmSetCollectSkipVisible(false);
  ctx.state.finishEmptyAt = performance.now(); // 余韻を待たず暗転へ
  ctx.ptm.ptmFinishDarken();
};

/* PTMクリア演出：通常クエストのBOSS戦終了後フィナーレと同じ
   プッシャー自動押し出し（finishPhase／sweepState／
   updateStageClearFinish）を流用する（Ver.-56）。
   部屋クリア（opts.ptmCollect）は投下ロックのまま盤面コイン・
   結晶・BOXを押し出し、手前落下分を回収・横落ちをロストとし、
   すべて落ち切ったら自動でマップ復帰する。回収中もPTMタイマー
   とAIは継続し（停止モーダル・チュートリアル停止時は除く）、
   「残りを諦めて次へ」で即切り上げできる。ロゴは短く中央に出て
   上部へドックし、盤面と手前エッジを見せる。
   時間切れフィナーレ（MISSION COMPLETE!!）は従来通りタイマー・
   AI停止＋一掃で、切り上げボタンは出さない */
ctx.ptm.ptmClearSequence = function ptmClearSequence(opts) {
  var run = ctx.state.ptmRun;
  run.transitioning = true;
  ctx.state.battleOver = true; // 演出中は入力ロック
  ctx.battle.endRound(); // クリア確定後は計上除外＋未消化攻撃クリア（時間切れ経由含む）
  ctx.battle.cancelAllEnemyAttacks();
  if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs();
  if (opts.ptmCollect) {
    run.roomCollecting = true; // 回収中もタイマー・AI継続（ptmTick側）
    ctx.ptm.ptmSetCollectSkipVisible(true);
  } else {
    /* 時間切れフィナーレのみ未回収結晶を消去（回収対象にしない） */
    for (var ci = ctx.phys.bodies.length - 1; ci >= 0; ci--) {
      var cb = ctx.phys.bodies[ci];
      if (cb.isCrystal && !cb.counted && !cb.sideFallen) {
        ctx.phys.scene.remove(cb.mesh); ctx.phys.bodies.splice(ci, 1);
      }
    }
  }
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
  ctx.battle.stopAllSkills();
  if (opts.ptmCollect) {
    /* 横落ちロストを成立させるため、発動中だった壁も即座に下ろす
       （通常フィナーレの両壁自動展開はbattle.updateWalls側で除外） */
    ctx.phys.state.leftWallAnim = 0; ctx.phys.state.rightWallAnim = 0;
    ctx.phys.state.leftWallOffCur = ctx.phys.WALL_DOWN_OFF;
    ctx.phys.state.rightWallOffCur = ctx.phys.WALL_DOWN_OFF;
    if (ctx.phys.wallGroupL) ctx.phys.wallGroupL.visible = false;
    if (ctx.phys.wallGroupR) ctx.phys.wallGroupR.visible = false;
    ctx.phys.sideWallEnvs.forEach(function (env) { env.disabled = true; });
  }
  ctx.state.finishPhase = 1;
  ctx.state.isStageClearing = true;
  ctx.state.finishSeMuted = false;
  ctx.state.finishSeCombo = 0;
  ctx.state.finishStartAt = performance.now();
  ctx.state.hitCombo = 0; ctx.state.hitComboRemain = 0;
  ctx.state.comboEl.classList.remove("show", "warn-hidden");
  ctx.battle.clearBallToastQueue();
  document.body.classList.remove("fever", "pinch");
  ctx.phys.state.pusherGlowUntil = performance.now() + 9000;
  var fallenStart = ctx.state.fallenCount;
  ctx.state.finishMode = { kind: opts.kind, sweepTimeout: opts.sweepTimeout,
    linger: opts.linger, fade: opts.fade, ptmCollect: !!opts.ptmCollect,
    centerHoldUntil: opts.centerHold
      ? performance.now() + opts.centerHold : 0,
    onDone: function () {
      var swept = Math.max(0, ctx.state.fallenCount - fallenStart);
      if (opts.onDone) opts.onDone(swept);
    } };
  ctx.state.finishSweepAt = performance.now() + opts.logoHold;
  ctx.state.finishEmptyAt = 0;
  ctx.battle.showBattleBanner(opts.title, opts.sub || "", false, opts.variant);
  ctx.battle.startClearSparkles();
  if (opts.fanfare) {
    if (!ctx.audio.playSample("se10", 1.0)) ctx.audio.waveClearSound(true);
  }
  var gen = ctx.state.battleGeneration;
  ctx.battle.battleLater(function () {
    if (gen !== ctx.state.battleGeneration || ctx.state.finishPhase !== 1) return;
    if (!opts.centerHold) { // ロゴを上部へドックして盤面を見せる
      var banner = document.getElementById("battleBanner");
      if (banner) banner.classList.add("bb-docked");
    }
    ctx.phys.bodies.forEach(function (b) {
      if (!b.counted && !b.sideFallen) { b.asleep = false; b.sleepT = 0; }
    });
    if (!ctx.phys.state.sweepState) ctx.phys.startFinishSweep();
  }, opts.logoHold, true);
  ctx.battle.refreshSkillDisplay();
};

/* 余韻のあとの暗転（PTM版）。暗転し切った所で遷移先へ切り替え、
   オーバーレイを外してフェードインさせる */
ctx.ptm.ptmFinishDarken = function ptmFinishDarken() {
  if (ctx.state.finishPhase !== 1 || !ctx.state.finishMode) return;
  var fm = ctx.state.finishMode;
  ctx.ptm.ptmSetCollectSkipVisible(false);
  ctx.state.finishPhase = 2;
  ctx.state.isStageClearing = true;
  ctx.battle.stopClearSparkles(false);
  var banner = document.getElementById("battleBanner");
  if (banner) banner.classList.add("bb-fading");
  var fd = document.getElementById("finishDark");
  if (fd) {
    fd.classList.toggle("fast", fm.fade < 400);
    fd.classList.add("show");
  }
  var gen = ctx.state.battleGeneration;
  ctx.battle.battleLater(function () {
    if (gen !== ctx.state.battleGeneration || ctx.state.finishPhase !== 2) return;
    ctx.state.finishSeMuted = true;
    ctx.battle.clearBallGetPop();
    ctx.battle.stopClearSparkles(true);
    ctx.battle.hideBattleBanner();
    ctx.state.battleOver = true;
    ctx.battle.updateTargetMarker(-1);
    ctx.state.finishMode = null;
    if (fm.onDone) fm.onDone(); // マップ復帰／総合リザルト（暗転の下で切替）
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (fd) fd.classList.remove("show");
      });
    });
    setTimeout(function () { // フェードイン完了後に前面化を解除
      if (fd) fd.classList.remove("fast");
      document.body.classList.remove("ptm-finale");
    }, fm.fade + 120);
  }, fm.fade + 10, true);
};

ctx.ptm.ptmRoomClear = function ptmRoomClear() {
  var run = ctx.state.ptmRun;
  var cell = run.cells[run.currentRoom];
  run.transitioning = true;
  ctx.state.battleOver = true; // ROOM CLEAR演出中は入力ロック
  var mult = ctx.ptm.ptmRewardMult();
  var coins = Math.round((30 + run.floor * 15 + ctx.state.fallenCount) * mult) +
    (cell.type === "boss" ? 50 + run.floor * 20 : 0);
  /* run.coins への加算は一掃回収分と合わせて演出終了時（onDone） */
  run.playerHp = Math.min(ctx.save.PLAYER_MAX_HP,
    ctx.state.playerHp + Math.floor(ctx.save.PLAYER_MAX_HP * 0.05)); // 部屋クリアで最大HPの5%回復
  run.teams[0].stats.rooms++;
  run.rooms = (run.rooms || 0) + 1;
  if (cell.type === "boss") {
    /* 1Pの門番撃破も門番列へ計上（Ver.-56。貢献度gatekeepers×3） */
    run.teams[0].stats.gatekeepers =
      (run.teams[0].stats.gatekeepers || 0) + 1;
  }
  var spawned = "empty";
  if (cell.type === "boss") {
    cell.state = "stairs";
    cell.bossFrac = 0;
    spawned = "stairs";
    ctx.ptm.ptmLog("【" + run.teams[0].name + "】門番を撃破！上り階段が現れた！");
  } else {
    spawned = ctx.ptm.ptmSpawnChestOrSpecial(cell, null);
    if (spawned === "chest") {
      run.teams[0].stats.chests++;
      ctx.ptm.ptmLog("【" + run.teams[0].name + "】" + (run.currentRoom + 1) + "番を突破！宝箱を発見！");
    } else if (spawned === "special") {
      ctx.ptm.ptmLog("【" + run.teams[0].name + "】" + (run.currentRoom + 1) + "番を突破！特殊マスが現れた！");
    } else {
      ctx.ptm.ptmLog("【" + run.teams[0].name + "】" + (run.currentRoom + 1) + "番を突破！");
    }
  }
  var floorCrystals = 0;
  if (cell.type === "boss") {
    /* フロア確定保証の覚醒の結晶（門番撃破＝FLOOR CLEARで付与） */
    floorCrystals = ctx.ptm.ptmFloorCrystalReward(run.floor);
    run.crystals += floorCrystals;
    run.crystalsFloor = (run.crystalsFloor || 0) + floorCrystals;
  } else {
    ctx.audio.waveClearSound(true);
    if (spawned === "chest" && typeof ctx.audio.boxFanfare === "function") ctx.audio.boxFanfare();
  }
  /* 会計は回収完了時に1回だけ（全落ち／切り上げ／タイムアップ共通） */
  run.pendingRoomClear = { coins: coins, floorCrystals: floorCrystals,
    spawned: spawned, fallenStart: ctx.state.fallenCount, accounted: false };
  /* 通常BOSSフィナーレ同等の自動押し出し回収（Ver.-56）：
     ロゴ約0.45秒→上部ドック＋高速押し出しを繰り返し、盤面が
     すべて落ち切ったら自動クリア。安全上限15秒で残存は放棄。
     回収中もタイマー・AI継続、「残りを諦めて次へ」で即切り上げ */
  ctx.ptm.ptmClearSequence({
    kind: cell.type === "boss" ? "floor" : "room",
    title: cell.type === "boss" ? "FLOOR CLEAR!!" : "ROOM CLEAR!!",
    sub: cell.type === "boss"
      ? "上り階段が出現!!／💎覚醒の結晶+" + floorCrystals
      : "銀コイン+" + coins +
        (spawned === "chest" ? "／宝箱発見！"
          : spawned === "special" ? "／特殊マス出現！" : "／HP5%回復"),
    variant: cell.type === "boss" ? "bb-clear bb-floor" : "bb-clear",
    fanfare: cell.type === "boss",
    logoHold: 450, sweepTimeout: 15000, linger: 350, fade: 220,
    ptmCollect: true,
    onDone: function () { ctx.ptm.ptmFinishRoomClear(); }
  });
};

ctx.ptm.ptmOnPlayerDown = function ptmOnPlayerDown() {
  var run = ctx.state.ptmRun;
  var cell = run.cells[run.currentRoom];
  run.transitioning = true;
  ctx.state.battleOver = true;
  ctx.battle.cancelAllEnemyAttacks();
  if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs();
  ctx.battle.hideHitCombo();
  ctx.battle.updateTargetMarker(-1);
  if (cell.type === "boss") { // 削った分は保持して再挑戦できる
    ctx.state.enemies.forEach(function (e) {
      if (e && e.boss && e.maxHp > 0) {
        cell.bossFrac = Math.min(cell.bossFrac, Math.max(0.05, e.hp / e.maxHp));
      }
    });
    cell.state = "bossFound";
  } else {
    cell.state = "unknown"; // 通常部屋は未探索へ戻る
  }
  run.timeLeft -= 30;
  ctx.battle.showBattleBanner("立て直し！", "残り時間 -30秒／HP全回復でマップへ戻る", false, "bb-final");
  if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
  ctx.ptm.ptmLog("力尽きた…立て直し！残り時間-30秒、HP全回復でマップへ。");
  ctx.ptm.ptmUpdateHud();
  ctx.battle.battleLater(function () {
    if (!ctx.state.ptmRun || ctx.state.ptmRun.finished) return;
    if (run.timeLeft <= 0) { ctx.ptm.ptmTimeUp(); return; }
    run.playerHp = ctx.save.PLAYER_MAX_HP;
    ctx.ptm.ptmReturnToMap();
  }, 1650, true);
};

ctx.ptm.ptmCleanupBattle = function ptmCleanupBattle() {
  var run = ctx.state.ptmRun;
  if (run) {
    run.stockSnap = ctx.state.laneStock.slice();
    run.chargeSnap = ctx.state.laneCharge.slice();
    run.atkSnap = ctx.state.laneAtkCount.slice();
    run.inBattle = false;
    run.transitioning = false;
    run.roomCollecting = false;
    run.pendingRoomClear = null;
    run.currentRoom = -1;
    run.joinBossPct = null;
    run.idleSec = 0; run.idleWarn1 = false; run.idleWarn2 = false; run.idlePausedAi = false;
    ctx.ptm.ptmHideIdleWarn();
    run.crystalLayout = null; // 盤面結晶は部屋を出たら消滅（未回収分はロスト）
  }
  ctx.ptm.ptmSetCollectSkipVisible(false);
  ctx.battle.clearBattleTimers();
  ctx.battle.cancelAllEnemyAttacks();
  ctx.battle.stopAllSkills();
  if (typeof ctx.battle.clearTreasurePop === "function") ctx.battle.clearTreasurePop();
  ctx.battle.cancelOpeningSetup();
  ctx.battle.hideBattleBanner();
  ctx.battle.hideWarningFx();
  ctx.battle.clearBallToastQueue();
  if (typeof ctx.battle.clearBombs === "function") ctx.battle.clearBombs(); // ボム・マグマ玉・雪山を残さない
  if (typeof ctx.battle.clearSnowBank === "function") ctx.battle.clearSnowBank(false);
  document.body.classList.remove("ptm-battle", "swell-active", "tremor-warn", "pinch",
    "snow-gimmick", "freeze-active", "fullmoon", "avalanche-warn",
    "fever", "stop-active",
    "gale-active", "gale-dir-left", "gale-dir-right", "sand-quicksand",
    "magnet-left", "magnet-right", "magnet-guard");
  ctx.phys.state.freezeMuScale = 1; // PTM終了後に残さない（確定物理へ復帰）
  ctx.state.battleOver = false;
  ctx.state.waveTransition = false; ctx.state.isWaveTransitioning = false;
  ctx.state.warnSeqActive = false;
  /* 黒画面フラッシュ対策：盤面の再構築（resetBattle＋buildPileの
     落ち着かせ物理180ステップ）は重く、暗転の下で同期実行すると
     画面全体が約1秒真っ黒のまま固まる。ここでは遷移に必要な
     状態だけ即座に戻し（PTMタイマーはfinishPhaseで止まるため
     必ず解除する）、再構築はマップ／リザルトが描かれた後へ
     遅らせる。次バトル・通常クエスト開始時にも必ず再構築する
     ので、遅延分が間に合わない場合は実行しなくてよい */
  ctx.state.finishPhase = 0; ctx.state.isStageClearing = false; ctx.state.finishMode = null;
  ctx.phys.state.sweepState = null;
  ctx.state.openingActive = true;
  ctx.battle.updateHud();
  var runRef = run;
  setTimeout(function () {
    if (ctx.state.screen !== "ptmMap" || !ctx.state.ptmRun || ctx.state.ptmRun !== runRef ||
        ctx.state.ptmRun.inBattle || ctx.state.ptmRun.finished || ctx.state.ptmRun.finale) return;
    ctx.battle.resetBattle(true); // 通常ミッションの盤面へ戻す（BGMは切替先で指定）
    ctx.phys.buildPile();
    ctx.state.openingActive = true;
    ctx.battle.updateHud();
  }, 700);
};

/* 設定メニュー「最初からやり直す」（PTMバトル中）：同じ部屋へ
   入り直す。HPは部屋突入時点（run.playerHp）、門番HP割合も
   突入時点のまま、結晶配置は引き直す。制限時間は止めない
   （メニュー中はPTMタイマー自体が完全一時停止している） */
ctx.ptm.ptmRestartRoom = function ptmRestartRoom() {
  var run = ctx.state.ptmRun;
  if (!run || !run.inBattle || run.transitioning) return false;
  var idx = run.currentRoom;
  if (idx < 0 || !run.cells[idx]) return false;
  ctx.battle.clearAllBattleTimersForExit();
  ctx.battle.clearSleepSave();
  ctx.ptm.ptmCleanupBattle();
  ctx.ptm.ptmLog("部屋を最初からやり直した。");
  ctx.ptm.ptmStartBattle(idx);
  return true;
};

/* 設定メニュー「中断して戻る」（PTMバトル中）：部屋を未探索へ
   戻してマップへ帰る。現在のHPは引き継ぎ、時間ペナルティは
   なし。盤面の結晶・落としたコインは回収されず、門番の
   削ったHP割合だけ保持する。スリープ途中保存は破棄する */
ctx.ptm.ptmRetreatToMap = function ptmRetreatToMap() {
  var run = ctx.state.ptmRun;
  if (!run || !run.inBattle || run.transitioning) return false;
  var cell = run.cells[run.currentRoom];
  if (cell) {
    if (cell.type === "boss") {
      ctx.state.enemies.forEach(function (e) {
        if (e && e.boss && e.maxHp > 0) {
          cell.bossFrac = Math.min(cell.bossFrac,
            Math.max(0.05, e.hp / e.maxHp));
        }
      });
      cell.state = "bossFound";
    } else {
      cell.state = "unknown";
    }
  }
  run.playerHp = Math.max(1, ctx.state.playerHp);
  ctx.battle.clearAllBattleTimersForExit();
  ctx.battle.clearSleepSave();
  ctx.ptm.ptmLog("部屋を中断してマップへ戻った。");
  ctx.ptm.ptmReturnToMap();
  return true;
};

ctx.ptm.ptmReturnToMap = function ptmReturnToMap() {
  if (!ctx.state.ptmRun) return;
  ctx.ptm.ptmCleanupBattle();
  ctx.state.screen = "ptmMap";
  ctx.ptm.ptmHideScreens();
  document.getElementById("ptmMapScreen").classList.add("show");
  ctx.ui.setBottomNav(false);
  ctx.audio.enterMenuBgm(); // マップはメニュー曲
  ctx.ptm.renderPtmMap();
  ctx.battle.syncBattleLoop(); // マップ復帰：描画ループ完全停止
};

ctx.ptm.ptmTimeUp = function ptmTimeUp() {
  if (!ctx.state.ptmRun || ctx.state.ptmRun.finished || ctx.state.ptmRun.finale) return;
  var run = ctx.state.ptmRun;
  ctx.ptm.ptmRestoreTimeUpText();
  if (run.roomCollecting) {
    /* 回収中タイムアップ（Ver.-56）：その時点までに手前回収済みの
       コイン・結晶と部屋クリア報酬を保持し、未回収分は放棄して
       安全にリザルトへ。暗転中なら暗転完了時の行き先で振り分ける */
    run.timeUpPending = true;
    run.finale = true;
    run.timeLeft = 0;
    document.body.classList.remove("ptm-hurry");
    ctx.ptm.ptmUpdateHud();
    if (ctx.state.finishPhase === 2) return; // onDone→ptmFinishRoomClearが処理
    ctx.ptm.ptmAccountRoomClear();
    run.roomCollecting = false;
    run.transitioning = true;
    ctx.ptm.ptmSetCollectSkipVisible(false);
    ctx.state.battleOver = true;
    ctx.state.finishPhase = 2; // ロゴ遅延・一掃更新を止める
    ctx.state.finishMode = null;
    ctx.phys.state.sweepState = null;
    ctx.battle.stopClearSparkles(true);
    ctx.battle.hideBattleBanner();
    document.body.classList.add("ptm-finale");
    var collectEl = document.getElementById("ptmTimeUp");
    collectEl.classList.add("show");
    if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
    setTimeout(function () {
      collectEl.classList.remove("show");
      if (!ctx.state.ptmRun || ctx.state.ptmRun !== run || run.finished) return;
      ctx.audio.fadeOutBgm(200);
      ctx.audio.preloadClearBgm();
      ctx.audio.scheduleBgm("clear", 500);
      ctx.ptm.ptmFinishRun("timeup");
    }, 700);
    return;
  }
  run.finale = true; // 以後タイマー・AIとも停止（演出中は完全停止）
  run.transitioning = true;
  run.timeLeft = 0;
  document.body.classList.remove("ptm-hurry");
  document.body.classList.add("ptm-finale"); // ロゴ・暗転をマップより前面へ
  ctx.ptm.ptmUpdateHud();
  var el = document.getElementById("ptmTimeUp");
  el.classList.add("show");
  if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
  if (run.inBattle) {
    ctx.state.battleOver = true;
    ctx.battle.cancelAllEnemyAttacks();
  }
  /* TIME UP!! 約0.7秒 → クリアBGM＋MISSION COMPLETE!!（通常クエストと
     同じロゴ→上部スライド→高速一掃→余韻→暗転→一呼吸→リザルト） */
  setTimeout(function () {
    el.classList.remove("show");
    if (!ctx.state.ptmRun || ctx.state.ptmRun !== run) return;
    ctx.audio.fadeOutBgm(200);
    ctx.audio.preloadClearBgm();
    ctx.audio.scheduleBgm("clear", 500); // ファンファーレの0.5秒後にクリア曲
    if (run.inBattle) {
      ctx.ptm.ptmClearSequence({
        kind: "finale", title: "MISSION COMPLETE!!", sub: "",
        variant: "bb-mission", fanfare: true,
        logoHold: 1700, sweepTimeout: 2800, linger: 750, fade: 450,
        onDone: function (swept) {
          run.coins += swept; // 最後の一掃ボーナス回収
          if (swept) ctx.ptm.ptmLog("最後の盤面一掃ボーナス 銀コイン+" + swept + "枚！");
          ctx.ptm.ptmFinishRun("timeup");
        }
      });
    } else {
      /* マップ上で時間切れ：盤面がないため一掃なしでロゴ→余韻→暗転 */
      ctx.state.battleOver = true;
      ctx.state.finishPhase = 1;
      ctx.state.isStageClearing = true;
      ctx.state.finishSeMuted = false;
      ctx.state.finishSeCombo = 0;
      ctx.state.finishSweepAt = performance.now() + 60000; // 一掃は開始しない
      ctx.state.finishEmptyAt = 0;
      ctx.state.finishMode = { kind: "finale", sweepTimeout: 2800, linger: 750,
        fade: 450, onDone: function () { ctx.ptm.ptmFinishRun("timeup"); } };
      if (!ctx.audio.playSample("se10", 1.0)) ctx.audio.waveClearSound(true);
      ctx.battle.showBattleBanner("MISSION COMPLETE!!", "", false, "bb-mission");
      ctx.battle.startClearSparkles();
      setTimeout(function () {
        var banner = document.getElementById("battleBanner");
        if (banner) banner.classList.add("bb-docked");
      }, 1200);
      setTimeout(function () { ctx.ptm.ptmFinishDarken(); }, 1850);
    }
  }, 700);
};

ctx.ptm.ptmFinishRun = function ptmFinishRun(reason) {
  var run = ctx.state.ptmRun;
  if (!run || run.finished) return;
  run.finished = true;
  /* 龍玉実績の除外判定用に、チュートリアル再体験中かを
     キャンセル前に控える（再体験ランでは付与・保存しない） */
  var ptmTutorialReplay = !!(ctx.state.ptmTutorial &&
    ctx.state.ptmTutorial.replay);
  /* 中断・時間切れ等の遷移でもチュートリアル停止を残留させない */
  if (typeof ctx.ui.cancelPtmTutorial === "function") {
    ctx.ui.cancelPtmTutorial();
  }
  document.body.classList.remove("ptm-hurry");
  ctx.state.finishPhase = 0; ctx.state.isStageClearing = false; ctx.state.finishMode = null;
  if (run.inBattle) ctx.ptm.ptmCleanupBattle();
  if (reason === "afk_forfeit") {
    /* Ver.-135 没収：報酬・記録・初回到達・ランキングを一切確定せずロビーへ */
    run.rewarded = true; run.coins = 0; run.crystals = 0;
    run.newFloorRewards = []; run.newRainbowRewards = { floors: [], coins: 0 };
    run.idleSec = 0; run.idleWarn1 = false; run.idleWarn2 = false; run.idlePausedAi = false;
    ctx.ptm.ptmRestoreTimeUpText();
    document.body.classList.remove("ptm-finale", "ptm-battle", "ptm-hurry");
    ctx.state.ptmRun = null;
    ctx.state.screen = "ptmLobby";
    ctx.state.openingActive = true;
    ctx.ptm.ptmHideScreens();
    document.getElementById("ptmLobbyScreen").classList.add("show");
    ctx.ui.setBottomNav(true, "ptm");
    ctx.audio.enterMenuBgm();
    ctx.ptm.renderPtmLobby();
    ctx.battle.syncBattleLoop();
    ctx.ptm.ptmShowIdleWarn("放置のため今回のお宝は没収されました。次は一緒に戦ってや〜！", true, false, 3000);
    ctx.ui.renderHome();
    return;
  }
  var prevBest = ctx.ptm.ptmBestFloor();
  var newRecord = !run.test60 && run.maxFloor > prevBest; // 60秒テストはベスト対象外
  var rankBadge = document.getElementById("ptmRankBadge");
  if (rankBadge) { rankBadge.hidden = true; rankBadge.innerHTML = ""; }
  if (!run.rewarded) { // 報酬加算は一度だけ
    run.rewarded = true;
    ctx.save.profile.coins += run.coins;
    ctx.save.saveData.awakeningCrystals = ctx.ptm.ptmCrystals() + run.crystals;
    if (!run.test60) {
      ctx.save.saveData.ptmBestFloor = Math.max(prevBest, run.maxFloor);
      ctx.save.saveData.ptmMaxFloor = Math.max(
        Math.floor(ctx.save.saveData.ptmMaxFloor) || 0, run.maxFloor);
    }
    ctx.ptm.ptmSyncSaveFields();
    ctx.save.persistSave();
    /* 初回到達報酬（DEV中は付与・書込なし、重複防止付き） */
    run.newFloorRewards = ctx.ptm.ptmClaimFloorRewards(run.maxFloor);
    /* 龍玉到達実績も同じタイミングで付与。60秒テスト中・
       DEV仮モード中・PTMチュートリアル再体験中は付与しない */
    run.newRainbowRewards = (!run.test60 && !ptmTutorialReplay)
      ? ctx.ptm.ptmClaimRainbowRewards(run.maxFloor)
      : { floors: [], coins: 0 };
    if (ctx.ui && typeof ctx.ui.sendTelemetryPing === "function") {
      ctx.ui.sendTelemetryPing("tower_finish");
    }
    /* 古龍の塔 ソロランキングスコア送信（Ver.1.3） */
    if (ctx.save.saveData.rankingOptIn !== false &&
        !ctx.save.devTestActive() &&
        !run.test60 && !run.forceGimmick &&
        !ptmTutorialReplay && !ctx.state.ptmTutorialReplay &&
        Number(run.maxFloor || 0) >= 1 &&
        ctx.save.saveData.playerId &&
        ctx.ui && typeof ctx.ui.apiFetch === "function") {
      var team0Ids = (run.teams && run.teams[0] && Array.isArray(run.teams[0].ids))
        ? run.teams[0].ids : [];
      var monIdRe = /^[a-z0-9_]{1,24}$/;
      var partyPayload = [];
      for (var pi = 0; pi < team0Ids.length && partyPayload.length < 5; pi++) {
        var mid = String(team0Ids[pi] || "");
        if (monIdRe.test(mid) && ctx.save.MONSTERS && ctx.save.MONSTERS[mid]) {
          partyPayload.push({
            id: mid,
            aw: (typeof ctx.save.isAwakened === "function" && ctx.save.isAwakened(mid)) ? 1 : 0
          });
        }
      }
      var pName = (typeof ctx.save.saveData.playerName === "string"
        ? ctx.save.saveData.playerName.trim().slice(0, 10) : "") || "冒険者";
      var scorePayload = {
        player_id: ctx.save.saveData.playerId,
        player_name: pName,
        best_floor: Math.floor(run.maxFloor),
        coins: Math.max(0, Math.floor(run.coins || 0)),
        rooms: Math.max(0, Math.floor(run.rooms || 0)),
        party: partyPayload,
        app_version: "2026-12-31-138"
      };
      ctx.ui.apiFetch("/api/tower/score", {
        method: "POST",
        body: scorePayload
      }).then(function (res) {
        if (!res || !res.ok || !res.my_rank) return;
        var el = document.getElementById("ptmRankBadge");
        if (!el || ctx.state.screen !== "ptmResult") return;
        var r = Math.max(1, Math.floor(Number(res.my_rank) || 0));
        var t = Math.max(r, Math.floor(Number(res.total) || r));
        el.innerHTML = "🏆 ランキング現在 <b>" + r + "位</b> / " +
          ctx.battle.fmtNum(t) + "人" +
          (res.updated ? ' <span class="ptm-rank-upd">記録更新!</span>' : "");
        el.hidden = false;
      }).catch(function () { return null; });
    }
  }
  ctx.state.screen = "ptmResult";
  ctx.state.openingActive = true;
  ctx.ptm.ptmHideScreens();
  document.getElementById("ptmResultScreen").classList.add("show");
  ctx.ui.setBottomNav(false);
  ctx.audio.setBgm("clear"); // リザルトはクリア曲
  ctx.ptm.preloadPtmBg();
  ctx.ptm.ptmPreloadAngryColette();
  document.getElementById("ptmResultBest").textContent =
    ctx.ptm.ptmBestFloor() + "F";
  document.getElementById("ptmResultFloor").innerHTML =
    "<b>" + run.maxFloor + "F</b> 到達！";
  document.getElementById("ptmNewRecord").classList.toggle("show", newRecord);
  document.getElementById("ptmTestNote").style.display =
    run.test60 ? "block" : "none";
  document.getElementById("ptmRetryBtn").innerHTML =
    "もう一度1Fから挑戦<small>制限時間 " +
    (ctx.state.ptmTest60 ? "1:00（テスト）" : "3:00") + "</small>";
  ctx.battle.syncBattleLoop(); // リザルト表示中は描画ループ完全停止
  document.getElementById("ptmRewardRows").innerHTML =
    '<div class="ptm-reward-row"><span>総獲得コイン</span><b>+' + ctx.battle.fmtNum(run.coins) + "</b></div>" +
    '<div class="ptm-reward-row"><span>💎 獲得した覚醒の結晶</span><b>+' + run.crystals + "</b></div>" +
    '<div class="ptm-reward-row"><span>　内訳：盤面回収／フロア確定／仲間発見</span><b>' +
    (run.crystalsBoard || 0) + "／" + (run.crystalsFloor || 0) + "／" +
    (run.crystalsAi || 0) + "</b></div>" +
    '<div class="ptm-reward-row"><span>開けた宝箱</span><b>' + run.chestsOpened + "個</b></div>" +
    ((run.newRainbowRewards && run.newRainbowRewards.coins)
      ? '<div class="ptm-reward-row"><span>' + '<img class="orb-icon" src="assets/ui/dragon_orb.webp" alt="" draggable="false"> 龍玉到達実績（' +
        run.newRainbowRewards.floors[0] + 'F〜' +
        run.newRainbowRewards.floors[run.newRainbowRewards.floors.length - 1] +
        'F初回到達）</span><b>+' +
        ctx.battle.fmtNum(run.newRainbowRewards.coins) + '個</b></div>'
      : "") +
    ctx.ptm.ptmFloorRewardCardsHtml(
      (run.newFloorRewards || []).map(function (r) { return r.floor; }),
      run.newRainbowRewards) +
    '<div class="ptm-reward-row"><span>所持銀コイン／覚醒の結晶</span><b>' +
    ctx.battle.fmtNum(ctx.save.profile.coins) + "／" + ctx.ptm.ptmCrystals() + "</b></div>";
  /* 貢献度（Ver.-54）：門番削り完了 gatekeepers×3 を加算し、
     露払い担当の活躍も正当に評価する */
  var scores = run.teams.map(function (team) {
    return team.stats.rooms * 2 + team.stats.chests +
      team.stats.supports * 1.5 + (team.stats.gatekeepers || 0) * 3;
  });
  var mvpIdx = scores.indexOf(Math.max.apply(null, scores));
  document.getElementById("ptmContribRows").innerHTML =
    '<div class="ptm-contrib-row" style="color:#d8c49a"><span class="cr-name">チーム</span>' +
    "<span>突破</span><span>宝箱</span><span>援護</span><span>門番</span></div>" +
    run.teams.map(function (team, i) {
      return '<div class="ptm-contrib-row"><span class="cr-name">' + (i + 1) + "P " +
        ctx.ui.escapeHtmlText(team.name) +
        (i === mvpIdx ? '<span class="ptm-mvp">♛ MVP</span>' : "") + "</span>" +
        "<span>" + team.stats.rooms + "部屋</span>" +
        "<span>" + team.stats.chests + "個</span>" +
        "<span>" + team.stats.supports + "回</span>" +
        "<span>" + (team.stats.gatekeepers || 0) + "回</span></div>";
    }).join("");
  ctx.ui.renderHome(); // ホームのPTM最深・覚醒素材へ即反映
};

ctx.ptm.ptmTick = function ptmTick() {
  var now = performance.now();
  var dt = Math.min(0.25, Math.max(0, (now - ctx.state.ptmLastTickAt) / 1000));
  ctx.state.ptmLastTickAt = now;
  /* 専用一時停止ゲート（Ver.-54）：PTMチュートリアル フェーズ3
     表示中はAI割当・探索進行・門番HP減少・援護発生・制限時間
     タイマーをすべて完全停止する（ptmLastTickAtは上で更新済み
     なので、解除直後に停止分が一気に進むこともない） */
  if (ctx.state.ptmTutorialPause) return;
  if (!ctx.state.ptmRun || ctx.state.ptmRun.finished) return;
  if (ctx.state.ptmRun.sortie) return; // 出撃演出中はタイマー・AI完全停止
  if (document.hidden || ctx.state.ptmRun.sleepHold || ctx.ptm.ptmModalOpen()) return;
  if (document.getElementById("loadingScreen").classList.contains("show")) return;
  var run = ctx.state.ptmRun;
  if (run.finale) return; // フィナーレ演出中はタイマー・AIとも停止
  if (ctx.ptm.ptmUpdateIdle(dt)) return; // 45秒激怒没収
  /* AI仲間（マップ中もバトル中も進行。20秒放置警告後は手動操作まで停止） */
  if (!run.idlePausedAi) run.teams.forEach(function (team, i) {
    if (i === 0) return;
    if (team.state === "explore") {
      team.remain -= dt;
      if (team.remain <= 0) {
        ctx.ptm.ptmAiCompleteRoom(team);
      } else {
        /* 門番部屋なら突入約2.5秒後（60秒テストは約1.25秒後）に
           「門番交戦中」へ切替：タイル・4人バー・実況ログへ連動 */
        var cell = run.cells[team.room];
        var revealAfter = run.test60 ? 1.25 : 2.5;
        if (cell && cell.state === "ai" && cell.type === "boss" &&
            !cell.bossRevealed && team.total - team.remain >= revealAfter) {
          cell.bossRevealed = true;
          ctx.ptm.ptmLog("🚨【" + team.name + "】" + (team.room + 1) +
            "番で門番を発見！階段を守っている！", true);
          if (run.inBattle) {
            ctx.ptm.ptmSupportToast("🚨【" + team.name + "】" + (team.room + 1) +
              "番で門番を発見！");
          }
          if (typeof ctx.audio.warningSound === "function") ctx.audio.warningSound();
          if (ctx.state.screen === "ptmMap") ctx.ptm.renderPtmMap();
        }
      }
    } else {
      team.waitT -= dt;
      if (team.waitT <= 0) ctx.ptm.ptmAiAssign(team);
    }
  });
  /* 残り時間。部屋クリア後の自動回収中（roomCollecting）は
     finishPhase／transitioningでもタイマーとAIを継続し、待つか
     切り上げるかの選択に時間の重みを持たせる（Ver.-56）。
     歯車モーダル・スリープ・チュートリアル停止は上の早期returnで停止 */
  var collecting = !!run.roomCollecting;
  var timerPaused = ctx.state.cutinActive || ctx.state.warnSeqActive || ctx.state.waveTransition ||
    (!collecting && ctx.state.finishPhase > 0) ||
    (run.inBattle && ctx.state.openingActive) ||
    (run.inBattle && performance.now() < ctx.state.openingBannerUntil) ||
    (!collecting && run.transitioning) ||
    ctx.state.overlayScreenOpen || ctx.state.sleepPaused;
  if (!timerPaused) {
    run.timeLeft -= dt;
    if (run.timeLeft <= 0) {
      run.timeLeft = 0;
      ctx.ptm.ptmUpdateHud();
      ctx.ptm.ptmTimeUp();
      return;
    }
  }
  ctx.ptm.ptmUpdateHud();
  /* マップ表示中はゲージ・ステータスだけ軽量更新（全再描画しない）。
     探索終了・交代の瞬間に「待機中（ゲージ0）」へ確実に同期する */
  if (ctx.state.screen === "ptmMap") {
    run.teams.forEach(function (team, i) {
      if (i === 0) return;
      var exploring = team.state === "explore" && team.room >= 0;
      var bar = document.querySelector('[data-ptm-team-bar="' + i + '"]');
      if (bar) {
        bar.style.width = exploring && team.total > 0
          ? ((1 - team.remain / team.total) * 100).toFixed(1) + "%" : "0%";
      }
      var bossFight = exploring && ctx.ptm.ptmIsBossFight(team);
      var mini = document.querySelector('[data-ptm-mini="' + i + '"]');
      if (mini) mini.classList.toggle("boss-fight", bossFight);
      var st = document.querySelector('[data-ptm-team-status="' + i + '"]');
      if (st) {
        var txt = exploring
          ? (team.room + 1) + "番 " + (bossFight ? "門番交戦中!!" : "探索中")
          : "待機中";
        if (st.textContent !== txt) st.textContent = txt;
      }
      if (exploring) {
        var gauge = document.querySelector('[data-ptm-gauge="' + team.room + '"]');
        if (gauge && team.total > 0) {
          gauge.style.width = (ctx.ptm.ptmAiProgress(team) * 100).toFixed(1) + "%";
        }
        if (bossFight) { // 門番の残りHPをリアルタイム更新
          var cell = run.cells[team.room];
          var hpPct = Math.round(ctx.ptm.ptmAiBossFrac(team, cell) * 100);
          var hpBar = document.querySelector(
            '[data-ptm-boss-hp="' + team.room + '"]');
          if (hpBar) hpBar.style.width = hpPct + "%";
          var hpLabel = document.querySelector(
            '[data-ptm-boss-label="' + team.room + '"]');
          if (hpLabel) {
            var labelTxt = team.name + " HP " + hpPct + "%";
            if (hpLabel.textContent !== labelTxt) hpLabel.textContent = labelTxt;
          }
        }
      }
    });
  }
};

ctx.ptm.startPtmTick = function startPtmTick() {
  if (ctx.state.ptmTickTimer) return;
  ctx.state.ptmLastTickAt = performance.now(); // 停止中の経過時間をタイマーへ持ち込まない
  ctx.state.ptmTickTimer = setInterval(ctx.ptm.ptmTick, 100);
};

ctx.ptm.stopPtmTick = function stopPtmTick() {
  if (ctx.state.ptmTickTimer) { clearInterval(ctx.state.ptmTickTimer); ctx.state.ptmTickTimer = null; }
};

ctx.ptm.init = function () {
/* ===== 進行フェイルセーフ監視（毎フレーム） =====
   1) カットインが想定（2.0秒）を超えて残ったら強制終了し、
      一時停止がタイマー類を止め続けないようにする
   2) ROUND X / FINAL ROUND バナーは表示開始から約1.2秒で必ず
      自動非表示にし、通常バトルループ（敵カウント・バフ・
      コンボ・全滅判定）へ確実に戻す
   3) WAVE遷移全体が想定（最長約5.3秒）を大きく超えて残ったら
      強制的にバトルへ復帰させる（全滅状態なら下の4で再遷移）
   4) 通常バトル中に生存敵0が0.5秒以上続き、クリア・遷移が
      走っていなければ WAVE CLEAR!（最終はMISSION COMPLETE!!）
      を発動し、進行不能を防ぐ */
/* ================= 古龍の塔（内部ptm.js） =================
   オフライン完結・スタミナなし。毎回B1Fスタート、制限時間3:00。
   1P=メイン編成でコイン落としバトル（既存バトル流用・PTM専用背景
   bg_ptm_dungeon.webp 全階層共通）、2P〜4P=AI仲間3チームが裏で
   同時探索（物理なし・タイマー計算のみ）。
   ・12マス：門番1／宝箱確定2〜3（うちレア1）／特殊1〜2／残り通常
   ・AIは門番を倒しきらず30%（露払い45%）削って公開する（主役は1P）
   ・3の倍数フロアのみギミック：B3系時限ボム／B6系マグマ玉＆噴火揺れ／
     B9系波のうねり＋時限ボム（ローテーション、報酬1.3倍、背景不変）
   ・敵は珠枠専用4体を除く33体からランダム、階層ごとにHP約+25%・ATK約+14%
   ・味方HPは部屋をまたいで引き継ぎ（クリアごと5%回復）、
     HP0は「立て直し！残り時間-30秒」で全回復してマップへ
   ・カットイン／DANGER／クリア演出／WAVE遷移／開幕中はタイマー停止
   ・PTM中？珠は出ない（宝箱が報酬）
   ・スリープ時はタイマー停止し、再開画面を優先表示する
   BGM：ロビー＆マップ=メニュー曲、通常部屋=PTM専用曲
   （Gilded Vault Standoff）、門番=ボス曲、
   リザルト=クリア曲（全7曲の排他制御は従来通り） */
ctx.ptm.PTM_TACTICS = D.PTM_TACTICS;

ctx.ptm.PTM_NPC_TEAMS = D.PTM_NPC_TEAMS;

ctx.ptm.PTM_GIMMICK_INFO = D.PTM_GIMMICK_INFO;

ctx.state.ptmBgLoaded = false;

document.getElementById("ptmLobbyTeams").addEventListener("click", function (e) {
  ctx.audio.ensureAudio(true);
  var nameBtn = e.target.closest("[data-ptm-name]");
  if (nameBtn) {
    ctx.ptm.openPtmNameEditor(parseInt(nameBtn.getAttribute("data-ptm-name"), 10));
    return;
  }
  /* NPC 3P/4P：共通相棒カスタムモーダル（脱<input>）を開く。
     2Pコレット隊はボタン自体を出力しないためここへ来ない */
  var allyBtn = e.target.closest("[data-ptm-ally]");
  if (allyBtn) {
    var allyTeam = parseInt(allyBtn.getAttribute("data-ptm-ally"), 10);
    var allyDef = (D.ALLY_TEAM_PROFILES || [])[allyTeam - 1];
    if (allyDef && ctx.ui &&
        typeof ctx.ui.openAllyCustomModal === "function") {
      ctx.ui.openAllyCustomModal(allyDef.id, { source: "ptm" });
    }
    return;
  }
  var modeBtn = e.target.closest("[data-ptm-mode]");
  if (modeBtn) {
    var t = parseInt(modeBtn.getAttribute("data-ptm-mode"), 10);
    var sub = ctx.ptm.ptmSubParties()[t - 1];
    if (sub.mode === "sub") {
      sub.mode = "npc";
    } else {
      sub.mode = "sub";
      if (!sub.ids.some(Boolean)) { // 初回は重複しない手持ちで自動編成
        var used = {};
        ctx.save.PARTY_IDS.forEach(function (id) { used[id] = true; });
        ctx.ptm.ptmSubParties().forEach(function (o) {
          if (o !== sub && o.mode === "sub") o.ids.forEach(function (id) {
            if (id) used[id] = true;
          });
        });
        var rarityOrder = { SSR: 0, SR: 1, R: 2, N: 3 };
        var cand = Object.keys(ctx.save.MONSTERS).filter(function (id) {
          return ctx.save.isOwned(id) && !used[id];
        }).sort(function (a, b) {
          return (rarityOrder[ctx.save.MONSTERS[a].rarity] - rarityOrder[ctx.save.MONSTERS[b].rarity]) ||
            (ctx.save.effAtk(ctx.save.MONSTERS[b]) - ctx.save.effAtk(ctx.save.MONSTERS[a]));
        }).slice(0, 5);
        sub.ids = [0, 1, 2, 3, 4].map(function (i) { return cand[i] || null; });
      }
    }
    ctx.ptm.ptmNormalizeSubParties();
    ctx.save.persistSave();
    ctx.ptm.renderPtmLobby();
    return;
  }
  var tacBtn = e.target.closest("[data-ptm-tactic]");
  if (tacBtn) {
    var parts = tacBtn.getAttribute("data-ptm-tactic").split(":");
    ctx.ptm.ptmSubParties()[parseInt(parts[0], 10) - 1].tactic = parts[1];
    ctx.save.persistSave();
    ctx.ptm.renderPtmLobby();
    return;
  }
  var slotBtn = e.target.closest("[data-ptm-slot]");
  if (slotBtn && !slotBtn.disabled) {
    /* キャラ入り枠の本体タップは共通詳細（document側）へ委ね、
       空き枠と控え編成の＋バッジだけピッカーを開く */
    var isEmpty = !slotBtn.getAttribute("data-mon-detail");
    var onPlus = !!(e.target.closest &&
      e.target.closest(".ptm-slot-plus"));
    if (isEmpty || onPlus) {
      var sp = slotBtn.getAttribute("data-ptm-slot").split(":");
      ctx.ptm.openPtmPicker(parseInt(sp[0], 10), parseInt(sp[1], 10));
    }
  }
});

/* 控え編成ピッカー（全体重複禁止・使用中は明示） */
ctx.state.ptmPickerTeam = -1;
ctx.state.ptmPickerSlot = -1;

document.getElementById("ptmPickerGrid").addEventListener("click", function (e) {
  var btn = e.target.closest("[data-ptm-pick]");
  if (!btn || btn.disabled || ctx.state.ptmPickerTeam < 0) return;
  ctx.audio.ensureAudio(true);
  ctx.ptm.ptmSubParties()[ctx.state.ptmPickerTeam - 1].ids[ctx.state.ptmPickerSlot] =
    btn.getAttribute("data-ptm-pick");
  ctx.ptm.ptmNormalizeSubParties();
  ctx.save.persistSave();
  ctx.ptm.closePtmPicker();
  ctx.ptm.renderPtmLobby();
});

document.getElementById("ptmPickerClear").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  if (ctx.state.ptmPickerTeam > 0) {
    ctx.ptm.ptmSubParties()[ctx.state.ptmPickerTeam - 1].ids[ctx.state.ptmPickerSlot] = null;
    ctx.save.persistSave();
  }
  ctx.ptm.closePtmPicker();
  ctx.ptm.renderPtmLobby();
});

document.getElementById("ptmPickerClose").addEventListener("click", ctx.ptm.closePtmPicker);

document.getElementById("ptmPickerModal").addEventListener("pointerdown", function (e) {
  if (e.target === this) ctx.ptm.closePtmPicker();
});

/* 仲間チーム名の変更（2P〜4P。セーブ保存しログ・マップ・リザルトへ反映） */
ctx.state.ptmNameTeam = -1;

document.getElementById("ptmNameSave").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ptm.savePtmTeamName(document.getElementById("ptmNameInput").value);
});

document.getElementById("ptmNameReset").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ptm.savePtmTeamName("");
});

document.getElementById("ptmNameInput").addEventListener("keydown", function (e) {
  if (e.key === "Enter") { e.preventDefault(); ctx.ptm.savePtmTeamName(this.value); }
});

document.getElementById("ptmNameModal").addEventListener("pointerdown", function (e) {
  if (e.target === this) ctx.ptm.closePtmNameEditor();
});

/* 確認モーダル（階段／中断。表示中はタイマー停止） */
ctx.state.ptmConfirmCb = null;

document.getElementById("ptmConfirmOk").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  var cb = ctx.state.ptmConfirmCb;
  ctx.ptm.closePtmConfirm();
  if (cb) cb();
});

document.getElementById("ptmConfirmCancel").addEventListener("click", ctx.ptm.closePtmConfirm);

document.getElementById("ptmConfirmModal").addEventListener("pointerdown", function (e) {
  if (e.target === this) ctx.ptm.closePtmConfirm();
});

/* ===== ソロPTM出撃（突入）演出（案1・トータル約4.0秒） =====
   四隅から特大2×2着地→ため＋MISSION START!!→12マス波打ち＋
   READY...ため→GO!!＋AI個別掛け声。省電力モード用の短縮・簡易化
   分岐は作らず常に同じ約4.0秒フル演出（transform/opacity中心）。
   演出中は制限時間・AI探索とも完全停止し、GO!!が弾けて操作可能に
   なった瞬間からカウント開始。タップで即スキップ可。
   新規素材は使わず既存の顔アイコン・SEのみ */
/* 演出の進行はsetTimeoutの連鎖ではなく、開始時刻からの実時間で
   判定するスケジューラで駆動する。実機動画で約2秒で終わり
   READY... GO!! と12マス波打ちが出なかったため、各フェーズを
   経過時間で確実に発火させ、表示クラスもJS側で保証する
   （CSSアニメーションは見た目の味付けで、表示自体はクラスで確定）。
   省電力モード用の短縮・簡易化分岐は作らない */
ctx.state.ptmSortieTimerId = null;

ctx.state.ptmSortieStartAt = 0;

ctx.state.ptmSortieStep = 0;
 // 0=着地中 1=ロゴ 2=READY 3=GO 4=終了
ctx.state.ptmSortieLogged = false;

document.getElementById("ptmSortie").addEventListener("pointerdown", function () {
  if (!ctx.state.ptmRun || !ctx.state.ptmRun.sortie) return;
  /* 出撃ボタンのタップの余波・誤タップで演出が即終わらないよう、
     開始直後の0.5秒だけスキップを受け付けない（以降はタップ即スキップ） */
  if (performance.now() - ctx.state.ptmSortieStartAt < 500) return;
  ctx.ptm.ptmFinishSortie();
});

document.getElementById("ptmStartBtn").addEventListener("click", ctx.ptm.ptmStartRun);

/* ===== マップ描画 ===== */
ctx.ptm.PTM_ICONS = D.PTM_ICONS;

ctx.ptm.PTM_BOX_IMG = D.PTM_BOX_IMG;

ctx.state.ptmToastTimer = null;

/* ===== マップのタップ（Ver.-56で応答性根本改善） =====
   #ptmGridへのイベント委譲で、マス内のどこ（アイコン・ラベル・
   余白）をタップしても反応する。pointerdown→upの移動量12px以内の
   軽いタップはpointerupで確実に拾い、直後のclickは二重発火防止で
   抑止する。12px超の移動はスクロール意図としてclickも抑止する。
   キーボード等のclick単独は従来通り受け付ける */
ctx.ptm.ptmActivateCell = function ptmActivateCell(idx) {
  if (!ctx.state.ptmRun || ctx.state.ptmRun.finished || ctx.state.ptmRun.finale ||
      ctx.state.ptmRun.sortie || ctx.state.ptmRun.inBattle ||
      ctx.state.ptmTutorialPause) return; // フェーズ3案内中は誤操作防止
  var cell = ctx.state.ptmRun.cells[idx];
  if (!cell) return;
  ctx.ptm.ptmResetIdle(); // 部屋選択・入場・宝箱・特殊・階段の手動操作
  ctx.audio.ensureAudio(true);
  if (cell.state === "unknown" || cell.state === "bossFound") {
    ctx.ptm.ptmStartBattle(idx);
  } else if (cell.state === "ai") {
    /* 待ちぼうけ解消：AI挑戦中マスをタップしたら即交代で突入。
       元のAIは別の空き部屋へ（なければ待機中）。門番部屋なら
       表示中のリアルタイム残りHP割合（進捗比例・最大30%／
       露払い45%削り）をそのまま引き継いで合流開始する */
    var team = ctx.state.ptmRun.teams[cell.aiTeam];
    var joinPct = null;
    if (cell.type === "boss") {
      cell.bossFrac = ctx.ptm.ptmAiBossFrac(team, cell);
      cell.state = "bossFound";
      joinPct = Math.round(cell.bossFrac * 100);
      ctx.state.ptmRun.joinBossPct = joinPct;
    } else {
      cell.state = "unknown";
    }
    cell.aiTeam = -1;
    team.state = "idle"; team.room = -1; team.remain = 0; team.waitT = 0.4;
    ctx.ptm.ptmLog("【" + team.name + "】と交代！" + (idx + 1) + "番へ突入！" +
      (joinPct != null ? "仲間と合流！残りHP" + joinPct + "%から開始！" : ""));
    ctx.ptm.renderPtmMap(); // 4人バーを待機中（ゲージ0）へ同期してから突入
    ctx.ptm.ptmStartBattle(idx);
  } else if (cell.state === "chest") {
    ctx.ptm.ptmOpenChest(idx);
  } else if (cell.state === "special") {
    ctx.ptm.ptmUseSpecial(idx);
  } else if (cell.state === "stairs") {
    ctx.ptm.ptmConfirmStairs();
  }
};
(function () {
  var grid = document.getElementById("ptmGrid");
  var pointers = {}; // pointerId -> {x,y,idx,at}
  var suppressIdx = -1, suppressUntil = 0;
  function cellIdxOf(e) {
    var btn = e.target && e.target.closest
      ? e.target.closest("[data-ptm-cell]") : null;
    return btn ? parseInt(btn.getAttribute("data-ptm-cell"), 10) : -1;
  }
  grid.addEventListener("pointerdown", function (e) {
    var idx = cellIdxOf(e);
    if (idx < 0) return;
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY, idx: idx,
      at: performance.now() };
  });
  grid.addEventListener("pointerup", function (e) {
    var rec = pointers[e.pointerId];
    delete pointers[e.pointerId];
    if (!rec) return;
    var dx = e.clientX - rec.x, dy = e.clientY - rec.y;
    var moved = Math.sqrt(dx * dx + dy * dy);
    var idx = cellIdxOf(e);
    /* pointerupで処理した／移動で見送ったタップのclickを抑止 */
    suppressIdx = rec.idx;
    suppressUntil = performance.now() + 600;
    if (moved <= 12 && idx === rec.idx &&
        performance.now() - rec.at < 1000) {
      ctx.ptm.ptmActivateCell(rec.idx);
    }
  });
  grid.addEventListener("pointercancel", function (e) {
    delete pointers[e.pointerId];
  });
  grid.addEventListener("click", function (e) {
    var idx = cellIdxOf(e);
    if (idx < 0) return;
    if (idx === suppressIdx && performance.now() < suppressUntil) return;
    ctx.ptm.ptmActivateCell(idx);
  });
})();

document.getElementById("ptmCollectSkipBtn").addEventListener("click", function () {
  ctx.ptm.ptmSkipRoomCollect();
});

document.getElementById("ptmQuitBtn").addEventListener("click", function () {
  if (!ctx.state.ptmRun || ctx.state.ptmRun.finished || ctx.state.ptmRun.finale) return;
  ctx.audio.ensureAudio(true);
  ctx.ptm.openPtmConfirm("古龍の塔を中断しますか？",
    "現在の" + ctx.state.ptmRun.floor + "F到達までの報酬を持ってリザルトへ進みます。",
    "中断してリザルトへ", function () { ctx.ptm.ptmFinishRun("interrupt"); });
});

document.getElementById("ptmRetryBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.state.ptmRun = null;
  ctx.ptm.ptmStartRun();
});

document.getElementById("ptmResultHomeBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.state.ptmRun = null;
  ctx.ptm.ptmHideScreens();
  ctx.ui.showHomeScreen();
});

var ptmRankingBtn = document.getElementById("ptmRankingBtn");
if (ptmRankingBtn) {
  ptmRankingBtn.addEventListener("click", function () {
    ctx.audio.ensureAudio(true);
    if (ctx.ui && typeof ctx.ui.openTowerRankingModal === "function") {
      ctx.ui.openTowerRankingModal({ lockedView: false });
    }
  });
}

/* ===== PTMタイマー＆AIティック =====
   タイマーはカットイン／DANGER／クリア演出／WAVE遷移／開幕／
   モーダル／スリープ中は停止。AIはバトル中も裏で継続する */
ctx.state.ptmLastTickAt = performance.now();

ctx.state.ptmTickTimer = null;
};
return ctx.ptm;
};
