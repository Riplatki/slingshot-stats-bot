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

      CREATE TABLE IF NOT EXISTS bug_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open',
        device_type TEXT DEFAULT 'Unknown',
        screen_res TEXT DEFAULT '',
        client_fps REAL NOT NULL DEFAULT 60,
        ping_ms INTEGER NOT NULL DEFAULT 0,
        mem_mb INTEGER NOT NULL DEFAULT 0,
        session_sec INTEGER NOT NULL DEFAULT 0,
        tutorial_step INTEGER NOT NULL DEFAULT 0,
        biome_index INTEGER NOT NULL DEFAULT 1,
        slingshot_name TEXT DEFAULT '',
        fertilizer_name TEXT DEFAULT '',
        fence_level INTEGER NOT NULL DEFAULT 1,
        recent_errors_json TEXT DEFAULT '[]',
        breadcrumbs_json TEXT DEFAULT '[]',
        job_id TEXT DEFAULT '',
        place_version INTEGER NOT NULL DEFAULT 0,
        discord_message_id TEXT DEFAULT '',
        resolved_by TEXT DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_bug_reports_status ON bug_reports(status, created_at);

      CREATE TABLE IF NOT EXISTS softlocks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        kind TEXT NOT NULL,
        detail TEXT DEFAULT '',
        device_type TEXT DEFAULT 'Unknown',
        screen_res TEXT DEFAULT '',
        session_sec INTEGER NOT NULL DEFAULT 0,
        last_breadcrumb TEXT DEFAULT '',
        job_id TEXT DEFAULT '',
        place_version INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_softlocks_created ON softlocks(created_at);

      CREATE TABLE IF NOT EXISTS lag_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        username TEXT NOT NULL,
        severity TEXT NOT NULL,
        fps REAL NOT NULL DEFAULT 60,
        min_fps REAL NOT NULL DEFAULT 60,
        max_stall_ms INTEGER NOT NULL DEFAULT 0,
        duration_sec REAL NOT NULL DEFAULT 0,
        spike_count INTEGER NOT NULL DEFAULT 0,
        spikes_per_min INTEGER NOT NULL DEFAULT 0,
        mem_mb INTEGER NOT NULL DEFAULT 0,
        ping_ms INTEGER NOT NULL DEFAULT 0,
        device_type TEXT DEFAULT 'Unknown',
        screen_res TEXT DEFAULT '',
        world_num INTEGER NOT NULL DEFAULT 1,
        area TEXT DEFAULT 'Lobby',
        biome TEXT DEFAULT 'Lobby',
        action TEXT DEFAULT 'Idle',
        session_sec INTEGER NOT NULL DEFAULT 0,
        last_breadcrumb TEXT DEFAULT '',
        job_id TEXT DEFAULT '',
        place_version INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_lag_events_created ON lag_events(created_at);

      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    this.#ensureSchemaMigrations();
  }

  #ensureColumn(table, column, definition) {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  #ensureSchemaMigrations() {
    this.#ensureColumn("servers", "place_version", "INTEGER NOT NULL DEFAULT 0");

    this.#ensureColumn("live_players", "device_type", "TEXT DEFAULT 'Unknown'");
    this.#ensureColumn("live_players", "screen_res", "TEXT DEFAULT ''");
    this.#ensureColumn("live_players", "client_fps", "REAL NOT NULL DEFAULT 60");
    this.#ensureColumn("live_players", "ping_ms", "INTEGER NOT NULL DEFAULT 0");
    this.#ensureColumn("live_players", "mem_mb", "INTEGER NOT NULL DEFAULT 0");
    this.#ensureColumn("live_players", "load_sec", "REAL NOT NULL DEFAULT 0");
    this.#ensureColumn("live_players", "client_ready", "INTEGER NOT NULL DEFAULT 0");
    this.#ensureColumn("live_players", "last_breadcrumb", "TEXT DEFAULT 'Joined'");
    this.#ensureColumn("live_players", "is_premium", "INTEGER NOT NULL DEFAULT 0");
    this.#ensureColumn("live_players", "world_num", "INTEGER NOT NULL DEFAULT 1");
    this.#ensureColumn("live_players", "current_area", "TEXT DEFAULT 'Lobby'");
    this.#ensureColumn("live_players", "current_biome", "TEXT DEFAULT 'Lobby'");
    this.#ensureColumn("live_players", "current_action", "TEXT DEFAULT ''");
    this.#ensureColumn("live_players", "spikes_per_min", "INTEGER NOT NULL DEFAULT 0");

    this.#ensureColumn("sessions", "is_premium", "INTEGER NOT NULL DEFAULT 0");
    this.#ensureColumn("players_lifetime", "is_premium", "INTEGER NOT NULL DEFAULT 0");

    this.#ensureColumn("sessions", "device_type", "TEXT DEFAULT 'Unknown'");
    this.#ensureColumn("sessions", "screen_res", "TEXT DEFAULT ''");
    this.#ensureColumn("sessions", "client_ready", "INTEGER NOT NULL DEFAULT 0");
    this.#ensureColumn("sessions", "load_sec", "REAL NOT NULL DEFAULT 0");
    this.#ensureColumn("sessions", "last_fps", "REAL NOT NULL DEFAULT 60");
    this.#ensureColumn("sessions", "last_ping_ms", "INTEGER NOT NULL DEFAULT 0");
    this.#ensureColumn("sessions", "last_breadcrumb", "TEXT DEFAULT 'Joined'");
    this.#ensureColumn("sessions", "had_error", "INTEGER NOT NULL DEFAULT 0");
    this.#ensureColumn("sessions", "place_version", "INTEGER NOT NULL DEFAULT 0");

    this.#ensureColumn("players_lifetime", "last_device", "TEXT DEFAULT 'Unknown'");
    this.#ensureColumn("players_lifetime", "last_screen_res", "TEXT DEFAULT ''");

    this.#ensureColumn("error_logs", "source", "TEXT NOT NULL DEFAULT 'server'");
    this.#ensureColumn("error_logs", "device_counts_json", "TEXT NOT NULL DEFAULT '{}'");
    this.#ensureColumn("error_logs", "place_version", "INTEGER NOT NULL DEFAULT 0");
    this.#ensureColumn("error_logs", "sample_context", "TEXT DEFAULT ''");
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
    const placeVersion = Number(payload.placeVersion || 0);
    const players = Array.isArray(payload.players) ? payload.players : [];

    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `INSERT INTO servers (job_id, place_id, created_at, last_seen_at, player_count, max_players, fps, weather, active_boosts_json, is_studio, is_active, place_version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
           ON CONFLICT(job_id) DO UPDATE SET
             place_id = excluded.place_id,
             last_seen_at = excluded.last_seen_at,
             player_count = excluded.player_count,
             max_players = excluded.max_players,
             fps = excluded.fps,
             weather = excluded.weather,
             active_boosts_json = excluded.active_boosts_json,
             is_studio = excluded.is_studio,
             is_active = 1,
             place_version = CASE WHEN excluded.place_version > 0 THEN excluded.place_version ELSE servers.place_version END`
        )
        .run(jobId, placeId, createdAt, t, players.length, maxPlayers, fps, weather, boostsJson, isStudio, placeVersion);

      const prevRows = this.db.prepare("SELECT user_id FROM live_players WHERE job_id = ?").all(jobId);
      const prevSet = new Set(prevRows.map((r) => Number(r.user_id)));
      const nextSet = new Set();

      const upsertLive = this.db.prepare(
        `INSERT INTO live_players (
          job_id, user_id, username, display_name, joined_at, session_sec, lifetime_playtime_sec,
          is_new, throw_level, highest_biome, slingshot_id, slingshot_name, fertilizer_id, fertilizer_name,
          fence_level, placed_count, income_per_sec, cash, daily_streak, account_age, has_verified_badge, updated_at,
          device_type, screen_res, client_fps, ping_ms, mem_mb, load_sec, client_ready, last_breadcrumb,
          is_premium, world_num, current_area, current_biome, current_action, spikes_per_min
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
          updated_at = excluded.updated_at,
          device_type = CASE WHEN excluded.device_type != 'Unknown' THEN excluded.device_type ELSE live_players.device_type END,
          screen_res = CASE WHEN excluded.screen_res != '' THEN excluded.screen_res ELSE live_players.screen_res END,
          client_fps = excluded.client_fps,
          ping_ms = excluded.ping_ms,
          mem_mb = excluded.mem_mb,
          load_sec = CASE WHEN excluded.load_sec > 0 THEN excluded.load_sec ELSE live_players.load_sec END,
          client_ready = MAX(live_players.client_ready, excluded.client_ready),
          last_breadcrumb = CASE WHEN excluded.last_breadcrumb != '' THEN excluded.last_breadcrumb ELSE live_players.last_breadcrumb END,
          is_premium = MAX(live_players.is_premium, excluded.is_premium),
          world_num = excluded.world_num,
          current_area = excluded.current_area,
          current_biome = excluded.current_biome,
          current_action = excluded.current_action,
          spikes_per_min = excluded.spikes_per_min`
      );

      const findOpenSession = this.db.prepare(
        "SELECT id, started_at, duration_sec FROM sessions WHERE job_id = ? AND user_id = ? AND ended_at IS NULL LIMIT 1"
      );
      const insertSession = this.db.prepare(
        `INSERT INTO sessions (
          job_id, user_id, username, started_at, duration_sec, is_new, max_biome,
          device_type, screen_res, client_ready, load_sec, last_fps, last_ping_ms, last_breadcrumb, place_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const updateSession = this.db.prepare(
        `UPDATE sessions SET
          duration_sec = MAX(duration_sec, ?),
          max_biome = MAX(max_biome, ?),
          device_type = CASE WHEN ? != 'Unknown' THEN ? ELSE device_type END,
          screen_res = CASE WHEN ? != '' THEN ? ELSE screen_res END,
          client_ready = MAX(client_ready, ?),
          load_sec = CASE WHEN ? > 0 THEN ? ELSE load_sec END,
          last_fps = ?,
          last_ping_ms = ?,
          last_breadcrumb = CASE WHEN ? != '' THEN ? ELSE last_breadcrumb END,
          place_version = CASE WHEN ? > 0 THEN ? ELSE place_version END
         WHERE id = ?`
      );

      const getLifetime = this.db.prepare("SELECT total_playtime_sec FROM players_lifetime WHERE user_id = ?");
      const upsertLifetime = this.db.prepare(
        `INSERT INTO players_lifetime (
          user_id, username, display_name, first_seen_at, last_seen_at, total_sessions, total_playtime_sec,
          highest_biome, slingshot_id, slingshot_name, fertilizer_id, fertilizer_name, fence_level, throw_level,
          income_per_sec, daily_streak, redeemed_codes_count, account_age, has_verified_badge, last_device, last_screen_res
        ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
          has_verified_badge = excluded.has_verified_badge,
          last_device = CASE WHEN excluded.last_device != 'Unknown' THEN excluded.last_device ELSE players_lifetime.last_device END,
          last_screen_res = CASE WHEN excluded.last_screen_res != '' THEN excluded.last_screen_res ELSE players_lifetime.last_screen_res END`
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

        const deviceType = String(p.deviceType || "Unknown");
        const screenRes = String(p.screenRes || "");
        const clientFps = Number(p.clientFps ?? 60);
        const pingMs = Math.max(0, Math.floor(Number(p.pingMs || 0)));
        const memMb = Math.max(0, Math.floor(Number(p.memMb || 0)));
        const loadSec = Math.max(0, Number(p.loadSec || 0));
        const clientReady = p.clientReady ? 1 : 0;
        const lastBreadcrumb = String(p.lastBreadcrumb || "Joined");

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
          t,
          deviceType,
          screenRes,
          clientFps,
          pingMs,
          memMb,
          loadSec,
          clientReady,
          lastBreadcrumb,
          p.isPremium ? 1 : 0,
          Number(p.world || 1),
          String(p.area || "Lobby"),
          String(p.biome || "Lobby"),
          String(p.action || ""),
          Math.max(0, Math.floor(Number(p.spikesPerMin || 0)))
        );

        const openSess = findOpenSession.get(jobId, uid);
        if (openSess) {
          updateSession.run(
            sessionSec,
            Number(p.highestBiome || 1),
            deviceType,
            deviceType,
            screenRes,
            screenRes,
            clientReady,
            loadSec,
            loadSec,
            clientFps,
            pingMs,
            lastBreadcrumb,
            lastBreadcrumb,
            placeVersion,
            placeVersion,
            openSess.id
          );
        } else {
          insertSession.run(
            jobId,
            uid,
            String(p.username || "Player"),
            joinedAt,
            sessionSec,
            p.isNew ? 1 : 0,
            Number(p.highestBiome || 1),
            deviceType,
            screenRes,
            clientReady,
            loadSec,
            clientFps,
            pingMs,
            lastBreadcrumb,
            placeVersion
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
          p.hasVerifiedBadge ? 1 : 0,
          deviceType,
          screenRes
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
          `INSERT INTO players_lifetime (user_id, username, display_name, first_seen_at, last_seen_at, total_sessions, account_age, has_verified_badge, is_premium)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             username = excluded.username,
             display_name = excluded.display_name,
             last_seen_at = excluded.last_seen_at,
             total_sessions = players_lifetime.total_sessions + 1,
             account_age = excluded.account_age,
             has_verified_badge = excluded.has_verified_badge,
             is_premium = MAX(players_lifetime.is_premium, excluded.is_premium)`
        )
        .run(
          uid,
          String(payload.username || "Player"),
          String(payload.displayName || payload.username || "Player"),
          t,
          t,
          Number(payload.accountAge || 0),
          payload.hasVerifiedBadge ? 1 : 0,
          payload.isPremium ? 1 : 0
        );

      return {
        event: type,
        isReturning,
        totalRobuxSpent: Number(existing?.total_robux_spent || 0),
        rejoinLoop: (() => {
          const prevQuick = this.db
            .prepare(
              `SELECT duration_sec, device_type, last_breadcrumb, had_error, ended_at
               FROM sessions
               WHERE user_id = ? AND ended_at >= ? AND duration_sec <= 90
               ORDER BY ended_at DESC LIMIT 5`
            )
            .all(uid, t - 600);
          if (prevQuick.length >= 1) {
            const metaKey = `rejoin_alert_${uid}`;
            const lastAlert = Number(this.getMeta(metaKey, "0"));
            if (t - lastAlert >= 300) {
              this.setMeta(metaKey, t);
              return { attempts: prevQuick.length + 1, prevSessions: prevQuick };
            }
          }
          return null;
        })(),
      };
    }

    if (type === "player_leave") {
      const uid = Number(payload.userId);
      const jobId = String(payload.jobId || "");
      const sessionSec = Math.max(0, Math.floor(Number(payload.sessionSec || 0)));
      if (!uid || !jobId) return { event: type };

      const deviceType = String(payload.deviceType || "Unknown");
      const screenRes = String(payload.screenRes || "");
      const clientReady = payload.clientReady ? 1 : 0;
      const loadSec = Math.max(0, Number(payload.loadSec || 0));
      const lastFps = Number(payload.lastFps ?? 60);
      const lastPingMs = Math.max(0, Math.floor(Number(payload.lastPingMs || 0)));
      const lastBreadcrumb = String(payload.lastBreadcrumb || "Joined");
      const hadError = payload.hadError ? 1 : 0;
      const placeVersion = Number(payload.placeVersion || 0);

      this.db.prepare("DELETE FROM live_players WHERE job_id = ? AND user_id = ?").run(jobId, uid);
      const upd = this.db
        .prepare(
          `UPDATE sessions
           SET ended_at = ?,
               duration_sec = MAX(duration_sec, ?),
               device_type = CASE WHEN ? != 'Unknown' THEN ? ELSE device_type END,
               screen_res = CASE WHEN ? != '' THEN ? ELSE screen_res END,
               client_ready = MAX(client_ready, ?),
               load_sec = CASE WHEN ? > 0 THEN ? ELSE load_sec END,
               last_fps = ?,
               last_ping_ms = ?,
               last_breadcrumb = CASE WHEN ? != '' THEN ? ELSE last_breadcrumb END,
               had_error = MAX(had_error, ?),
               place_version = CASE WHEN ? > 0 THEN ? ELSE place_version END
           WHERE job_id = ? AND user_id = ? AND ended_at IS NULL`
        )
        .run(
          t,
          sessionSec,
          deviceType,
          deviceType,
          screenRes,
          screenRes,
          clientReady,
          loadSec,
          loadSec,
          lastFps,
          lastPingMs,
          lastBreadcrumb,
          lastBreadcrumb,
          hadError,
          placeVersion,
          placeVersion,
          jobId,
          uid
        );

      if (!upd || upd.changes === 0) {
        this.db
          .prepare(
            `INSERT INTO sessions (
              job_id, user_id, username, started_at, ended_at, duration_sec, is_new, max_biome,
              device_type, screen_res, client_ready, load_sec, last_fps, last_ping_ms, last_breadcrumb, had_error, place_version
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            jobId,
            uid,
            String(payload.username || "Player"),
            Math.max(0, t - sessionSec),
            t,
            sessionSec,
            payload.isNew ? 1 : 0,
            Number(payload.highestBiome || 1),
            deviceType,
            screenRes,
            clientReady,
            loadSec,
            lastFps,
            lastPingMs,
            lastBreadcrumb,
            hadError,
            placeVersion
          );
      }

      this.db
        .prepare(
          `UPDATE players_lifetime
           SET last_seen_at = ?,
               total_playtime_sec = total_playtime_sec + ?,
               last_device = CASE WHEN ? != 'Unknown' THEN ? ELSE last_device END,
               last_screen_res = CASE WHEN ? != '' THEN ? ELSE last_screen_res END,
               is_premium = MAX(is_premium, ?)
           WHERE user_id = ?`
        )
        .run(t, sessionSec, deviceType, deviceType, screenRes, screenRes, payload.isPremium ? 1 : 0, uid);

      const isPremium = Boolean(payload.isPremium);
      let premiumPayout = null;
      if (isPremium && sessionSec >= 2400) {
        const mins = Math.round(sessionSec / 60);
        const estimatedRobux = Math.max(10, Math.round(mins * 0.25));
        premiumPayout = { minutes: mins, estimatedRobux, sessionSec };
      }
      return { event: type, sessionSec, isQuickQuit: sessionSec <= 60, isPremium, premiumPayout };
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

    if (type === "server_error" || type === "client_error") {
      const source = type === "client_error" ? "client" : "server";
      const msg = String(payload.message || "Unknown error").slice(0, 500);
      const stack = String(payload.stack || "").slice(0, 1200);
      const fp = crypto.createHash("sha1").update(source + "|" + msg.replace(/:\d+:/g, ":N:")).digest("hex");
      const prev = this.db.prepare("SELECT count, last_alerted_at, device_counts_json FROM error_logs WHERE fingerprint = ?").get(fp);
      const shouldAlert = !prev || t - prev.last_alerted_at >= 60;
      const alertedAt = shouldAlert ? t : prev.last_alerted_at;

      let counts = {};
      try {
        counts = JSON.parse(prev?.device_counts_json || "{}");
      } catch {
        counts = {};
      }
      const devKey = String(payload.deviceType || (source === "server" ? "Server" : "Unknown"));
      counts[devKey] = Number(counts[devKey] || 0) + 1;
      const countsJson = JSON.stringify(counts);
      const sampleContext = String(payload.sampleContext || "").slice(0, 260);
      const placeVersion = Number(payload.placeVersion || 0);

      this.db
        .prepare(
          `INSERT INTO error_logs (fingerprint, message, stack, job_id, count, first_seen_at, last_seen_at, last_alerted_at, source, device_counts_json, place_version, sample_context)
           VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(fingerprint) DO UPDATE SET
             count = error_logs.count + 1,
             last_seen_at = excluded.last_seen_at,
             job_id = excluded.job_id,
             last_alerted_at = excluded.last_alerted_at,
             source = excluded.source,
             device_counts_json = excluded.device_counts_json,
             place_version = CASE WHEN excluded.place_version > 0 THEN excluded.place_version ELSE error_logs.place_version END,
             sample_context = CASE WHEN excluded.sample_context != '' THEN excluded.sample_context ELSE error_logs.sample_context END`
        )
        .run(fp, msg, stack, String(payload.jobId || ""), t, t, alertedAt, source, countsJson, placeVersion, sampleContext);

      return {
        event: type,
        source,
        shouldAlert,
        count: prev ? prev.count + 1 : 1,
        deviceCounts: counts,
        fingerprint: fp,
      };
    }

    if (type === "bug_report") {
      const uid = Number(payload.userId || 0);
      const username = String(payload.username || "Player").slice(0, 64);
      const category = String(payload.category || "Other").slice(0, 64);
      const description = String(payload.description || "").slice(0, 400);
      const info = this.db
        .prepare(
          `INSERT INTO bug_reports (
            user_id, username, category, description, status, device_type, screen_res, client_fps, ping_ms, mem_mb,
            session_sec, tutorial_step, biome_index, slingshot_name, fertilizer_name, fence_level,
            recent_errors_json, breadcrumbs_json, job_id, place_version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          uid,
          username,
          category,
          description,
          String(payload.deviceType || "Unknown"),
          String(payload.screenRes || ""),
          Number(payload.clientFps ?? 60),
          Math.max(0, Math.floor(Number(payload.pingMs || 0))),
          Math.max(0, Math.floor(Number(payload.memMb || 0))),
          Math.max(0, Math.floor(Number(payload.sessionSec || 0))),
          Number(payload.tutorialStep || 0),
          Number(payload.biomeIndex || 1),
          String(payload.slingshotName || ""),
          String(payload.fertilizerName || ""),
          Number(payload.fenceLevel || 1),
          JSON.stringify(Array.isArray(payload.recentErrors) ? payload.recentErrors.slice(0, 5) : []),
          JSON.stringify(Array.isArray(payload.breadcrumbs) ? payload.breadcrumbs.slice(0, 8) : []),
          String(payload.jobId || ""),
          Number(payload.placeVersion || 0),
          t,
          t
        );
      const id = Number(info.lastInsertRowid);
      const report = this.getBugReport(id);
      return { event: type, id, report };
    }

    if (type === "softlock") {
      const uid = Number(payload.userId || 0);
      const kind = String(payload.kind || "Unknown").slice(0, 64);
      const info = this.db
        .prepare(
          `INSERT INTO softlocks (user_id, username, kind, detail, device_type, screen_res, session_sec, last_breadcrumb, job_id, place_version, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          uid,
          String(payload.username || "Player").slice(0, 64),
          kind,
          String(payload.detail || "").slice(0, 300),
          String(payload.deviceType || "Unknown"),
          String(payload.screenRes || ""),
          Math.max(0, Math.floor(Number(payload.sessionSec || 0))),
          String(payload.lastBreadcrumb || ""),
          String(payload.jobId || ""),
          Number(payload.placeVersion || 0),
          t
        );
      const metaKey = `softlock_alert_${uid}_${kind}`;
      const lastAlert = Number(this.getMeta(metaKey, "0"));
      const shouldAlert = t - lastAlert >= 120;
      if (shouldAlert) this.setMeta(metaKey, t);
      return { event: type, id: Number(info.lastInsertRowid), shouldAlert };
    }

    if (type === "lag_event") {
      const uid = Number(payload.userId || 0);
      const sev = String(payload.severity || "lag_spike");
      const worldNum = Number(payload.world || 1) === 2 ? 2 : 1;
      const area = String(payload.area || "Lobby").slice(0, 48);
      const biome = String(payload.biome || "Lobby").slice(0, 64);
      const action = String(payload.action || "Idle").slice(0, 64);

      const info = this.db
        .prepare(
          `INSERT INTO lag_events (
            user_id, username, severity, fps, min_fps, max_stall_ms, duration_sec, spike_count, spikes_per_min,
            mem_mb, ping_ms, device_type, screen_res, world_num, area, biome, action, session_sec, last_breadcrumb,
            job_id, place_version, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          uid,
          String(payload.username || "Player").slice(0, 64),
          sev,
          Number(payload.fps ?? 60),
          Number(payload.minFps ?? 60),
          Math.max(0, Math.floor(Number(payload.maxStallMs || 0))),
          Math.max(0, Number(payload.durationSec || 0)),
          Math.max(0, Math.floor(Number(payload.spikeCount || 0))),
          Math.max(0, Math.floor(Number(payload.spikesPerMin || 0))),
          Math.max(0, Math.floor(Number(payload.memMb || 0))),
          Math.max(0, Math.floor(Number(payload.pingMs || 0))),
          String(payload.deviceType || "Unknown"),
          String(payload.screenRes || ""),
          worldNum,
          area,
          biome,
          action,
          Math.max(0, Math.floor(Number(payload.sessionSec || 0))),
          String(payload.lastBreadcrumb || "").slice(0, 340),
          String(payload.jobId || ""),
          Number(payload.placeVersion || 0),
          t
        );

      const cooldown = sev === "lag_bomb" ? 90 : 180;
      const metaKey = `lag_alert_${uid}_${sev}`;
      const lastAlert = Number(this.getMeta(metaKey, "0"));
      const shouldAlert = t - lastAlert >= cooldown;
      if (shouldAlert) this.setMeta(metaKey, t);

      const hotspotRow = this.db
        .prepare("SELECT COUNT(DISTINCT user_id) AS cnt FROM lag_events WHERE created_at >= ? AND biome = ? AND action = ?")
        .get(t - 600, biome, action);

      return {
        event: type,
        id: Number(info.lastInsertRowid),
        shouldAlert,
        recentAreaPlayers: Number(hotspotRow?.cnt || 1),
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

  getFunnelStats(deviceFilter = null) {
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
    const rows =
      deviceFilter && deviceFilter !== "All"
        ? this.db
            .prepare(
              `SELECT fe.step, COUNT(*) AS cnt
               FROM funnel_events fe
               JOIN players_lifetime pl ON pl.user_id = fe.user_id
               WHERE pl.last_device = ?
               GROUP BY fe.step`
            )
            .all(deviceFilter)
        : this.db.prepare("SELECT step, COUNT(*) AS cnt FROM funnel_events GROUP BY step").all();
    for (const r of rows) {
      counts[Number(r.step)] = Number(r.cnt);
    }
    const base = counts[1] || 0;
    return {
      deviceFilter: deviceFilter && deviceFilter !== "All" ? deviceFilter : "All",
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

  getRecentErrors(limit = 8, sourceFilter = "all") {
    if (sourceFilter === "client" || sourceFilter === "server") {
      return this.db
        .prepare("SELECT * FROM error_logs WHERE source = ? ORDER BY last_seen_at DESC LIMIT ?")
        .all(sourceFilter, limit);
    }
    return this.db
      .prepare("SELECT * FROM error_logs ORDER BY last_seen_at DESC LIMIT ?")
      .all(limit);
  }

  getBugReport(id) {
    return this.db.prepare("SELECT * FROM bug_reports WHERE id = ?").get(Number(id));
  }

  getBugReports(statusFilter = "open", limit = 10) {
    if (statusFilter && statusFilter !== "all") {
      return this.db
        .prepare("SELECT * FROM bug_reports WHERE status = ? ORDER BY created_at DESC LIMIT ?")
        .all(statusFilter, limit);
    }
    return this.db.prepare("SELECT * FROM bug_reports ORDER BY created_at DESC LIMIT ?").all(limit);
  }

  updateBugReportStatus(id, status, actor = "Admin") {
    const t = nowSec();
    this.db
      .prepare("UPDATE bug_reports SET status = ?, resolved_by = ?, updated_at = ? WHERE id = ?")
      .run(String(status), String(actor), t, Number(id));
    return this.getBugReport(id);
  }

  setBugReportMessageId(id, messageId) {
    this.db
      .prepare("UPDATE bug_reports SET discord_message_id = ? WHERE id = ?")
      .run(String(messageId), Number(id));
  }

  getDeviceStats(windowSec = 86400) {
    const since = nowSec() - windowSec;
    const rows = this.db
      .prepare(
        `SELECT device_type, duration_sec, client_ready, load_sec, last_fps, last_ping_ms, had_error
         FROM sessions
         WHERE started_at >= ?`
      )
      .all(since);

    const liveCounts = {};
    for (const r of this.db.prepare("SELECT device_type, COUNT(*) AS cnt FROM live_players GROUP BY device_type").all()) {
      liveCounts[r.device_type || "Unknown"] = Number(r.cnt || 0);
    }

    const groups = new Map();
    for (const r of rows) {
      const dev = r.device_type || "Unknown";
      if (!groups.has(dev)) groups.set(dev, []);
      groups.get(dev).push(r);
    }
    for (const dev of Object.keys(liveCounts)) {
      if (!groups.has(dev)) groups.set(dev, []);
    }

    const devices = [];
    const totalSessions = Math.max(1, rows.length);
    for (const [deviceType, list] of groups.entries()) {
      const count = list.length;
      const durs = list.map((x) => Number(x.duration_sec || 0)).sort((a, b) => a - b);
      const sumDur = durs.reduce((a, b) => a + b, 0);
      const quickCount = list.filter((x) => Number(x.duration_sec || 0) <= 60).length;
      const stay5mCount = list.filter((x) => Number(x.duration_sec || 0) >= 300).length;
      const loaded = list.filter((x) => Number(x.client_ready || 0) === 1 && Number(x.load_sec || 0) > 0);
      const neverLoadedCount = list.filter((x) => Number(x.client_ready || 0) === 0).length;
      const errCount = list.filter((x) => Number(x.had_error || 0) === 1).length;
      const avgLoadSec = loaded.length > 0 ? Number((loaded.reduce((a, b) => a + Number(b.load_sec), 0) / loaded.length).toFixed(1)) : 0;
      const avgFps = count > 0 ? Math.round(list.reduce((a, b) => a + Number(b.last_fps || 60), 0) / count) : 0;
      const avgPing = count > 0 ? Math.round(list.reduce((a, b) => a + Number(b.last_ping_ms || 0), 0) / count) : 0;

      devices.push({
        deviceType,
        liveCount: liveCounts[deviceType] || 0,
        sessions: count,
        sharePct: rows.length > 0 ? Math.round((count / totalSessions) * 100) : 0,
        avgSec: count > 0 ? Math.round(sumDur / count) : 0,
        medianSec: Math.round(median(durs)),
        quickQuitPct: count > 0 ? Math.round((quickCount / count) * 100) : 0,
        pct5m: count > 0 ? Math.round((stay5mCount / count) * 100) : 0,
        avgLoadSec,
        neverLoadedPct: count > 0 ? Math.round((neverLoadedCount / count) * 100) : 0,
        avgFps,
        avgPing,
        errorSessionPct: count > 0 ? Math.round((errCount / count) * 100) : 0,
      });
    }
    devices.sort((a, b) => b.sessions - a.sessions || b.liveCount - a.liveCount);
    return { windowSec, totalSessions: rows.length, devices };
  }

  getQuickQuitAutopsy(windowSec = 86400) {
    const since = nowSec() - windowSec;
    const allRows = this.db
      .prepare(
        `SELECT user_id, username, duration_sec, device_type, client_ready, load_sec, last_fps, last_ping_ms, last_breadcrumb, had_error, place_version, started_at
         FROM sessions
         WHERE started_at >= ? AND ended_at IS NOT NULL`
      )
      .all(since);

    const quickRows = allRows.filter((r) => Number(r.duration_sec || 0) <= 60);
    const totalSessions = allRows.length;
    const quickQuits = quickRows.length;
    const quickQuitPct = totalSessions > 0 ? Math.round((quickQuits / totalSessions) * 100) : 0;

    const byDevice = {};
    const byBreadcrumb = {};
    let neverLoadedCount = 0;
    let hadErrorCount = 0;
    let lowFpsCount = 0;
    let highPingCount = 0;

    for (const r of quickRows) {
      const dev = r.device_type || "Unknown";
      byDevice[dev] = (byDevice[dev] || 0) + 1;
      const bc = r.last_breadcrumb || "Unknown";
      byBreadcrumb[bc] = (byBreadcrumb[bc] || 0) + 1;
      if (Number(r.client_ready || 0) === 0) neverLoadedCount += 1;
      if (Number(r.had_error || 0) === 1) hadErrorCount += 1;
      if (Number(r.last_fps || 60) < 20) lowFpsCount += 1;
      if (Number(r.last_ping_ms || 0) > 450) highPingCount += 1;
    }

    const rejoinLoopers = this.db
      .prepare(
        `SELECT user_id, username, COUNT(*) AS quits, MAX(device_type) AS device_type, MAX(last_breadcrumb) AS last_breadcrumb, MAX(had_error) AS had_error
         FROM sessions
         WHERE started_at >= ? AND ended_at IS NOT NULL AND duration_sec <= 90
         GROUP BY user_id
         HAVING COUNT(*) >= 2
         ORDER BY quits DESC
         LIMIT 8`
      )
      .all(since);

    const byVersion = this.db
      .prepare(
        `SELECT place_version,
                COUNT(*) AS total,
                SUM(CASE WHEN duration_sec <= 60 THEN 1 ELSE 0 END) AS quick
         FROM sessions
         WHERE started_at >= ? AND ended_at IS NOT NULL AND place_version > 0
         GROUP BY place_version
         ORDER BY place_version DESC
         LIMIT 4`
      )
      .all(since);

    const recentSoftlocks = this.db
      .prepare("SELECT kind, COUNT(*) AS cnt FROM softlocks WHERE created_at >= ? GROUP BY kind ORDER BY cnt DESC LIMIT 5")
      .all(since);

    return {
      totalSessions,
      quickQuits,
      quickQuitPct,
      byDevice,
      byBreadcrumb,
      neverLoadedCount,
      hadErrorCount,
      lowFpsCount,
      highPingCount,
      rejoinLoopers,
      byVersion,
      recentSoftlocks,
    };
  }

  getLagStats(windowSec = 86400) {
    const since = nowSec() - windowSec;
    const summary = this.db
      .prepare(
        `SELECT
           COUNT(*) AS totalEvents,
           SUM(CASE WHEN severity = 'lag_bomb' THEN 1 ELSE 0 END) AS lagBombs,
           SUM(CASE WHEN severity = 'lag_spike' THEN 1 ELSE 0 END) AS lagSpikes,
           SUM(CASE WHEN severity = 'low_fps' THEN 1 ELSE 0 END) AS lowFpsEvents,
           COUNT(DISTINCT user_id) AS uniquePlayers
         FROM lag_events WHERE created_at >= ?`
      )
      .get(since);

    const topBiomes = this.db
      .prepare(
        `SELECT biome, world_num, COUNT(*) AS cnt, ROUND(AVG(min_fps)) AS avgMinFps, MAX(max_stall_ms) AS maxStallMs
         FROM lag_events WHERE created_at >= ?
         GROUP BY biome, world_num
         ORDER BY cnt DESC LIMIT 6`
      )
      .all(since);

    const topActions = this.db
      .prepare(
        `SELECT action, COUNT(*) AS cnt, ROUND(AVG(min_fps)) AS avgMinFps, ROUND(AVG(duration_sec), 1) AS avgDur
         FROM lag_events WHERE created_at >= ?
         GROUP BY action
         ORDER BY cnt DESC LIMIT 6`
      )
      .all(since);

    const topAreas = this.db
      .prepare(
        `SELECT area, world_num, COUNT(*) AS cnt, ROUND(AVG(min_fps)) AS avgMinFps
         FROM lag_events WHERE created_at >= ?
         GROUP BY area, world_num
         ORDER BY cnt DESC LIMIT 6`
      )
      .all(since);

    const byDevice = this.db
      .prepare(
        `SELECT device_type, COUNT(*) AS cnt, ROUND(AVG(min_fps)) AS avgMinFps,
                SUM(CASE WHEN severity = 'lag_bomb' THEN 1 ELSE 0 END) AS bombs
         FROM lag_events WHERE created_at >= ?
         GROUP BY device_type
         ORDER BY cnt DESC`
      )
      .all(since);

    const liveLowFpsPlayers = this.db
      .prepare(
        `SELECT username, device_type, client_fps, mem_mb, spikes_per_min, world_num, current_area, current_biome, current_action
         FROM live_players
         WHERE client_fps < 25 OR spikes_per_min >= 4
         ORDER BY client_fps ASC LIMIT 10`
      )
      .all();

    const recentBombs = this.db
      .prepare(
        `SELECT username, device_type, severity, min_fps, max_stall_ms, duration_sec, spikes_per_min, world_num, area, biome, action, created_at
         FROM lag_events WHERE created_at >= ?
         ORDER BY created_at DESC LIMIT 5`
      )
      .all(since);

    return {
      windowSec,
      totalEvents: Number(summary?.totalEvents || 0),
      lagBombs: Number(summary?.lagBombs || 0),
      lagSpikes: Number(summary?.lagSpikes || 0),
      lowFpsEvents: Number(summary?.lowFpsEvents || 0),
      uniquePlayers: Number(summary?.uniquePlayers || 0),
      topBiomes,
      topActions,
      topAreas,
      byDevice,
      liveLowFpsPlayers,
      recentBombs,
    };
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
    const clientErrors24h = Number(
      this.db.prepare("SELECT COALESCE(SUM(count), 0) AS c FROM error_logs WHERE source = 'client' AND last_seen_at >= ?").get(nowSec() - 86400)?.c || 0
    );
    const serverErrors24h = Number(
      this.db.prepare("SELECT COALESCE(SUM(count), 0) AS c FROM error_logs WHERE source = 'server' AND last_seen_at >= ?").get(nowSec() - 86400)?.c || 0
    );
    const openBugsCount = Number(
      this.db.prepare("SELECT COUNT(*) AS c FROM bug_reports WHERE status = 'open'").get()?.c || 0
    );
    const autopsy = this.getQuickQuitAutopsy(86400);
    const latestPlaceVersion = Number(
      this.db.prepare("SELECT MAX(place_version) AS v FROM servers WHERE is_active = 1").get()?.v || 0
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
      clientErrors24h,
      serverErrors24h,
      openBugsCount,
      quickQuitPct24h: autopsy.quickQuitPct,
      latestPlaceVersion,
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
