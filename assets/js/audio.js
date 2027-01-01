/* COIN PUSHER CHRONICLE 音声システム（Step 2分離）
   index.html 本体から移したSE取得/デコード/フォールバック・BGM完全
   排他マネージャー・Web Audio初期化/アンロック/サイレントキーパー/
   復帰監視・全SE再生関数一式。挙動・BGM排他・SEは分離前と完全同一。
   本体とは window.CPC.createAudio(hooks) で接続する。外部状態
   （combo / finishPhase / finishSeMuted / openingActive / sleepPaused /
   sleepOverlayOpen / ptmRun / battleBgmId() / currentBattleBgmId() /
   partyMonster(lane)）は hooks 経由で受け取る。visibilitychange /
   pagehide / pageshow は本体側ハンドラから onHidden() / onVisible()
   を明示呼び出しする（イベントの二重登録はしない）。 */
window.CPC = window.CPC || {};
window.CPC.createAudio = function (hooks) {
"use strict";
var D = window.CPC.DATA;

/* ================= 音 =================
   BGMトラック表は data.js の BGM_URLS／BGM_ASSET／BGM_VOL が正本。
   Ver.1.1 Phase 3でラスボス専用曲 eclipseBoss
   （bgm_13_boss_eclipse_throne_loop.m4a、基準音量0.67）を追加。
   エリア8中級・上級の最終WAVEでのみ battle.js の
   finalWaveBgmId() が選び、既存の完全排他マネージャー
   （最大1曲・オンデマンド取得・150msフェードアウト／180ms
   フェードイン・メニュー中ダッキング78%）でそのまま鳴らす。
   BGM・SEはアップロード素材（軽量AAC版）を再生する。素材が読み込めていない
   間だけ従来の合成音で代用する。衝突のチャリン等、素材のない音は
   金属の澄んだ合成音（非整数倍音＋短いノイズ、残響を少し）。 */
var audioCtx = null, soundOn = true, lastClink = 0, lastChimeAt = 0, activeVoices = 0;
var masterGain = null, seBus = null, reverbSend = null, noiseBuf = null; // seBusはSE専用リミッター
var fallVoices = 0;
/* ===== SE無音根治（Ver.2026-12-25-24） =====
   同時発音は単なる加減算カウンタで管理しない。各ボイスを終了予定
   時刻（endAt）付きで登録し、onended が来なくても実時間タイム
   アウトで必ず回収する。上限40に達しても、重要SE（優先度2：
   硬貨クリック・金珠・素材の主音）は最古の低優先ボイスを止めて
   スロットを奪えるため、「新しいSEを永久に捨て続ける」状態に
   ならない。発音前・復帰時・定期確認でも期限切れを掃除する */
var MAX_VOICES = 40;
var voiceRegistry = [];
function releaseVoice(entry, stopSource) {
  if (!entry || entry.released) return;
  entry.released = true;
  if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
  var idx = voiceRegistry.indexOf(entry);
  if (idx >= 0) voiceRegistry.splice(idx, 1);
  activeVoices = voiceRegistry.length;
  if (stopSource && entry.source) {
    try { entry.source.stop(); } catch (e) {}
  }
}
function sweepExpiredVoices() {
  var nowMs = performance.now();
  voiceRegistry.slice().forEach(function (entry) {
    if (entry.endAt <= nowMs) releaseVoice(entry, false);
  });
  activeVoices = voiceRegistry.length;
  return activeVoices;
}
function acquireVoice(durationSec, priority) {
  sweepExpiredVoices();
  var pri = priority || 0;
  if (voiceRegistry.length >= MAX_VOICES) {
    if (pri < 2) return null; // 通常SEは上限で間引く（期限切れで必ず空く）
    var victim = null;
    for (var i = 0; i < voiceRegistry.length; i++) {
      if (voiceRegistry[i].priority < 2) { victim = voiceRegistry[i]; break; }
    }
    releaseVoice(victim || voiceRegistry[0], true); // 重要SEが最古を奪う
  }
  var ms = Math.max(60, (durationSec || 0.3) * 1000 + 140);
  var entry = {
    endAt: performance.now() + ms, priority: pri,
    source: null, released: false, timer: null
  };
  voiceRegistry.push(entry);
  activeVoices = voiceRegistry.length;
  entry.timer = setTimeout(function () { releaseVoice(entry, false); }, ms);
  return entry;
}
function bindVoiceSource(entry, source) {
  if (!entry) return false;
  entry.source = source;
  var prev = source.onended;
  source.onended = function () {
    releaseVoice(entry, false);
    if (prev) prev();
  };
  return true;
}
/* BGMダッキング状態。基準音量（BGM_VOL）は変えず、メニュー中だけ
   78%へ下げる係数を掛ける（Ver.2026-12-26-30で40%から緩和。
   バトルBGMと極端な音量差を出さない）。撤退・リザルト遷移でも
   基準は不変。SEマスターは同版で0.9→0.72（確定SEの個別
   レシピ・パラメータは不変、マスター比率だけ調整） */
/* Ver.-73：全曲共通ゲインは廃止。bgmBus は音量1固定の合流点
   （後段リミッターへ）で、実際の音量・フェードは曲（要素）ごとの
   個別ゲイン el._bgmGainNode だけで決める。新曲のフェードインで
   旧曲まで一緒に持ち上がる二重再生を構造的に起こさない */
var bgmBus = null, bgmDucked = false;
var BGM_DUCK_FACTOR = 0.78;
var SE_MASTER_GAIN = 0.72;
/* AudioContext復帰・ゾンビ検知の状態。
   Ver.-74：iPhone PWAでバックグラウンド復帰後に state="running"
   表示のまま currentTime／出力が止まるゾンビ状態を、currentTime
   進行ウォッチドッグ（scheduleCtxClockProbe）で検知する。疑いが
   立ったら次のユーザー操作の中で同期的に rebuildAudioContext()
   して音のエンジンを作り直す（曲別個別ゲイン・即時pause隔離・
   世代トークンは従来どおり） */
var audioZombieSuspect = false, resumePendingSince = 0;
var audioZombieReason = null; // "clock-frozen"／"resume-failed"
var resumeCheckTimer = null, lastResumeAttemptAt = 0;
var lastRebuildAt = 0, rebuildingAudio = false, lastEnsureLoadAt = 0;
var audioRebuildCount = 0;
var ctxClockProbeTimer = null, lastCtxClockProbeAt = 0;
var ctxClockSample = null; // { ctx, time, atMs } 直近の進行サンプル
function markZombieSuspect(reason) {
  audioZombieSuspect = true;
  /* currentTime凍結の証拠は resume失敗より強いので上書きしない */
  if (audioZombieReason !== "clock-frozen") audioZombieReason = reason;
}
function clearZombieSuspect() {
  audioZombieSuspect = false;
  audioZombieReason = null;
}
/* 直近サンプルから currentTime が実時間どおり進んだと証明できるか。
   証明できれば疑いは誤検知／回復済みとして再構築なしで解除する */
function ctxClockProvenAdvancing() {
  if (!audioCtx || audioCtx.state !== "running" || !ctxClockSample ||
      ctxClockSample.ctx !== audioCtx) return false;
  var elapsedMs = performance.now() - ctxClockSample.atMs;
  if (elapsedMs < 300) return false;
  return audioCtx.currentTime - ctxClockSample.time >=
    (elapsedMs / 1000) * 0.5;
}
/* currentTime進行ウォッチドッグ（Ver.-74）。running表示でも
   約450msの間に currentTime がほぼ進まなければゾンビ疑いを立てる。
   進んでいれば疑いを解除する。非表示中はタイマー間引き・
   Context legit停止で誤検知するため判定しない（復帰後に測り直す）。
   呼び出しは復帰トリガー／操作／SE直前／定期確認からで、
   間引きにより常時監視にはならない */
function scheduleCtxClockProbe() {
  if (!audioCtx || audioCtx.state !== "running" || document.hidden ||
      !audioStarted || !audioGestureSeen || rebuildingAudio) return;
  var nowMs = performance.now();
  if (ctxClockProbeTimer || nowMs - lastCtxClockProbeAt < 1500) return;
  lastCtxClockProbeAt = nowMs;
  var ctx = audioCtx;
  var t0 = ctx.currentTime;
  ctxClockSample = { ctx: ctx, time: t0, atMs: nowMs };
  ctxClockProbeTimer = setTimeout(function () {
    ctxClockProbeTimer = null;
    if (audioCtx !== ctx || ctx.state !== "running" ||
        document.hidden || rebuildingAudio) return; // 判定材料なし
    var advanced = ctx.currentTime - t0;
    ctxClockSample = { ctx: ctx, time: ctx.currentTime,
                       atMs: performance.now() };
    if (advanced < 0.05) {
      /* running表示のまま時計が止まっている＝ゾンビ状態。
         ここでは再構築せず、次のユーザー操作の中で同期的に
         rebuildAudioContext() する（iOSの操作内生成が確実）。
         それまでBGM要素・無音キーパーは位置を保って止めておき、
         無音のまま再生位置だけ進むのを防ぐ（回復して疑いが
         解除されれば定期確認の startDesiredBgm で続きから再開） */
      markZombieSuspect("clock-frozen");
      if (bgmInstance && bgmInstance.el) {
        bgmInstance.playPending = false;
        pauseBgmElement(bgmInstance.el, false);
      }
      stopSilentKeeper();
    } else if (audioZombieSuspect) {
      clearZombieSuspect(); // 実際に進んでいる＝回復済み／誤検知
    }
  }, 450);
}
/* BGM素材（64kbps AAC・faststart、Ver.2026-12-26-29で96→64kbps再エンコード。音量バランス・ループ尺は不変）とSE素材（従来どおり）。
   BGMはメニュー曲（提供音源 The_Palace_at_Dawn を末尾の無音だけ
   詰めた bgm_06、約89秒ループ）、エリア1通常バトル曲（提供音源
   Golden_Hour_Duel を前後の無音だけ詰めた bgm_07、約60秒ループ）、
   エリア2通常バトル曲（提供音源 Fair_Winds_Ahead を末尾の無音だけ
   詰めた bgm_09、約111秒ループ）、エリア3通常バトル曲（提供音源
   Through_the_Molten_Gate を末尾の無音だけ詰めた bgm_10、
   約103秒ループ）、エリア4通常バトル曲（提供音源
   Steel_Beneath_the_Aurora を末尾の無音だけ詰めた bgm_12、
   約101秒ループ）、ボス戦曲（提供音源
   Steel_Against_The_Throne を末尾の無音だけ詰めた bgm_08、
   約120秒ループ）、PTM通常部屋曲（提供音源 Gilded_Vault_Standoff を
   末尾の無音だけ詰めた bgm_11、約104秒ループ）、クリア曲（提供音源
   a_hero_s_reward を前後の無音だけ詰めた bgm_05）の8曲だけ。
   以前は軽量版で鳴らし始めた裏で高音質WAV版（1曲10〜21MB）を
   丸ごと取得して切り替えており、LTEでは開始が遅く通信量も
   大きかったため、AAC版だけを通常の音楽再生（audio要素）で
   ストリーミング再生する方式に統一した（faststart化済みで
   全部届く前から鳴り始める）。鳴らす曲だけを取得し、
   取得に失敗したら再試行する。
   スキル発動音（se_01）・Box獲得・スキル別・クリア音は素材ファイル
   のまま再生する。コインSEは役割分離（-17）：盤面降下＝確定硬貨
   クリック音、手前落下＝2段チャリン、どちらもWeb Audio合成。
   打撃音（se_12）・被ダメージ音（se_13）はNakamoの録音を加工した
   決定版（旧se_04打撃音は廃止）。クリティカル音（se_14）は
   斬撃系の代替音を高く短く・音圧大・スタッカート加工した決定版。 */
var SAMPLE_URLS = D.SAMPLE_URLS;
var BGM_URLS = D.BGM_URLS;
var sampleRaw = {}, sampleBuffers = {}, sampleDecoding = {}, sampleFetching = {};
/* Ver.-92：取得失敗が判明した素材の記録（fetch失敗で立て、取得・
   デコード成功で下ろす）。playSampleは常時trueを返すため成功判定に
   使えず、演出専用SE（se15角笛）の合成フォールバック分岐に使う
   （DEV_RULES 5.25） */
var sampleFailed = {};
var sampleFetchTries = {}, sampleDecodeTries = {}, sampleDecodeToken = {};
/* LTE軽快化（Ver.2026-12-26-29）：素材SEは起動時に全12件を一括
   取得しない。実際に鳴らす場面（playSample）でその1件だけ取得し、
   取得・デコードが終わるまでは従来どおり要素再生フォールバックで
   同じ素材を鳴らす。一度使った素材だけを記録し、復帰・再構築時は
   その分だけ取り直す（未使用SEは最後まで取得しない） */
var sampleRequested = {};
function sampleUrl(name) { return SAMPLE_URLS[name]; }
function loadSample(name) {
  sampleRequested[name] = true;
  if (sampleBuffers[name] || sampleRaw[name] || sampleFetching[name] ||
      typeof fetch !== "function") return;
  sampleFetching[name] = true;
  fetch(sampleUrl(name)).then(function (r) {
    if (!r.ok) throw new Error(sampleUrl(name) + " " + r.status);
    return r.arrayBuffer();
  }).then(function (ab) {
    sampleFetching[name] = false;
    sampleFailed[name] = false;
    sampleRaw[name] = ab;
    decodeSample(name);
  }).catch(function () {
    sampleFetching[name] = false;
    sampleFailed[name] = true; // 取得失敗判明（再試行で成功すれば下りる）
    var tries = (sampleFetchTries[name] || 0) + 1;
    sampleFetchTries[name] = tries;
    // 通信が途切れても諦めず、間隔を空けて取り直す（上限後も次のタップで再開）
    if (tries <= 4) setTimeout(function () { loadSample(name); }, 1200 * tries);
  });
}
function loadSamples() { // 一度使った素材SEだけ取り直す（起動時一括取得は廃止）
  Object.keys(sampleRequested).forEach(loadSample);
}
function decodeSample(name, force) {
  if (!audioCtx || !sampleRaw[name] || sampleBuffers[name]) return;
  if (sampleDecoding[name] && !force) return;
  var tries = sampleDecodeTries[name] || 0;
  if (tries >= 5 && !force) return;
  sampleDecodeTries[name] = tries + 1;
  var token = (sampleDecodeToken[name] || 0) + 1;
  sampleDecodeToken[name] = token;
  sampleDecoding[name] = true;
  var done = false;
  /* iOSでは止まった（suspended）AudioContextへのデコードが完了通知を
     返さないまま停滞することがある。そのままだと「デコード中」の印が
     残って二度と再試行できないため、時間切れで印を外して取り直す */
  var watchdog = setTimeout(function () {
    if (done || sampleDecodeToken[name] !== token) return;
    sampleDecoding[name] = false;
    if (audioReady()) decodeSample(name, true);
  }, 6000);
  function onOk(buf) {
    if (done) return;
    done = true;
    clearTimeout(watchdog);
    sampleDecoding[name] = false;
    sampleFailed[name] = false;
    sampleBuffers[name] = buf;
    delete sampleRaw[name];
  }
  function onErr() {
    if (done) return;
    done = true;
    clearTimeout(watchdog);
    sampleDecoding[name] = false; // 次のタップ／有効化で再試行する
  }
  try {
    /* decodeAudioDataは渡したバッファを切り離すため複製を渡し、失敗したら
       元のデータで再試行できるよう残しておく */
    var p = audioCtx.decodeAudioData(sampleRaw[name].slice(0), onOk, onErr);
    if (p && p.catch) p.catch(function () { onErr(); });
  } catch (e) { onErr(); }
}
function decodeSamples(force) {
  Object.keys(sampleRaw).forEach(function (name) { decodeSample(name, force); });
}
/* 素材SEの先読みはしない（Ver.2026-12-26-29）。初回使用時に
   playSample がその素材だけ取得し、要素再生で即鳴らす */
/* 素材SEを1回鳴らす。素材が未読込なら false（呼び出し側が合成音で代用）。
   派手化は素材音へのレイヤー追加で行う：opts で遅延（delay秒）・
   短く切る（dur秒、フェードアウト付き）・フィルタ（filterType/filterFreq）を
   指定でき、同じ素材のピッチ違いを重ねて音圧と質感を上げる。
   SEはすべて seBus（リミッター）経由で、雪崩・連打でも音割れしない */
/* 素材SEの要素再生フォールバック。BGMと同じ通常の音楽再生経路
   （audio要素）で鳴らす。Web Audio側が止まっている／素材の
   デコードが終わっていない間でも効果音が全部消えないための
   保険で、通常時（Contextがrunningで素材読込済み）は使わない。
   iPhoneでは要素の音量指定が効かないため、レイヤー重ね
   （filterType付きの薄い重ね音）はフォールバック時は省略し、
   主音だけを鳴らしてうるさくならないようにする */
var seEls = {};
function playSampleElement(name, vol, rate, opts) {
  opts = opts || {};
  if (opts.filterType) { if (opts.onended) opts.onended(); return true; }
  var pool = seEls[name] || (seEls[name] = []);
  var el = null;
  for (var i = 0; i < pool.length; i++) {
    if (pool[i].paused || pool[i].ended) { el = pool[i]; break; }
  }
  if (!el) {
    if (pool.length >= 4) { if (opts.onended) opts.onended(); return true; }
    el = new Audio();
    el.src = sampleUrl(name);
    el.preload = "auto";
    pool.push(el);
  }
  var done = false;
  function finish() {
    if (done) return;
    done = true;
    if (opts.onended) opts.onended();
  }
  /* Ver.-92：要素再生の失敗（onerror／play()拒否）を完了と分離して
     通知する。opts.onerror指定時のみ失敗側へ寄せ、既存呼び出し
     （onendedのみ）は従来通りfinishで解放する（5.25） */
  function fail() {
    if (done) return;
    done = true;
    if (opts.onerror) opts.onerror();
    else if (opts.onended) opts.onended();
  }
  var token = (el._seToken || 0) + 1;
  el._seToken = token;
  function start() {
    if (el._seToken !== token) { finish(); return; }
    try { el.currentTime = 0; } catch (e) {}
    try { el.volume = Math.max(0, Math.min(1, vol * SE_MASTER_GAIN)); } catch (e) {}
    try { el.playbackRate = rate || 1; } catch (e) {}
    el.onended = finish;
    el.onerror = fail;
    try {
      var p = el.play();
      if (p && p.catch) p.catch(fail);
    } catch (e) { fail(); }
    if (opts.dur) {
      setTimeout(function () {
        if (el._seToken !== token) return; // 再利用済みの要素は止めない
        try { el.pause(); } catch (e) {}
        finish();
      }, opts.dur * 1000 + 60);
    }
    /* onended が来ない環境でも onended 待ちのカウンタを残さない
       （再生自体は止めず、完了通知だけを期限で解放する） */
    setTimeout(function () {
      if (el._seToken === token) finish();
    }, opts.dur ? opts.dur * 1000 + 400 : 4200);
  }
  if (opts.delay) setTimeout(start, opts.delay * 1000);
  else start();
  return true;
}
function playSample(name, vol, rate, opts) {
  if (!soundOn) return true;
  opts = opts || {};
  ensureAudioReady(false); // SE直前の復帰試行（suspended／interrupted両対応）
  /* Contextが止まっている／素材未デコードの時は、無音にせず
     BGMと同じ要素再生で鳴らす（止まったContextへ予約すると
     有効化の瞬間に溜まった音が一斉に鳴る問題も避けられる）。
     あわせて次回に備えて取得・デコード・再開を試みる */
  if (!audioReady() || !sampleBuffers[name]) {
    loadSample(name);
    if (sampleRaw[name]) decodeSample(name, true);
    return playSampleElement(name, vol, rate, opts);
  }
  var t = audioCtx.currentTime + (opts.delay || 0);
  var src = audioCtx.createBufferSource();
  src.buffer = sampleBuffers[name];
  if (rate) src.playbackRate.value = rate;
  var g = audioCtx.createGain();
  g.gain.setValueAtTime(vol, t);
  if (opts.dur) {
    g.gain.setValueAtTime(vol, t + opts.dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0008, t + opts.dur);
    try { src.stop(t + opts.dur + 0.05); } catch (e) {}
  }
  g.connect(seBus || masterGain);
  var w = audioCtx.createGain(); w.gain.value = 0.08;
  g.connect(w); w.connect(reverbSend);
  if (opts.filterType) {
    var f = audioCtx.createBiquadFilter();
    f.type = opts.filterType; f.frequency.value = opts.filterFreq || 1000;
    src.connect(f); f.connect(g);
  } else {
    src.connect(g);
  }
  /* 素材SEも同時発音レジストリへ登録する（主音は重要SE扱いで、
     上限時は最古の低優先ボイスを奪って必ず鳴る。レイヤー重ねは
     filterType付きを低優先にして主音を邪魔しない） */
  var voiceDur = opts.dur || (sampleBuffers[name].duration / (rate || 1));
  var voice = acquireVoice(voiceDur + (opts.delay || 0),
    opts.priority != null ? opts.priority : (opts.filterType ? 0 : 2));
  if (!voice) { if (opts.onended) opts.onended(); return true; }
  if (opts.onended) src.onended = opts.onended;
  bindVoiceSource(voice, src);
  try { src.start(t); } catch (e) {
    releaseVoice(voice, false);
    if (opts.onended) opts.onended();
  }
  return true;
}
/* ================= BGMマネージャー（完全排他制御） =================
   BGMはこのマネージャーだけで管理し、再生インスタンスは常に最大1つ。
   論理曲IDと素材の割り当て：
   - menu  （ホーム・ミッション選択・モンスター・ガチャ等のメニュー系）:
             bgm_06_menu_palace_at_dawn_loop（音量0.50、提供音源
             The_Palace_at_Dawn・約89秒ループ。旧メニュー曲より
             平均音量が約1.3dB大きいため音量を下げて揃えてある。
             差し替えは下の BGM_ASSET の menu の割り当て変更だけで済む）
   - battle（エリア1通常バトル）:
             bgm_07_battle_golden_hour_duel_loop（音量0.59、提供音源
             Golden_Hour_Duel・約60秒ループ。平均音量は旧通常バトル曲
             とほぼ同じため音量は据え置き）
   - battle2（エリア2通常バトル。最終WAVEは final）:
             bgm_09_battle2_fair_winds_ahead_loop（音量0.63、提供音源
             Fair_Winds_Ahead・約111秒ループ。平均音量がエリア1通常曲
             より約0.6dB小さいため音量を少し上げて揃えてある）
   - battle3（エリア3通常バトル。最終WAVEは final）:
             bgm_10_battle3_through_the_molten_gate_loop（音量0.63、
             提供音源 Through_the_Molten_Gate・約103秒ループ。
             平均音量はエリア2通常曲とほぼ同じため音量も揃えてある）
   - battle4（エリア4通常バトル。最終WAVEは final）:
             bgm_12_battle4_steel_beneath_the_aurora_loop（音量0.60、
             提供音源 Steel_Beneath_the_Aurora・約101秒ループ。
             平均音量はエリア1通常曲より約0.3dB小さいため音量を
             わずかに上げて揃えてある）
   - final （最終ラウンド FINAL ROUND!!）:
             bgm_08_boss_steel_against_the_throne_loop（音量0.67、
             提供音源 Steel_Against_The_Throne・約120秒ループ。
             平均音量は旧ボス戦曲とほぼ同じため音量は据え置き）
   - clear （クリア全回収〜リザルト画面）:
             bgm_05_clear_hero_reward_loop（音量0.64、提供音源
             a_hero_s_reward。前後の無音を詰めて約58秒でループ）
   クリア効果音（勝利ジングル）は se_10_mission_complete。
   同じ素材でも論理IDが違えば別曲として扱い、旧曲を完全に止めてから
   頭から再生する。同じIDの再要求は止め直しも二重再生もせずスキップ
   して鳴らし続ける（メニュー内タブ移動・ROUND 1→2・全回収後の暗転
   →リザルトで途切れない）。
   切り替え時は旧曲を150msフェードアウトしてから止めて巻き戻し、
   新曲は音量0から180msフェードインする（2曲を重ねない）。
   世代ID＋ターゲット曲キーで二重発火・頭戻しを防ぐ（詳細は
   下の世代管理ブロック）。個別音量はVer.2026-12-26-30で
   従来の約1.4倍（0.50〜0.67帯）へ引き上げ、SEマスター0.72と
   合わせてBGMがSEに埋もれないバランスにした。BGMピークは
   全曲0dBFS・平均約-14.5dBのため、最大ゲイン0.67でも
   ピーク約-3.5dBで、BGM合流バス後段の緩いリミッター
   （-6dB・4:1）とSE側リミッター／コンプレッサーで
   合算クリッピングを防ぐ。
   鳴らし方は軽量AAC版をaudio要素で再生する方式に統一した
   （軽量化のため裏でのWAV取得は廃止。タップ直後から鳴り始め、
   iPhoneのマナーモードでも鳴りやすい再生経路）。取得に失敗
   したら少し待って取り直す。歯車メニューの音ON/OFFはマスター
   ゲイン（SE）と要素の停止／再開（BGM）の両方に効く。 */
var BGM_ASSET = D.BGM_ASSET;
var BGM_VOL = D.BGM_VOL;
/* エリア4ボス曲 bgm_area4_boss.m4a は未配置のため、ボスは既存
   ボス曲（final＝bgm08）へフォールバックする。通常曲は専用曲
   Steel Beneath the Aurora（bgm12）。常に最大1曲・鳴らす曲だけ
   取得の軽量仕様は従来通り */

/* ===== BGM遷移の世代管理（Ver.2026-12-26-30、-73で二重再生根治） =====
   「現在ターゲット曲キー（currentBgmId：ロード待機・遅延開始・
   フェード中を含む）」と「再生要求の世代ID（bgmGen）」をここで
   一元管理する。同じ曲が再生中／ロード待機中／フェードイン中／
   遅延開始待ちの間は再play・巻き戻しを一切しない。
   Ver.-73：音量は曲（再生インスタンス）ごとの個別ゲインへ分離し、
   トラック切替・停止時は旧曲をその場で個別ゲイン0＋muted＋
   pause＋巻き戻しで即時隔離してから新曲を開始する（旧曲の
   フェードアウト完了待ちで新曲開始を遅らせない＝iOSの
   ジェスチャー内開始も保つ）。世代トークン（bgmGen／inst.gen）で
   非同期 play()・フェード・遅延タイマーの古いコールバックによる
   旧曲復活を遮断し、2曲が同時に鳴る瞬間をゼロにする。
   WARNING前・クリア確定の意図的フェードアウト（fadeOutBgm）と
   ミュートは、次曲が始まっていない間だけ個別ゲインで滑らかに
   下げ、途中で切替要求が来たら即時隔離へ切り替える。新曲は
   音量0から実際に鳴り始めた瞬間に180msフェードインする。
   初回アンロック（ensureAudioReady→onAudioRunning→
   startDesiredBgm）も同じ入口を通るため、再生開始済み・
   ロード中の曲を頭からやり直さない */
var currentBgmId = null; // ターゲット曲キー（起動時に呼び出し側がメニュー曲／再開バトル曲を決める。つづきから再開時は空のまま）
var bgmInstance = null;    // { id, asset, kind:"element", el, gen, playPending }
var bgmGen = 0;            // 再生要求の世代ID（新しい要求ごとに+1）
var bgmPhase = "idle";     // idle/pending/fading-out/loading/fading-in/playing/blocked/muted
var bgmMuteFading = false; // ミュートのフェードアウト中（完了後にpause）
var BGM_FADE_OUT_MS = 150;
var BGM_FADE_IN_MS = 180;
var bgmPendingTimer = null; // 遅延開始タイマー（クリア曲を効果音の0.5秒後に開始）
var bgmRampTimer = null;    // 直接再生時の要素volumeランプ
var bgmElRetryTimer = null; // 要素再生の読み込み再試行タイマー
var bgmFadeTimer = null;    // フェード完了コールバック用タイマー
/* 進行中フェードの推定値は要素ごと el._bgmFade に持つ（Ver.-73） */
var bgmFadeTarget = null, bgmFadeEndsAt = 0; // 同目標フェードの再始動防止用
var bgmEls = {}, bgmElRetries = {};
var audioStarted = false, audioGestureSeen = false;
function bgmTargetVol(id) {
  return soundOn ? BGM_VOL[id] * (bgmDucked ? BGM_DUCK_FACTOR : 1) : 0;
}
function clearBgmTimers() {
  if (bgmPendingTimer) { clearTimeout(bgmPendingTimer); bgmPendingTimer = null; }
  if (bgmRampTimer) { clearInterval(bgmRampTimer); bgmRampTimer = null; }
  if (bgmElRetryTimer) { clearTimeout(bgmElRetryTimer); bgmElRetryTimer = null; }
  if (bgmFadeTimer) { clearTimeout(bgmFadeTimer); bgmFadeTimer = null; }
}
function clearBgmFadeTimers() {
  if (bgmRampTimer) { clearInterval(bgmRampTimer); bgmRampTimer = null; }
  if (bgmFadeTimer) { clearTimeout(bgmFadeTimer); bgmFadeTimer = null; }
}
/* 旧曲の即時隔離（Ver.-73）：個別ゲインをその場で0へ落とし、
   muted＋pause（必要なら巻き戻し）まで同期的に済ませる。
   非同期 play() が後から解決しても、世代トークン判定と
   playing イベント・ウォッチドッグで止め直すため復活しない */
function silenceBgmElementGain(el) {
  if (!el) return;
  el._bgmFade = null;
  if (el._bgmGainNode && audioCtx) {
    try {
      var now = audioCtx.currentTime;
      el._bgmGainNode.gain.cancelScheduledValues(now);
      el._bgmGainNode.gain.setValueAtTime(0, now);
    } catch (e) { try { el._bgmGainNode.gain.value = 0; } catch (e2) {} }
  }
}
function pauseBgmElement(el, rewind) {
  if (!el) return;
  silenceBgmElementGain(el);
  try { el.muted = true; } catch (e) {}
  try { el.pause(); } catch (e) {}
  if (rewind) { try { el.currentTime = 0; } catch (e) {} }
  /* Web Audio経由（iPhoneで音量を効かせる経路）の要素は volume を
     1に保ち、音量は個別ゲインだけで決める。直接再生の要素だけ
     補助として volume=0 にする（iPhoneでは効かないため停止が本命） */
  try { el.volume = el._bgmRouted ? 1 : 0; } catch (e) {}
}
/* BGM要素を Web Audio 経由にする。iPhone（iOS Safari／PWA）は
   audio要素の volume 指定が効かないため、フェードとメニュー中の
   音量ダウン（ダッキング）を実機で効かせるにはこの経路が必要。
   Ver.-73：要素ごとに個別ゲイン（初期値0）を作り、音量1固定の
   bgmBus→リミッターへ合流させる。同一オリジンの素材なので
   MediaElementSource で取得できる。失敗した環境では従来の
   直接再生＋volume指定へ自動で戻る。要素は1回だけ接続でき、
   Context再構築時は要素ごと作り直す */
function routeBgmElement(el) {
  if (!el) return false;
  if (el._bgmRouted) return true;
  if (!audioCtx || !bgmBus ||
      typeof audioCtx.createMediaElementSource !== "function") return false;
  try {
    var src = audioCtx.createMediaElementSource(el);
    var gain = audioCtx.createGain();
    gain.gain.value = 0; // 個別ゲインは無音から。フェードインで上げる
    src.connect(gain);
    gain.connect(bgmBus);
    el._bgmRouted = true;
    el._bgmSource = src;
    el._bgmGainNode = gain;
    try { el.volume = 1; } catch (e) {}
    return true;
  } catch (e) { return false; }
}
/* 進行中フェードの現在値推定（要素ごと）。cancelScheduledValues 後は
   gain.value が自動化前の値へ戻る環境があるため、フェード開始時に
   記録した from/to/開始時刻から線形補間で現在値を求め、逆向き
   フェードでも音量が跳ねないようにする */
function currentBgmGainValue(inst) {
  inst = inst || bgmInstance;
  if (!inst || !inst.el || !inst.el._bgmGainNode) return 0;
  var fade = inst.el._bgmFade;
  if (fade && audioCtx) {
    var p = (audioCtx.currentTime - fade.startAt) * 1000 /
      Math.max(1, fade.ms);
    if (p >= 1) return fade.to;
    if (p > 0) return fade.from + (fade.to - fade.from) * p;
    return fade.from;
  }
  return inst.el._bgmGainNode.gain.value;
}
/* 指定インスタンス（既定は現在）の個別ゲインを value へ ms かけて
   線形フェードし、完了後に done() を1回だけ呼ぶ。世代が進んで
   いたら（切替・停止済み）done は呼ばない＝旧曲復活の遮断。
   直接再生時は要素volumeを細かく刻む。新しいフェードを始めると
   前のフェードの完了コールバックは破棄される（タイマー差し替え） */
function fadeBgmTo(value, ms, done, instOverride) {
  var inst = instOverride || bgmInstance;
  clearBgmFadeTimers();
  var dur = Math.max(30, ms || BGM_FADE_OUT_MS);
  bgmFadeTarget = value; bgmFadeEndsAt = performance.now() + dur;
  if (!inst || !inst.el) { if (done) done(); return; }
  var gen = inst.gen;
  var stillValid = function () {
    return bgmInstance === inst && inst.gen === gen &&
      (value === 0 || inst.id === currentBgmId);
  };
  if (bgmBus && routeBgmElement(inst.el)) {
    try { inst.el.volume = 1; } catch (e) {}
    var now = audioCtx.currentTime;
    var from = currentBgmGainValue(inst);
    try {
      inst.el._bgmGainNode.gain.cancelScheduledValues(now);
      inst.el._bgmGainNode.gain.setValueAtTime(from, now);
      inst.el._bgmGainNode.gain.linearRampToValueAtTime(value, now + dur / 1000);
    } catch (e) { try { inst.el._bgmGainNode.gain.value = value; } catch (e2) {} }
    inst.el._bgmFade = { from: from, to: value, startAt: now, ms: dur };
    if (done) {
      bgmFadeTimer = setTimeout(function () {
        bgmFadeTimer = null;
        if (stillValid()) done();
      }, dur + 25);
    }
    return;
  }
  inst.el._bgmFade = null;
  var el = inst.el;
  var startVol = el.volume;
  var steps = Math.max(2, Math.round(dur / 15)), step = 0;
  bgmRampTimer = setInterval(function () {
    if (!stillValid()) {
      clearInterval(bgmRampTimer); bgmRampTimer = null;
      return;
    }
    step++;
    try {
      el.volume = Math.max(0, Math.min(1,
        startVol + (value - startVol) * (step / steps)));
    } catch (e) {}
    if (step >= steps) {
      clearInterval(bgmRampTimer); bgmRampTimer = null;
      if (done && stillValid()) done();
    }
  }, 15);
}
/* 指定インスタンスの個別ゲインを即座に value へ置く（新曲開始前の
   0化など、まだ鳴っていない／止まっている時だけ使う） */
function setBgmGainImmediate(value, instOverride) {
  var inst = instOverride || bgmInstance;
  clearBgmFadeTimers();
  if (!inst || !inst.el) return;
  inst.el._bgmFade = null;
  if (inst.el._bgmGainNode && audioCtx) {
    try {
      var now = audioCtx.currentTime;
      inst.el._bgmGainNode.gain.cancelScheduledValues(now);
      inst.el._bgmGainNode.gain.setValueAtTime(value, now);
    } catch (e) { try { inst.el._bgmGainNode.gain.value = value; } catch (e2) {} }
  }
  if (!inst.el._bgmRouted) {
    try { inst.el.volume = Math.max(0, Math.min(1, value)); } catch (e) {}
  }
}
/* 現在インスタンスを即時隔離して所有権を手放す（Ver.-73）。
   切替・停止・想定外の旧インスタンス処理はすべてここを通り、
   フェード完了待ちを挟まない */
function isolateCurrentBgmInstance(rewind) {
  var inst = bgmInstance;
  clearBgmFadeTimers();
  bgmMuteFading = false;
  bgmInstance = null;
  if (inst && inst.el) pauseBgmElement(inst.el, rewind !== false);
  return inst;
}
/* 現在のBGM音量を目標（基準×ダッキング係数、OFF時は0）へ滑らかに
   合わせる。遷移フェード中・遅延開始待ち・ミュートフェード中は
   割り込まず、目標値の変化だけを次のフェードインへ反映する */
function applyBgmVolume(smooth) {
  var inst = bgmInstance;
  if (!inst || inst.kind !== "element") return;
  if (bgmPhase === "fading-out" || bgmPhase === "pending" ||
      bgmPhase === "loading" || bgmMuteFading) return;
  if (inst.id !== currentBgmId) return;
  fadeBgmTo(bgmTargetVol(inst.id), smooth ? 220 : 60, function () {
    if (bgmPhase === "fading-in") bgmPhase = "playing";
  });
}
/* 現在音量が目標からズレているか。タップごとの ensureAudioReady で
   不要な fadeBgmTo 連打を避ける判定（Ver.2026-12-27-61）。
   フェード進行中・遷移中は割り込まない */
function bgmVolumeNeedsApply() {
  var inst = bgmInstance;
  if (!inst || inst.kind !== "element" || inst.id !== currentBgmId) return false;
  if (bgmPhase === "fading-out" || bgmPhase === "pending" ||
      bgmPhase === "loading" || bgmPhase === "fading-in" ||
      bgmMuteFading) return false;
  var target = bgmTargetVol(inst.id);
  if (bgmFadeTarget === target && performance.now() < bgmFadeEndsAt) {
    return false; // 同じ目標へフェード中は再始動しない
  }
  var current = inst.el._bgmRouted
    ? currentBgmGainValue(inst) : inst.el.volume;
  return Math.abs(current - target) > 0.005;
}
/* 安全弁（Ver.2026-12-27-61）：bgmPhase が "loading" のままなのに
   要素は再生中でデータも届いている（readyState>=2）状態では、
   playing イベント等の取りこぼしで音量0に固まらないよう
   フェードインへ確実に進める */
function recoverLoadingBgmFadeIn(inst) {
  if (bgmPhase !== "loading" || !inst || bgmInstance !== inst ||
      inst.kind !== "element" || inst.id !== currentBgmId) return false;
  if (!soundOn || bgmMuteFading || document.hidden ||
      hooks.sleepOverlayOpen ||
      (typeof hooks.ptmRun !== "undefined" && hooks.ptmRun &&
       hooks.ptmRun.sleepHold)) return false;
  if (inst.el.paused || inst.el.readyState < 2) return false;
  beginBgmFadeIn(inst);
  return true;
}
function setBgmDucked(v) {
  bgmDucked = !!v;
  applyBgmVolume(true); // 開閉の瞬間に滑らかに下げ／戻す
  return bgmDucked;
}
/* 排他制御の最終確認：現在のインスタンス以外の要素が鳴っていたら
   止める。iPhoneでは play() の開始が非同期にずれ、切り替え時に
   pause() しても後から旧曲が鳴り始めて重なることがあるため、
   「止めたはず」では終わらせず、鳴り始めた瞬間（playingイベント）
   と定期確認（ウォッチドッグ）の両方で旧曲を止め直す。
   WARNING前の意図的フェードアウト要素は現在のインスタンスの
   ままなので対象外（次曲開始時に即時隔離される） */
function enforceBgmExclusivity() {
  if (document.hidden) return; // 非表示中はBGM停止済み。確認も止める
  var inst = bgmInstance;
  Object.keys(bgmEls).forEach(function (name) {
    var el = bgmEls[name];
    if (inst && inst.kind === "element" && inst.el === el) {
      if (!soundOn && !bgmMuteFading && !el.paused) {
        pauseBgmElement(el, false); // 音OFF中は要素も止める
      }
      return;
    }
    // 現在の曲でない要素は即時隔離（個別ゲイン0＋muted＋pause＋巻き戻し）
    pauseBgmElement(el, true);
  });
  recoverLoadingBgmFadeIn(inst); // loading固まり安全弁（定期監視）
}
/* 旧曲が遅れて鳴り始めても0.4秒以内に止める定期確認。
   要素を見るだけの軽い処理 */
setInterval(enforceBgmExclusivity, 400);
/* 現在の再生インスタンスを完全に停止・リセットする（即時版）。
   全要素を個別ゲイン0＋muted＋pause＋巻き戻しで隔離する */
function stopBgmInstance() {
  clearBgmFadeTimers();
  bgmMuteFading = false;
  bgmInstance = null;
  if (bgmPhase !== "pending") bgmPhase = "idle";
  Object.keys(bgmEls).forEach(function (name) {
    pauseBgmElement(bgmEls[name], true);
  });
}
/* フェードアウト完了時の後始末：旧要素を止めて巻き戻し、その時点の
   最新ターゲット曲があれば開始する。遷移中に要求が差し替わって
   いても、ここで読む currentBgmId が最新なので古い曲は鳴らない */
function finishBgmFadeOut(oldInst) {
  if (bgmInstance && bgmInstance !== oldInst) return; // 新遷移が所有中
  if (bgmInstance === oldInst) {
    pauseBgmElement(oldInst.el, true);
    bgmInstance = null;
  }
  if (bgmPendingTimer) { bgmPhase = "pending"; return; } // 遅延開始待ち
  bgmPhase = "idle";
  if (currentBgmId) startDesiredBgm(); // 最新ターゲットを開始
}
/* 意図的フェードアウト（WARNING前・クリア確定）専用：次曲が
   まだ始まっていない間だけ、現在の曲の個別ゲインを滑らかに
   下げてからpauseする。途中で切替要求が来たら requestBgm が
   即時隔離へ切り替えるため、二重再生にはならない */
function beginBgmFadeOut(ms) {
  var inst = bgmInstance;
  if (!inst) { bgmPhase = bgmPhase === "pending" ? "pending" : "idle"; return; }
  if (bgmPhase === "fading-out") return; // 進行中のフェードを継続
  if (inst.el.paused && !inst.playPending) {
    // 鳴っていない旧曲はフェード不要。その場で止めて次へ
    pauseBgmElement(inst.el, true);
    bgmInstance = null;
    if (bgmPhase !== "pending") bgmPhase = "idle";
    return;
  }
  bgmPhase = "fading-out";
  fadeBgmTo(0, ms || BGM_FADE_OUT_MS, function () {
    finishBgmFadeOut(inst);
  });
}
/* BGMを完全に止める。遅延開始の予約も消し、鳴っている曲は
   即時隔離（個別ゲイン0＋muted＋pause＋巻き戻し）する。
   世代を進めるため、遅延コールバックで旧曲は復活しない */
function stopBgm() {
  if (!currentBgmId && !bgmInstance && bgmPhase === "idle") return;
  bgmGen++;
  currentBgmId = null;
  if (bgmPendingTimer) { clearTimeout(bgmPendingTimer); bgmPendingTimer = null; }
  isolateCurrentBgmInstance(true);
  bgmPhase = "idle";
}
/* BGMをフェードアウトして無音にする（ボス突入WARNING前の緊張感。
   呼び出し側指定の200〜250ms）。currentBgmId を先に null にする
   ので、無音中にタップしても通常曲は再開せず、次に setBgm した
   時点で新曲が頭から始まる。フェード中に新曲要求が来たら、
   旧曲を即時隔離してその曲をすぐ始める（二重再生なし） */
function fadeOutBgm(ms) {
  if (!currentBgmId && bgmPhase === "fading-out") return;
  bgmGen++;
  currentBgmId = null;
  if (bgmPendingTimer) { clearTimeout(bgmPendingTimer); bgmPendingTimer = null; }
  if (bgmPhase === "pending") bgmPhase = "idle";
  beginBgmFadeOut(Math.max(60, ms || 250));
}
/* 曲要求の共通入口。delayMs>0 は遅延開始（クリア曲）。
   同じターゲット曲の再要求は、再生中・ロード待機中・フェード中・
   遅延開始待ちのいずれでも再play・巻き戻し・タイマー再設定を
   せずそのまま継続する（初回アンロックや画面遷移の重複呼び出し
   でも頭に戻らない）。ブロックされて止まっている時だけ再開する */
function requestBgm(id, delayMs) {
  if (!BGM_ASSET[id]) return;
  if (id === currentBgmId) {
    if (bgmPhase === "blocked" || bgmPhase === "idle" ||
        bgmPhase === "muted") {
      startDesiredBgm(); // 未再生で止まっている場合のみ1回再開
    }
    return;
  }
  /* フェードアウト中の旧曲そのものへの再要求：止めずに音量だけ
     戻す（巻き戻し・再playなし） */
  var inst = bgmInstance;
  if (inst && inst.id === id && bgmPhase === "fading-out" && !delayMs &&
      soundOn && !document.hidden) {
    bgmGen++;
    currentBgmId = id;
    if (bgmPendingTimer) { clearTimeout(bgmPendingTimer); bgmPendingTimer = null; }
    inst.gen = bgmGen;
    bgmPhase = "fading-in";
    fadeBgmTo(bgmTargetVol(id), BGM_FADE_IN_MS, function () {
      if (bgmInstance === inst && currentBgmId === id) bgmPhase = "playing";
    });
    return;
  }
  /* Ver.-73：切替の瞬間に旧曲を即時隔離する（個別ゲイン0＋
     muted＋pause＋巻き戻し）。世代トークンで旧曲の非同期
     play()／フェード／遅延コールバックをすべて無効化し、
     新曲は同じ呼び出し（ジェスチャー）の中で開始する */
  bgmGen++;
  var gen = bgmGen;
  currentBgmId = id;
  if (bgmPendingTimer) { clearTimeout(bgmPendingTimer); bgmPendingTimer = null; }
  isolateCurrentBgmInstance(true);
  if (!soundOn || document.hidden || hooks.sleepOverlayOpen ||
      (typeof hooks.ptmRun !== "undefined" && hooks.ptmRun &&
       hooks.ptmRun.sleepHold)) {
    /* 鳴らさない状態ではターゲット差し替えだけ行い、再開条件が
       揃った時に startDesiredBgm が最新ターゲットを開始する */
    bgmPhase = soundOn ? "idle" : "muted";
    return;
  }
  if (delayMs > 0) {
    bgmPhase = "pending";
    bgmPendingTimer = setTimeout(function () {
      bgmPendingTimer = null;
      if (gen !== bgmGen || currentBgmId !== id) return; // 古い世代は破棄
      bgmPhase = "idle";
      startDesiredBgm();
    }, delayMs);
    return;
  }
  bgmPhase = "idle";
  startDesiredBgm();
}
/* 曲を切り替える */
function setBgm(id) { requestBgm(id, 0); }
/* メニュー系画面へ入る全遷移の共通入口。既にメニュー曲が
   ターゲットなら止め直さず継続し、旧曲の残り鳴りだけを止め直す */
function enterMenuBgm() {
  if (currentBgmId === "menu") {
    enforceBgmExclusivity();
    requestBgm("menu", 0);
    return;
  }
  requestBgm("menu", 0);
}
/* 遅延して曲を開始する（クリア効果音の0.5秒後にクリア曲を開始）。
   予約中に別の曲へ切り替わったり停止されたりしたら予約は消える */
function scheduleBgm(id, delayMs) {
  if (id === "clear") clearBgmDiag("schedule clear delay=" + delayMs);
  requestBgm(id, delayMs);
}
/* クリア曲の先読み。クリア確定の時点で「次に鳴らす曲」が確定して
   いるため、その時点で要素を作って取得だけ始めておき、開始時の
   取得待ちをなくす。再生はしない（ターゲット・世代は変えない） */
function preloadClearBgm() {
  var name = BGM_ASSET.clear;
  var existed = !!bgmEls[name];
  var el = bgmElement(name);
  el.preload = "auto";
  if (!existed || el.readyState < 2) {
    try { el.load(); } catch (e) {}
  }
}
/* Ver.-89：遅延タイマーで切り替える clear BGM の iOS 再生ロック
   事前解除（DEV_RULES 5.21）。討伐+約950msのタイマー内 play() は
   操作外のため iOS に拒否され blocked 化していた。大ボス突入等の
   ユーザー操作ジェスチャー内で clear 要素をプリロードし、無音
   （muted＋個別ゲイン0）で play()→pause() して要素単位のロックを
   先に外す。曲別個別ゲイン・即時 pause 隔離・世代トークン等の
   排他聖域は弱めない：現在ターゲット／再生中インスタンスの要素
   には触れず、世代・ターゲットも変更しない */
var clearBgmUnlockPending = false;
var clearBgmDiagLog = [];
function clearBgmDiag(msg) {
  /* DEV／PV限定の軽量診断（通常プレイ無影響・コンソールのみ） */
  if (!D.ENABLE_DEV_TAB) return;
  var line = "[clearBgm] " + msg + " phase=" + bgmPhase +
    " target=" + currentBgmId;
  clearBgmDiagLog.push(line);
  if (clearBgmDiagLog.length > 20) clearBgmDiagLog.shift();
}
function unlockClearBgm() {
  var name = BGM_ASSET.clear;
  if (!name || clearBgmUnlockPending) return;
  preloadClearBgm();
  var el = bgmElement(name);
  /* clear が既にターゲット／再生中ならアンロック不要で触らない */
  if (currentBgmId === "clear" ||
      (bgmInstance && bgmInstance.el === el)) {
    clearBgmDiag("unlock skipped (already target)");
    return;
  }
  clearBgmUnlockPending = true;
  silenceBgmElementGain(el); // 個別ゲイン0（Web Audio経由でも無音）
  try { el.muted = true; } catch (e) {}
  if (!el._bgmRouted) { try { el.volume = 0; } catch (e) {} }
  var done = function (ok, err) {
    if (!clearBgmUnlockPending) return;
    clearBgmUnlockPending = false;
    /* 現在インスタンス化していたら本再生を止めない */
    if (!(bgmInstance && bgmInstance.el === el)) {
      pauseBgmElement(el, true); // muted＋pause＋巻き戻しで隔離へ戻す
    }
    clearBgmDiag("unlock " + (ok ? "ok" :
      "rejected " + (err && err.name ? err.name : err)));
  };
  try {
    var p = el.play();
    if (p && p.then) {
      p.then(function () { done(true); },
             function (err) { done(false, err); });
      /* play() が解決しない環境でも無音再生を残さない安全弁 */
      setTimeout(function () { done(false, "timeout"); }, 600);
    } else {
      done(true);
    }
  } catch (e) {
    done(false, e);
  }
}
function bgmElement(name) {
  if (!bgmEls[name]) {
    var el = new Audio();
    el.src = BGM_URLS[name];
    el.loop = true;
    el.preload = "auto";
    el.volume = 0;
    el.addEventListener("playing", function () {
      bgmElRetries[name] = 0;
      var inst = bgmInstance;
      if (!inst || inst.kind !== "element" || inst.el !== el) {
        /* 切り替え後に旧曲が遅れて鳴り始めたら、その瞬間に止める */
        pauseBgmElement(el, true);
        return;
      }
      inst.playPending = false;
      if (!soundOn && !bgmMuteFading) { pauseBgmElement(el, false); return; }
      /* 実際に鳴り始めた瞬間からフェードインする（ロード待ちの間に
         フェードが終わって大音量で始まる事故を防ぐ） */
      if (inst.id === currentBgmId && bgmPhase === "loading") {
        beginBgmFadeIn(inst);
      }
    });
    el.addEventListener("error", function () {
      // 読み込みに失敗したら少し待って取り直す（現在の曲の要素の間だけ）
      var inst = bgmInstance;
      if (!inst || inst.kind !== "element" || inst.asset !== name ||
          inst.id !== currentBgmId) return;
      var gen = inst.gen;
      var tries = (bgmElRetries[name] || 0) + 1;
      bgmElRetries[name] = tries;
      if (tries > 4) { if (bgmPhase === "loading") bgmPhase = "blocked"; return; }
      if (bgmElRetryTimer) clearTimeout(bgmElRetryTimer);
      bgmElRetryTimer = setTimeout(function () {
        bgmElRetryTimer = null;
        var cur = bgmInstance;
        if (cur && cur.kind === "element" && cur.asset === name &&
            cur.id === currentBgmId && cur.gen === gen) {
          try { el.load(); } catch (e) {}
          playBgmElement(el);
        }
      }, 1500 * tries);
    });
    bgmEls[name] = el;
  }
  routeBgmElement(bgmEls[name]); // Context生成後はWeb Audio経由へ（音量を効かせる）
  return bgmEls[name];
}
function beginBgmFadeIn(inst) {
  if (!soundOn || bgmMuteFading) return; // ミュートフェードに割り込まない
  if (!inst || bgmInstance !== inst || inst.id !== currentBgmId) return;
  if (bgmPhase !== "loading" && bgmPhase !== "fading-in") return;
  bgmPhase = "fading-in";
  fadeBgmTo(bgmTargetVol(inst.id), BGM_FADE_IN_MS, function () {
    if (bgmInstance === inst && currentBgmId === inst.id &&
        bgmPhase === "fading-in") {
      bgmPhase = "playing";
    }
  });
}
function playBgmElement(el) {
  var inst = bgmInstance;
  if (!inst || inst.el !== el) return false;
  if (document.hidden || !soundOn) return false;
  if (routeBgmElement(el)) { try { el.volume = 1; } catch (e) {} }
  if (!el.paused || inst.playPending) return false; // 再生中・開始待ちは再playしない
  try { el.muted = false; } catch (e) {} // 隔離時のmutedを解除してから開始
  inst.playPending = true;
  var gen = inst.gen;
  try {
    var p = el.play();
    if (p && p.then) {
      p.then(function () {
        inst.playPending = false;
        if (bgmInstance !== inst || inst.id !== currentBgmId ||
            gen !== inst.gen) {
          /* 遅れて始まった旧曲を止める。ただし同じ要素を新世代が
             再利用して再生中の場合は止めない（A→B→A高速切替） */
          if (!bgmInstance || bgmInstance.el !== el) {
            pauseBgmElement(el, true);
          }
          return;
        }
        if (!soundOn && !bgmMuteFading) { pauseBgmElement(el, false); return; }
        recoverLoadingBgmFadeIn(inst);
      }, function (err) {
        inst.playPending = false;
        if (inst.id === "clear") {
          clearBgmDiag("play rejected " +
            (err && err.name ? err.name : err));
        }
        /* 自動再生ブロック等で未再生のまま止まった場合だけ、次の
           タップ（startDesiredBgm）で1回再開できる状態にする。
           自分でpauseした・世代が変わった場合は何もしない */
        if (bgmInstance === inst && inst.id === currentBgmId &&
            soundOn && !document.hidden && bgmPhase === "loading") {
          bgmPhase = "blocked";
        }
      });
    } else {
      recoverLoadingBgmFadeIn(inst);
    }
  } catch (e) {
    inst.playPending = false;
    if (bgmPhase === "loading") bgmPhase = "blocked";
  }
  return true;
}
/* 要素再生の音量を目標へなめらかに合わせる（互換入口）。
   遷移フェード中は割り込まない */
function rampBgmElementVolume() { applyBgmVolume(true); }
function startBgmInstance(id) {
  var asset = BGM_ASSET[id];
  var el = bgmElement(asset);
  Object.keys(bgmEls).forEach(function (name) {
    if (bgmEls[name] !== el) pauseBgmElement(bgmEls[name], true);
  });
  pauseBgmElement(el, true); // 新曲は頭から（同曲継続経路ではここへ来ない）
  bgmInstance = { id: id, asset: asset, kind: "element", el: el,
                  gen: bgmGen, playPending: false };
  bgmPhase = "loading";
  setBgmGainImmediate(0); // 音量0から開始し、鳴り始めたらフェードイン
  if (!el._bgmRouted) { try { el.volume = 0; } catch (e) {} }
  playBgmElement(el); // 軽量AAC版をストリーミング再生（届いた分から鳴る）
  recoverLoadingBgmFadeIn(bgmInstance);
}
/* 現在のターゲット曲（currentBgmId）が鳴っている状態にする。
   何度呼ばれても二重再生・頭戻しにはならない：再生中／ロード
   待機中／フェード中／遅延開始待ちはそのまま、止まっている時
   だけ同じ位置から再開する（初回アンロックでも同じ） */
function startDesiredBgm() {
  if (document.hidden) return; // 非表示中は止めたまま（復帰時に元の曲を再開）
  if (hooks.sleepOverlayOpen) return; // スリープ再開待ち中は再開ボタン押下まで鳴らさない
  if (typeof hooks.ptmRun !== "undefined" && hooks.ptmRun && hooks.ptmRun.sleepHold) return; // PTM再開待ちも同様
  if (!currentBgmId) return;
  if (bgmPhase === "pending" || bgmPhase === "fading-out") return; // 遅延開始待ち／意図的フェード中は割り込まない
  if (!soundOn) return;
  /* 最初のタップ前は鳴らしたい曲を覚えるだけにする。タップ前に
     再生を試みてもiPhoneに拒否されるため */
  if (!audioGestureSeen && !audioStarted) return;
  var inst = bgmInstance;
  if (inst && inst.id === currentBgmId) {
    if (bgmPhase === "loading" || bgmPhase === "fading-in" ||
        bgmPhase === "playing") {
      recoverLoadingBgmFadeIn(inst); // 再生中なのにloading固まりなら音量を戻す
      if (!inst.el.paused || inst.playPending) return; // 継続中は触らない
      /* 鳴っていたはずが止まっている（割り込み・非表示復帰など）：
         同じ位置から再開し、音量0からフェードインし直す */
      bgmPhase = "loading";
      setBgmGainImmediate(0);
      playBgmElement(inst.el);
      return;
    }
    /* blocked／muted／idle：未再生で止まっている曲を同じ位置から
       1回だけ再開する（巻き戻しなし） */
    bgmPhase = "loading";
    setBgmGainImmediate(0);
    if (!inst.el._bgmRouted) { try { inst.el.volume = 0; } catch (e) {} }
    playBgmElement(inst.el);
    recoverLoadingBgmFadeIn(inst);
    return;
  }
  if (inst) isolateCurrentBgmInstance(true); // 想定外の旧曲は即時隔離

  enforceBgmExclusivity(); // 旧曲の残り鳴りを止め直してから開始
  startBgmInstance(currentBgmId);
}
/* 歯車メニューの音ON/OFFをBGM側へ反映する。OFF時は個別ゲインで
   150msフェードアウトしてから要素を止め（位置は保ち、ONで続きから
   フェードイン再開）、ON時はフェード中ならそのまま音量を戻す。
   OFF中に曲切替が来たら即時隔離され、ON復帰時は最新曲だけ鳴る */
function applyBgmMute() {
  var inst = bgmInstance;
  if (!soundOn) {
    if (bgmMuteFading) return;
    if (inst && inst.kind === "element" &&
        (!inst.el.paused || inst.playPending) &&
        bgmPhase !== "fading-out" && bgmPhase !== "pending") {
      bgmMuteFading = true;
      fadeBgmTo(0, BGM_FADE_OUT_MS, function () {
        bgmMuteFading = false;
        if (!soundOn && bgmInstance === inst) {
          pauseBgmElement(inst.el, false); // 位置は保つ
          bgmPhase = "muted";
        }
      });
    } else if (bgmPhase !== "fading-out" && bgmPhase !== "pending") {
      bgmPhase = "muted";
    }
    return;
  }
  if (bgmMuteFading && inst) {
    /* フェードアウトの途中でONに戻された：止めずに音量だけ戻す */
    bgmMuteFading = false;
    bgmPhase = "fading-in";
    fadeBgmTo(bgmTargetVol(inst.id), BGM_FADE_IN_MS, function () {
      if (bgmInstance === inst && currentBgmId === inst.id) {
        bgmPhase = "playing";
      }
    });
    return;
  }
  if (bgmPhase === "muted") bgmPhase = "idle";
  startDesiredBgm();
}
/* iPhoneのマナーモード対策：無音ファイルを通常の音楽再生として
   ループ再生しておくと、効果音（Web Audio）もマナーモードで
   消されにくくなる。最初のタップの中で開始し、音OFFで止める */
var silentKeeper = null;
function startSilentKeeper() {
  if (!soundOn) return;
  if (!silentKeeper) {
    silentKeeper = new Audio();
    silentKeeper.src = "assets/silence.mp3";
    silentKeeper.loop = true;
    silentKeeper.volume = 1; // 中身は無音。音量を下げると対策にならない
  }
  if (silentKeeper.paused) {
    try {
      var p = silentKeeper.play();
      if (p && p.catch) p.catch(function () { /* 次のタップで再試行 */ });
    } catch (e) { /* 次のタップで再試行 */ }
  }
}
function stopSilentKeeper() {
  if (silentKeeper && !silentKeeper.paused) silentKeeper.pause();
}
/* 音が実際に鳴らせる状態かどうか。自動再生制限で止まったContextは
   currentTimeが進まないため、そこへ音を予約すると有効化の瞬間に
   溜まった音が一斉に鳴ってしまう。SE・BGMはすべてこの判定を通す */
function audioReady() {
  if (!!audioCtx && audioCtx.state === "running") {
    scheduleCtxClockProbe(); // 再生試行時のゾンビ検知（間引き付き）
    /* Ver.-74：running表示でも currentTime 凍結の疑いがある間は
       「鳴らせる」と判定しない。止まったContextへ予約すると無音
       のまま溜まり、素材SEの要素再生フォールバックも効かなく
       なるため。疑いは進行確認で解除されるか、次の操作の
       再構築で解消する */
    if (audioZombieSuspect) return false;
    return true;
  }
  /* SE発音直前の自動復帰：合成SEはすべてこの判定を通るため、
     suspended／interrupted ならここで resume を試みる（間引き付き）。
     止まったContextへ音を予約しない判定自体は従来どおり */
  if (audioCtx && soundOn && audioGestureSeen && !rebuildingAudio) {
    attemptAudioResume(false);
  }
  return false;
}
/* iPhoneのマナーモードでも効果音が消えないよう、音声セッションを
   「再生」扱いにする（対応環境のみ） */
function setPlaybackAudioSession() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = "playback";
  } catch (e) {}
}
function onAudioRunning() {
  if (!audioCtx || audioCtx.state !== "running") return;
  /* Ver.-74：running到達だけでゾンビ疑いを無条件解除しない。
     resume失敗の疑いはここで解除してよいが、currentTime凍結の
     疑いは進行ウォッチドッグで実際に進んだと確認できるまで
     残す（running表示のまま止まるゾンビ状態の素通り防止） */
  if (audioZombieReason !== "clock-frozen") clearZombieSuspect();
  resumePendingSince = 0;
  ctxClockSample = { ctx: audioCtx, time: audioCtx.currentTime,
                     atMs: performance.now() };
  sweepExpiredVoices(); // 復帰時に期限切れスロットを掃除する
  var first = !audioStarted;
  audioStarted = true;
  if (masterGain && soundOn && masterGain.gain.value < 0.4) {
    masterGain.gain.value = SE_MASTER_GAIN; // ミュート残りを解除
  }
  sampleDecodeTries = {};
  decodeSamples(true); // 止まっている間にデコードできなかった素材を再試行
  startSilentKeeper();
  startDesiredBgm(); // BGMを即座に開始（コイン投入を待たない）
  applyBgmVolume(true); // ダッキング状態込みの音量へ合わせ直す
  if (first) playOpeningCatchup();
  scheduleCtxClockProbe(); // running到達後のcurrentTime進行確認
}
/* resume 試行（suspended／iOS特有の interrupted 両対応）。
   ユーザー操作の中で試しても約0.7秒以内に running へ戻らなければ
   「ゾンビ化疑い」とし、次のユーザー操作で Context を再構築する。
   Ver.-74：ユーザー操作起点では800ms間引きをバイパスし、必ず
   操作イベントの中で resume() を実行する（iOSは操作外の
   resume() が効かないことがあるため、間引きで握り潰さない）。
   BGM要素・無音キーパーの再開は resume() 解決／running確認後
   の onAudioRunning() に寄せ、ここでは開始しない（世代トークン
   ＝ctx同一性判定＋bgmGen／currentBgmId で古い解決コール
   バックによる二重再生を遮断する） */
function attemptAudioResume(fromGesture) {
  if (!audioCtx || audioCtx.state === "running" || !soundOn) return;
  if (audioCtx.state === "closed") {
    if (fromGesture) rebuildAudioContext();
    return;
  }
  var nowMs = performance.now();
  if (!fromGesture && resumePendingSince &&
      nowMs - resumePendingSince < 800) return;
  if (!fromGesture && nowMs - lastResumeAttemptAt < 300) return;
  lastResumeAttemptAt = nowMs;
  resumePendingSince = nowMs;
  setPlaybackAudioSession();
  var ctx = audioCtx;
  try {
    var p = ctx.resume();
    if (p && p.then) {
      p.then(function () {
        if (audioCtx !== ctx) return;
        resumePendingSince = 0;
        if (ctx.state === "running") onAudioRunning();
        else if (fromGesture) markZombieSuspect("resume-failed");
      }, function () {
        if (audioCtx !== ctx) return;
        resumePendingSince = 0;
        if (fromGesture) markZombieSuspect("resume-failed"); // 次の操作で再構築
      });
    }
  } catch (e) {
    resumePendingSince = 0;
    if (fromGesture) markZombieSuspect("resume-failed");
  }
  if (resumeCheckTimer) clearTimeout(resumeCheckTimer);
  resumeCheckTimer = setTimeout(function () {
    resumeCheckTimer = null;
    if (audioCtx !== ctx) return;
    if (ctx.state === "running") { onAudioRunning(); return; }
    resumePendingSince = 0;
    /* 操作の中で resume しても戻らない＝ゾンビ化疑い。
       操作外の試行だけでは疑いにしない（初回タップ待ちと区別） */
    if (fromGesture && audioStarted) markZombieSuspect("resume-failed");
  }, 700);
  if (ctx.state === "running") onAudioRunning(); // 同期復帰する環境向け
}
/* AudioContext と音声グラフ（マスターゲイン／SEリミッター／残響／
   BGMゲイン）を構築する。初回生成とゾンビ再構築で共用する */
function buildAudioGraph() {
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  var comp = audioCtx.createDynamicsCompressor();
  comp.threshold.value = -20; comp.ratio.value = 8;
  comp.attack.value = 0.002; comp.release.value = 0.18;
  comp.connect(audioCtx.destination);
  masterGain = audioCtx.createGain();
  masterGain.gain.value = soundOn ? SE_MASTER_GAIN : 0;
  masterGain.connect(comp);
  // SE専用リミッター（BGMは通さない）
  var limiter = audioCtx.createDynamicsCompressor();
  limiter.threshold.value = -7; limiter.knee.value = 3;
  limiter.ratio.value = 18; limiter.attack.value = 0.001;
  limiter.release.value = 0.14;
  limiter.connect(masterGain);
  seBus = limiter;
  // BGM合流バス（Ver.-73）：音量1固定。曲ごとの個別ゲインが
  // ここへ合流する（SEのコンプレッサーは通さない）
  bgmBus = audioCtx.createGain();
  bgmBus.gain.value = 1;
  // BGM後段の緩いリミッター：ピークだけを抑え、SEとの合算でも
  // クリッピングしないようにする（平均音量にはほぼ影響しない）
  var bgmLimiter = audioCtx.createDynamicsCompressor();
  bgmLimiter.threshold.value = -6; bgmLimiter.knee.value = 12;
  bgmLimiter.ratio.value = 4; bgmLimiter.attack.value = 0.003;
  bgmLimiter.release.value = 0.25;
  bgmBus.connect(bgmLimiter);
  bgmLimiter.connect(audioCtx.destination);
  // 短い残響（生成したインパルス応答）
  var len = Math.floor(audioCtx.sampleRate * 0.55);
  var ir = audioCtx.createBuffer(2, len, audioCtx.sampleRate);
  for (var ch = 0; ch < 2; ch++) {
    var d = ir.getChannelData(ch);
    for (var i = 0; i < len; i++) d[i] = (Math.random()*2-1) * Math.pow(1 - i/len, 2.6);
  }
  var conv = audioCtx.createConvolver(); conv.buffer = ir;
  var wet = audioCtx.createGain(); wet.gain.value = 0.32;
  conv.connect(wet); wet.connect(seBus); // 残響もリミッターを通す
  reverbSend = audioCtx.createGain(); reverbSend.gain.value = 1;
  reverbSend.connect(conv);
  // ノイズ用バッファ
  noiseBuf = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.5, audioCtx.sampleRate);
  var nd = noiseBuf.getChannelData(0);
  for (var j = 0; j < nd.length; j++) nd[j] = Math.random()*2-1;
  if (audioCtx.addEventListener) {
    audioCtx.addEventListener("statechange", function () {
      if (audioCtx && audioCtx.state === "running") onAudioRunning();
      else if (audioCtx && audioCtx.state === "interrupted" && audioGestureSeen) {
        attemptAudioResume(false);
      }
    });
  }
  Object.keys(bgmEls).forEach(function (name) { routeBgmElement(bgmEls[name]); });
}
/* ゾンビ化フォールバック：画面収録・通知割り込み等の後に resume が
   反応せず interrupted／closed に張り付いた Context、および
   Ver.-74で検知する running表示のまま currentTime が止まる
   Context を、ユーザー操作の中で作り直す。BGMは再生位置・曲・
   ダッキング状態を保って要素ごと再生成する（旧Contextへ接続済み
   要素は再接続できないため、既存要素へ createMediaElementSource
   を二重接続して InvalidStateError になる経路はない：旧要素は
   全て muted＋pause＋src除去して bgmEls ごと破棄し、新要素だけが
   新Contextで個別ゲイン付きに接続される）。世代トークン
   （bgmGen++）で旧Context向けコールバックを破棄し、曲別個別
   ゲイン・即時pause隔離が破綻して二重再生になることもない。
   素材SEは取り直す（その間は要素再生フォールバックが鳴る） */
function rebuildAudioContext() {
  var nowMs = performance.now();
  if (rebuildingAudio || nowMs - lastRebuildAt < 1500) return false;
  rebuildingAudio = true;
  lastRebuildAt = nowMs;
  var oldCtx = audioCtx;
  var inst = bgmInstance;
  var resumeInfo = inst && inst.el ? {
    id: inst.id, asset: inst.asset,
    time: inst.el.currentTime || 0, paused: !!inst.el.paused
  } : null;
  voiceRegistry.slice().forEach(function (entry) { releaseVoice(entry, false); });
  if (typeof activeCoinClicks !== "undefined") {
    activeCoinClicks.slice().forEach(function (voice) {
      if (typeof finishCoinClickVoice === "function") finishCoinClickVoice(voice);
    });
  }
  bgmGen++; // 旧Context向けのフェード／遅延コールバックを破棄
  clearBgmTimers();
  bgmMuteFading = false;
  Object.keys(bgmEls).forEach(function (name) {
    var el = bgmEls[name];
    try { el.muted = true; } catch (e) {} // 即時pause隔離（旧要素は破棄）
    try { el.pause(); } catch (e) {}
    try { el.removeAttribute("src"); el.load(); } catch (e) {}
  });
  bgmEls = {}; bgmInstance = null;
  audioCtx = null; masterGain = null; seBus = null;
  reverbSend = null; noiseBuf = null; bgmBus = null;
  sampleBuffers = {}; sampleRaw = {}; sampleFetching = {};
  sampleDecoding = {}; sampleDecodeTries = {};
  if (oldCtx) { try { oldCtx.close(); } catch (e) {} }
  try {
    buildAudioGraph();
  } catch (e) {
    audioCtx = null;
    rebuildingAudio = false;
    return false;
  }
  audioRebuildCount++;
  clearZombieSuspect();
  resumePendingSince = 0;
  if (ctxClockProbeTimer) { clearTimeout(ctxClockProbeTimer); ctxClockProbeTimer = null; }
  ctxClockSample = null; lastCtxClockProbeAt = 0;
  loadSamples();
  if (resumeInfo && currentBgmId === resumeInfo.id) {
    var el = bgmElement(resumeInfo.asset);
    bgmInstance = { id: resumeInfo.id, asset: resumeInfo.asset,
                    kind: "element", el: el, gen: bgmGen,
                    playPending: false };
    try { el.currentTime = resumeInfo.time; } catch (e) {}
    /* 位置を保ったまま音量0から再開し、鳴り始めたらフェードイン。
       Ver.-74：新Contextが running でない間は要素再生を始めず、
       resume() 解決／running確認後の onAudioRunning() →
       startDesiredBgm() で同じ位置から開始する（世代トークンで
       二重再生なし） */
    bgmPhase = soundOn && !resumeInfo.paused ? "loading" : "idle";
    setBgmGainImmediate(0);
    if (soundOn && !resumeInfo.paused && !document.hidden &&
        audioCtx.state === "running") {
      playBgmElement(el);
    }
  } else {
    bgmPhase = "idle"; // ターゲット曲は下の開始処理が開始
  }
  rebuildingAudio = false;
  if (audioCtx.state === "running") {
    startSilentKeeper();
    startDesiredBgm();
    scheduleCtxClockProbe(); // 新ContextのcurrentTime進行確認
  } else {
    /* 操作の中で resume() し、BGM・無音キーパーは解決後の
       onAudioRunning() で開始する */
    attemptAudioResume(true);
  }
  return true;
}
/* 音声復帰の統一入口（Ver.2026-12-25-24）。
   タップ／visibility／pageshow／focus／メニュー開閉／スリープ復帰／
   サウンドON／SE直前はすべてここを通る。suspended だけでなく
   iOS特有の interrupted でも resume し、ゾンビ化疑いのときは
   ユーザー操作の中で Context＋マスターゲインを再構築する */
function ensureAudioReady(fromGesture) {
  setPlaybackAudioSession();
  if (rebuildingAudio) return false;
  if (!audioCtx) {
    try { buildAudioGraph(); } catch (e) { audioCtx = null; }
  }
  var nowMs = performance.now();
  if (fromGesture || nowMs - lastEnsureLoadAt > 600) {
    lastEnsureLoadAt = nowMs;
    loadSamples();
    decodeSamples(!!fromGesture);
  }
  if (!audioCtx) return false;
  if (fromGesture) audioGestureSeen = true;
  if (audioCtx.state === "running") {
    /* Ver.-74：running表示でも currentTime 凍結の疑いがあれば
       素通りしない。進行が証明できれば誤検知／回復済みとして
       解除し、証明できない疑いはユーザー操作の中で同期的に
       再構築する。操作外（復帰トリガー等）では進行ウォッチ
       ドッグで測り直し、次の操作に再構築を委ねる */
    if (audioZombieSuspect && ctxClockProvenAdvancing()) {
      clearZombieSuspect();
    }
    if (fromGesture && audioZombieSuspect) return rebuildAudioContext();
    scheduleCtxClockProbe();
    /* 疑いが残る間はBGM・無音キーパーを開始しない（位置保持）。
       次の操作の再構築、または進行確認による疑い解除後の
       定期確認で再開する */
    if (audioZombieSuspect && audioStarted) return false;
    if (masterGain && soundOn && masterGain.gain.value < 0.4) {
      masterGain.gain.value = SE_MASTER_GAIN; // ゲインが0に張り付いた状態を解除
    }
    sweepExpiredVoices();
    if (!audioStarted) {
      onAudioRunning(); // 初回アンロック時のみ全復帰処理
    } else {
      /* 既に running かつ開始済み：通常タップごとに
         onAudioRunning→applyBgmVolume→fadeBgmTo を連打しない。
         止まっているBGMの再開と、目標音量とのズレがある時だけ反映 */
      startSilentKeeper();
      startDesiredBgm();
      if (bgmVolumeNeedsApply()) applyBgmVolume(true);
    }
    return true;
  }
  if (audioCtx.state === "closed") {
    if (fromGesture) return rebuildAudioContext();
    return false;
  }
  if (fromGesture && audioZombieSuspect) return rebuildAudioContext();
  if (fromGesture) {
    try { // iOS向け：ユーザー操作の中で無音を1回鳴らして解除する
      var silent = audioCtx.createBufferSource();
      silent.buffer = audioCtx.createBuffer(1, 1, audioCtx.sampleRate);
      silent.connect(audioCtx.destination);
      silent.start(0);
    } catch (e) {}
  }
  /* まず効果音側（Web Audio）を再開してから音楽再生を始める。
     逆順だとiPhoneで要素再生に割り込まれてContextが止まった
     ままになり、BGMだけ鳴って効果音が全部消えることがある。
     Ver.-74：BGM要素・無音キーパーは resume() の解決／running
     確認後の onAudioRunning() で開始し、解決前に要素再生を
     始めない（開始は常に最新ターゲット曲・世代トークン経由の
     startDesiredBgm() なので、画面切替・連続操作でも二重再生
     にならない）。操作起点の resume() は間引きをバイパスして
     必ずこの操作イベントの中で実行される */
  attemptAudioResume(!!fromGesture);
  if (fromGesture) {
    setTimeout(function () { attemptAudioResume(false); }, 150);
    setTimeout(function () { attemptAudioResume(false); }, 600);
  }
  return audioCtx.state === "running";
}
/* 既存呼び出し互換：ensureAudio／reviveAudio は統一入口へ寄せる */
function ensureAudio(fromGesture) { return ensureAudioReady(fromGesture); }
function reviveAudio() { ensureAudioReady(false); }
ensureAudio();
/* 画面のどこかを最初にタップ（またはキー入力）した時点で有効化する。
   コインを落とす操作でなくてもよく、開幕セットアップ中・カットイン中・
   メニュー操作中でも鳴り始める。有効化後も残しておき、電話や
   バックグラウンド復帰で止まった場合も次のタップで再開できるようにする */
["pointerdown", "touchstart", "touchend", "pointerup",
 "mousedown", "click", "keydown"].forEach(function (type) {
  window.addEventListener(type, function () { ensureAudioReady(true); },
    { capture: true, passive: true });
});
/* 復帰トリガー：focus／pageshow／visibilitychange（visible）でも
   統一入口で復帰を試みる。スリープ再開待ち中は再開ボタンの
   ユーザー操作に任せ、裏で鳴らし始めない */
window.addEventListener("focus", function () {
  if (!hooks.sleepPaused) ensureAudioReady(false);
});
window.addEventListener("pageshow", function () {
  if (!hooks.sleepPaused) ensureAudioReady(false);
});
document.addEventListener("visibilitychange", function () {
  if (!document.hidden && !hooks.sleepPaused) ensureAudioReady(false);
});
/* バックグラウンド移行/復帰の音声側処理。イベント登録は本体側の
   ハンドラ（visibilitychange / pagehide / pageshow）に一本化し、
   そこから audio.onHidden() / audio.onVisible() を明示呼び出しする
   （二重登録による二重再生・無音化を防ぐ） */
function pauseBgmForHide() {
  /* 非表示移行ではフェード／遅延タイマーを残さず即時確定する。
     ターゲット曲キーは保ち、復帰時に最新ターゲットを続きから
     （切替途中だった旧曲は巻き戻して破棄）再開する */
  if (bgmPendingTimer) { clearTimeout(bgmPendingTimer); bgmPendingTimer = null; }
  clearBgmFadeTimers();
  var inst = bgmInstance;
  if (bgmPhase === "fading-out" && inst) {
    pauseBgmElement(inst.el, true);
    bgmInstance = null;
    bgmPhase = "idle";
  } else if (inst && inst.el) {
    inst.playPending = false;
    pauseBgmElement(inst.el, false); // 再生位置は保つ
    if (bgmMuteFading) bgmPhase = "muted";
    else if (bgmPhase === "pending") bgmPhase = "idle";
  } else if (bgmPhase === "pending") {
    bgmPhase = "idle";
  }
  bgmMuteFading = false;
}
function onHidden() {
  cancelCoinClicks(); // 離脱・非表示時に予約／余韻の硬貨音を残さない
  pauseBgmForHide(); stopSilentKeeper();
}
function onVisible() {
  if (audioGestureSeen) {
    /* Ver.-74：復帰時は ensureAudioReady に寄せる。runningなら
       その中で元の曲を続きから再開＋currentTime進行確認、
       suspended／interruptedなら resume() 解決後の
       onAudioRunning() で開始する（解決前の要素再生で
       二重再生・無音化を起こさない） */
    ensureAudioReady(false);
  }
}
/* 歯車メニューの音ON/OFF。SEマスターもBGMも短フェードで
   切り替え、波形のハードカット（プツッ音）を出さない。
   BGMの再生位置は保ち、ONで続きからフェードイン再開する */
function isSoundOn() { return soundOn; }
function rampMasterGain(value, ms) {
  if (!masterGain || !audioCtx) return;
  try {
    var now = audioCtx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.linearRampToValueAtTime(value, now + ms / 1000);
  } catch (e) { try { masterGain.gain.value = value; } catch (e2) {} }
}
function setSoundOn(v) {
  soundOn = !!v;
  rampMasterGain(soundOn ? SE_MASTER_GAIN : 0, 120);
  applyBgmMute(); // ダッキング中でも目標音量（78%）へ正しく戻る
  if (soundOn) ensureAudioReady(true); else stopSilentKeeper();
  return soundOn;
}
/* ロード画面の loadingBgmStarted() 用：指定曲が実際に鳴り始めて
   少し進んだか（バッファ待ちでは currentTime が進まないため） */
function isBgmPlayingId(id) {
  var inst = bgmInstance;
  return !!(inst && inst.id === id && inst.el &&
    !inst.el.paused && inst.el.currentTime > 0.25);
}
function needsBgmStart(id) {
  /* ロード待機・フェード中・遅延開始待ちは「開始済み」として扱い、
     ロード画面の定期確認から再play・頭戻しを起こさない */
  if (id !== currentBgmId) return true;
  if (bgmPhase === "pending" || bgmPhase === "fading-out" ||
      bgmPhase === "loading" || bgmPhase === "fading-in") return false;
  var inst = bgmInstance;
  return !inst || inst.id !== id || inst.el.paused;
}
/* 効果音側が割り込みで止まったままになっていないかの定期確認。
   最初のタップ後だけ、止まっていたら再開を試みる（軽い確認のみ） */
setInterval(function () {
  sweepExpiredVoices(); // onended未発火でもスロットを解放し続ける
  if (audioGestureSeen && soundOn && !document.hidden && !hooks.sleepPaused) {
    ensureAudioReady(false);
  }
}, 2000);
function out(vol, t, dur, wetAmt) {
  var g = audioCtx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  g.connect(seBus || masterGain);
  if (wetAmt > 0) {
    var w = audioCtx.createGain(); w.gain.value = wetAmt;
    g.connect(w); w.connect(reverbSend);
  }
  return g;
}
function partial(freq, t, dur, vol, type, wet, priority) {
  var voice = acquireVoice(Math.max(0, t - audioCtx.currentTime) + dur + 0.05,
    priority || 0);
  if (!voice) return false;
  var o = audioCtx.createOscillator();
  o.type = type || "sine"; o.frequency.value = freq;
  o.connect(out(vol, t, dur, wet == null ? 0.5 : wet));
  bindVoiceSource(voice, o);
  try { o.start(t); o.stop(t + dur + 0.05); }
  catch (e) { releaseVoice(voice, false); return false; }
  return true;
}
function noiseHit(t, dur, vol, freq, q, sweepTo, priority) {
  var voice = acquireVoice(Math.max(0, t - audioCtx.currentTime) + dur + 0.05,
    priority || 0);
  if (!voice) return false;
  var src = audioCtx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  var bp = audioCtx.createBiquadFilter(); bp.type = "bandpass";
  bp.frequency.setValueAtTime(freq, t); bp.Q.value = q;
  if (sweepTo) bp.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  src.connect(bp); bp.connect(out(vol, t, dur, 0.25));
  bindVoiceSource(voice, src);
  try { src.start(lt); src.stop(lt + dur + 0.05); }
  catch (e) { releaseVoice(voice, false); return false; }
  return true;
}
/* ハイパスノイズの短いアタック（硬貨クリックの「カッ」・シンバル風
   きらめき用）。残響は薄く、乾いた質感にする */
function hpNoise(t, dur, vol, freq, priority) {
  if (!noiseBuf) return false;
  var voice = acquireVoice(Math.max(0, t - audioCtx.currentTime) + dur + 0.05,
    priority || 0);
  if (!voice) return false;
  var src = audioCtx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  var hp = audioCtx.createBiquadFilter(); hp.type = "highpass";
  hp.frequency.value = freq; hp.Q.value = 0.7;
  src.connect(hp); hp.connect(out(vol, t, dur, 0.12));
  bindVoiceSource(voice, src);
  try { src.start(lt); src.stop(lt + dur + 0.05); }
  catch (e) { releaseVoice(voice, false); return false; }
  return true;
}
/* ブラス風の1音：のこぎり波＋1オクターブ下の矩形波をローパスで
   丸め、アタックで少し開いてから閉じる。出撃ファンファーレ用 */
function brassTone(freq, t, dur, vol) {
  if (sweepExpiredVoices() > 36) return;
  var lp = audioCtx.createBiquadFilter(); lp.type = "lowpass";
  lp.frequency.setValueAtTime(750, t);
  lp.frequency.exponentialRampToValueAtTime(2600, t + 0.05);
  lp.frequency.exponentialRampToValueAtTime(1100, t + dur);
  lp.Q.value = 0.8;
  lp.connect(out(vol, t, dur, 0.35));
  [["sawtooth", freq, 1], ["square", freq / 2, 0.45]].forEach(function (spec) {
    var o = audioCtx.createOscillator();
    o.type = spec[0]; o.frequency.value = spec[1];
    var g = audioCtx.createGain(); g.gain.value = spec[2];
    o.connect(g); g.connect(lp);
    var voice = acquireVoice(Math.max(0, t - audioCtx.currentTime) + dur + 0.05, 1);
    if (!voice) return;
    bindVoiceSource(voice, o);
    try { o.start(t); o.stop(t + dur + 0.05); }
    catch (e) { releaseVoice(voice, false); }
  });
}
// コンボで少しずつ上がる音程（最大で約半オクターブ）
function comboPitch() { return Math.pow(2, Math.min(hooks.combo, 24) / 48); }
var COIN_GET_GAIN = 1.55;
function clinkOne(t, strength, gainScale) {
  var base = (2350 + Math.random()*900) * comboPitch();
  var gScale = (typeof gainScale === "number" && gainScale > 0) ? gainScale : 1;
  var vol = Math.min(0.16, 0.025 + strength * 0.016) * gScale * coinSeScale();
  partial(base, t, 0.34, vol);
  partial(base * 2.76, t, 0.20, vol * 0.55);
  partial(base * 5.40, t, 0.11, vol * 0.30);
  partial(base * 8.93, t, 0.06, vol * 0.16);
  noiseHit(t, 0.045, vol * 0.7, 6500 + Math.random()*2500, 1.1);
}
/* コイン音4区分（Ver.2026-12-26-41）：
   ①通常プレイ中の床着地音（ボーナス降下の着地 playBoardCoinSound と
     床／コイン接触 clink）だけをこのフラグ false で無音維持。
   ②開幕投下音（playOpeningLandSound）は分離して復活（フラグ対象外）。
   ③投入音（playInsertSound）維持。④手前回収音（chime）は
     Ver.-47で、Ver.-39以前に物理着地／衝突時に鳴っていた
     clink（下記）を回収GET専用に呼び出す（床ミュート対象外）。
   trueへ戻せば①も即復帰する */
var ENABLE_COIN_LAND_SE = false;
/* Ver.-39以前の盤面着地／衝突音そのもの：physics.js が着地・
   接触の衝撃速度を impactQueue へ積み、battle.js が
   clink(最大衝撃速度, 同時衝撃数) で呼んでいた。clinkOne の
   基音は (2350〜3250Hz)×comboPitch()、倍音×2.76／×5.40／
   ×8.93＋高域ノイズ。投入／開幕の確定硬貨クリック音
   （playCoinClick、基音1568Hz）とは別関数・別音色。
   床／コイン接触としての再生は clink() 側でミュートし、
   回収GETだけがこの本体を直接呼ぶ */
function playImpactClink(strength, count, gainScale) {
  if (!soundOn) return;
  if (!audioReady()) { ensureAudioReady(false); return; }
  if (coinSeScale() === 0) return; // 暗転完了後は残りコインの衝突音を完全停止
  var now = performance.now();
  if (now - lastClink < 24) return;
  lastClink = now;
  var t = audioCtx.currentTime;
  // 雪崩（同時衝突が多い）ほど音を重ねて厚くする。最大4重まで
  var layers = Math.min(4, 1 + Math.floor(Math.log2(Math.max(1, count || 1))));
  for (var i = 0; i < layers; i++) {
    clinkOne(t + i * (0.016 + Math.random()*0.014), strength * (1 - i*0.18), gainScale);
  }
}
function clink(strength, count) {
  if (!ENABLE_COIN_LAND_SE) return; // プレイ中の床／コイン接触音は無音維持
  playImpactClink(strength, count);
}
/* 盤面へコインを落とす・置く系SEの統一入口（2026-12-25-17）：
   タップ投入着地（連打・時間凍結中0.5秒長押し自動連打含む）、
   敵撃破報酬降下、スキル／ギミック／ボーナス降下はすべて
   battle.js dropCoin の着地トリガーからここを通り、開幕配置と
   同じ確定「硬貨クリック音」（下の playCoinClick、基音1568Hz等）
   で鳴る。物理の常時接触（clink）では発火させない。
   ガード：最小発音間隔38ms・同時最大4声・同時数に応じた
   ゲイン低下＋seBusリミッターで、大量降下・高速連打でも
   音割れしない。通常の1枚タップ（間隔38ms以上）は毎回確実に鳴る。
   se_03素材・旧チャリン合成は盤面降下には使わない。 */
var lastInsertSeAt = 0, insertVoices = 0;
function playBoardCoinSound() {
  if (!ENABLE_COIN_LAND_SE) return; // 盤面着地音のみ一時無音（投入音は下記）
  playBoardCoinClick();
}
function playBoardCoinClick() {
  if (hooks.sleepPaused) return; // スリープ再開待ち中は鳴らさない
  if (!soundOn) return;
  var scale = coinSeScale();
  if (scale === 0) return; // 暗転完了後は鳴らさない
  var nowMs = performance.now();
  if (nowMs - lastInsertSeAt < 38 || insertVoices >= 4) return;
  if (!audioReady()) { ensureAudioReady(false); return; }
  lastInsertSeAt = nowMs;
  var density = 1 / Math.sqrt(1 + insertVoices);
  insertVoices++;
  var done = false;
  var finish = function () {
    if (done) return;
    done = true;
    insertVoices = Math.max(0, insertVoices - 1);
  };
  if (!playCoinClick({
    maxVoices: 4,
    gainScale: scale * density,
    onended: finish
  })) finish();
}
/* コイン投入音は着地音フラグの対象外で従来通り鳴らす
   （タップ投入の確定硬貨クリック音。UI等の既存呼び出しも維持） */
function playInsertSound() { playBoardCoinClick(); }
/* 確定「硬貨クリック音」共通合成エンジン（2026-12-25-16確定・
   -17で役割分離）：ジェネレーターで確定した値をそのまま定数化し、
   開幕配置と盤面への全コイン降下（タップ投入・撃破報酬・
   スキル／ボーナス降下）で完全に同一の音を使う。手前落下
   （獲得）はこの音ではなく、物理着地／衝突音 clink を使う
   （Ver.-47）。音階上昇・se_03素材レイヤーは使わない。
   - 基音1568Hz、下成分×0.5=50%、倍音×1.335=32%、×2.00=25%、
     ×2.99=25%、×3.33=45%、×3.99=25%（基音自体は100%）
   - 余韻0.18秒、減衰の鋭さ45%、ノイズ14%／2000Hz／22ms、
     金属感24%（高倍音の持続とノイズ共振Qへ反映）、
     丸み1%＝ローパス約15600Hz、音量85%、揺らぎ±0.5%
   - 開幕カーブ0%＝完全等間隔、アクセント強さ100%／間隔375ms
     （375ms周期の山で最大+18%のリミッター安全なうねり）、
     同時重なり0%＝1アイテム／1落下につき重ね音を作らない。
   予約・再生中の声は cancelCoinClicks() で即座に止められる。 */
var COIN_CLICK = {
  baseHz: 1568,
  partials: [
    { ratio: 0.5,   vol: 0.50 },
    { ratio: 1.0,   vol: 1.00 },
    { ratio: 1.335, vol: 0.32 },
    { ratio: 2.00,  vol: 0.25 },
    { ratio: 2.99,  vol: 0.25 },
    { ratio: 3.33,  vol: 0.45 },
    { ratio: 3.99,  vol: 0.25 }
  ],
  decaySec: 0.18,
  decaySharpness: 0.45,
  noiseVol: 0.14,
  noiseHz: 2000,
  noiseSec: 0.022,
  metallic: 0.24,
  lowpassHz: 15600, // 丸み1%
  volume: 0.85,
  wobble: 0.005, // ±0.5%
  openingCurve: 0,
  accentStrength: 1.00,
  accentIntervalMs: 375,
  overlap: 0,
  baseAmp: 0.20 // 倍音合計が割れないための基準振幅（音量85%を掛ける）
};
var coinClickVoices = 0;
var activeCoinClicks = [];
var openingCoinCancelled = false;
var openingSeMissed = 0;
function coinClickAccentGain(elapsedMs) {
  if (typeof elapsedMs !== "number" || !isFinite(elapsedMs)) return 1;
  var phase = ((elapsedMs % COIN_CLICK.accentIntervalMs) +
    COIN_CLICK.accentIntervalMs) % COIN_CLICK.accentIntervalMs;
  var wave = 0.5 + 0.5 * Math.cos(
    phase / COIN_CLICK.accentIntervalMs * Math.PI * 2);
  return 1 + 0.18 * COIN_CLICK.accentStrength * wave;
}
function finishCoinClickVoice(voice) {
  if (!voice || voice.finished) return;
  voice.finished = true;
  if (voice.timer) { clearTimeout(voice.timer); voice.timer = null; }
  var idx = activeCoinClicks.indexOf(voice);
  if (idx >= 0) activeCoinClicks.splice(idx, 1);
  coinClickVoices = Math.max(0, coinClickVoices - 1);
  if (voice.onended) voice.onended();
}
function cancelCoinClicks() {
  openingCoinCancelled = true;
  openingSeMissed = 0;
  if (!audioCtx) {
    activeCoinClicks.slice().forEach(finishCoinClickVoice);
    return;
  }
  var now = audioCtx.currentTime;
  activeCoinClicks.slice().forEach(function (voice) {
    try {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0.0001, now, 0.004);
    } catch (e) {}
    voice.sources.forEach(function (src) {
      try { src.stop(now + 0.02); } catch (e) {}
    });
    /* 終了通知が来ない環境でも同時数カウントを残さない */
    if (voice.timer) clearTimeout(voice.timer);
    voice.timer = setTimeout(function () {
      finishCoinClickVoice(voice);
    }, 45);
  });
}
function beginOpeningCoinSequence() {
  cancelCoinClicks(); // 前回の予約・余韻を持ち越さない
  openingCoinCancelled = false;
  openingSeMissed = 0;
}
function resumeOpeningCoinSequence() {
  /* 歯車メニュー等の短い一時停止から戻った時だけ、未来の着地分を
     再開する。停止中に過ぎた分は補って鳴らさず、見た目と音の
     同期を崩さない。 */
  if (hooks.openingActive) openingCoinCancelled = false;
}
function coinClickEnvelope(gain, t, dur, peak) {
  var attack = 0.0015;
  var kneeAt = t + Math.max(attack + 0.004, dur * 0.35);
  var knee = Math.max(0.0009,
    peak * Math.exp(-(1 + COIN_CLICK.decaySharpness * 4)));
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
  gain.gain.exponentialRampToValueAtTime(knee, kneeAt);
  gain.gain.exponentialRampToValueAtTime(0.0008, t + dur);
}
function playCoinClick(opts) {
  opts = opts || {};
  if (!soundOn || !audioReady()) return false;
  var maxVoices = opts.maxVoices || 6;
  if (coinClickVoices >= maxVoices) return false;
  var t = audioCtx.currentTime;
  var wobble = 1 + (Math.random() * 2 - 1) * COIN_CLICK.wobble;
  var gainScale = (typeof opts.gainScale === "number" ? opts.gainScale : 1) *
    (typeof opts.accentGain === "number" ? opts.accentGain : 1);
  var voiceGain = audioCtx.createGain();
  voiceGain.gain.value = 1;
  var lowpass = audioCtx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = COIN_CLICK.lowpassHz;
  lowpass.Q.value = 0.5;
  voiceGain.connect(lowpass);
  lowpass.connect(seBus || masterGain);
  var voice = {
    gain: voiceGain, sources: [], finished: false,
    timer: null, onended: opts.onended || null
  };
  activeCoinClicks.push(voice);
  coinClickVoices++;
  function track(src, durSec) {
    voice.sources.push(src);
    /* 硬貨クリックは重要SE（優先度2）。上限時は最古の低優先を
       奪って必ず鳴り、onended未発火でも期限で回収される */
    var entry = acquireVoice(durSec || 0.25, 2);
    if (!entry) return false;
    bindVoiceSource(entry, src);
    return true;
  }
  COIN_CLICK.partials.forEach(function (part) {
    var osc = audioCtx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = COIN_CLICK.baseHz * part.ratio * wobble;
    var g = audioCtx.createGain();
    /* 高倍音ほど短く。金属感24%が高い倍音の持続を少し伸ばす */
    var durScale = part.ratio <= 1
      ? 1
      : Math.max(0.62, 1 - (part.ratio - 1) * 0.10 *
          (1 - COIN_CLICK.metallic * 0.55));
    var dur = COIN_CLICK.decaySec * durScale;
    var peak = COIN_CLICK.baseAmp * COIN_CLICK.volume *
      part.vol * gainScale;
    coinClickEnvelope(g, t, dur, peak);
    osc.connect(g); g.connect(voiceGain);
    if (track(osc, dur + 0.03)) {
      try { osc.start(t); osc.stop(t + dur + 0.03); } catch (e) {}
    }
  });
  if (noiseBuf && COIN_CLICK.noiseVol > 0) {
    var noise = audioCtx.createBufferSource();
    noise.buffer = noiseBuf; noise.loop = true;
    var bp = audioCtx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = COIN_CLICK.noiseHz * wobble;
    bp.Q.value = 0.7 + COIN_CLICK.metallic * 2.2;
    var ng = audioCtx.createGain();
    coinClickEnvelope(ng, t, COIN_CLICK.noiseSec,
      COIN_CLICK.baseAmp * COIN_CLICK.volume * COIN_CLICK.noiseVol *
        2.2 * gainScale);
    noise.connect(bp); bp.connect(ng); ng.connect(voiceGain);
    if (track(noise, COIN_CLICK.noiseSec + 0.03)) {
      try {
        noise.start(t, Math.random() * 0.25);
        noise.stop(t + COIN_CLICK.noiseSec + 0.03);
      } catch (e) {}
    }
  }
  if (opts.crystalSparkle) {
    /* 結晶だけ、硬貨音へ控えめな「キラーン」を重ねる */
    [[4200, 0.034, 0.32, 0], [6300, 0.020, 0.24, 0.012],
     [8484, 0.012, 0.18, 0.024]].forEach(function (spec) {
      var osc = audioCtx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = spec[0] * wobble;
      var g = audioCtx.createGain();
      coinClickEnvelope(g, t + spec[3], spec[2], spec[1] * gainScale);
      osc.connect(g); g.connect(voiceGain);
      if (track(osc, spec[3] + spec[2] + 0.03)) {
        try {
          osc.start(t + spec[3]);
          osc.stop(t + spec[3] + spec[2] + 0.03);
        } catch (e) {}
      }
    });
  }
  voice.timer = setTimeout(function () {
    finishCoinClickVoice(voice);
  }, opts.crystalSparkle ? 390 :
    Math.ceil((COIN_CLICK.decaySec + 0.05) * 1000));
  return true;
}
/* 開幕セットアップの着地SE：コインもBOXも確定硬貨クリック音。
   結晶だけ同じ音に控えめなキラーンを重ねる。配置タイマーが
   完全等間隔で呼ぶため、ここでは間引きで欠かさない。 */
function playOpeningLandSound(col, kind, layer, opts) {
  /* 開幕投下音は床着地音ミュートと分離して復活（Ver.-41）。
     BOX・結晶だけ孤立せず、コインも等間隔でシャラシャラ鳴る */  if (openingCoinCancelled || hooks.sleepPaused) return;
  if (!soundOn) return;
  if (!audioReady()) {
    openingSeMissed = Math.min(64, openingSeMissed + 1);
    ensureAudioReady(false);
    return;
  }
  opts = opts || {};
  playCoinClick({
    maxVoices: 6,
    accentGain: coinClickAccentGain(opts.elapsedMs),
    crystalSparkle: kind === "crystal"
  });
}
/* 開幕中に音声が有効化されても、過ぎた着地音は補って鳴らさない。
   未来の等間隔タイマー分だけがそのまま鳴り、見た目と音がずれない。 */
function playOpeningCatchup() {
  openingSeMissed = 0;
}
/* TOP画面START開幕SE（Ver.2026-12-26-40・Web Audio合成のみ）：
   高音の上昇アルペジオ（E6→G6→C7→E7→G7）＋ベル／チャイム和音の
   余韻で約0.9秒。画面遷移で止めず自然に響かせ、SE音量・ミュート
   （soundOn／masterGain／seBus）に連動する。新規音声ファイルなし */
function playTitleStartSound(attempt) {
  if (!soundOn) return;
  if (!audioReady()) {
    ensureAudioReady(true);
    /* 初回タップ直後でContext再開待ちなら、短時間だけ再試行して
       開幕SEを取りこぼさない（ミュート時は上で即終了） */
    if ((attempt || 0) < 6) {
      setTimeout(function () {
        playTitleStartSound((attempt || 0) + 1);
      }, 90);
    }
    return;
  }
  var t = audioCtx.currentTime;
  /* ①コインのきらめき：明るい上昇アルペジオ（各音にベル倍音） */
  [1318.5, 1568, 2093, 2637, 3136].forEach(function (f, i) {
    var at = t + i * 0.06;
    partial(f, at, 0.42, 0.085 - i * 0.008, "sine", 0.65, 1);
    partial(f * 2.76, at, 0.20, 0.028, "sine", 0.65, 1);
    partial(f * 5.40, at, 0.10, 0.012, "sine", 0.5, 1);
  });
  hpNoise(t, 0.05, 0.030, 7200, 1); // 最初の煌めきのアタック
  /* ②冒険の幕開け：広がりのあるベル／チャイム和音の余韻 */
  var ct = t + 0.30;
  [1046.5, 1568, 2093, 2637].forEach(function (f, i) {
    partial(f, ct + i * 0.012, 0.60, 0.052, "sine", 0.75, 1);
    partial(f * 2.00, ct + i * 0.012, 0.42, 0.020, "sine", 0.75, 1);
    partial(f * 2.99, ct + i * 0.012, 0.26, 0.010, "sine", 0.6, 1);
  });
  partial(4186, ct + 0.05, 0.38, 0.020, "sine", 0.7, 1); // 高音の余韻
}
/* PTM出撃・4人集合SE（Ver.2026-12-31-132刷新・Web Audio合成のみ）：
   各隊の登場は高速スイッシュ＋空気の壁（金属音なし、左右振り分け、
   1P→4Pで速度・エネルギー微増）。全員集合は厚いブラス
   和音＋サブベース＋シンバル風きらめきの「ジャーン！！」。
   ゲインは合算ピークがリミッターで潰れない範囲に抑える */
function sortieTeamSound(idx) {
  if (!soundOn || !audioReady() || !noiseBuf) return;
  var i = Math.max(0, Math.min(3, idx | 0));
  var t = audioCtx.currentTime;
  var speed = 1 + i * 0.07;              // 1P→4Pでわずかに速く
  var energy = 0.92 + i * 0.08;
  var pan = [-0.55, -0.18, 0.18, 0.55][i];
  /* 高速スイッシュ＋空気の壁（金属音なし）：帯域ノイズを
     低→高へ一気に掃き上げ、最後に低域の風圧を残す */
  [[0.9897, -0.012], [1, 0], [1.0104, 0.012]].forEach(function (layer) {
  [[620, 3400, 0.20, 0.21, 0.9], [240, 980, 0.26, 0.14, 0.7]].forEach(function (spec) {
    var lt = t + layer[1], det = layer[0];
    var dur = spec[2] / speed;
    var voice = acquireVoice(dur + 0.08, 1);
    if (!voice) return;
    var src = audioCtx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    src.playbackRate.value = speed * det;
    var bp = audioCtx.createBiquadFilter(); bp.type = "bandpass";
    bp.frequency.setValueAtTime(spec[0] * speed * det, lt);
    bp.frequency.exponentialRampToValueAtTime(spec[1] * speed * det, lt + dur * 0.72);
    bp.frequency.exponentialRampToValueAtTime(spec[1] * 0.55 * speed * det, lt + dur);
    bp.Q.value = spec[4];
    var g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, lt);
    g.gain.exponentialRampToValueAtTime(spec[3] * energy, lt + dur * 0.38);
    g.gain.exponentialRampToValueAtTime(0.0008, lt + dur);
    src.connect(bp); bp.connect(g);
    if (audioCtx.createStereoPanner) {
      var panner = audioCtx.createStereoPanner(); panner.pan.value = pan;
      g.connect(panner); panner.connect(seBus || masterGain);
    } else {
      g.connect(seBus || masterGain);
    }
    bindVoiceSource(voice, src);
    try { src.start(lt); src.stop(lt + dur + 0.05); }
    catch (e) { releaseVoice(voice, false); }
  });
  });
}
/* 緊急ミッション前哨・仲間ダメージSE（Ver.2026-12-31-132）：
   和太鼓＋鈴＋浅いリバーブのコード合成（音源ファイルなし）。
   コレット基準／アレス少し低く強く／ミラ少し高く軽やかに。
   seBusリミッター・ボイス上限40の既存保護を通る */
function allyVanguardDamageSound(teamIdx) {
  if (!soundOn || !audioReady()) return;
  var i = Math.max(0, Math.min(2, teamIdx | 0));
  var pitch = [1.00, 0.94, 1.06][i];
  var energy = [1.00, 1.08, 0.95][i];
  var t = audioCtx.currentTime;
  /* 完全五度積み3層：原音／+7半音／+14半音 */
  [[1, 1], [1.4983, 0.55], [2.2449, 0.32]].forEach(function (layer) {
    var lp = pitch * layer[0], lg = energy * layer[1];
    sweepOsc(158 * lp, 72 * lp, t, 0.42, 0.30 * lg, "sine");
    partial(196 * lp, t, 0.30, 0.12 * lg, "triangle", 0.35, 1);
    partial(294 * lp, t, 0.18, 0.06 * lg, "sine", 0.35, 1);
    noiseHit(t, 0.09, 0.10 * lg, 520 * lp, 0.8, 180 * lp, 1);
    [5230, 7840, 10460].forEach(function (f, k) {
      partial(f * lp, t + k * 0.018, 0.34 - k * 0.07,
        (0.040 - k * 0.010) * lg, "sine", 0.55, 1);
    });
  });
  hpNoise(t, 0.16, 0.028 * energy, 6800, 1);
}
function sortieFanfareSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  /* MISSION START：映画予告・低中高3層（Ver.2026-12-31-132） */
  sweepOsc(98, 49, t, 1.15, 0.34, "sine");                 // 低：衝撃
  noiseHit(t, 0.22, 0.14, 300, 0.8, 90, 1);
  [146.83, 220, 293.66].forEach(function (f, i) {          // 中：ブラス
    brassTone(f, t + 0.03 + i * 0.015, 1.05, 0.055);
  });
  [587.33, 880, 1174.66].forEach(function (f, i) {         // 高：閃光
    partial(f, t + 0.06 + i * 0.02, 0.80, 0.030, "sine", 0.6, 1);
  });
  hpNoise(t + 0.04, 0.85, 0.040, 6400, 1);
  sweepOsc(220, 440, t + 0.10, 0.55, 0.045, "sawtooth");   // 上昇
}
function sortieReadySound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  /* READY：映画予告継続・五度積み3層の低い衝撃＋上昇 */
  [[1, 1], [1.4983, 0.55], [2.2449, 0.32]].forEach(function (layer) {
    sweepOsc(110 * layer[0], 73.4 * layer[0], t, 0.70, 0.24 * layer[1], "sine");
    brassTone(220 * layer[0], t + 0.02, 0.65, 0.038 * layer[1]);
  });
  noiseHit(t, 0.14, 0.09, 340, 0.8, 110, 1);
  sweepOsc(330, 494, t + 0.08, 0.45, 0.035, "sawtooth");
}
function sortieGoSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  /* GO：五度積みの大きな衝撃＋教会ベル（最初のキー）0.35秒間隔3回 */
  [[1, 1], [1.4983, 0.55], [2.2449, 0.32]].forEach(function (layer) {
    sweepOsc(130.8 * layer[0], 65.4 * layer[0], t, 0.90, 0.30 * layer[1], "sine");
    brassTone(261.6 * layer[0], t + 0.02, 0.85, 0.045 * layer[1]);
  });
  noiseHit(t, 0.18, 0.12, 380, 0.8, 100, 1);
  hpNoise(t, 0.60, 0.035, 6800, 1);
  [0, 0.35, 0.70].forEach(function (off) {
    var bt = t + off;
    [659.25, 987.77, 1318.5, 1975.5].forEach(function (f, k) {
      partial(f, bt, 1.15 - k * 0.18, 0.075 - k * 0.014, "sine", 0.7, 1);
    });
    partial(329.63, bt, 1.30, 0.045, "sine", 0.7, 1);
  });
}
/* バトル中の手前コイン落下（獲得）SE（Ver.2026-12-26-47）：
   Ver.-46は「元の着地音」として playBoardCoinClick（投入音と
   同一の確定硬貨クリック音、基音1568Hz）を呼んでいたため
   投下音と同じ乾いた音になった。Ver.-39以前にゴールド
   シャワー等のコインが盤面へ着地／衝突した瞬間に鳴っていた
   軽快で澄んだ高音は別系統で、physics.js の impactQueue
   （着地 impact>1.2／接触 vn<-2.2 の衝撃速度）→ battle.js
   clink(最大衝撃速度, 同時衝撃数) → clinkOne（基音
   2350〜3250Hz×comboPitch()、倍音×2.76／×5.40／×8.93、
   減衰0.34／0.20／0.11／0.06秒＋6500〜9000Hzノイズ）だった。
   Ver.-47ではその clink 本体（playImpactClink）を回収GET
   専用にそのまま呼び、音色アレンジは加えない。強さ8.5は
   ゴールドシャワー着地／手前ポケット落下で到達する衝撃速度
   帯（clinkOne の音量上限0.16へ届く8.44以上）で、同時数は
   回収1枚＝1。プレイ中の床着地／接触 clink は従来どおり
   ENABLE_COIN_LAND_SE=false で無音、開幕投下音・通常投入音・
   TOP音は不変。安全調整は回収側最小発音間隔28ms・同時最大
   8声（fallSeGate）に加え、clink 本体の最小間隔24ms・
   seBusリミッターで大量落下時も音割れしない。SE音量・
   ミュート（soundOn／coinSeScale／sleepPaused）に完全連動。
   新規音声ファイルなし */
var lastFallSeAt = 0;
/* クリア時全回収フィニッシュ中の獲得SE音量：回収中は通常の60%で
   ファンファーレを邪魔せず、暗転完了（finishSeMuted）で完全ミュート */
function coinSeScale() {
  if (typeof hooks.finishSeMuted !== "undefined" && hooks.finishSeMuted) return 0;
  if (typeof hooks.finishPhase !== "undefined" && hooks.finishPhase > 0) return 0.6;
  return 1;
}
function fallSeGate() {
  var nowMs = performance.now();
  if (nowMs - lastFallSeAt < 28) return false; // 最小間隔28ms
  if (fallVoices >= 8) return false;           // 同時最大8声
  lastFallSeAt = nowMs;
  return true;
}
/* 旧コンボ連動ピッチは廃止。互換用に常に1.00倍を返す。 */
function fallPitch(comboN) { return 1; }
function playFallSound(comboN) {
  if (!fallSeGate()) return true;
  fallVoices++;
  setTimeout(function () {
    fallVoices = Math.max(0, fallVoices - 1);
  }, 300);
  /* Ver.-39以前の物理着地／衝突音 clink そのまま（床着地
     ミュートの対象外入口。投入音とは別関数・別音色） */
  playImpactClink(8.5, 1, COIN_GET_GAIN);
  return true;
}
function chime(comboN) {
  if (!soundOn || hooks.sleepPaused) return;
  if (coinSeScale() === 0) return; // 暗転完了後はコイン獲得SEを完全停止
  playFallSound(comboN); // 元の物理着地／衝突音 clink そのまま
}
var lastHitSeAt = 0, hitVoices = 0;
/* 敵への攻撃ヒットSE：Nakamoの録音を高く加工した打撃音
   （se_12、約0.56秒）をそのまま鳴らす（旧se_04＋レイヤー合成は廃止）。
   声の質感を壊さないようピッチ揺らぎは±3%だけ。最小間隔60ms・
   同時数に応じたゲイン低下・seBusリミッターで、連打・多段ヒットでも
   うるさくなりすぎず音割れしない。
   音量：素材はピーク約-0.3dBまで正規化済みのためファイル側は上げず、
   再生ゲインを1.0→1.8（約+5.1dB）に上げた。ピークはseBus
   リミッター（閾値-7dB・比18:1）とマスター側コンプレッサーで
   抑えられるので、音割れせず体感だけはっきり大きくなる。
   同時数が増えるほど density で下げる間引きは従来通り */
function hitSound() {
  if (!soundOn) return; // Context停止中は要素再生フォールバック
  var nowMs = performance.now();
  if (nowMs - lastHitSeAt < 60) return; // 60msの発音クールダウン
  var wobble = 0.97 + Math.random() * 0.06; // ±3%のピッチ揺らぎ
  var density = 1 / Math.sqrt(1 + hitVoices / 3);
  hitVoices++;
  var hitDone = false;
  var done = function () {
    if (hitDone) return;
    hitDone = true;
    hitVoices = Math.max(0, hitVoices - 1);
  };
  setTimeout(done, 950); // onended未発火でも同時数カウントを残さない
  lastHitSeAt = nowMs;
  if (!playSample("se12", 1.8 * density, wobble, { onended: done })) {
    done();
    loadSample("se12"); // 次回に間に合うよう取り直す
    if (!audioReady()) return;
    var t0 = audioCtx.currentTime; // 素材未読込の間だけ重み＋スナップの合成音
    partial(92, t0, 0.22, 0.22, "sine");
    noiseHit(t0, 0.09, 0.16, 3200, 0.9, 900);
  }
}
function boxFanfare() { // スキルBOX獲得 se_05（素材のまま）
  if (!soundOn) return;
  var sc = coinSeScale();
  if (sc === 0) return; // 暗転完了後は止める（全回収中は60%）
  if (playSample("se05", 0.9 * sc)) return;
  if (!audioReady()) return;
  var t = audioCtx.currentTime;
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(function (f, i) {
    partial(f, t + i*0.07, 0.55, 0.13 * sc, "triangle");
    partial(f * 2, t + i*0.07, 0.34, 0.055 * sc);
  });
  partial(130.8, t, 0.5, 0.16 * sc, "sine"); // 低いドーン
  noiseHit(t, 0.5, 0.05 * sc, 900, 0.8, 4200); // 壁がせり上がるシュッ
  partial(1568, t + 0.52, 0.3, 0.07 * sc);     // 上がり切った金属音
  partial(1568 * 2.76, t + 0.52, 0.16, 0.035 * sc);
}
/* ？珠の音：出現はキラキラした上がり音、ゲットは
   se_05（Box／オーブ獲得素材）を核に高域の煌めきを重ね、失敗は
   しょんぼり下がる音。紅珠は蒼珠より少し高く、金珠はさらに高く
   澄んだキラキラを重ねて激レア感を出す（引数は色名、旧boolも可） */
function ballTierOf(c) { return c === "gold" ? 2 : (c === true || c === "red") ? 1 : 0; }
function ballAppearSound(color) {
  if (!soundOn || !audioReady()) return;
  var tier = ballTierOf(color);
  var pri = tier === 2 ? 2 : 1; // 金珠SEは重要SEとして上限でも優先
  var t = audioCtx.currentTime, base = [1, 1.26, 1.5][tier];
  sweepOsc(660 * base, 1760 * base, t, 0.42, 0.07, "sine", pri);
  [1046.5, 1318.5, 1568, 2093].forEach(function (f, i) {
    partial(f * base, t + 0.08 + i * 0.08, 0.5, 0.09, "triangle", null, pri);
    partial(f * base * 2, t + 0.08 + i * 0.08, 0.3, 0.035, null, null, pri);
  });
  if (tier === 2) { // 金珠：澄んだ高域キラキラを上乗せ
    [2637, 3136, 3729, 4186].forEach(function (f, i) {
      partial(f, t + 0.30 + i * 0.07, 0.6, 0.06, "triangle", null, 2);
      partial(f * 2, t + 0.30 + i * 0.07, 0.3, 0.02, null, null, 2);
    });
  }
  noiseHit(t, 0.4, 0.03, 2400, 0.8, 7000, pri);
}
function ballGetSound(color) {
  if (!soundOn) return;
  var sc = coinSeScale();
  if (sc === 0) return; // 暗転完了後は止める（全回収中は60%）
  var tier = ballTierOf(color);
  if (!playSample("se05", 0.95 * sc, [1, 1.18, 1.34][tier])) boxFanfare();
  if (!audioReady()) return;
  var t = audioCtx.currentTime, base = [1, 1.26, 1.5][tier];
  [1568, 2093, 2637, 3136].forEach(function (f, i) {
    partial(f * base, t + 0.05 + i * 0.07, 0.55, 0.075 * sc, "triangle");
  });
  noiseHit(t, 0.45, 0.035 * sc, 3200, 0.8, 8000);
}
/* リザルト自動開封の音：溜めの震えに合わせてキラキラ上がり、
   弾けた瞬間に se_05 を核にした開封SE。リザルト表示中は全回収の
   ミュート（coinSeScale=0）対象外なので、ここでは掛けない。
   初獲得（NEW!）はさらに高いファンファーレを重ねる */
function resultBallChargeSound(color) {
  if (!soundOn || !audioReady()) return;
  var tier = ballTierOf(color);
  var t = audioCtx.currentTime, base = [1, 1.26, 1.5][tier];
  sweepOsc(880 * base, 1980 * base, t, [0.38, 0.52, 0.64][tier], 0.045, "sine");
  [1568, 2093, 2637].forEach(function (f, i) {
    partial(f * base, t + 0.06 + i * 0.09, 0.34, 0.04, "triangle");
  });
}
function resultBallOpenSound(color, isNew) {
  if (!soundOn) return;
  var tier = ballTierOf(color);
  var played = playSample("se05", 0.95, [1, 1.18, 1.34][tier]);
  if (!audioReady()) return;
  var t = audioCtx.currentTime, base = [1, 1.26, 1.5][tier];
  if (!played) { // 素材がまだ読めていない時の代替（上がる三和音）
    [784, 1046.5, 1318.5, 1568].forEach(function (f, i) {
      partial(f * base, t + i * 0.07, 0.55, 0.12, "triangle");
      partial(f * base * 2, t + i * 0.07, 0.3, 0.045);
    });
  }
  [1568, 2093, 2637, 3136].forEach(function (f, i) {
    partial(f * base, t + 0.05 + i * 0.07, 0.55, 0.075, "triangle");
  });
  noiseHit(t, 0.45, 0.035, 3200, 0.8, 8000);
  if (isNew) { // NEW! の跳ねに合わせた短いファンファーレ
    [1318.5, 1568, 2093, 2637].forEach(function (f, i) {
      partial(f, t + 0.16 + i * 0.09, 0.6, 0.1, "triangle");
      partial(f * 2, t + 0.16 + i * 0.09, 0.34, 0.04);
    });
  }
}
function ballLostSound() {
  if (!soundOn || !audioReady()) return;
  var sc = coinSeScale();
  if (sc === 0) return;
  var t = audioCtx.currentTime;
  sweepOsc(740, 196, t, 0.55, 0.09 * sc, "triangle");
  partial(392, t + 0.10, 0.4, 0.07 * sc, "triangle");
  partial(261.6, t + 0.28, 0.55, 0.08 * sc, "triangle");
  noiseHit(t + 0.05, 0.35, 0.03 * sc, 900, 0.8, 240);
}
function sweepOsc(f0, f1, t, dur, vol, type, priority) {
  var voice = acquireVoice(Math.max(0, t - audioCtx.currentTime) + dur + 0.12,
    priority || 0);
  if (!voice) return false;
  var o = audioCtx.createOscillator();
  o.type = type || "sine";
  o.frequency.setValueAtTime(Math.max(20, f0), t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  o.connect(out(vol, t, dur + 0.08, 0.4));
  bindVoiceSource(voice, o);
  try { o.start(t); o.stop(t + dur + 0.12); }
  catch (e) { releaseVoice(voice, false); return false; }
  return true;
}
/* スキル発動SE（se_01素材が核）。カットイン出現の瞬間に鳴らし、
   高域レイヤーで閃光感を足す。各スキル固有のSEはカットイン終了
   （効果発動）と同時に鳴る */
function cutinSound() {
  if (!soundOn) return;
  playSample("se01", 0.95);
  playSample("se01", 0.22, 1.5,
    { delay: 0.03, dur: 0.40, filterType: "highpass", filterFreq: 2000 });
}
/* 敵攻撃モーションのSE：予兆タメのチャージ音（カウント0で鳴り、
   約1.2秒かけて上がる）→突進の風切り／射撃の発射音→着弾の重い
   ヒット（被ダメージ音se_13＋低いドシン）。複数体同時でも重なり
   すぎないよう各段で間引く */
var lastChargeSeAt = 0, lastLaunchSeAt = 0;
function enemyChargeSound() {
  if (!soundOn || !audioReady()) return;
  var nowMs = performance.now();
  if (nowMs - lastChargeSeAt < 160) return;
  lastChargeSeAt = nowMs;
  var t = audioCtx.currentTime;
  /* Ver.-79 攻撃モーション刷新：溜め約1.92秒＋頂点ホールド0.22秒
     に合わせ、チャージ音も約1.95秒かけてジワッと上がる尺へ。
     頂点付近で高域が張り詰め、強襲（風切り／発射音）へ繋がる */
  sweepOsc(150, 720, t, 1.95, 0.048, "sawtooth"); // ググッと溜まる唸り
  sweepOsc(300, 1440, t, 1.95, 0.024, "triangle");
  noiseHit(t, 1.9, 0.017, 500, 0.7, 2600); // 空気が集まるシューッ
}
/* 古の戦角笛・合成版（ウォーホーン・Ver.-91 いくさの2回吹き。
   Ver.-92で専用SE se15 が主役となり、本合成は未配置・読込失敗時の
   フォールバックとして温存する）：
   「ボォおお〜（息継ぎ）ボォおお〜！」と低く太く2回唸る。
   1吹き目0〜0.85s弱め→息継ぎ約0.17s→2吹き目1.02〜2.35s強め→
   余韻2.35〜2.75s（総尺約2.75s）。各吹きはピッチしゃくり上げ
   （約0.82倍から0.15sで到達）＋倍音列＋lowpass開閉＋低音下支え
   49Hz＋息ノイズ＋吹き始め／息継ぎ／吹き終わりのエンベロープ。
   2100ms暗転解除→着地・bgm_13・FIGHT!!接続は従来通りで、
   2吹き目の持続と余韻がそのまま乗る。BGM排他・unlockClearBgm
   には触れない（SEはseBusリミッター経由のみ） */
function warHornSynthSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  function blast(t0, t1, peak, bright) {
    var dur = t1 - t0;
    var lp = audioCtx.createBiquadFilter();
    lp.type = "lowpass"; lp.Q.value = 0.9;
    lp.frequency.setValueAtTime(300, t0);
    lp.frequency.exponentialRampToValueAtTime(bright, t0 + 0.16);
    lp.frequency.exponentialRampToValueAtTime(bright * 0.66, t0 + dur * 0.55);
    lp.frequency.exponentialRampToValueAtTime(280, t1);
    var g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak * 0.55, t0 + 0.07);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.22);
    g.gain.linearRampToValueAtTime(peak * 0.92, Math.max(t0 + 0.24, t1 - 0.20));
    g.gain.exponentialRampToValueAtTime(0.0008, t1);
    lp.connect(g);
    g.connect(seBus || masterGain);
    if (reverbSend) {
      var w = audioCtx.createGain(); w.gain.value = 0.38;
      g.connect(w); w.connect(reverbSend);
    }
    var base = 98; // G2。低音下支えは49Hz（基音の1オクターブ下）
    var specs = [
      [1, "sawtooth", 0.62], [2, "sawtooth", 0.34], [3, "triangle", 0.24],
      [4, "sawtooth", 0.14], [5, "triangle", 0.08], [6, "sawtooth", 0.05]
    ];
    specs.forEach(function (spec) {
      var f = base * spec[0];
      var o = audioCtx.createOscillator();
      o.type = spec[1];
      o.frequency.setValueAtTime(f * 0.82, t0);            // しゃくり上げ開始
      o.frequency.exponentialRampToValueAtTime(f, t0 + 0.15);
      o.frequency.exponentialRampToValueAtTime(f * 0.985, t1); // 吹き終わりの緩み
      var og = audioCtx.createGain(); og.gain.value = spec[2];
      o.connect(og); og.connect(lp);
      var voice = acquireVoice(Math.max(0, t0 - audioCtx.currentTime) + dur + 0.05,
        spec[0] === 1 ? 1 : 0);
      if (!voice) return;
      bindVoiceSource(voice, o);
      try { o.start(t0); o.stop(t1 + 0.05); }
      catch (e) { releaseVoice(voice, false); }
    });
    /* 低音下支え49Hz：倍音列とは別に地響きの芯として持続させる */
    var sub = audioCtx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(49 * 0.82, t0);
    sub.frequency.exponentialRampToValueAtTime(49, t0 + 0.15);
    var sg = audioCtx.createGain(); sg.gain.value = 0.85;
    sub.connect(sg); sg.connect(g);
    var subVoice = acquireVoice(Math.max(0, t0 - audioCtx.currentTime) + dur + 0.05, 1);
    if (subVoice) {
      bindVoiceSource(subVoice, sub);
      try { sub.start(t0); sub.stop(t1 + 0.05); }
      catch (e) { releaseVoice(subVoice, false); }
    }
  }
  blast(t, t + 0.85, 0.30, 780);                 // 1吹き目：弱め
  noiseHit(t, 0.20, 0.040, 900, 0.7, 350);       // 吹き始めの息
  noiseHit(t + 0.86, 0.16, 0.034, 700, 0.7, 420); // 息継ぎ
  blast(t + 1.02, t + 2.35, 0.46, 1050);         // 2吹き目：強め・明るめ
  noiseHit(t + 1.02, 0.22, 0.055, 1000, 0.7, 380); // 2吹き目の息
  noiseHit(t + 1.05, 1.15, 0.028, 240, 0.8, 110);  // 地鳴りの低域ノイズ
  partial(49, t + 2.30, 0.45, 0.15, "sine", 0.6);   // 余韻（〜2.75s）
  partial(98, t + 2.32, 0.40, 0.07, "triangle", 0.6);
}
/* 古の戦角笛（Ver.-92 法螺貝se_15・3.76秒無加工）：playSampleの
   常時true返却を成功判定に使わず3分岐する（DEV_RULES 5.25）。
   ①デコード済みバッファあり→playSample("se15",1.0)
   ②取得失敗が判明済み→即warHornSynthSound()（無音にしない）
   ③未確定→要素再生を試み、onerror／play()拒否を分離検知して
     失敗時だけ合成へフォールバック（二重発音はonceガード）。
   尺3.76秒は加工せず、2100ms暗転解除・着地・bgm_13・FIGHT!!→
   約3050ms beginRoundの既存接続へ余韻を重ねる。BGM排他・
   unlockClearBgmには触れない */
function warHornSound() {
  if (!soundOn) return;
  ensureAudioReady(false);
  if (sampleBuffers.se15) { playSample("se15", 1.0); return; }
  if (sampleFailed.se15) { warHornSynthSound(); return; }
  loadSample("se15"); // 次回に間に合うよう取得・デコードも進める
  if (sampleRaw.se15) decodeSample("se15", true);
  var fellBack = false;
  playSampleElement("se15", 1.0, 1, {
    onerror: function () {
      if (fellBack) return;
      fellBack = true;
      sampleFailed.se15 = true;
      warHornSynthSound();
    }
  });
}
/* 大ボス部位アクション（Ver.-79・PV先行）：鋭い斬撃SE（爪）と
   重撃SE（噛みつき）。既存SEと同じ合成方式・新規ファイルなし */
function raidClawSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  sweepOsc(2600, 420, t, 0.34, 0.10, "sawtooth");
  sweepOsc(3400, 700, t + 0.05, 0.30, 0.07, "triangle");
  noiseHit(t, 0.36, 0.10, 5200, 0.8, 900); // 爪の風切り
  partial(1568, t + 0.03, 0.22, 0.05, "triangle");
  /* Ver.-85／-86：51Hz重低音アタック（-86で微増＋尺を締めて
     キレを出し、6〜8kHzの短い斬撃ノイズで抜け感を強化。
     seBusリミッター内でbgm_13・コイン音を潰さない音量） */
  partial(51, t, 0.36, 0.36, "sine");
  partial(102, t, 0.22, 0.14, "triangle");
  noiseHit(t, 0.07, 0.10, 7000, 1.1, 5200); // 斬撃の高域アタック
  partial(6800, t, 0.05, 0.045, "triangle");
}
function raidBiteSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  partial(50, t, 0.72, 0.42, "sine");             // 顎が閉じる重撃（Ver.-85低域微増）
  partial(100, t, 0.46, 0.25, "triangle");
  sweepOsc(900, 180, t, 0.4, 0.09, "sawtooth");   // 迫り出しの唸り
  noiseHit(t, 0.4, 0.13, 700, 0.8, 140);          // 牙のクラッシュ
  noiseHit(t + 0.06, 0.25, 0.07, 2400, 0.8, 500);
  /* Ver.-86：低域は据え置き、着弾の瞬間に高域の鋭い「ガッ」
     アタックを追加して抜け感を出す（既存確定SE・通常敵SE不変） */
  noiseHit(t, 0.06, 0.11, 6200, 1.0, 3800);
  partial(4200, t, 0.05, 0.05, "square");
}
function enemyAttackSound() { // 突進の風切り
  if (!soundOn || !audioReady()) return;
  var nowMs = performance.now();
  if (nowMs - lastLaunchSeAt < 140) return;
  lastLaunchSeAt = nowMs;
  var t = audioCtx.currentTime;
  sweepOsc(880, 140, t, 0.55, 0.085, "sawtooth"); // 飛びかかってくる唸り
  noiseHit(t, 0.55, 0.055, 2600, 0.8, 500); // 風切り
}
function enemyShotSound() { // 魔法弾・ブレスの発射
  if (!soundOn || !audioReady()) return;
  var nowMs = performance.now();
  if (nowMs - lastLaunchSeAt < 140) return;
  lastLaunchSeAt = nowMs;
  var t = audioCtx.currentTime;
  sweepOsc(1400, 320, t, 0.65, 0.07, "sawtooth");
  sweepOsc(700, 180, t + 0.04, 0.8, 0.05, "triangle");
  noiseHit(t, 0.7, 0.045, 1800, 0.8, 420); // ブレスの轟き
}
function enemyImpactThump() { // 着弾の重さ（被ダメージ音se_13に重ねる低音）
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  partial(56, t, 0.5, 0.30, "sine");
  partial(112, t, 0.32, 0.16, "triangle");
  noiseHit(t, 0.28, 0.11, 360, 0.7, 90);
}
var lastDamageSeAt = 0;
/* 被ダメージ音：Nakamoの録音を低く反響加工した決定版
   （se_13、約1.05秒）。敵の攻撃が当たって味方HPが減る瞬間に鳴らす。
   複数敵の同時攻撃でも重なりすぎないよう最小間隔350msで間引く
   （攻撃自体は600ms間隔でずれるため、通常は毎回鳴る）。
   音量：素材はピーク約-0.6dBまで正規化済みのため、再生ゲインを
   0.95→1.7（約+5.1dB）に上げた。seBusリミッター経由で
   音割れは抑えられる */
function playerDamageSound() {
  if (!soundOn) return;
  var nowMs = performance.now();
  if (nowMs - lastDamageSeAt < 350) return;
  lastDamageSeAt = nowMs;
  if (playSample("se13", 1.7)) return;
  loadSample("se13"); // 次回に間に合うよう取り直す
  if (!audioReady()) return;
  var t = audioCtx.currentTime; // 素材未読込の間だけ従来の被弾合成音
  partial(65, t, 0.45, 0.26, "sine");
  noiseHit(t, 0.25, 0.13, 420, 0.7, 110);
}
function enemyDownSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  sweepOsc(1500, 240, t, 0.38, 0.09, "triangle"); // 崩れ落ちる音
  [1046.5, 1318.5, 1568].forEach(function (f, i) {
    partial(f, t + 0.18 + i * 0.07, 0.4, 0.09, "triangle"); // ボーナスのキラキラ
  });
  noiseHit(t, 0.3, 0.06, 2600, 0.9, 500);
}
function waveClearSound(stage) {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  var notes = stage ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568, 2093]
                    : [659.25, 783.99, 1046.5, 1318.5];
  notes.forEach(function (f, i) {
    partial(f, t + i * 0.11, 0.7, 0.13, "triangle");
    partial(f * 2, t + i * 0.11, 0.4, 0.05);
  });
  partial(130.8, t, 0.9, 0.14, "sine");
  noiseHit(t, 0.6, 0.035, 1000, 0.8, 6000);
}
/* ボス戦突入 DANGER のドラゴン唸り声（se_11、声加工2・約2.35秒）。
   旧・警告サイレンは廃止し、エンブレム登場（ズドン）の瞬間に
   この唸り声だけを鳴らす（重ねない）。音ON/OFFは playSample 側で
   soundOn を見て止める。素材が未読込のときだけ地鳴りの低音で代用。
   音量：素材自体はピーク約-0.5dBまで正規化済みで、これ以上
   ファイル側を上げると歪むため、再生ゲインで上げる
   （0.92→1.55→2.30、素材比約+7.4dB）。SE専用リミッター
   （seBus、閾値-7dB・比18:1）とマスター側コンプレッサーを
   通るのでピークは抑えられ、音割れせず体感だけ大きくなる */
function warningSound() {
  if (!soundOn) return;
  if (playSample("se11", 2.30)) return;
  loadSample("se11"); // 次回に間に合うよう取り直す
  if (!audioReady()) return;
  var t = audioCtx.currentTime;
  sweepOsc(98, 58, t, 1.95, 0.24, "sawtooth"); // 地鳴りのような低音
  noiseHit(t, 0.5, 0.08, 300, 0.7, 120);
}
/* ボス着地のドシン！（FINAL ROUND登場時） */
function bossLandSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  partial(58, t, 0.55, 0.30, "sine");
  partial(116, t, 0.35, 0.16, "triangle");
  noiseHit(t, 0.32, 0.14, 380, 0.7, 90);
  sweepOsc(420, 90, t, 0.30, 0.07, "sawtooth");
}
/* カットイン終了（効果発動）と同時のスキル別SE（効果タイプで振り分け）。
   Ver.-80：PV用特大カットインから編成レーンなしで同じSEを鳴らせる
   よう、効果タイプ指定の入口 skillSeByEffect へ分離した（振り分け・
   音量・素材は従来と完全同一） */
function skillSe(lane) {
  skillSeByEffect(hooks.partyMonster(lane).effect);
}
function skillSeByEffect(fx) {
  if (fx === "wall" || fx === "leftWall" || fx === "rightWall" ||
      fx === "phantomWall") { if (!playSample("se07", 0.9)) skillSound(); } // 両壁・左壁・右壁・幻影壁
  else if (fx === "endPusher") { if (!playSample("se06", 0.9)) endPusherSound(); }
  else if (fx === "godPusher") { if (!playSample("se06", 0.9)) godPusherSound(); }
  else if (fx === "taipan") { if (!playSample("se08", 0.95)) taipanSound(); }  // 台パン
  else if (fx === "stop") { if (!playSample("se09", 0.85)) stopSound(); }      // 時間凍結
  else if (fx === "heal" || fx === "healCoins") healSound();
  else if (fx === "barrier" || fx === "atkBuff") skillSound();
  else if (fx === "takenDebuff" || fx === "slowTurn") curseSound();
  else if (fx === "coinRain") coinRainSound();
  else if (fx === "treasurePon") { skillSound(); coinRainSound(); } // お宝ポン！
  else if (fx === "magnet") { curseSound(); skillSound(); }          // 獄炎引力
  else if (fx === "magmaCool") { healSound(); coinRainSound(); }     // マグマクール
  else if (fx === "seaQuake") { if (!playSample("se08", 0.95)) taipanSound(); }
  else if (fx === "slip") { barrierSound(); }                        // スリップ
  else if (fx === "abyssDouble") { if (!playSample("se08", 0.95)) taipanSound(); }
  else if (fx === "frostBreak" || fx === "moonlightHowl") {
    if (!playSample("se08", 0.95)) taipanSound();
  }
  else if (fx === "moonVeil") { healSound(); skillSound(); }
  else if (fx === "critBuff" || fx === "comboBoost" ||
           fx === "infernoAll") { skillSound(); coinRainSound(); }
  else if (fx === "bombPeck" || fx === "snowRoll") { coinRainSound(); }
  else if (fx === "sumiHide") { curseSound(); }
  else if (fx === "barrelPush" || fx === "miniShake") {
    if (!playSample("se08", 0.95)) taipanSound();
  }
}
function healSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  [659.25, 783.99, 987.77, 1318.5].forEach(function (f, i) {
    partial(f, t + i * 0.09, 0.55, 0.11, "triangle");
    partial(f * 2, t + i * 0.09, 0.3, 0.04);
  });
  noiseHit(t, 0.4, 0.025, 1600, 1.0, 5200);
}
function curseSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  sweepOsc(880, 220, t, 0.5, 0.09, "triangle");
  partial(196, t + 0.08, 0.6, 0.12, "sine");
  partial(185, t + 0.08, 0.6, 0.08, "sine"); // 唸るような不協和
  noiseHit(t, 0.45, 0.03, 700, 0.9, 240);
}
function coinRainSound() {
  /* コイン降下系の告知SEも確定硬貨クリック音へ統一（-17）。
     実際の各コイン着地音は dropCoin 着地トリガーで別途鳴る。
     旧・上昇アルペジオは廃止（手前落下チャリンと混同しない）。
     スキル告知SEのため着地音フラグの対象外（従来通り鳴らす） */
  playBoardCoinClick();
}
/* クリティカル：斬撃系の代替音を高く短く・音圧大・反響・
   スタッカート加工した決定版（se_14、約0.38秒）を
   通常打撃音の代わりに鳴らす（重ねない）。
   直後の通常ヒット音と重ならないよう打撃音のクールダウンも更新する。
   音量：素材はピーク約0dBまで正規化済みのため、再生ゲインを
   1.1→2.0（約+5.2dB）に上げ、通常打撃（1.8）より一段大きくした。
   seBusリミッター経由で音割れは抑えられる */
function critSound() {
  if (!soundOn) return;
  lastHitSeAt = performance.now();
  if (playSample("se14", 2.0)) return;
  loadSample("se14"); // 次回に間に合うよう取り直す
  lastHitSeAt = 0;
  hitSound(); // 素材未読込の間だけ通常打撃音＋閃光の合成音
  if (!audioReady()) return;
  var t = audioCtx.currentTime;
  partial(2637, t, 0.3, 0.09);
  partial(3520, t + 0.03, 0.26, 0.07);
  partial(98, t, 0.35, 0.2, "sine");
}
function barrierSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  partial(1174.7, t, 0.4, 0.12, "triangle");
  partial(1174.7 * 2.76, t, 0.22, 0.05);
  noiseHit(t, 0.2, 0.04, 3400, 0.9, 1200);
}
function skillSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  sweepOsc(300, 2100, t, 0.42, 0.07, "sine");    // バリアが展開する上がり音
  sweepOsc(450, 3150, t, 0.42, 0.035, "sine");
  noiseHit(t, 0.35, 0.04, 1200, 1.2, 5200); // 溜めから放つシュッ
  [659.25, 987.77, 1318.5, 1975.5].forEach(function (f, i) {
    partial(f, t + 0.06 + i*0.06, 0.6, 0.13, "triangle");
    partial(f * 2, t + 0.06 + i*0.06, 0.36, 0.05);
  });
  partial(164.8, t + 0.06, 0.55, 0.15, "sine");
  partial(2637, t + 0.30, 0.4, 0.07);
  partial(2637 * 2.76, t + 0.30, 0.2, 0.03);
}
function endPusherSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  noiseHit(t, 0.45, 0.045, 2600, 1.0, 700);          // 奥へ引き込むシュッ
  noiseHit(t + 0.62, 0.9, 0.07, 500, 0.9, 4200);     // 一気に貫くゴオッ
  partial(98, t + 0.62, 0.5, 0.18, "sine");          // 押し切りのドーン
  partial(1568, t + 1.55, 0.3, 0.06);
  partial(1568 * 2.76, t + 1.55, 0.16, 0.03);
}
function godPusherSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  [523.25, 783.99, 1046.5, 1568, 2093].forEach(function (f, i) {
    partial(f, t + i * 0.08, 0.7, 0.12, "triangle");
    partial(f * 2, t + i * 0.08, 0.4, 0.045);
  });
  noiseHit(t, 0.7, 0.04, 900, 0.8, 6000);
  partial(130.8, t, 0.8, 0.15, "sine");
}
function taipanSound() {
  if (!soundOn) return;
  if (playSample("se08", 0.8)) return; // 繰り返し衝撃も台パンSE
  if (!audioReady()) return;
  var t = audioCtx.currentTime;
  partial(55, t, 0.55, 0.30, "sine");                // 台を叩くドンッ
  partial(82.4, t, 0.4, 0.18, "sine");
  noiseHit(t, 0.28, 0.16, 320, 0.7, 90);
  noiseHit(t + 0.10, 0.5, 0.05, 5200, 0.8, 2600);    // コインが崩れるガラガラ
  [2637, 3136, 3520].forEach(function (f, i) {
    partial(f, t + 0.12 + i * 0.07, 0.3, 0.05);
  });
}
function stopSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  sweepOsc(1400, 90, t, 0.55, 0.11, "sine");         // 時間が止まる低音ダウン
  sweepOsc(2100, 140, t, 0.55, 0.05, "triangle");
  noiseHit(t, 0.3, 0.05, 1800, 1.0, 300);            // 止まるシュッ
  partial(392, t + 0.05, 0.45, 0.11, "triangle");
  partial(261.6, t + 0.22, 0.55, 0.11, "triangle");
  partial(98, t + 0.22, 0.4, 0.14, "sine");          // ガコン
}
function wallDownSound() {
  if (!soundOn || !audioReady()) return;
  var t = audioCtx.currentTime;
  noiseHit(t, 0.45, 0.035, 3600, 0.8, 800);
  partial(587, t + 0.42, 0.22, 0.05);
  partial(587 * 2.76, t + 0.42, 0.12, 0.025);
}


return {
    sampleUrl: sampleUrl,
    loadSample: loadSample,
    loadSamples: loadSamples,
    decodeSample: decodeSample,
    decodeSamples: decodeSamples,
    playSampleElement: playSampleElement,
    playSample: playSample,
    bgmTargetVol: bgmTargetVol,
    clearBgmTimers: clearBgmTimers,
    pauseBgmElement: pauseBgmElement,
    enforceBgmExclusivity: enforceBgmExclusivity,
    stopBgmInstance: stopBgmInstance,
    stopBgm: stopBgm,
    fadeOutBgm: fadeOutBgm,
    setBgm: setBgm,
    enterMenuBgm: enterMenuBgm,
    scheduleBgm: scheduleBgm,
    preloadClearBgm: preloadClearBgm,
    unlockClearBgm: unlockClearBgm,
    bgmElement: bgmElement,
    playBgmElement: playBgmElement,
    rampBgmElementVolume: rampBgmElementVolume,
    startBgmInstance: startBgmInstance,
    startDesiredBgm: startDesiredBgm,
    applyBgmMute: applyBgmMute,
    startSilentKeeper: startSilentKeeper,
    stopSilentKeeper: stopSilentKeeper,
    audioReady: audioReady,
    setPlaybackAudioSession: setPlaybackAudioSession,
    reviveAudio: reviveAudio,
    onAudioRunning: onAudioRunning,
    ensureAudio: ensureAudio,
    ensureAudioReady: ensureAudioReady,
    setBgmDucked: setBgmDucked,
    applyBgmVolume: applyBgmVolume,
    sweepExpiredVoices: sweepExpiredVoices,
    getAudioDebugState: function () {
      return {
        state: audioCtx ? audioCtx.state : "none",
        currentTime: audioCtx ? audioCtx.currentTime : null,
        activeVoices: sweepExpiredVoices(),
        maxVoices: MAX_VOICES,
        zombieSuspect: audioZombieSuspect,
        zombieReason: audioZombieReason,
        rebuildCount: audioRebuildCount,
        resumePending: !!resumePendingSince,
        clockSampleAgeMs: ctxClockSample
          ? Math.round(performance.now() - ctxClockSample.atMs) : null,
        bgmDucked: bgmDucked,
        bgmGain: bgmInstance ? currentBgmGainValue(bgmInstance) : null,
        bgmRouted: !!(bgmInstance && bgmInstance.el && bgmInstance.el._bgmRouted),
        bgmTarget: currentBgmId ? bgmTargetVol(currentBgmId) : null,
        bgmTargetId: currentBgmId,
        bgmPhase: bgmPhase,
        clearBgmDiag: clearBgmDiagLog.slice(),
        bgmGen: bgmGen,
        masterGain: masterGain ? masterGain.gain.value : null
      };
    },
    out: out,
    partial: partial,
    noiseHit: noiseHit,
    comboPitch: comboPitch,
    clinkOne: clinkOne,
    clink: clink,
    playInsertSound: playInsertSound,
    playTitleStartSound: playTitleStartSound,
    playBoardCoinSound: playBoardCoinSound,
    coinClickParams: COIN_CLICK,
    playCoinClick: playCoinClick,
    cancelCoinClicks: cancelCoinClicks,
    beginOpeningCoinSequence: beginOpeningCoinSequence,
    resumeOpeningCoinSequence: resumeOpeningCoinSequence,
    playOpeningLandSound: playOpeningLandSound,
    playOpeningCatchup: playOpeningCatchup,
    sortieTeamSound: sortieTeamSound,
    allyVanguardDamageSound: allyVanguardDamageSound,
    sortieFanfareSound: sortieFanfareSound,
    sortieReadySound: sortieReadySound,
    sortieGoSound: sortieGoSound,
    coinSeScale: coinSeScale,
    fallSeGate: fallSeGate,
    fallPitch: fallPitch,
    playFallSound: playFallSound,
    chime: chime,
    hitSound: hitSound,
    boxFanfare: boxFanfare,
    ballAppearSound: ballAppearSound,
    ballGetSound: ballGetSound,
    resultBallChargeSound: resultBallChargeSound,
    resultBallOpenSound: resultBallOpenSound,
    ballLostSound: ballLostSound,
    sweepOsc: sweepOsc,
    cutinSound: cutinSound,
    enemyChargeSound: enemyChargeSound,
    warHornSound: warHornSound,
    warHornSynthSound: warHornSynthSound,
    raidClawSound: raidClawSound,
    raidBiteSound: raidBiteSound,
    enemyAttackSound: enemyAttackSound,
    enemyShotSound: enemyShotSound,
    enemyImpactThump: enemyImpactThump,
    playerDamageSound: playerDamageSound,
    enemyDownSound: enemyDownSound,
    waveClearSound: waveClearSound,
    warningSound: warningSound,
    bossLandSound: bossLandSound,
    skillSe: skillSe,
    skillSeByEffect: skillSeByEffect,
    healSound: healSound,
    curseSound: curseSound,
    coinRainSound: coinRainSound,
    critSound: critSound,
    barrierSound: barrierSound,
    skillSound: skillSound,
    endPusherSound: endPusherSound,
    godPusherSound: godPusherSound,
    taipanSound: taipanSound,
    stopSound: stopSound,
    wallDownSound: wallDownSound,
    pauseBgmForHide: pauseBgmForHide,
    onHidden: onHidden,
    onVisible: onVisible,
    isSoundOn: isSoundOn,
    setSoundOn: setSoundOn,
    isBgmPlayingId: isBgmPlayingId,
    needsBgmStart: needsBgmStart
  };
};
