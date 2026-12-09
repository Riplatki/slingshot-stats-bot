const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function median(sortedNums) {
  if (!sortedNums || sortedNums.length === 0) return 0;
  const mid = Math.floor(sortedNums.length / 2);
  if (sortedNums.length % 2 === 0) {
    return (sortedNums[mid - 1] + sortedNums[mid]) / 2;
  }
  return sortedNums[mid];
}

class TelemetryDB {
  constructor(dbPath) {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = NORMAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.#initSchema();
  }

  #initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS servers (
        job_id TEXT PRIMARY KEY,
        place_id INTEGER,
        created_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        player_count INTEGER NOT NULL DEFAULT 0,
        max_players INTEGER NOT NULL DEFAULT 12,
        fps REAL NOT NULL DEFAULT 60,
        weather TEXT DEFAULT 'Clear',
        active_boosts_json TEXT DEFAULT '{}',
        is_studio INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS live_players (
        job_id TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        display_name TEXT NOT NULL,
        joined_at INTEGER NOT NULL,
        session_sec INTEGER NOT NULL DEFAULT 0,
        lifetime_playtime_sec INTEGER NOT NULL DEFAULT 0,
        is_new INTEGER NOT NULL DEFAULT 0,
        throw_level INTEGER NOT NULL DEFAULT 1,
        highest_biome INTEGER NOT NULL DEFAULT 1,
        slingshot_id INTEGER NOT NULL DEFAULT 1,
        slingshot_name TEXT DEFAULT 'Twig Slingshot',
        fertilizer_id INTEGER NOT NULL DEFAULT 1,
        fertilizer_name TEXT DEFAULT 'Garden Compost',
        fence_level INTEGER NOT NULL DEFAULT 1,
        placed_count INTEGER NOT NULL DEFAULT 0,
        income_per_sec REAL NOT NULL DEFAULT 0,
        cash REAL NOT NULL DEFAULT 0,
        daily_streak INTEGER NOT NULL DEFAULT 0,
        account_age INTEGER NOT NULL DEFAULT 0,
        has_verified_badge INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (job_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        duration_sec INTEGER NOT NULL DEFAULT 0,
        is_new INTEGER NOT NULL DEFAULT 0,
        max_biome INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user_job ON sessions(user_id, job_id, ended_at);
      CREATE INDEX IF NOT EXISTS idx_sessions_started ON sessions(started_at);

      CREATE TABLE IF NOT EXISTS players_lifetime (
        user_id INTEGER PRIMARY KEY,
        username TEXT NOT NULL,
        display_name TEXT NOT NULL,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        total_sessions INTEGER NOT NULL DEFAULT 1,
        total_playtime_sec INTEGER NOT NULL DEFAULT 0,
        total_robux_spent INTEGER NOT NULL DEFAULT 0,
        highest_biome INTEGER NOT NULL DEFAULT 1,
        slingshot_id INTEGER NOT NULL DEFAULT 1,
        slingshot_name TEXT DEFAULT 'Twig Slingshot',
        fertilizer_id INTEGER NOT NULL DEFAULT 1,
        fertilizer_name TEXT DEFAULT 'Garden Compost',
        fence_level INTEGER NOT NULL DEFAULT 1,
        throw_level INTEGER NOT NULL DEFAULT 1,
        income_per_sec REAL NOT NULL DEFAULT 0,
        daily_streak INTEGER NOT NULL DEFAULT 0,
        redeemed_codes_count INTEGER NOT NULL DEFAULT 0,
        account_age INTEGER NOT NULL DEFAULT 0,
        has_verified_badge INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS funnel_events (
        user_id INTEGER NOT NULL,
        step INTEGER NOT NULL,
        step_name TEXT NOT NULL,
        reached_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, step)
      );

      CREATE TABLE IF NOT EXISTS purchases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        item_name TEXT NOT NULL,
        item_kind TEXT NOT NULL,
        robux INTEGER NOT NULL DEFAULT 0,
        session_sec INTEGER NOT NULL DEFAULT 0,
        job_id TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_purchases_created ON purchases(created_at);

      CREATE TABLE IF NOT EXISTS rare_pulls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        plant_name TEXT NOT NULL,
        rarity TEXT NOT NULL,
        mutation TEXT DEFAULT '',
        size_name TEXT DEFAULT 'Normal',
        odds_one_in INTEGER NOT NULL DEFAULT 0,
        biome_name TEXT DEFAULT '',
        job_id TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS code_redemptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        code TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS roblox_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        playing INTEGER NOT NULL DEFAULT 0,
        visits INTEGER NOT NULL DEFAULT 0,
        favorites INTEGER NOT NULL DEFAULT 0,
        up_votes INTEGER NOT NULL DEFAULT 0,
        down_votes INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_snapshots_created ON roblox_snapshots(created_at);

      CREATE TABLE IF NOT EXISTS error_logs (
        fingerprint TEXT PRIMARY KEY,
        message TEXT NOT NULL,
        stack TEXT DEFAULT '',
        job_id TEXT DEFAULT '',
        count INTEGER NOT NULL DEFAULT 1,
        first_seen_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        last_alerted_at INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS pending_commands (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        command_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        issued_by TEXT DEFAULT 'Discord',
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS command_deliveries (
        command_id INTEGER NOT NULL,
        job_id TEXT NOT NULL,
        delivered_at INTEGER NOT NULL,
        PRIMARY KEY (command_id, job_id)
      );

      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  getMeta(key, fallback = null) {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key);
    return row ? row.value : fallback;
  }

  setMeta(key, value) {
    this.db
      .prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(key, String(value));
  }

  /**
   * Close any servers silent for >90s and close their dangling live_players / open sessions.
   */
  pruneStaleServers(staleSeconds = 90) {
    const cutoff = nowSec() - staleSeconds;
    const stale = this.db
      .prepare("SELECT job_id, last_seen_at FROM servers WHERE is_active = 1 AND last_seen_at < ?")
      .all(cutoff);

    if (stale.length === 0) return 0;

    const markClosed = this.db.prepare("UPDATE servers SET is_active = 0, player_count = 0 WHERE job_id = ?");
    const getLive = this.db.prepare("SELECT user_id, joined_at FROM live_players WHERE job_id = ?");
    const delLive = this.db.prepare("DELETE FROM live_players WHERE job_id = ?");
    const closeSession = this.db.prepare(
      "UPDATE sessions SET ended_at = ?, duration_sec = MAX(duration_sec, ? - started_at) WHERE job_id = ? AND user_id = ? AND ended_at IS NULL"
    );

    for (const s of stale) {
      const players = getLive.all(s.job_id);
      for (const p of players) {
        closeSession.run(s.last_seen_at, s.last_seen_at, s.job_id, p.user_id);
      }
      delLive.run(s.job_id);
      markClosed.run(s.job_id);
    }
    return stale.length;
  }

  upsertHeartbeat(payload) {
    const t = nowSec();
    const jobId = String(payload.jobId || "").trim();
    if (!jobId) throw new Error("Missing jobId");

    const placeId = Number(payload.placeId || 0);
    const createdAt = Number(payload.serverCreatedAt || t);
    const maxPlayers = Number(payload.maxPlayers || 12);
    const fps = Number(payload.fps || 60);
    const weather = String(payload.weather || "Clear");
    const boostsJson = JSON.stringify(payload.activeBoosts || {});
    const isStudio = payload.isStudio ? 1 : 0;
    const players = Array.isArray(payload.players) ? payload.players : [];

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `INSERT INTO servers (job_id, place_id, created_at, last_seen_at, player_count, max_players, fps, weather, active_boosts_json, is_studio, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
           ON CONFLICT(job_id) DO UPDATE SET
             place_id = excluded.place_id,
             last_seen_at = excluded.last_seen_at,
             player_count = excluded.player_count,
             max_players = excluded.max_players,
             fps = excluded.fps,
             weather = excluded.weather,
             active_boosts_json = excluded.active_boosts_json,
             is_studio = excluded.is_studio,
             is_active = 1`
        )
        .run(jobId, placeId, createdAt, t, players.length, maxPlayers, fps, weather, boostsJson, isStudio);

      const prevRows = this.db.prepare("SELECT user_id FROM live_players WHERE job_id = ?").all(jobId);
      const prevSet = new Set(prevRows.map((r) => Number(r.user_id)));
      const nextSet = new Set();

      const upsertLive = this.db.prepare(
        `INSERT INTO live_players (
          job_id, user_id, username, display_name, joined_at, session_sec, lifetime_playtime_sec,
          is_new, throw_level, highest_biome, slingshot_id, slingshot_name, fertilizer_id, fertilizer_name,
          fence_level, placed_count, income_per_sec, cash, daily_streak, account_age, has_verified_badge, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(job_id, user_id) DO UPDATE SET
          username = excluded.username,
          display_name = excluded.display_name,
          session_sec = excluded.session_sec,
          lifetime_playtime_sec = excluded.lifetime_playtime_sec,
          throw_level = excluded.throw_level,
          highest_biome = excluded.highest_biome,
          slingshot_id = excluded.slingshot_id,
          slingshot_name = excluded.slingshot_name,
          fertilizer_id = excluded.fertilizer_id,
          fertilizer_name = excluded.fertilizer_name,
          fence_level = excluded.fence_level,
          placed_count = excluded.placed_count,
          income_per_sec = excluded.income_per_sec,
          cash = excluded.cash,
          daily_streak = excluded.daily_streak,
          account_age = excluded.account_age,
          has_verified_badge = excluded.has_verified_badge,
          updated_at = excluded.updated_at`
      );

      const findOpenSession = this.db.prepare(
        "SELECT id, started_at, duration_sec FROM sessions WHERE job_id = ? AND user_id = ? AND ended_at IS NULL LIMIT 1"
      );
      const insertSession = this.db.prepare(
        "INSERT INTO sessions (job_id, user_id, username, started_at, duration_sec, is_new, max_biome) VALUES (?, ?, ?, ?, ?, ?, ?)"
      );
      const updateSession = this.db.prepare(
        "UPDATE sessions SET duration_sec = MAX(duration_sec, ?), max_biome = MAX(max_biome, ?) WHERE id = ?"
      );

      const getLifetime = this.db.prepare("SELECT total_playtime_sec FROM players_lifetime WHERE user_id = ?");
      const upsertLifetime = this.db.prepare(
        `INSERT INTO players_lifetime (
          user_id, username, display_name, first_seen_at, last_seen_at, total_sessions, total_playtime_sec,
          highest_biome, slingshot_id, slingshot_name, fertilizer_id, fertilizer_name, fence_level, throw_level,
          income_per_sec, daily_streak, redeemed_codes_count, account_age, has_verified_badge
        ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET
          username = excluded.username,
          display_name = excluded.display_name,
          last_seen_at = excluded.last_seen_at,
          total_playtime_sec = MAX(players_lifetime.total_playtime_sec, excluded.total_playtime_sec),
          highest_biome = MAX(players_lifetime.highest_biome, excluded.highest_biome),
          slingshot_id = excluded.slingshot_id,
          slingshot_name = excluded.slingshot_name,
          fertilizer_id = excluded.fertilizer_id,
          fertilizer_name = excluded.fertilizer_name,
          fence_level = MAX(players_lifetime.fence_level, excluded.fence_level),
          throw_level = MAX(players_lifetime.throw_level, excluded.throw_level),
          income_per_sec = MAX(players_lifetime.income_per_sec, excluded.income_per_sec),
          daily_streak = excluded.daily_streak,
          redeemed_codes_count = MAX(players_lifetime.redeemed_codes_count, excluded.redeemed_codes_count),
          account_age = excluded.account_age,
          has_verified_badge = excluded.has_verified_badge`
      );

      for (const p of players) {
        const uid = Number(p.userId);
        if (!uid) continue;
        nextSet.add(uid);

        const sessionSec = Math.max(0, Math.floor(Number(p.sessionSec || 0)));
        const joinedAt = Number(p.joinedAt || t - sessionSec);
        const existingLifetime = getLifetime.get(uid);
        const reportedLifetime = Math.max(sessionSec, Math.floor(Number(p.lifetimePlaytimeSec || 0)));
        const totalLifetime = existingLifetime
          ? Math.max(existingLifetime.total_playtime_sec, reportedLifetime)
          : reportedLifetime;

        upsertLive.run(
          jobId,
          uid,
          String(p.username || "Player"),
          String(p.displayName || p.username || "Player"),
          joinedAt,
          sessionSec,
          totalLifetime,
          p.isNew ? 1 : 0,
          Number(p.throwLevel || 1),
          Number(p.highestBiome || 1),
          Number(p.slingshotId || 1),
          String(p.slingshotName || "Twig Slingshot"),
          Number(p.fertilizerId || 1),
          String(p.fertilizerName || "Garden Compost"),
          Number(p.fenceLevel || 1),
          Number(p.placedCount || 0),
          Number(p.incomePerSec || 0),
          Number(p.cash || 0),
          Number(p.dailyStreak || 0),
          Number(p.accountAge || 0),
          p.hasVerifiedBadge ? 1 : 0,
          t
        );

        const openSess = findOpenSession.get(jobId, uid);
        if (openSess) {
          updateSession.run(sessionSec, Number(p.highestBiome || 1), openSess.id);
        } else {
          insertSession.run(
            jobId,
            uid,
            String(p.username || "Player"),
            joinedAt,
            sessionSec,
            p.isNew ? 1 : 0,
            Number(p.highestBiome || 1)
          );
        }

        upsertLifetime.run(
          uid,
          String(p.username || "Player"),
          String(p.displayName || p.username || "Player"),
          joinedAt,
          t,
          totalLifetime,
          Number(p.highestBiome || 1),
          Number(p.slingshotId || 1),
          String(p.slingshotName || "Twig Slingshot"),
          Number(p.fertilizerId || 1),
          String(p.fertilizerName || "Garden Compost"),
          Number(p.fenceLevel || 1),
          Number(p.throwLevel || 1),
          Number(p.incomePerSec || 0),
          Number(p.dailyStreak || 0),
          Number(p.redeemedCodesCount || 0),
          Number(p.accountAge || 0),
          p.hasVerifiedBadge ? 1 : 0
        );
      }

      // Close sessions for players no longer in this heartbeat
      const delLiveOne = this.db.prepare("DELETE FROM live_players WHERE job_id = ? AND user_id = ?");
      const closeSessOne = this.db.prepare(
        "UPDATE sessions SET ended_at = ?, duration_sec = MAX(duration_sec, ? - started_at) WHERE job_id = ? AND user_id = ? AND ended_at IS NULL"
      );
      for (const oldUid of prevSet) {
        if (!nextSet.has(oldUid)) {
          delLiveOne.run(jobId, oldUid);
          closeSessOne.run(t, t, jobId, oldUid);
        }
      }

      // Fetch pending commands not yet delivered to this jobId
      const cmds = this.db
        .prepare(
          `SELECT c.id, c.command_type, c.payload_json, c.issued_by
           FROM pending_commands c
           WHERE c.expires_at > ?
             AND NOT EXISTS (
               SELECT 1 FROM command_deliveries d WHERE d.command_id = c.id AND d.job_id = ?
             )
           ORDER BY c.id ASC`
        )
        .all(t, jobId);

      const markDeliv = this.db.prepare(
        "INSERT OR IGNORE INTO command_deliveries (command_id, job_id, delivered_at) VALUES (?, ?, ?)"
      );
      const outCommands = [];
      for (const c of cmds) {
        markDeliv.run(c.id, jobId, t);
        outCommands.push({
          id: c.id,
          type: c.command_type,
          payload: JSON.parse(c.payload_json),
          issuedBy: c.issued_by,
        });
      }

      this.db.exec("COMMIT");
      this.pruneStaleServers(90);

      // Update peak CCU records
      const liveRow = this.db.prepare("SELECT COUNT(*) AS ccu FROM live_players").get();
      const ccu = Number(liveRow?.ccu || 0);
      const allTimePeak = Number(this.getMeta("peak_ccu_all_time", "0"));
      if (ccu > allTimePeak) this.setMeta("peak_ccu_all_time", ccu);

      const dayKey = "peak_ccu_" + new Date().toISOString().slice(0, 10);
      const dayPeak = Number(this.getMeta(dayKey, "0"));
      if (ccu > dayPeak) this.setMeta(dayKey, ccu);

      return { ccu, commands: outCommands };
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  recordEvent(type, payload = {}) {
    const t = nowSec();

    if (type === "player_join") {
      const uid = Number(payload.userId);
      const jobId = String(payload.jobId || "");
      if (!uid || !jobId) return { event: type };
      const existing = this.db.prepare("SELECT user_id, total_robux_spent FROM players_lifetime WHERE user_id = ?").get(uid);
      const isReturning = Boolean(existing);

      this.db
        .prepare(
          `INSERT INTO players_lifetime (user_id, username, display_name, first_seen_at, last_seen_at, total_sessions, account_age, has_verified_badge)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             username = excluded.username,
             display_name = excluded.display_name,
             last_seen_at = excluded.last_seen_at,
             total_sessions = players_lifetime.total_sessions + 1,
             account_age = excluded.account_age,
             has_verified_badge = excluded.has_verified_badge`
        )
        .run(
          uid,
          String(payload.username || "Player"),
          String(payload.displayName || payload.username || "Player"),
          t,
          t,
          Number(payload.accountAge || 0),
          payload.hasVerifiedBadge ? 1 : 0
        );

      return {
        event: type,
        isReturning,
        totalRobuxSpent: Number(existing?.total_robux_spent || 0),
      };
    }

    if (type === "player_leave") {
      const uid = Number(payload.userId);
      const jobId = String(payload.jobId || "");
      const sessionSec = Math.max(0, Math.floor(Number(payload.sessionSec || 0)));
      if (!uid || !jobId) return { event: type };

      this.db.prepare("DELETE FROM live_players WHERE job_id = ? AND user_id = ?").run(jobId, uid);
      this.db
        .prepare(
          `UPDATE sessions
           SET ended_at = ?, duration_sec = MAX(duration_sec, ?)
           WHERE job_id = ? AND user_id = ? AND ended_at IS NULL`
        )
        .run(t, sessionSec, jobId, uid);

      this.db
        .prepare("UPDATE players_lifetime SET last_seen_at = ?, total_playtime_sec = total_playtime_sec + ? WHERE user_id = ?")
        .run(t, sessionSec, uid);
      return { event: type, sessionSec };
    }

    if (type === "funnel_step") {
      const uid = Number(payload.userId);
      const step = Number(payload.step);
      const stepName = String(payload.stepName || `Step ${step}`);
      if (!uid || !step) return { event: type };
      this.db
        .prepare("INSERT OR IGNORE INTO funnel_events (user_id, step, step_name, reached_at) VALUES (?, ?, ?, ?)")
        .run(uid, step, stepName, t);
      return { event: type };
    }

    if (type === "purchase") {
      const uid = Number(payload.userId);
      const robux = Math.max(0, Math.floor(Number(payload.robux || 0)));
      this.db
        .prepare(
          "INSERT INTO purchases (user_id, username, item_name, item_kind, robux, session_sec, job_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        )
        .run(
          uid,
          String(payload.username || "Player"),
          String(payload.itemName || "Item"),
          String(payload.itemKind || "DevProduct"),
          robux,
          Math.floor(Number(payload.sessionSec || 0)),
          String(payload.jobId || ""),
          t
        );
      if (uid) {
        this.db
          .prepare("UPDATE players_lifetime SET total_robux_spent = total_robux_spent + ? WHERE user_id = ?")
          .run(robux, uid);
      }
      return { event: type, robux };
    }

    if (type === "rare_pull") {
      this.db
        .prepare(
          "INSERT INTO rare_pulls (user_id, username, plant_name, rarity, mutation, size_name, odds_one_in, biome_name, job_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )
        .run(
          Number(payload.userId || 0),
          String(payload.username || "Player"),
          String(payload.plantName || "Plant"),
          String(payload.rarity || "Exotic"),
          String(payload.mutation || ""),
          String(payload.sizeName || "Normal"),
          Math.floor(Number(payload.oddsOneIn || 0)),
          String(payload.biomeName || ""),
          String(payload.jobId || ""),
          t
        );
      return { event: type };
    }

    if (type === "code_redeem") {
      this.db
        .prepare("INSERT INTO code_redemptions (user_id, username, code, created_at) VALUES (?, ?, ?, ?)")
        .run(Number(payload.userId || 0), String(payload.username || "Player"), String(payload.code || ""), t);
      return { event: type };
    }

    if (type === "server_error") {
      const msg = String(payload.message || "Unknown error").slice(0, 500);
      const stack = String(payload.stack || "").slice(0, 1200);
      const fp = crypto.createHash("sha1").update(msg.replace(/:\d+:/g, ":N:")).digest("hex");
      const prev = this.db.prepare("SELECT count, last_alerted_at FROM error_logs WHERE fingerprint = ?").get(fp);
      const shouldAlert = !prev || t - prev.last_alerted_at >= 60;
      const alertedAt = shouldAlert ? t : prev.last_alerted_at;

      this.db
        .prepare(
          `INSERT INTO error_logs (fingerprint, message, stack, job_id, count, first_seen_at, last_seen_at, last_alerted_at)
           VALUES (?, ?, ?, ?, 1, ?, ?, ?)
           ON CONFLICT(fingerprint) DO UPDATE SET
             count = error_logs.count + 1,
             last_seen_at = excluded.last_seen_at,
             job_id = excluded.job_id,
             last_alerted_at = excluded.last_alerted_at`
        )
        .run(fp, msg, stack, String(payload.jobId || ""), t, t, alertedAt);

      return {
        event: type,
        shouldAlert,
        count: prev ? prev.count + 1 : 1,
        fingerprint: fp,
      };
    }

    if (type === "server_shutdown") {
      const jobId = String(payload.jobId || "");
      if (jobId) {
        const live = this.db.prepare("SELECT user_id FROM live_players WHERE job_id = ?").all(jobId);
        for (const p of live) {
          this.db
            .prepare(
              "UPDATE sessions SET ended_at = ?, duration_sec = MAX(duration_sec, ? - started_at) WHERE job_id = ? AND user_id = ? AND ended_at IS NULL"
            )
            .run(t, t, jobId, p.user_id);
        }
        this.db.prepare("DELETE FROM live_players WHERE job_id = ?").run(jobId);
        this.db.prepare("UPDATE servers SET is_active = 0, player_count = 0 WHERE job_id = ?").run(jobId);
      }
      return { event: type };
    }

    return { event: type };
  }

  recordRobloxSnapshot(snap) {
    const t = nowSec();
    this.db
      .prepare(
        "INSERT INTO roblox_snapshots (playing, visits, favorites, up_votes, down_votes, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .run(
        Number(snap.playing || 0),
        Number(snap.visits || 0),
        Number(snap.favorites || 0),
        Number(snap.upVotes || 0),
        Number(snap.downVotes || 0),
        t
      );
  }

  getActiveServers() {
    this.pruneStaleServers(90);
    return this.db
      .prepare(
        `SELECT s.*,
          (SELECT COUNT(*) FROM live_players lp WHERE lp.job_id = s.job_id) AS live_count
         FROM servers s
         WHERE s.is_active = 1
         ORDER BY live_count DESC, s.created_at ASC`
      )
      .all();
  }

  getServerDetail(jobId) {
    this.pruneStaleServers(90);
    const server = this.db.prepare("SELECT * FROM servers WHERE job_id = ?").get(jobId);
    if (!server) return null;
    const players = this.db
      .prepare("SELECT * FROM live_players WHERE job_id = ? ORDER BY session_sec DESC")
      .all(jobId);
    return { server, players };
  }

  getPlayerProfile(query) {
    const q = String(query || "").trim();
    const numericId = /^\d+$/.test(q) ? Number(q) : null;
    const lifetime = numericId
      ? this.db.prepare("SELECT * FROM players_lifetime WHERE user_id = ?").get(numericId)
      : this.db.prepare("SELECT * FROM players_lifetime WHERE LOWER(username) = LOWER(?) OR LOWER(display_name) = LOWER(?) LIMIT 1").get(q, q);

    if (!lifetime) return null;

    const live = this.db
      .prepare(
        `SELECT lp.*, s.created_at AS server_created_at, s.weather AS server_weather
         FROM live_players lp
         JOIN servers s ON s.job_id = lp.job_id
         WHERE lp.user_id = ? AND s.is_active = 1
         LIMIT 1`
      )
      .get(lifetime.user_id);

    const recentSessions = this.db
      .prepare("SELECT * FROM sessions WHERE user_id = ? ORDER BY started_at DESC LIMIT 5")
      .all(lifetime.user_id);

    const maxStep = this.db
      .prepare("SELECT MAX(step) AS max_step FROM funnel_events WHERE user_id = ?")
      .get(lifetime.user_id);

    return {
      lifetime,
      live: live || null,
      recentSessions,
      furthestStep: Number(maxStep?.max_step || 0),
    };
  }

  getSessionHealth() {
    const t = nowSec();
    const calcWindow = (seconds) => {
      const since = t - seconds;
      const rows = this.db
        .prepare("SELECT duration_sec FROM sessions WHERE started_at >= ? AND duration_sec > 0 ORDER BY duration_sec ASC")
        .all(since)
        .map((r) => Number(r.duration_sec));
      const count = rows.length;
      if (count === 0) {
        return { count: 0, avgSec: 0, medianSec: 0, pct2m: 0, pct5m: 0, pct15m: 0, pct30m: 0 };
      }
      const sum = rows.reduce((a, b) => a + b, 0);
      const pct = (thresh) => Math.round((rows.filter((d) => d >= thresh).length / count) * 100);
      return {
        count,
        avgSec: Math.round(sum / count),
        medianSec: Math.round(median(rows)),
        pct2m: pct(120),
        pct5m: pct(300),
        pct15m: pct(900),
        pct30m: pct(1800),
      };
    };

    return {
      h1: calcWindow(3600),
      h24: calcWindow(86400),
      d7: calcWindow(7 * 86400),
    };
  }

  getFunnelStats() {
    const steps = [
      [1, "Player Joined"],
      [2, "First Launch"],
      [3, "First Plant Placed"],
      [4, "First Practice Trained"],
      [5, "Bought Fertilizer #2"],
      [6, "Bought Slingshot #2"],
      [7, "Tutorial Completed"],
    ];
    const counts = {};
    for (const r of this.db.prepare("SELECT step, COUNT(*) AS cnt FROM funnel_events GROUP BY step").all()) {
      counts[Number(r.step)] = Number(r.cnt);
    }
    const base = counts[1] || 0;
    return {
      base,
      steps: steps.map(([step, name], i) => {
        const count = counts[step] || 0;
        const prevCount = i === 0 ? base : counts[steps[i - 1][0]] || 0;
        return {
          step,
          name,
          count,
          pctOfJoined: base > 0 ? Math.round((count / base) * 100) : 0,
          stepConversionPct: prevCount > 0 ? Math.round((count / prevCount) * 100) : 0,
        };
      }),
    };
  }

  getRetentionStats() {
    const t = nowSec();
    const dayAgo = t - 86400;
    const totalPlayers = Number(this.db.prepare("SELECT COUNT(*) AS c FROM players_lifetime").get()?.c || 0);
    const active24h = Number(this.db.prepare("SELECT COUNT(*) AS c FROM players_lifetime WHERE last_seen_at >= ?").get(dayAgo)?.c || 0);
    const new24h = Number(this.db.prepare("SELECT COUNT(*) AS c FROM players_lifetime WHERE first_seen_at >= ?").get(dayAgo)?.c || 0);
    const returning24h = Math.max(0, active24h - new24h);

    const d1Eligible = Number(
      this.db.prepare("SELECT COUNT(*) AS c FROM players_lifetime WHERE first_seen_at <= ? AND first_seen_at >= ?").get(t - 86400, t - 7 * 86400)?.c || 0
    );
    const d1Returned = Number(
      this.db
        .prepare("SELECT COUNT(*) AS c FROM players_lifetime WHERE first_seen_at <= ? AND first_seen_at >= ? AND (last_seen_at - first_seen_at) >= 43200")
        .get(t - 86400, t - 7 * 86400)?.c || 0
    );

    const streaks = this.db
      .prepare(
        `SELECT
          SUM(CASE WHEN daily_streak = 0 THEN 1 ELSE 0 END) AS s0,
          SUM(CASE WHEN daily_streak BETWEEN 1 AND 2 THEN 1 ELSE 0 END) AS s1_2,
          SUM(CASE WHEN daily_streak BETWEEN 3 AND 6 THEN 1 ELSE 0 END) AS s3_6,
          SUM(CASE WHEN daily_streak >= 7 THEN 1 ELSE 0 END) AS s7p
         FROM players_lifetime`
      )
      .get();

    const topCodes = this.db
      .prepare("SELECT code, COUNT(*) AS cnt FROM code_redemptions GROUP BY code ORDER BY cnt DESC LIMIT 6")
      .all();

    return {
      totalPlayers,
      active24h,
      new24h,
      returning24h,
      returningPct24h: active24h > 0 ? Math.round((returning24h / active24h) * 100) : 0,
      d1Eligible,
      d1Returned,
      d1Pct: d1Eligible > 0 ? Math.round((d1Returned / d1Eligible) * 100) : 0,
      streaks: {
        s0: Number(streaks?.s0 || 0),
        s1_2: Number(streaks?.s1_2 || 0),
        s3_6: Number(streaks?.s3_6 || 0),
        s7p: Number(streaks?.s7p || 0),
      },
      topCodes,
    };
  }

  getRevenueStats() {
    const t = nowSec();
    const sumSince = (sec) => {
      const row = this.db
        .prepare("SELECT COALESCE(SUM(robux), 0) AS rbx, COUNT(*) AS tx, COUNT(DISTINCT user_id) AS buyers FROM purchases WHERE created_at >= ?")
        .get(t - sec);
      return {
        robux: Number(row?.rbx || 0),
        txCount: Number(row?.tx || 0),
        buyers: Number(row?.buyers || 0),
      };
    };
    const today = sumSince(86400);
    const d7 = sumSince(7 * 86400);
    const all = sumSince(10 * 365 * 86400);
    const totalPlayers = Number(this.db.prepare("SELECT COUNT(*) AS c FROM players_lifetime").get()?.c || 0);
    const topItems = this.db
      .prepare("SELECT item_name, item_kind, COUNT(*) AS sales, SUM(robux) AS robux FROM purchases GROUP BY item_name, item_kind ORDER BY robux DESC LIMIT 8")
      .all();

    return {
      today,
      d7,
      all,
      totalPlayers,
      conversionPct: totalPlayers > 0 ? Number(((all.buyers / totalPlayers) * 100).toFixed(2)) : 0,
      arppu: all.buyers > 0 ? Math.round(all.robux / all.buyers) : 0,
      topItems,
    };
  }

  getProgressionStats() {
    const total = Number(this.db.prepare("SELECT COUNT(*) AS c FROM players_lifetime").get()?.c || 0);
    const biomes = this.db
      .prepare(
        `SELECT
          SUM(CASE WHEN highest_biome = 1 THEN 1 ELSE 0 END) AS b1,
          SUM(CASE WHEN highest_biome BETWEEN 2 AND 5 THEN 1 ELSE 0 END) AS b2_5,
          SUM(CASE WHEN highest_biome BETWEEN 6 AND 10 THEN 1 ELSE 0 END) AS b6_10,
          SUM(CASE WHEN highest_biome BETWEEN 11 AND 15 THEN 1 ELSE 0 END) AS b11_15,
          SUM(CASE WHEN highest_biome >= 16 THEN 1 ELSE 0 END) AS b16_21
         FROM players_lifetime`
      )
      .get();

    const fences = this.db
      .prepare("SELECT fence_level, COUNT(*) AS cnt FROM players_lifetime GROUP BY fence_level ORDER BY fence_level ASC")
      .all();

    const topSlingshots = this.db
      .prepare("SELECT slingshot_name, COUNT(*) AS cnt FROM players_lifetime GROUP BY slingshot_name ORDER BY cnt DESC LIMIT 6")
      .all();

    const topFertilizers = this.db
      .prepare("SELECT fertilizer_name, COUNT(*) AS cnt FROM players_lifetime GROUP BY fertilizer_name ORDER BY cnt DESC LIMIT 6")
      .all();

    return {
      total,
      biomes: {
        b1: Number(biomes?.b1 || 0),
        b2_5: Number(biomes?.b2_5 || 0),
        b6_10: Number(biomes?.b6_10 || 0),
        b11_15: Number(biomes?.b11_15 || 0),
        b16_21: Number(biomes?.b16_21 || 0),
      },
      fences,
      topSlingshots,
      topFertilizers,
    };
  }

  getGrowthVelocity() {
    const latest = this.db.prepare("SELECT * FROM roblox_snapshots ORDER BY created_at DESC LIMIT 1").get();
    if (!latest) return null;

    const hourAgo = this.db
      .prepare("SELECT * FROM roblox_snapshots WHERE created_at <= ? ORDER BY created_at DESC LIMIT 1")
      .get(latest.created_at - 3300);
    const dayAgo = this.db
      .prepare("SELECT * FROM roblox_snapshots WHERE created_at <= ? ORDER BY created_at DESC LIMIT 1")
      .get(latest.created_at - 82800);

    const totalVotes = Number(latest.up_votes) + Number(latest.down_votes);
    const likeRatio = totalVotes > 0 ? Number(((latest.up_votes / totalVotes) * 100).toFixed(2)) : 100;

    const visitsPerHr = hourAgo ? Math.max(0, latest.visits - hourAgo.visits) : 0;
    const favsPerHr = hourAgo ? Math.max(0, latest.favorites - hourAgo.favorites) : 0;
    const visits24h = dayAgo ? Math.max(0, latest.visits - dayAgo.visits) : 0;
    const ccuDeltaHr = hourAgo ? latest.playing - hourAgo.playing : 0;

    return {
      latest,
      likeRatio,
      visitsPerHr,
      favsPerHr,
      visits24h,
      ccuDeltaHr,
    };
  }

  getRecentErrors(limit = 8) {
    return this.db
      .prepare("SELECT * FROM error_logs ORDER BY last_seen_at DESC LIMIT ?")
      .all(limit);
  }

  getExecutiveStats() {
    const servers = this.getActiveServers();
    const telemetryCcu = servers.reduce((acc, s) => acc + Number(s.live_count || 0), 0);
    const growth = this.getGrowthVelocity();
    const health = this.getSessionHealth();
    const retention = this.getRetentionStats();
    const revenue = this.getRevenueStats();
    const recentErrors = Number(
      this.db.prepare("SELECT COALESCE(SUM(count), 0) AS c FROM error_logs WHERE last_seen_at >= ?").get(nowSec() - 86400)?.c || 0
    );

    const ccu = Math.max(telemetryCcu, Number(growth?.latest?.playing || 0));
    const dayKey = "peak_ccu_" + new Date().toISOString().slice(0, 10);
    const peakToday = Math.max(ccu, Number(this.getMeta(dayKey, "0")));
    const peakAllTime = Math.max(peakToday, Number(this.getMeta("peak_ccu_all_time", "0")));

    const avgMin = health.h24.avgSec / 60;
    const likeRatio = growth ? growth.likeRatio : 100;
    const retPct = retention.returningPct24h;

    let score = 0;
    if (avgMin >= 15) score += 3;
    else if (avgMin >= 8) score += 2;
    else if (avgMin >= 4) score += 1;

    if (likeRatio >= 90) score += 2;
    else if (likeRatio >= 80) score += 1;

    if (retPct >= 25) score += 2;
    else if (retPct >= 12) score += 1;

    if (revenue.conversionPct >= 2.0) score += 1;

    let verdict = "📊 Gathering Data (run servers to populate)";
    if (health.h24.count >= 3 || (growth && growth.latest.visits > 0)) {
      if (score >= 7) verdict = "🚀 Breakout Potential (Front-Page Signals!)";
      else if (score >= 5) verdict = "🔥 Strong Traction (Algorithm-Friendly)";
      else if (score >= 3) verdict = "📈 Growing / Healthy Baseline";
      else verdict = "⚠️ Needs Retention / Onboarding Tuning";
    }

    return {
      ccu,
      telemetryCcu,
      activeServers: servers.length,
      peakToday,
      peakAllTime,
      growth,
      health,
      retention,
      revenue,
      recentErrors,
      verdict,
    };
  }

  queueCommand(commandType, payload, issuedBy = "Discord", ttlSeconds = 180) {
    const t = nowSec();
    const info = this.db
      .prepare("INSERT INTO pending_commands (command_type, payload_json, issued_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
      .run(commandType, JSON.stringify(payload || {}), issuedBy, t, t + ttlSeconds);
    return Number(info.lastInsertRowid);
  }
}

module.exports = TelemetryDB;
