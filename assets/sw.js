/* ホーム画面版（PWA）用 Service Worker（Ver.2026-12-26-29で2層化）
   LTE軽快化のため、起動時に全素材（約100件）を一括取得しない。
   キャッシュは2層に分離する：
   - 本体キャッシュ koin-pwa-<VERSION>：HTML・CSS・JS・マニフェスト。
     版上げごとに作り直し、旧本体キャッシュは activate で削除する。
   - メディアキャッシュ koin-media-<MEDIA_VERSION>：画像・BGM・SE・
     three.min.js 等の静的メディア。版上げでは消さず、メディア自体を
     差し替えた時だけ MEDIA_VERSION を上げて更新する（その際、差し替え
     ファイル名を MEDIA_REPLACED に挙げると旧キャッシュから移行しない）。
   取得はオンデマンド：install では本体シェル8件＋three.min.js＋
   起動用HTML（app.html）だけ保存し、メディアは実際に表示・再生
   された時に保存する。本体コード（css/・js/）は ?v= 込みキーで
   厳密照合し、取得時はHTTPキャッシュ素通り（no-cache）で最新版を
   取りに行く（Ver.-66。旧SW制御中でも旧CSS/JSを誤返却しない。
   取得失敗時のみ旧版へフォールバック）。メディア層は従来通り
   パス照合＋Range 206。全素材の保存は、ホーム画面追加
   の専用ページ（assets/app.html?install=1）から明示的に依頼された時
   （koin-precache メッセージ）だけ行う。
   SWが効かない環境でも、ページ側のオンデマンド取得
   （メニューBGM1曲のみ等）で軽くなる作りにしてある。
   更新時は VERSION を上げる（index.html 側の VERSION と揃えること）。 */
var VERSION = "2026-12-31-141";
var APP_CACHE = "koin-pwa-" + VERSION;
/* メディア追加・差替時のみ上げる。-89では大ボス着弾エフェクト
   透過PNG2枚を透過保持版（640×640 RGBA・四隅alpha=0）へ
   差し替えるため上げ、差し替え2枚を MEDIA_REPLACED へ挙げて
   旧キャッシュから移行させない（他メディアは移行して再取得を防ぐ）。
   Ver.-94は新規追加2件のみ（ロゴ・龍玉）のため据え置き */
var MEDIA_VERSION = "2026-12-31-138";
var MEDIA_CACHE = "koin-media-" + MEDIA_VERSION;
/* 今回のメディア差替で旧キャッシュから移行してはいけないファイル。
   -89は着弾エフェクト透過PNG2枚の透過保持版への差し替えのため、
   この2ファイルだけ再取得し、他メディアは既存キャッシュから移行する */
var MEDIA_REPLACED = ["monsters/fx_raid_claw.png", "monsters/fx_raid_bite.png"];
/* 本体シェル。CSS/JSはページと同じ ?v= 付きURLで保存し、
   起動直後の取得をHTTPキャッシュでまかなえるようにする */
var SHELL_ASSETS = [
  "css/style.css?v=" + VERSION,
  "js/data.js?v=" + VERSION,
  "js/audio.js?v=" + VERSION,
  "js/physics.js?v=" + VERSION,
  "js/battle.js?v=" + VERSION,
  "js/ptm.js?v=" + VERSION,
  "js/ui.js?v=" + VERSION,
  "manifest.webmanifest"
];
/* 静的メディア全件（明示的な全保存の時だけ一括取得する）。
   通常起動ではここを一括取得せず、使われた分だけ保存される */
var MEDIA_ASSETS = [
  "battle-bg.webp",
  "bg/bg_area2_pirate.webp",
  "bg/bg_area3_volcano.webp",
  "bg/bg_area4_snowfield.webp",
  "bg/bg_area5_forest.webp",
  "bg/bg_area6_desert.webp",
  "bg/bg_area7_sky.webp",
  "bg/bg_area8_castle.webp",
  "bg/bg_ptm_dungeon.webp",
  "ptm/ptm_box_boss.webp",
  "ptm/ptm_box_closed.webp",
  "ptm/ptm_box_stairs.webp",
  "ptm/ptm_box_treasure.webp",
  "bgm_05_clear_hero_reward_loop.m4a",
  "bgm_06_menu_palace_at_dawn_loop.m4a",
  "bgm_07_battle_golden_hour_duel_loop.m4a",
  "bgm_08_boss_steel_against_the_throne_loop.m4a",
  "bgm_09_battle2_fair_winds_ahead_loop.m4a",
  "bgm_10_battle3_through_the_molten_gate_loop.m4a",
  "bgm_11_ptm_gilded_vault_standoff_loop.m4a",
  "bgm_12_battle4_steel_beneath_the_aurora_loop.m4a",
  "bgm_13_boss_eclipse_throne_loop.m4a",
  "coin-gold.webp",
  "coin-silver.webp",
  "gacha/chest_closed.webp",
  "gacha/chest_open_normal.webp",
  "gacha/chest_open_sr.webp",
  "home/bg_home.webp",
  "home/icon_nav_book.webp",
  "home/icon_nav_gacha.webp",
  "home/icon_nav_home.webp",
  "home/icon_nav_party.webp",
  "home/icon_nav_ptm.webp",
  "home/icon_nav_quest.webp",
  "home/ui_silver_coin_emblem.webp",
  "title/bg_title.webp",
  "title/guide_sensei.webp",
  "title/logo_title.webp",
  "icon-180.png",
  "icon-192.png",
  "icon-512.png",
  "monsters/cocogani.webp",
  "monsters/dark_n.webp",
  "monsters/fire_n.webp",
  "monsters/frostia.webp",
  "monsters/helberos.webp",
  "monsters/hinotokage.webp",
  "monsters/kamomeppo.webp",
  "monsters/krakes.webp",
  "monsters/leviard.webp",
  "monsters/light_n.webp",
  "monsters/lunafenrir.webp",
  "monsters/lunaowl.webp",
  "monsters/magmadon.webp",
  "monsters/obsiknight.webp",
  "monsters/penguid.webp",
  "monsters/snowhammer.webp",
  "monsters/sumibozu.webp",
  "monsters/volgadra.webp",
  "monsters/water_n.webp",
  "monsters/wood_n.webp",
  "monsters/tsurarako.webp",
  "monsters/yadobarrel.webp",
  "monsters/yukidama.webp",
  "monsters/dark_r.webp",
  "monsters/dark_sr.webp",
  "monsters/fire_r.webp",
  "monsters/fire_sr.webp",
  "monsters/light_r.webp",
  "monsters/light_sr.webp",
  "monsters/water_r.webp",
  "monsters/water_sr.webp",
  "monsters/wood_r.webp",
  "monsters/wood_sr.webp",
  "se_01_skill_cutin_ally.m4a",
  "se_03_coin_get_smooth.m4a",
  "se_05_box_orb_get.m4a",
  "se_06_skill_god_pusher.m4a",
  "se_07_skill_wall_barrier.m4a",
  "se_08_skill_daipan_impact.m4a",
  "se_09_skill_stop_time.m4a",
  "se_10_mission_complete.m4a",
  "se_11_boss_warning_roar.m4a",
  "se_12_attack_hit_voice.m4a",
  "se_13_player_damage_voice.m4a",
  "se_14_critical_hit_voice.m4a",
  "se_15_war_horn.m4a",
  "silence.mp3",
  "monsters/n_coinie.webp",
  "monsters/n_jewelurn.webp",
  "monsters/n_kinpikaryu.webp",
  "monsters/n_pakabock.webp",
  /* Ver.1.1 エリア5〜8の新規立ち絵24体（Phase 2以降でマスタ登録） */
  "monsters/mosslin.webp",
  "monsters/tsutamaru.webp",
  "monsters/kinoking.webp",
  "monsters/dryad.webp",
  "monsters/treantlord.webp",
  "monsters/yggdrasiln.webp",
  "monsters/snatch.webp",
  "monsters/sabotenda.webp",
  "monsters/scarabeus.webp",
  "monsters/anubion.webp",
  "monsters/sphinxa.webp",
  "monsters/pharaohdra.webp",
  "monsters/pikabot.webp",
  "monsters/kumoppi.webp",
  "monsters/valkyria.webp",
  "monsters/thunderdrake.webp",
  "monsters/raijinger.webp",
  "monsters/zeusdrag.webp",
  "monsters/shadbit.webp",
  "monsters/gargoim.webp",
  "monsters/deathknight.webp",
  "monsters/chaoswitch.webp",
  "monsters/eclipti.webp",
  "monsters/eclipsedrag.webp",
  "monsters/boss_raid_01_body.png",
  "monsters/boss_raid_01_arm_l.png",
  "monsters/boss_raid_01_arm_r.png",
  "monsters/fx_raid_claw.png",
  "monsters/fx_raid_bite.png",
  "three.min.js",
  "ui-dragon-banner.webp",
  "ui-result-scroll.webp",
  "ui-stage-clear.webp",
  "ui/boss_warning.webp",
  "ui/boss_warning_gold.webp",
  "ui/dragon_orb.webp",
  "img/colette_sensei.webp",
  "img/colette_angry.WEBP"
];

function broadcast(msg) {
  return self.clients.matchAll({ includeUncontrolled: true }).then(function (clients) {
    clients.forEach(function (c) { c.postMessage(msg); });
  }).catch(function () {});
}

/* assets/ 配下の相対パスが本体シェルかどうか */
function isShellPath(path) {
  return path === "app.html" || path === "manifest.webmanifest" ||
    path.indexOf("css/") === 0 || path.indexOf("js/") === 0;
}
function cacheNameForPath(path) {
  return isShellPath(path) ? APP_CACHE : MEDIA_CACHE;
}
function pathOfUrl(url) {
  var i = url.pathname.indexOf("/assets/");
  return i === -1 ? url.pathname.replace(/^\//, "")
    : url.pathname.slice(i + "/assets/".length);
}

/* 本体コード（css/・js/）は ?v= 込みキーで厳密照合する（Ver.-66）。
   ignoreSearch で照合すると、旧SW制御中に最新 index.html（新 ?v=）を
   読んだ時にも旧CSS/JSを返してしまい、ホーム画面PWAだけ新版へ
   切り替わらない。メディア層（画像・BGM・SE・three.min.js）は
   従来通りパス照合（ignoreSearch）で再ダウンロードを増やさない */
function isCodePath(path) {
  return path.indexOf("css/") === 0 || path.indexOf("js/") === 0;
}

/* 1ファイルを保存する（既にあれば取得しない）。
   ゲーム本体でないHTMLが返ってきたら素材として保存しない。
   本体シェルは HTTPキャッシュ素通り（cache:"no-cache"）で取得し、
   GitHub Pages のHTTPキャッシュから古い本体を保存しない（Ver.-66） */
function storeAsset(path) {
  var shell = isShellPath(path);
  return caches.open(cacheNameForPath(path)).then(function (cache) {
    var matchPromise = isCodePath(path)
      ? cache.match(path) /* SHELL_ASSETS は ?v= 込み。厳密照合 */
      : cache.match(path, { ignoreSearch: true });
    return matchPromise.then(function (hit) {
      if (hit) return null;
      return fetch(path, shell ? { cache: "no-cache" } : undefined)
        .then(function (res) {
          var type = (res && res.headers.get("content-type")) || "";
          /* 全体（200）だけ保存する。206部分応答を全体として保存すると
             以後のRange切り出しが壊れるため res.ok では判定しない */
          if (res && res.status === 200 && type.indexOf("text/html") === -1) {
            return cache.put(path, res);
          }
          return null;
        }).catch(function () { return null; });
    });
  }).catch(function () { return null; });
}

/* install時の最小保存：本体シェル＋three.min.js（メディア層）＋
   起動用HTML（app.html）だけ。画像・BGM・SEはここでは取得しない。
   app.html は fetchIndex() で取得して新しい本体キャッシュへ保存する。
   これにより、SW更新直後にオンライン遷移を挟まずオフライン起動
   しても、旧本体キャッシュ削除（activate の移行・削除）後に
   フォールバックできる。取得失敗・ゲーム本体でないHTML
   （fetchIndex が null を返す場合）は何も保存せず、既存キャッシュを
   上書き・削除しない（旧キャッシュの移行・削除は従来通り
   migrateAndCleanCaches が担い、新本体キャッシュは削除対象外） */
function precacheShell() {
  var jobs = SHELL_ASSETS.concat(["three.min.js"]).map(storeAsset);
  jobs.push(fetchIndex().then(function (res) {
    if (!res) return null;
    return caches.open(APP_CACHE).then(function (cache) {
      return cache.put("app.html", res);
    });
  }).catch(function () { return null; }));
  return Promise.all(jobs).catch(function () {});
}

/* 明示依頼（ホーム画面追加の専用ページ）時の全保存。
   本体シェルは本体キャッシュへ、メディアはメディアキャッシュへ */
var precachePromise = null;
function precacheAll() {
  if (precachePromise) return precachePromise;
  var paths = SHELL_ASSETS.concat(MEDIA_ASSETS);
  var total = paths.length + 1; // + 本体HTML（app.html）
  var done = 0;
  function tick() {
    done++;
    broadcast({ type: "koin-precache-progress", done: done, total: total });
  }
  var jobs = paths.map(function (path) {
    return storeAsset(path).then(tick, tick);
  });
  jobs.push(fetchIndex().then(function (res) {
    if (!res) return null;
    return caches.open(APP_CACHE).then(function (cache) {
      return cache.put("app.html", res);
    });
  }).catch(function () { return null; }).then(tick, tick));
  precachePromise = Promise.all(jobs).then(function () {
    precachePromise = null;
    return broadcast({ type: "koin-precache-done" });
  }).catch(function () { precachePromise = null; });
  return precachePromise;
}

/* 本体HTML（../index.html）を取得し、assets/ 配下のURLで表示しても
   相対パスが崩れないよう <base href="../"> を差し込んで返す。
   外部ページのラッパー等がゲーム本体でないHTMLを返した場合は
   本体として扱わず null を返す（保存済みの本体を上書きしないため）。 */
function fetchIndex() {
  return fetch("../index.html", { cache: "no-cache" }).then(function (res) {
    if (!res || !res.ok) return null;
    return res.text().then(function (html) {
      if (html.indexOf('id="pwaGuide"') === -1) return null;
      if (html.indexOf("<base ") === -1) {
        html = html.replace("<head>", '<head>\n<base href="../" />');
      }
      return new Response(html, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" }
      });
    });
  });
}

/* 旧キャッシュ（旧本体・旧メディア）から、差し替えていないメディア
   だけを現行メディアキャッシュへ移してから旧キャッシュを消す。
   版上げで保存済み画像・SE等を再ダウンロードさせないための移行 */
function migrateAndCleanCaches() {
  return caches.keys().then(function (keys) {
    var oldKeys = keys.filter(function (key) {
      return (key.indexOf("koin-pwa-") === 0 && key !== APP_CACHE) ||
        (key.indexOf("koin-media-") === 0 && key !== MEDIA_CACHE);
    });
    if (!oldKeys.length) return null;
    return caches.open(MEDIA_CACHE).then(function (mediaCache) {
      return Promise.all(oldKeys.map(function (key) {
        return caches.open(key).then(function (oldCache) {
          return oldCache.keys().then(function (reqs) {
            return Promise.all(reqs.map(function (req) {
              var path;
              try { path = pathOfUrl(new URL(req.url)); }
              catch (e) { return null; }
              if (isShellPath(path) ||
                  MEDIA_REPLACED.indexOf(path) !== -1) return null;
              return mediaCache.match(path, { ignoreSearch: true })
                .then(function (hit) {
                  if (hit) return null;
                  return oldCache.match(req).then(function (res) {
                    return res ? mediaCache.put(path, res) : null;
                  });
                }).catch(function () { return null; });
            }));
          });
        }).catch(function () { return null; });
      }));
    }).then(function () {
      return Promise.all(oldKeys.map(function (key) {
        return caches.delete(key);
      }));
    });
  }).catch(function () {});
}

self.addEventListener("install", function (event) {
  /* 登録時点では本体シェルだけ保存する（全素材の一括取得はしない） */
  event.waitUntil(Promise.all([self.skipWaiting(), precacheShell()]));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    migrateAndCleanCaches().then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "koin-precache") {
    event.waitUntil(precacheAll());
  }
});

/* Safariの音声再生は Range リクエスト（bytes=0-1 の探り取得や
   bytes=0- 等）を送る。保存版（全体）から該当範囲だけ切り出して
   206 Partial Content で返す。iOS Safari は Content-Range の
   総サイズ・Content-Length・Content-Type が正しくないと再生を
   諦めて無音になるため、3点とも必ず付ける（Ver.2026-12-27-62）。
   前提：res は全体（200）の完全応答であること。206部分応答を
   ここへ渡して再切り出ししてはいけない（総サイズを誤通知する） */
function rangeContentType(path, res) {
  var type = (res && res.headers.get("content-type")) || "";
  if (type && type.indexOf("application/octet-stream") === -1) return type;
  if (/\.m4a$/i.test(path || "")) return "audio/mp4";
  if (/\.mp3$/i.test(path || "")) return "audio/mpeg";
  if (/\.wav$/i.test(path || "")) return "audio/wav";
  if (/\.ogg$/i.test(path || "")) return "audio/ogg";
  return type || "application/octet-stream";
}
function rangeResponse(req, res, path) {
  var range = req.headers.get("range");
  if (!range) return res;
  var m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === "" && m[2] === "")) return res; // 複数範囲等は全体で返す
  return res.clone().arrayBuffer().then(function (buf) {
    var size = buf.byteLength;
    var start, end;
    if (m[1] === "") { // suffix-range: bytes=-N（末尾Nバイト）
      var suffix = Number(m[2]);
      if (!suffix) {
        return new Response(null, { status: 416, headers: {
          "Content-Range": "bytes */" + size, "Content-Length": "0",
          "Accept-Ranges": "bytes" } });
      }
      start = Math.max(0, size - suffix);
      end = size - 1;
    } else {
      start = Number(m[1]);
      end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
    }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: {
        "Content-Range": "bytes */" + size, "Content-Length": "0",
        "Accept-Ranges": "bytes" } });
    }
    var body = buf.slice(start, end + 1);
    return new Response(body, {
      status: 206,
      statusText: "Partial Content",
      headers: {
        "Content-Type": rangeContentType(path, res),
        "Content-Range": "bytes " + start + "-" + end + "/" + size,
        "Accept-Ranges": "bytes",
        "Content-Length": String(body.byteLength)
      }
    });
  }).catch(function () { return res; });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return; // フォント等は通常取得

  if (req.mode === "navigate") {
    /* 追加手順ページ（?install=1）はそのまま表示する。
       オフラインで開かれたら保存済みのゲーム本体を出す。 */
    if (url.search.indexOf("install") !== -1) {
      event.respondWith(
        fetch(req).catch(function () {
          return caches.open(APP_CACHE).then(function (cache) {
            return cache.match("app.html", { ignoreSearch: true });
          }).then(function (hit) { return hit || fetch(req); });
        })
      );
      return;
    }
    /* 起動時はオンラインなら最新本体、取れなければ保存版で起動。
       ホーム画面アイコンはこの app.html を指す。 */
    event.respondWith(
      fetchIndex().then(function (res) {
        if (res) {
          var copy = res.clone();
          caches.open(APP_CACHE).then(function (cache) {
            cache.put("app.html", copy);
          });
          return res;
        }
        throw new Error("no index");
      }).catch(function () {
        return caches.open(APP_CACHE).then(function (cache) {
          return cache.match("app.html", { ignoreSearch: true });
        }).then(function (hit) {
          return hit || fetch(req);
        });
      })
    );
    return;
  }

  /* 本体HTML（index.html）の非遷移取得は更新確認用（Ver.-66）。
     キャッシュへ保存・照合せずネットワークへ素通りさせる。
     保存してしまうと次回以降の更新確認が古いHTMLと比較してしまう */
  if (/(^|\/)index\.html$/.test(url.pathname)) return;

  /* 素材は保存版優先（キャッシュファースト）。本体は ?v= で版管理
     され、メディアは差し替え時に MEDIA_VERSION を上げるため、
     裏での再取得（stale-while-revalidate）はせず通信を増やさない。
     未保存の分だけ取得し、使った分を該当層へ保存する。
     本体コード（css/・js/）だけは ?v= 込みキーで厳密照合し、
     旧SW制御中に最新 index.html（新 ?v=）を読んでも旧CSS/JSを
     誤返却せず最新を取得・保存する（Ver.-66）。新 ?v= が無く
     ネットワーク取得にも失敗した時だけ ignoreSearch で
     フォールバック応答し、オフライン耐性を維持する */
  var path = pathOfUrl(url);
  var isRange = !!req.headers.get("range");
  var isCode = isCodePath(path);
  var key = isCode ? path + url.search : path;
  event.respondWith(
    caches.open(cacheNameForPath(path)).then(function (cache) {
      /* 照合はリクエストではなくキー（本体コードは ?v= 込み、
         メディアはパス）で行う。audio要素のRange付きリクエストは
         保存時リクエストとヘッダーが異なり、応答に Vary があると
         cache.match(req) が外れてしまうため */
      var matchPromise = isCode
        ? cache.match(key)
        : cache.match(path, { ignoreSearch: true });
      return matchPromise.then(function (hit) {
        if (hit) return rangeResponse(req, hit, path);
        /* キャッシュミス時：Range付きのままサーバーへ転送すると
           206部分応答が返り、それを全体と誤認して再切り出しすると
           Content-Range の総サイズが壊れて iOS でBGMが無音になる
           （bytes=0-1 なら総サイズ=2 と誤通知）。Rangeを外して
           全体（200）を取得し、保存してから要求範囲を切り出す。
           これでオンライン・オフライン（次回以降）とも同じ経路になる */
        /* 本体コードのオフライン耐性：新 ?v= が無く取得にも失敗した
           時だけ、旧 ?v= の保存版へ ignoreSearch でフォールバック */
        function codeFallback() {
          return cache.match(path, { ignoreSearch: true });
        }
        /* 本体コードはHTTPキャッシュ素通りで最新を取得する */
        var fetchPromise = isCode
          ? fetch(url.href, { cache: "no-cache" })
          : isRange ? fetch(url.href) : fetch(req);
        return fetchPromise.then(function (res) {
          var type = (res && res.headers.get("content-type")) || "";
          if (res && type.indexOf("text/html") !== -1 &&
              (req.destination === "script" || req.destination === "style")) {
            if (isCode) {
              return codeFallback().then(function (fb) {
                return fb || new Response("", { status: 502, statusText: "HTML for asset" });
              });
            }
            return new Response("", { status: 502, statusText: "HTML for asset" });
          }
          /* 万一206で返ってきたら再切り出しせずそのまま流す（保存もしない） */
          if (res && res.status === 206) return res;
          if (res && res.status === 200 && type.indexOf("text/html") === -1) {
            cache.put(key, res.clone()).catch(function () {});
          } else if (isCode) {
            return codeFallback().then(function (fb) { return fb || res; });
          }
          return res ? rangeResponse(req, res, path) : res;
        }).catch(function () {
          if (isCode) {
            return codeFallback().then(function (fb) {
              return fb || new Response("", { status: 502, statusText: "code fetch failed" });
            });
          }
          /* 全体取得に失敗したら元のリクエストで最後の試行をする */
          return isRange ? fetch(req) : Promise.reject(new Error("fetch failed"));
        });
      });
    })
  );
});
