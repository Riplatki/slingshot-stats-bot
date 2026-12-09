const MILESTONES = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

class RobloxApiClient {
  constructor(config, db, onAlert) {
    this.config = config;
    this.db = db;
    this.onAlert = onAlert || (() => {});
    this.timer = null;
    this.recentCcu = []; // { ts, ccu }
    this.lastAlertedLikeRatio = Number(db.getMeta("last_like_ratio", "100"));
    this.lastSurgeAt = 0;
  }

  async fetchGameStats() {
    const uid = this.config.universeId;
    if (!uid) return null;

    const [gamesRes, votesRes] = await Promise.all([
      fetch(`https://games.roblox.com/v1/games?universeIds=${encodeURIComponent(uid)}`),
      fetch(`https://games.roblox.com/v1/games/votes?universeIds=${encodeURIComponent(uid)}`),
    ]);

    if (!gamesRes.ok) throw new Error(`Games API HTTP ${gamesRes.status}`);
    if (!votesRes.ok) throw new Error(`Votes API HTTP ${votesRes.status}`);

    const gamesJson = await gamesRes.json();
    const votesJson = await votesRes.json();

    const g = gamesJson?.data?.[0];
    const v = votesJson?.data?.[0];
    if (!g) return null;

    return {
      name: g.name,
      playing: Number(g.playing || 0),
      visits: Number(g.visits || 0),
      favorites: Number(g.favoritedCount || 0),
      maxPlayers: Number(g.maxPlayers || 12),
      upVotes: Number(v?.upVotes || 0),
      downVotes: Number(v?.downVotes || 0),
    };
  }

  async pollOnce() {
    try {
      const snap = await this.fetchGameStats();
      if (!snap) return null;

      this.db.recordRobloxSnapshot(snap);
      await this.#evaluateAlerts(snap);
      return snap;
    } catch (err) {
      console.warn("[RobloxAPI] Poll failed:", err.message);
      return null;
    }
  }

  async #evaluateAlerts(snap) {
    const now = Math.floor(Date.now() / 1000);
    const totalCcu = Math.max(
      snap.playing,
      this.db.getActiveServers().reduce((a, s) => a + Number(s.live_count || 0), 0)
    );

    // 1. CCU Milestone alerts
    const lastMilestone = Number(this.db.getMeta("last_ccu_milestone", "0"));
    for (const m of MILESTONES) {
      if (totalCcu >= m && m > lastMilestone) {
        this.db.setMeta("last_ccu_milestone", String(m));
        await this.onAlert({
          kind: "ccu_milestone",
          milestone: m,
          ccu: totalCcu,
          visits: snap.visits,
        });
      }
    }

    // 2. Sudden CCU surge (+50% and +10 CCU within 15 minutes, 30-min cooldown)
    this.recentCcu.push({ ts: now, ccu: totalCcu });
    this.recentCcu = this.recentCcu.filter((p) => now - p.ts <= 900);
    if (this.recentCcu.length >= 2 && now - this.lastSurgeAt >= 1800) {
      const oldest = this.recentCcu[0].ccu;
      if (oldest > 0 && totalCcu - oldest >= 10 && totalCcu >= oldest * 1.5) {
        this.lastSurgeAt = now;
        await this.onAlert({
          kind: "ccu_surge",
          fromCcu: oldest,
          toCcu: totalCcu,
        });
      }
    }

    // 3. Like-ratio drop warning (>= 1.5% drop with at least 20 votes)
    const totalVotes = snap.upVotes + snap.downVotes;
    if (totalVotes >= 20) {
      const ratio = Number(((snap.upVotes / totalVotes) * 100).toFixed(2));
      if (this.lastAlertedLikeRatio - ratio >= 1.5) {
        await this.onAlert({
          kind: "like_drop",
          prevRatio: this.lastAlertedLikeRatio,
          newRatio: ratio,
          upVotes: snap.upVotes,
          downVotes: snap.downVotes,
        });
        this.lastAlertedLikeRatio = ratio;
        this.db.setMeta("last_like_ratio", String(ratio));
      } else if (ratio > this.lastAlertedLikeRatio) {
        this.lastAlertedLikeRatio = ratio;
        this.db.setMeta("last_like_ratio", String(ratio));
      }
    }
  }

  /**
   * Publish a Live-Ops command to Roblox Open Cloud MessagingService (if API key configured).
   * Always also queued via SQLite heartbeat delivery by caller.
   */
  async publishOpenCloud(commandType, payload, issuedBy) {
    if (!this.config.openCloudKey || !this.config.universeId) {
      return { sent: false, reason: "no_key" };
    }
    const url = `https://apis.roblox.com/messaging-service/v1/universes/${encodeURIComponent(
      this.config.universeId
    )}/topics/DiscordLiveOps_v1`;
    const body = JSON.stringify({
      message: JSON.stringify({ type: commandType, payload, issuedBy }),
    });
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "x-api-key": this.config.openCloudKey,
        "Content-Type": "application/json",
      },
      body,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return { sent: false, reason: `HTTP ${res.status}: ${txt.slice(0, 120)}` };
    }
    return { sent: true };
  }

  start(intervalMs = 120000) {
    if (this.timer) return;
    this.pollOnce();
    this.timer = setInterval(() => this.pollOnce(), intervalMs);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

module.exports = RobloxApiClient;
