const { EmbedBuilder } = require("discord.js");

function fmtInt(n) {
  return Math.round(Number(n || 0)).toLocaleString("en-US");
}

function fmtShort(n) {
  const num = Number(n || 0);
  if (num >= 1e12) return (num / 1e12).toFixed(2) + "T";
  if (num >= 1e9) return (num / 1e9).toFixed(2) + "B";
  if (num >= 1e6) return (num / 1e6).toFixed(2) + "M";
  if (num >= 1e3) return (num / 1e3).toFixed(1) + "K";
  return Math.round(num).toLocaleString("en-US");
}

function fmtDur(sec) {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

function bar(pct, len = 10) {
  const clamped = Math.max(0, Math.min(100, Number(pct || 0)));
  const filled = Math.round((clamped / 100) * len);
  return "█".repeat(filled) + "░".repeat(len - filled);
}

function deviceBadge(dev) {
  switch (String(dev || "Unknown")) {
    case "Phone":
      return "📱 Phone";
    case "Tablet":
      return "📟 Tablet";
    case "PC":
      return "💻 PC";
    case "Console":
      return "🎮 Console";
    case "VR":
      return "🥽 VR";
    default:
      return "❓ Unknown";
  }
}

function buildExecutiveEmbed(stats, isDashboard = false) {
  const g = stats.growth;
  const h24 = stats.health.h24;
  const ret = stats.retention;
  const rev = stats.revenue;

  const visits = g ? fmtInt(g.latest.visits) : "—";
  const favs = g ? fmtInt(g.latest.favorites) : "—";
  const likeStr = g
    ? `${g.likeRatio}% (${fmtInt(g.latest.up_votes)} 👍 / ${fmtInt(g.latest.down_votes)} 👎)`
    : "Polling Roblox...";

  const avgMin = h24.avgSec > 0 ? fmtDur(h24.avgSec) : "No closed/active data yet";
  const medMin = h24.medianSec > 0 ? fmtDur(h24.medianSec) : "—";

  return new EmbedBuilder()
    .setTitle(
      isDashboard
        ? "🌱 Slingshot Fertilizer For Plants! — Live Dashboard"
        : "🌱 Slingshot Fertilizer For Plants! — Live Health & Stats"
    )
    .setColor(0x3bd16f)
    .setDescription(`**Algorithm Verdict:** ${stats.verdict}`)
    .addFields(
      {
        name: "👥 Live Players",
        value: [
          `**CCU:** \`${fmtInt(stats.ccu)}\` (${stats.activeServers} active servers)`,
          `**Peak Today:** \`${fmtInt(stats.peakToday)}\` | **All-Time:** \`${fmtInt(stats.peakAllTime)}\``,
          `**Telemetry Connected:** \`${fmtInt(stats.telemetryCcu)}\` players`,
        ].join("\n"),
        inline: true,
      },
      {
        name: "📈 Roblox Public Stats",
        value: [
          `**Visits:** \`${visits}\``,
          `**Favorites:** \`${favs}\``,
          `**Like Ratio:** ${likeStr}`,
        ].join("\n"),
        inline: true,
      },
      {
        name: "⏱️ Session Health (24h)",
        value: [
          `**Avg Session:** \`${avgMin}\``,
          `**Median:** \`${medMin}\``,
          `**5m+ / 15m+:** \`${h24.pct5m}%\` / \`${h24.pct15m}%\``,
        ].join("\n"),
        inline: true,
      },
      {
        name: "🔁 Retention & Growth",
        value: [
          `**Returning (24h):** \`${ret.returningPct24h}%\` (${ret.returning24h}/${ret.active24h})`,
          `**D1 Estimate:** \`${ret.d1Pct}%\``,
          `**Visits/hr:** \`${g ? fmtInt(g.visitsPerHr) : 0}\``,
        ].join("\n"),
        inline: true,
      },
      {
        name: "💰 Monetization",
        value: [
          `**24h Robux:** \`R$ ${fmtInt(rev.today.robux)}\` (${rev.today.txCount} sales)`,
          `**All-Time:** \`R$ ${fmtInt(rev.all.robux)}\``,
          `**Conversion:** \`${rev.conversionPct}%\` | **ARPPU:** \`R$ ${fmtInt(rev.arppu)}\``,
        ].join("\n"),
        inline: true,
      },
      {
        name: "🛡️ Stability & Diagnostics",
        value: [
          `**Errors (24h):** \`${fmtInt(stats.recentErrors)}\` (Cli: \`${fmtInt(stats.clientErrors24h || 0)}\` | Srv: \`${fmtInt(
            stats.serverErrors24h || 0
          )}\`)`,
          `**<60s Quits (24h):** \`${stats.quickQuitPct24h ?? 0}%\` | **Open Bugs:** \`${fmtInt(stats.openBugsCount || 0)}\``,
          `**Place Ver:** \`v${stats.latestPlaceVersion || "?"}\` • <t:${Math.floor(Date.now() / 1000)}:R>`,
        ].join("\n"),
        inline: true,
      }
    )
    .setFooter({ text: isDashboard ? "Auto-updates every 45 seconds • /servers /devices /quits /bugs" : "Use /devices, /quits, /bugs, /servers, /funnel for deep dives" })
    .setTimestamp();
}

function buildServersOverviewEmbed(servers) {
  if (!servers || servers.length === 0) {
    return new EmbedBuilder()
      .setTitle("🖥️ Active Game Servers (0)")
      .setColor(0xffb703)
      .setDescription(
        "No live servers are currently reporting telemetry.\n\nMake sure `DiscordTelemetryService` has your bot URL + `API_SECRET` set and **Allow HTTP Requests** is enabled in Game Settings."
      )
      .setTimestamp();
  }

  const totalPlayers = servers.reduce((a, s) => a + Number(s.live_count || 0), 0);
  const lines = servers.slice(0, 15).map((s, idx) => {
    const shortId = s.job_id.slice(0, 8);
    const studioTag = s.is_studio ? " `[STUDIO]`" : "";
    const verTag = s.place_version ? ` \`v${s.place_version}\`` : "";
    return `**#${idx + 1}** \`${shortId}\`${verTag}${studioTag} — **${s.live_count}/${s.max_players}** players • Created <t:${s.created_at}:R> • FPS \`${Math.round(
      s.fps
    )}\` • ☁️ ${s.weather}`;
  });

  return new EmbedBuilder()
    .setTitle(`🖥️ Active Game Servers (${servers.length} servers • ${totalPlayers} players)`)
    .setColor(0x00b4d8)
    .setDescription(lines.join("\n") + "\n\nSelect a server below to inspect every player inside it.")
    .setTimestamp();
}

function buildServerDetailEmbed(detail) {
  const { server, players } = detail;
  const boosts = JSON.parse(server.active_boosts_json || "{}");
  const activeBoostList = Object.entries(boosts)
    .filter(([, v]) => Number(v) > 1)
    .map(([k, v]) => `${k} ${v}x`);

  const rosterLines =
    players.length === 0
      ? ["*(Server has 0 players right now)*"]
      : players.slice(0, 15).map((p, idx) => {
          const tag = p.is_new ? "🆕" : "🔁";
          const prem = p.is_premium ? "💎" : "";
          const verified = p.has_verified_badge ? "☑️" : "";
          const dev = deviceBadge(p.device_type);
          const res = p.screen_res ? ` \`${p.screen_res}\`` : "";
          const fpsStr = p.client_fps ? `FPS \`${Math.round(p.client_fps)}\`${p.spikes_per_min ? ` (${p.spikes_per_min}/m)` : ""}` : "";
          const pingStr = p.ping_ms ? `Ping \`${Math.round(p.ping_ms)}ms\`` : "";
          const locStr = p.current_biome ? `W${p.world_num || 1}: \`${p.current_biome}\`` : "";
          const perf = [fpsStr, pingStr, locStr].filter(Boolean).join(" • ");
          const bc = p.last_breadcrumb ? ` • Step: \`${p.last_breadcrumb}\`` : "";
          return `**${idx + 1}. ${tag}${prem} @${p.username}**${verified} (${dev}${res}) — \`${fmtDur(p.session_sec)}\` (Total: \`${fmtDur(
            p.lifetime_playtime_sec
          )}\`)\n   ↳ Biome **#${p.highest_biome}** • \`${p.slingshot_name}\` • \`$${fmtShort(p.income_per_sec)}/s\`${perf ? ` • ${perf}` : ""}${bc}`;
        });

  return new EmbedBuilder()
    .setTitle(`🖥️ Server \`${server.job_id.slice(0, 12)}\` (${players.length}/${server.max_players} players)`)
    .setColor(0x3a86ff)
    .addFields(
      {
        name: "Server Info",
        value: [
          `**Started:** <t:${server.created_at}:R> (<t:${server.created_at}:t>)`,
          `**Last Heartbeat:** <t:${server.last_seen_at}:R>`,
          `**Server FPS:** \`${Math.round(server.fps)}\` | **Weather:** \`${server.weather}\``,
          `**Active Boosts:** ${activeBoostList.length ? activeBoostList.join(", ") : "None"}`,
        ].join("\n"),
        inline: false,
      },
      {
        name: `Players Inside (${players.length})`,
        value: rosterLines.join("\n").slice(0, 1024),
        inline: false,
      }
    )
    .setFooter({ text: `Full JobId: ${server.job_id}` })
    .setTimestamp();
}

function buildPlayerEmbed(profile) {
  const lt = profile.lifetime;
  const live = profile.live;
  const devStr = live
    ? `${deviceBadge(live.device_type)}${live.screen_res ? ` (${live.screen_res})` : ""}`
    : `${deviceBadge(lt.last_device)}${lt.last_screen_res ? ` (${lt.last_screen_res})` : ""}`;
  const statusLine = live
    ? `🟢 **ONLINE** in \`${live.job_id.slice(0, 8)}\` (Session: \`${fmtDur(live.session_sec)}\`) • ${devStr}`
    : `⚫ **OFFLINE** (Last seen <t:${lt.last_seen_at}:R>) • Last Device: ${devStr}`;

  const premTag = lt.is_premium || live?.is_premium ? " 💎 PLUS" : "";
  const extraPerf = live
    ? `\n**FPS / Ping:** \`${Math.round(live.client_fps || 60)}\` / \`${Math.round(live.ping_ms || 0)}ms\`${
        live.spikes_per_min ? ` (\`${live.spikes_per_min}\` spikes/m)` : ""
      }\n**Location / Action:** \`W${live.world_num || 1} • ${live.current_biome || "Lobby"} • ${live.current_action || "Idle"}\`\n**Last Action:** \`${live.last_breadcrumb || "Joined"}\``
    : "";

  return new EmbedBuilder()
    .setTitle(`👤 ${lt.display_name} (@${lt.username})${premTag}`)
    .setColor(live ? 0x3bd16f : 0x6c757d)
    .setDescription(statusLine)
    .addFields(
      {
        name: "Lifetime Activity",
        value: [
          `**Total Playtime:** \`${fmtDur(lt.total_playtime_sec)}\``,
          `**Sessions:** \`${fmtInt(lt.total_sessions)}\``,
          `**First Joined:** <t:${lt.first_seen_at}:R>`,
          `**Account Age:** \`${fmtInt(lt.account_age)} days\``,
        ].join("\n") + extraPerf,
        inline: true,
      },
      {
        name: "Game Progression",
        value: [
          `**Highest Biome:** \`#${lt.highest_biome}/21\``,
          `**Slingshot:** \`${lt.slingshot_name}\``,
          `**Fertilizer:** \`${lt.fertilizer_name}\``,
          `**Fence / Throw Lv:** \`Lv.${lt.fence_level}\` / \`Lv.${lt.throw_level}\``,
          `**Best Income/s:** \`$${fmtShort(lt.income_per_sec)}/s\``,
        ].join("\n"),
        inline: true,
      },
      {
        name: "Economy & Funnel",
        value: [
          `**Robux Spent:** \`R$ ${fmtInt(lt.total_robux_spent)}\``,
          `**Daily Streak:** \`${lt.daily_streak} days\``,
          `**Codes Redeemed:** \`${lt.redeemed_codes_count}\``,
          `**Onboarding Step:** \`${profile.furthestStep}/7\``,
        ].join("\n"),
        inline: true,
      }
    )
    .setFooter({ text: `UserId: ${lt.user_id}` })
    .setTimestamp();
}

function buildHealthEmbed(health) {
  const fmtWin = (label, w) =>
    `**${label}** (${w.count} sessions)\nAvg \`${fmtDur(w.avgSec)}\` • Med \`${fmtDur(w.medianSec)}\`\nStay 2m+: \`${w.pct2m}%\` | 5m+: \`${w.pct5m}%\` | 15m+: \`${w.pct15m}%\` | 30m+: \`${w.pct30m}%\``;

  return new EmbedBuilder()
    .setTitle("⏱️ Session Length & Algorithm Health")
    .setColor(0x9b5de5)
    .setDescription(
      "Roblox Home Recommendations heavily reward **12–18+ min average sessions** and high **5m+ / 15m+ survival**."
    )
    .addFields(
      { name: "Last 1 Hour", value: fmtWin("1h", health.h1), inline: false },
      { name: "Last 24 Hours", value: fmtWin("24h", health.h24), inline: false },
      { name: "Last 7 Days", value: fmtWin("7d", health.d7), inline: false }
    )
    .setTimestamp();
}

function buildFunnelEmbed(funnel, deviceFilter = "All") {
  const filterTag = deviceFilter && deviceFilter !== "All" ? ` (${deviceBadge(deviceFilter)})` : "";
  const lines = funnel.steps.map(
    (s) =>
      `**${s.step}. ${s.name}**\n\`${bar(s.pctOfJoined, 12)}\` **${s.pctOfJoined}%** (${fmtInt(
        s.count
      )} players • step conv: \`${s.stepConversionPct}%\`)`
  );
  return new EmbedBuilder()
    .setTitle(`🧭 First-5-Minute Onboarding Funnel${filterTag}`)
    .setColor(0xf77f00)
    .setDescription(lines.join("\n\n"))
    .setFooter({ text: `Total tracked starters${filterTag}: ${fmtInt(funnel.base)}` })
    .setTimestamp();
}

function buildRetentionEmbed(ret) {
  const codeLines =
    ret.topCodes.length > 0
      ? ret.topCodes.map((c) => `• \`${c.code}\`: **${fmtInt(c.cnt)}** claims`).join("\n")
      : "No code redemptions tracked yet.";

  return new EmbedBuilder()
    .setTitle("🔁 Retention, Streaks & Promo Codes")
    .setColor(0x00bbf9)
    .addFields(
      {
        name: "Player Return Metrics",
        value: [
          `**Total Tracked Players:** \`${fmtInt(ret.totalPlayers)}\``,
          `**Active (24h):** \`${fmtInt(ret.active24h)}\` (New: \`${ret.new24h}\` | Returning: \`${ret.returning24h}\`)`,
          `**Returning Share (24h):** \`${ret.returningPct24h}%\``,
          `**D1 Return Estimate:** \`${ret.d1Pct}%\` (${ret.d1Returned}/${ret.d1Eligible} eligible)`,
        ].join("\n"),
        inline: false,
      },
      {
        name: "Daily Streak Distribution",
        value: `0 days: \`${ret.streaks.s0}\` • 1–2d: \`${ret.streaks.s1_2}\` • 3–6d: \`${ret.streaks.s3_6}\` • 7d+: \`${ret.streaks.s7p}\``,
        inline: false,
      },
      {
        name: "Top Redeemed Codes",
        value: codeLines,
        inline: false,
      }
    )
    .setTimestamp();
}

function buildRevenueEmbed(rev) {
  const itemLines =
    rev.topItems.length > 0
      ? rev.topItems
          .map((i, idx) => `**${idx + 1}. ${i.item_name}** (${i.item_kind}) — \`R$ ${fmtInt(i.robux)}\` (${i.sales} sales)`)
          .join("\n")
      : "No purchases recorded yet.";

  return new EmbedBuilder()
    .setTitle("💰 Monetization & Robux Revenue")
    .setColor(0xffbe0b)
    .addFields(
      { name: "Last 24h", value: `\`R$ ${fmtInt(rev.today.robux)}\`\n${rev.today.txCount} sales (${rev.today.buyers} buyers)`, inline: true },
      { name: "Last 7 Days", value: `\`R$ ${fmtInt(rev.d7.robux)}\`\n${rev.d7.txCount} sales (${rev.d7.buyers} buyers)`, inline: true },
      { name: "All-Time", value: `\`R$ ${fmtInt(rev.all.robux)}\`\nConv: \`${rev.conversionPct}%\` | ARPPU: \`R$ ${fmtInt(rev.arppu)}\``, inline: true },
      { name: "Top-Selling Items", value: itemLines, inline: false }
    )
    .setTimestamp();
}

function buildProgressionEmbed(prog) {
  const t = Math.max(1, prog.total);
  const pct = (n) => Math.round((n / t) * 100);
  const b = prog.biomes;

  const fenceStr =
    prog.fences.length > 0 ? prog.fences.map((f) => `Lv.${f.fence_level}: \`${f.cnt}\``).join(" • ") : "No data yet";
  const slingStr =
    prog.topSlingshots.length > 0 ? prog.topSlingshots.map((s) => `• ${s.slingshot_name}: \`${s.cnt}\``).join("\n") : "No data yet";
  const fertStr =
    prog.topFertilizers.length > 0 ? prog.topFertilizers.map((f) => `• ${f.fertilizer_name}: \`${f.cnt}\``).join("\n") : "No data yet";

  return new EmbedBuilder()
    .setTitle(`📊 Progression & Balance Walls (${fmtInt(prog.total)} players)`)
    .setColor(0x06d6a0)
    .addFields(
      {
        name: "Highest Biome Distribution",
        value: [
          `Biome 1: \`${b.b1}\` (${pct(b.b1)}%)`,
          `Biomes 2–5: \`${b.b2_5}\` (${pct(b.b2_5)}%)`,
          `Biomes 6–10: \`${b.b6_10}\` (${pct(b.b6_10)}%)`,
          `Biomes 11–15: \`${b.b11_15}\` (${pct(b.b11_15)}%)`,
          `Biomes 16–21: \`${b.b16_21}\` (${pct(b.b16_21)}%)`,
        ].join("\n"),
        inline: false,
      },
      { name: "Fence Levels", value: fenceStr, inline: false },
      { name: "Popular Slingshots", value: slingStr, inline: true },
      { name: "Popular Fertilizers", value: fertStr, inline: true }
    )
    .setTimestamp();
}

function buildGrowthEmbed(growth) {
  if (!growth) {
    return new EmbedBuilder()
      .setTitle("🚀 Growth & Algorithm Velocity")
      .setColor(0x4cc9f0)
      .setDescription("Waiting for first Roblox Games API snapshot...")
      .setTimestamp();
  }
  const s = growth.latest;
  return new EmbedBuilder()
    .setTitle("🚀 Growth & Algorithm Velocity")
    .setColor(0x4cc9f0)
    .addFields(
      { name: "Live CCU", value: `\`${fmtInt(s.playing)}\` (1h Δ: \`${growth.ccuDeltaHr >= 0 ? "+" : ""}${growth.ccuDeltaHr}\`)`, inline: true },
      { name: "Visits", value: `\`${fmtInt(s.visits)}\`\n+${fmtInt(growth.visitsPerHr)}/hr • +${fmtInt(growth.visits24h)}/24h`, inline: true },
      { name: "Favorites", value: `\`${fmtInt(s.favorites)}\`\n+${fmtInt(growth.favsPerHr)}/hr`, inline: true },
      { name: "Vote Health", value: `**${growth.likeRatio}%** (${fmtInt(s.up_votes)} 👍 / ${fmtInt(s.down_votes)} 👎)`, inline: false }
    )
    .setTimestamp();
}

function fmtDeviceCounts(countsJson) {
  let counts = {};
  try {
    counts = typeof countsJson === "string" ? JSON.parse(countsJson || "{}") : countsJson || {};
  } catch {
    counts = {};
  }
  const entries = Object.entries(counts).sort((a, b) => Number(b[1]) - Number(a[1]));
  if (entries.length === 0) return "";
  return entries.map(([dev, c]) => `${deviceBadge(dev)}: \`${c}x\``).join(" | ");
}

function buildErrorsEmbed(errors, sourceFilter = "all") {
  const tag = sourceFilter === "client" ? " (Client Only)" : sourceFilter === "server" ? " (Server Only)" : "";
  if (!errors || errors.length === 0) {
    return new EmbedBuilder()
      .setTitle(`🐛 Script Errors${tag}`)
      .setColor(0x3bd16f)
      .setDescription("Zero script errors logged!")
      .setTimestamp();
  }
  const lines = errors.map((e, idx) => {
    const srcTag = e.source === "client" ? "`[CLIENT]`" : "`[SERVER]`";
    const devStr = fmtDeviceCounts(e.device_counts_json);
    const verStr = e.place_version ? ` • \`v${e.place_version}\`` : "";
    const ctxStr = e.sample_context ? `\n   ↳ ${e.sample_context}` : "";
    return `**#${idx + 1}** ${srcTag} (\`${e.count}x\` • last <t:${e.last_seen_at}:R>${verStr})${devStr ? ` • ${devStr}` : ""}\n\`\`\`${String(
      e.message || ""
    ).slice(0, 180)}\`\`\`${ctxStr}`;
  });
  return new EmbedBuilder()
    .setTitle(`🐛 Recent Script Errors${tag} (${errors.length} unique)`)
    .setColor(0xe63946)
    .setDescription(lines.join("\n").slice(0, 4000))
    .setTimestamp();
}

function buildDevicesEmbed(stats) {
  if (!stats || !stats.devices || stats.devices.length === 0) {
    return new EmbedBuilder()
      .setTitle("📱 Device & Platform Breakdown (24h)")
      .setColor(0x00b4d8)
      .setDescription("Waiting for player sessions to report device telemetry...")
      .setTimestamp();
  }
  const fields = stats.devices.slice(0, 6).map((d) => ({
    name: `${deviceBadge(d.deviceType)} — ${d.sessions} sessions (${d.sharePct}% share • ${d.liveCount} live)`,
    value: [
      `Avg: \`${fmtDur(d.avgSec)}\` • Med: \`${fmtDur(d.medianSec)}\` • **<60s Quit:** \`${d.quickQuitPct}%\` • **5m+:** \`${d.pct5m}%\``,
      `Avg Load: \`${d.avgLoadSec}s\` • **Never Loaded:** \`${d.neverLoadedPct}%\` • Error Rate: \`${d.errorSessionPct}%\``,
      `Avg FPS: \`${d.avgFps}\` • Avg Ping: \`${d.avgPing}ms\``,
    ].join("\n"),
    inline: false,
  }));

  return new EmbedBuilder()
    .setTitle(`📱 Device & Platform Breakdown (Last 24h • ${fmtInt(stats.totalSessions)} sessions)`)
    .setColor(0x00b4d8)
    .setDescription("Compare `<60s` quit rates, load failures, and FPS across Phones, Tablets, PC, and Consoles.")
    .addFields(fields)
    .setTimestamp();
}

function buildQuickQuitsEmbed(autopsy) {
  const devLines = Object.entries(autopsy.byDevice || {})
    .sort((a, b) => b[1] - a[1])
    .map(([dev, c]) => `${deviceBadge(dev)}: \`${c}\``)
    .join(" • ") || "None";

  const bcLines = Object.entries(autopsy.byBreadcrumb || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([bc, c]) => `• \`${bc}\`: **${c}** quits`)
    .join("\n") || "No quick-quits recorded yet.";

  const loopLines =
    autopsy.rejoinLoopers && autopsy.rejoinLoopers.length > 0
      ? autopsy.rejoinLoopers
          .slice(0, 5)
          .map(
            (r) =>
              `• **@${r.username}** (${deviceBadge(r.device_type)}) — **${r.quits}x** quits • Last: \`${r.last_breadcrumb || "?"}\`${
                r.had_error ? " 🚨" : ""
              }`
          )
          .join("\n")
      : "No repeat rejoin-loopers in last 24h.";

  const verLines =
    autopsy.byVersion && autopsy.byVersion.length > 0
      ? autopsy.byVersion
          .map((v) => {
            const pct = v.total > 0 ? Math.round((v.quick / v.total) * 100) : 0;
            return `• \`v${v.place_version}\`: **${pct}%** quick-quit (${v.quick}/${v.total})`;
          })
          .join("\n")
      : "No versioned sessions yet.";

  const softlockLines =
    autopsy.recentSoftlocks && autopsy.recentSoftlocks.length > 0
      ? autopsy.recentSoftlocks.map((s) => `• \`${s.kind}\`: **${s.cnt}x**`).join("\n")
      : "Zero softlocks detected.";

  return new EmbedBuilder()
    .setTitle(`⚡ <60s Quick-Quit & Rejoin Autopsy (Last 24h)`)
    .setColor(0xf72585)
    .setDescription(
      `**${fmtInt(autopsy.quickQuits)} / ${fmtInt(autopsy.totalSessions)}** ended sessions left in under 60s (**${autopsy.quickQuitPct}%**)`
    )
    .addFields(
      {
        name: "Quick-Quits by Device",
        value: devLines,
        inline: false,
      },
      {
        name: "Failure Signals Among <60s Quits",
        value: [
          `Never Finished Loading: \`${autopsy.neverLoadedCount}\``,
          `Hit Client/Server Error: \`${autopsy.hadErrorCount}\``,
          `Low FPS (<20): \`${autopsy.lowFpsCount}\` | High Ping (>450ms): \`${autopsy.highPingCount}\``,
        ].join("\n"),
        inline: false,
      },
      { name: "Last Action Before Quitting", value: bcLines, inline: true },
      { name: "Silent Softlocks (24h)", value: softlockLines, inline: true },
      { name: "🚨 Repeat Rejoin-Loopers (<90s x2+)", value: loopLines, inline: false },
      { name: "By PlaceVersion", value: verLines, inline: false }
    )
    .setTimestamp();
}

function bugStatusStyle(status) {
  switch (status) {
    case "investigating":
      return { label: "🟡 INVESTIGATING", color: 0xffbe0b };
    case "fixed":
      return { label: "🟢 FIXED", color: 0x3bd16f };
    case "wontfix":
      return { label: "⚫ WON'T FIX", color: 0x6c757d };
    default:
      return { label: "🔴 OPEN", color: 0xe63946 };
  }
}

function buildBugTicketEmbed(r) {
  const st = bugStatusStyle(r.status);
  let errs = [];
  let crumbs = [];
  try {
    errs = JSON.parse(r.recent_errors_json || "[]");
  } catch {
    errs = [];
  }
  try {
    crumbs = JSON.parse(r.breadcrumbs_json || "[]");
  } catch {
    crumbs = [];
  }

  const errBlock = errs.length > 0 ? `\`\`\`\n${errs.slice(0, 3).join("\n").slice(0, 500)}\n\`\`\`` : "*None recorded*";
  const crumbStr = crumbs.length > 0 ? crumbs.map((c) => `\`${c}\``).join(" → ") : "*None*";

  return new EmbedBuilder()
    .setTitle(`🐞 Bug Report #${r.id} • ${r.category} [${st.label}]`)
    .setColor(st.color)
    .setDescription(r.description ? `> ${r.description}` : "*(No description typed by player)*")
    .addFields(
      {
        name: "Player & Device",
        value: [
          `**Player:** @${r.username} (\`${r.user_id}\`)`,
          `**Device:** ${deviceBadge(r.device_type)} ${r.screen_res ? `\`${r.screen_res}\`` : ""}`,
          `**Perf:** FPS \`${Math.round(r.client_fps || 60)}\` | Ping \`${r.ping_ms || 0}ms\` | Mem \`${r.mem_mb || 0}MB\``,
        ].join("\n"),
        inline: true,
      },
      {
        name: "Game Context",
        value: [
          `**Session:** \`${fmtDur(r.session_sec)}\` | **Tutorial:** \`Step ${r.tutorial_step}/7\``,
          `**Biome:** \`#${r.biome_index}\` | **Fence:** \`Lv.${r.fence_level}\``,
          `**Gear:** \`${r.slingshot_name || "?"}\` + \`${r.fertilizer_name || "?"}\``,
        ].join("\n"),
        inline: true,
      },
      { name: "Recent Breadcrumbs", value: crumbStr.slice(0, 1024), inline: false },
      { name: "Last Client Errors", value: errBlock, inline: false }
    )
    .setFooter({
      text: `Server ${String(r.job_id || "").slice(0, 10)} • v${r.place_version || "?"}${r.resolved_by ? ` • Updated by ${r.resolved_by}` : ""}`,
    })
    .setTimestamp(r.created_at * 1000);
}

function buildBugsListEmbed(bugs, statusFilter = "open") {
  if (!bugs || bugs.length === 0) {
    return new EmbedBuilder()
      .setTitle(`🐞 Player Bug Reports (${statusFilter})`)
      .setColor(0x3bd16f)
      .setDescription(`No bug reports with status \`${statusFilter}\`.`)
      .setTimestamp();
  }
  const lines = bugs.map((b) => {
    const st = bugStatusStyle(b.status);
    const desc = b.description ? ` — "${b.description.slice(0, 80)}"` : "";
    return `**#${b.id}** ${st.label} **${b.category}** by @${b.username} (${deviceBadge(b.device_type)}) <t:${b.created_at}:R>${desc}`;
  });
  return new EmbedBuilder()
    .setTitle(`🐞 Player Bug Reports (${statusFilter} • ${bugs.length})`)
    .setColor(0xf77f00)
    .setDescription(lines.join("\n\n").slice(0, 4000))
    .setTimestamp();
}

function buildRejoinLoopEmbed(payload, rejoinLoop) {
  const prevLines = (rejoinLoop.prevSessions || [])
    .slice(0, 4)
    .map(
      (s, i) =>
        `${i + 1}. Left after \`${fmtDur(s.duration_sec)}\` (${deviceBadge(s.device_type)}) • Last: \`${s.last_breadcrumb || "?"}\`${
          s.had_error ? " 🚨" : ""
        }`
    )
    .join("\n");

  return new EmbedBuilder()
    .setTitle(`🚨 Rejoin-Loop Alert: @${payload.username} (${rejoinLoop.attempts} attempts in 10m)`)
    .setColor(0xf72585)
    .setDescription("Player keeps quitting under 90s and rejoining — possible mobile crash, load freeze, or softlock!")
    .addFields(
      { name: "Server", value: `\`${String(payload.jobId || "").slice(0, 12)}\` (v${payload.placeVersion || "?"})`, inline: true },
      { name: "Account Age", value: `\`${fmtInt(payload.accountAge || 0)} days\``, inline: true },
      { name: "Previous Quick-Quit Sessions", value: prevLines || "N/A", inline: false }
    )
    .setTimestamp();
}

function buildSoftlockEmbed(payload) {
  return new EmbedBuilder()
    .setTitle(`⚠️ Silent Softlock Detected: ${payload.kind || "Unknown"}`)
    .setColor(0xffbe0b)
    .setDescription(`**@${payload.username}** (${deviceBadge(payload.deviceType)} ${payload.screenRes || ""}) hit a silent softlock!`)
    .addFields(
      { name: "Detail", value: `\`${String(payload.detail || "None").slice(0, 250)}\``, inline: false },
      { name: "Session / Step", value: `\`${fmtDur(payload.sessionSec)}\` • Last: \`${payload.lastBreadcrumb || "?"}\``, inline: true },
      { name: "Server", value: `\`${String(payload.jobId || "").slice(0, 10)}\` (v${payload.placeVersion || "?"})`, inline: true }
    )
    .setTimestamp();
}

function buildPremiumPayoutEmbed(payload, premiumPayout) {
  return new EmbedBuilder()
    .setTitle("💎 Plus / Premium Engagement Payout!")
    .setColor(0x00f5d4)
    .setDescription(
      `**@${payload.username}** (${deviceBadge(payload.deviceType)}) stayed for **${premiumPayout.minutes}m** (\`${fmtDur(
        premiumPayout.sessionSec
      )}\`) and qualified for Roblox Engagement-Based Payouts!`
    )
    .addFields(
      { name: "Playtime", value: `\`${fmtDur(premiumPayout.sessionSec)}\` (${premiumPayout.minutes} mins)`, inline: true },
      { name: "Est. Robux Made", value: `\`~R$ ${fmtInt(premiumPayout.estimatedRobux)}+\` *(min 10 R$)*`, inline: true },
      { name: "Server", value: `\`${String(payload.jobId || "").slice(0, 8)}\``, inline: true }
    )
    .setTimestamp();
}

function buildLagAlertEmbed(payload, result = {}) {
  const sev = String(payload.severity || "lag_spike");
  const titleMap = {
    lag_bomb: "💣 LAG BOMB Detected!",
    lag_spike: "⚡ Lag Spikes Detected",
    low_fps: "📉 Sustained Low FPS",
  };
  const colorMap = {
    lag_bomb: 0xe63946,
    lag_spike: 0xf77f00,
    low_fps: 0xffbe0b,
  };
  const hotspotLine =
    (result.recentAreaPlayers || 0) >= 2
      ? `\n🔥 **Hotspot:** ${result.recentAreaPlayers} players lagged at **${payload.biome} / ${payload.action}** in the last 10m!`
      : "";

  return new EmbedBuilder()
    .setTitle(titleMap[sev] || "⚡ FPS / Lag Alert")
    .setColor(colorMap[sev] || 0xf77f00)
    .setDescription(
      `**@${payload.username}** (${deviceBadge(payload.deviceType)} ${payload.screenRes || ""}) hit severe frame drops!${hotspotLine}`
    )
    .addFields(
      {
        name: "FPS & Constancy",
        value: [
          `**Current / Min FPS:** \`${Math.round(payload.fps || 0)}\` / \`${Math.round(payload.minFps || 0)} fps\``,
          `**Worst Stall:** \`${fmtInt(payload.maxStallMs || 0)}ms\` • **Duration:** \`${Number(payload.durationSec || 0).toFixed(1)}s\``,
          `**Spikes:** \`${fmtInt(payload.spikeCount || 0)}\` in 15s (\`${fmtInt(payload.spikesPerMin || 0)}/min\`)`,
        ].join("\n"),
        inline: true,
      },
      {
        name: "Where & What Action",
        value: [
          `**World / Biome:** \`World ${payload.world || 1} • ${payload.biome || "Lobby"}\``,
          `**Area:** \`${payload.area || "Lobby"}\``,
          `**Action:** \`${payload.action || "Idle"}\``,
        ].join("\n"),
        inline: true,
      },
      {
        name: "Memory / Ping / Trail",
        value: `Mem: \`${fmtInt(payload.memMb || 0)} MB\` • Ping: \`${fmtInt(payload.pingMs || 0)}ms\` • Server: \`${String(
          payload.jobId || ""
        ).slice(0, 8)}\` (v${payload.placeVersion || "?"})\n\`${String(payload.lastBreadcrumb || "").slice(0, 180)}\``,
        inline: false,
      }
    )
    .setTimestamp();
}

function buildLagStatsEmbed(stats, timeframeLabel = "24h") {
  const liveLines =
    stats.liveLowFpsPlayers.length > 0
      ? stats.liveLowFpsPlayers
          .slice(0, 6)
          .map(
            (p) =>
              `• **@${p.username}** (${deviceBadge(p.device_type)}): \`${Math.round(p.client_fps)}fps\` • \`${
                p.spikes_per_min || 0
              }/m\` • \`${p.mem_mb || 0}MB\` @ \`W${p.world_num || 1}: ${p.current_biome || "Lobby"} (${p.current_action || "Idle"})\``
          )
          .join("\n")
      : "*All live players running smoothly (>= 25 FPS)*";

  const biomeLines =
    stats.topBiomes.length > 0
      ? stats.topBiomes
          .map((b) => `• **W${b.world_num} ${b.biome}**: \`${b.cnt}x\` (avg min \`${b.avgMinFps}fps\`, max stall \`${b.maxStallMs}ms\`)`)
          .join("\n")
      : "*No lag spikes recorded*";

  const actionLines =
    stats.topActions.length > 0
      ? stats.topActions
          .map((a) => `• **${a.action}**: \`${a.cnt}x\` (avg min \`${a.avgMinFps}fps\`, \`${a.avgDur}s\`)`)
          .join("\n")
      : "*No lag actions recorded*";

  const devLines =
    stats.byDevice.length > 0
      ? stats.byDevice
          .map((d) => `${deviceBadge(d.device_type)}: \`${d.cnt}x\` (\`${d.bombs}\` bombs, avg \`${d.avgMinFps}fps\`)`)
          .join(" • ")
      : "*None*";

  const recentLines =
    stats.recentBombs.length > 0
      ? stats.recentBombs
          .slice(0, 4)
          .map(
            (r) =>
              `• **@${r.username}** (${deviceBadge(r.device_type)}) \`${r.severity}\` \`${Math.round(r.min_fps)}fps\` (\`${
                r.max_stall_ms
              }ms\`) @ **${r.biome}** (${r.action}) <t:${r.created_at}:R>`
          )
          .join("\n")
      : "*None*";

  return new EmbedBuilder()
    .setTitle(`📊 Live FPS & Lag Telemetry (${timeframeLabel})`)
    .setColor(stats.lagBombs > 0 ? 0xe63946 : 0x00b4d8)
    .setDescription(
      `Total Events: **${fmtInt(stats.totalEvents)}** • 💣 Bombs: **${fmtInt(stats.lagBombs)}** • ⚡ Spikes: **${fmtInt(
        stats.lagSpikes
      )}** • 📉 Low FPS: **${fmtInt(stats.lowFpsEvents)}** • Players Affected: **${fmtInt(stats.uniquePlayers)}**`
    )
    .addFields(
      { name: "🔴 Currently Lagging Players (Live)", value: liveLines.slice(0, 1024), inline: false },
      { name: "🗺️ Laggiest Biomes / Worlds", value: biomeLines.slice(0, 1024), inline: true },
      { name: "🎯 Laggiest Actions", value: actionLines.slice(0, 1024), inline: true },
      { name: "📱 By Device", value: devLines.slice(0, 1024), inline: false },
      { name: "🕒 Recent Lag Events", value: recentLines.slice(0, 1024), inline: false }
    )
    .setTimestamp();
}

module.exports = {
  fmtInt,
  fmtShort,
  fmtDur,
  deviceBadge,
  fmtDeviceCounts,
  buildExecutiveEmbed,
  buildServersOverviewEmbed,
  buildServerDetailEmbed,
  buildPlayerEmbed,
  buildHealthEmbed,
  buildFunnelEmbed,
  buildRetentionEmbed,
  buildRevenueEmbed,
  buildProgressionEmbed,
  buildGrowthEmbed,
  buildErrorsEmbed,
  buildDevicesEmbed,
  buildQuickQuitsEmbed,
  buildBugTicketEmbed,
  buildBugsListEmbed,
  buildRejoinLoopEmbed,
  buildSoftlockEmbed,
  buildPremiumPayoutEmbed,
  buildLagAlertEmbed,
  buildLagStatsEmbed,
};
