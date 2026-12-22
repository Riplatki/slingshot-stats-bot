const {
  Client,
  GatewayIntentBits,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
} = require("discord.js");
const embeds = require("./embeds");

class DiscordBot {
  constructor(config, db, getRobloxApi) {
    this.config = config;
    this.db = db;
    this.getRobloxApi = getRobloxApi;
    this.ready = false;
    this.dashboardTimer = null;
    this.dashboardLastUpdatedAt = 0;
    this.dashboardLastError = "";

    this.client = new Client({
      intents: [GatewayIntentBits.Guilds],
    });
    this.#wireEvents();
  }

  #isAdmin(interaction) {
    if (this.config.adminRoleId && interaction.member?.roles?.cache?.has(this.config.adminRoleId)) {
      return true;
    }
    return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
  }

  #wireEvents() {
    this.client.once("ready", async () => {
      this.ready = true;
      console.log(`[Discord] Logged in as ${this.client.user.tag}`);
      await this.#recoverDashboardMessage();
      this.#startDashboardLoop();
    });

    this.client.on("interactionCreate", async (interaction) => {
      try {
        if (interaction.isChatInputCommand()) {
          await this.#handleSlash(interaction);
        } else if (interaction.isStringSelectMenu()) {
          await this.#handleSelect(interaction);
        } else if (interaction.isButton()) {
          await this.#handleButton(interaction);
        }
      } catch (err) {
        console.error("[Discord] Interaction error:", err);
        const msg = { content: `Error: ${err.message}`, ephemeral: true };
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp(msg).catch(() => {});
        } else {
          await interaction.reply(msg).catch(() => {});
        }
      }
    });
  }

  #buildServerComponents(servers) {
    const rows = [];
    if (servers.length > 0) {
      const options = servers.slice(0, 25).map((s, idx) => ({
        label: `#${idx + 1} (${s.live_count}/${s.max_players}) • ${s.job_id.slice(0, 8)}`,
        description: `Weather: ${s.weather} | FPS: ${Math.round(s.fps)}`,
        value: s.job_id,
      }));
      rows.push(
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId("server_select")
            .setPlaceholder("Pick a server to view all players inside...")
            .addOptions(options)
        )
      );
    }
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("servers_refresh")
          .setLabel("Refresh Servers")
          .setStyle(ButtonStyle.Secondary)
      )
    );
    return rows;
  }

  async #handleSlash(interaction) {
    const name = interaction.commandName;

    if (name === "stats") {
      return interaction.reply({ embeds: [embeds.buildExecutiveEmbed(this.db.getExecutiveStats(), false)] });
    }

    if (name === "servers") {
      const servers = this.db.getActiveServers();
      return interaction.reply({
        embeds: [embeds.buildServersOverviewEmbed(servers)],
        components: this.#buildServerComponents(servers),
      });
    }

    if (name === "player") {
      const q = interaction.options.getString("query", true);
      const profile = this.db.getPlayerProfile(q);
      if (!profile) {
        return interaction.reply({ content: `No player found matching \`${q}\`.`, ephemeral: true });
      }
      return interaction.reply({ embeds: [embeds.buildPlayerEmbed(profile)] });
    }

    if (name === "health") {
      return interaction.reply({ embeds: [embeds.buildHealthEmbed(this.db.getSessionHealth())] });
    }

    if (name === "funnel") {
      const device = interaction.options.getString("device") || "All";
      return interaction.reply({ embeds: [embeds.buildFunnelEmbed(this.db.getFunnelStats(device), device)] });
    }

    if (name === "retention") {
      return interaction.reply({ embeds: [embeds.buildRetentionEmbed(this.db.getRetentionStats())] });
    }

    if (name === "revenue") {
      return interaction.reply({ embeds: [embeds.buildRevenueEmbed(this.db.getRevenueStats())] });
    }

    if (name === "progression") {
      return interaction.reply({ embeds: [embeds.buildProgressionEmbed(this.db.getProgressionStats())] });
    }

    if (name === "growth") {
      const api = this.getRobloxApi?.();
      if (api) await api.pollOnce();
      return interaction.reply({ embeds: [embeds.buildGrowthEmbed(this.db.getGrowthVelocity())] });
    }

    if (name === "errors") {
      const source = interaction.options.getString("source") || "all";
      return interaction.reply({ embeds: [embeds.buildErrorsEmbed(this.db.getRecentErrors(8, source), source)] });
    }

    if (name === "devices") {
      return interaction.reply({ embeds: [embeds.buildDevicesEmbed(this.db.getDeviceStats(86400))] });
    }

    if (name === "quits") {
      return interaction.reply({ embeds: [embeds.buildQuickQuitsEmbed(this.db.getQuickQuitAutopsy(86400))] });
    }

    if (name === "bugs") {
      const status = interaction.options.getString("status") || "open";
      return interaction.reply({ embeds: [embeds.buildBugsListEmbed(this.db.getBugReports(status, 10), status)] });
    }

    if (name === "lag") {
      const tf = interaction.options.getString("timeframe") || "24h";
      const sec = tf === "1h" ? 3600 : tf === "7d" ? 604800 : 86400;
      return interaction.reply({ embeds: [embeds.buildLagStatsEmbed(this.db.getLagStats(sec), tf)] });
    }

    // Admin Live-Ops commands
    if (!this.#isAdmin(interaction)) {
      return interaction.reply({ content: "You need Manage Server or the configured Admin role to run Live-Ops commands.", ephemeral: true });
    }

    if (name === "setup-dashboard") {
      await interaction.deferReply({ ephemeral: true });
      const msg = await interaction.channel.send({
        embeds: [embeds.buildExecutiveEmbed(this.db.getExecutiveStats(), true)],
        components: [this.#buildDashboardComponents()],
      });
      await msg.pin().catch(() => {});
      this.db.setMeta("dashboard_channel_id", interaction.channel.id);
      this.db.setMeta("dashboard_message_id", msg.id);
      this.dashboardLastUpdatedAt = Math.floor(Date.now() / 1000);
      this.dashboardLastError = "";
      return interaction.editReply({ content: `Live dashboard pinned in <#${interaction.channel.id}> and set to auto-update every 45s.` });
    }

    if (name === "announce") {
      const message = interaction.options.getString("message", true);
      const color = interaction.options.getString("color") || "#FFD166";
      const issuedBy = interaction.user.tag;
      this.db.queueCommand("announce", { message, color }, issuedBy);
      const oc = await this.getRobloxApi?.()?.publishOpenCloud("announce", { message, color }, issuedBy);
      return interaction.reply({
        content: `Queued global announcement: \`${message}\`\nDelivery: ${oc?.sent ? "Instant (Open Cloud) + Heartbeat backup" : "Within ~30s via Server Heartbeat"}`,
        ephemeral: true,
      });
    }

    if (name === "event") {
      const sub = interaction.options.getSubcommand();
      const issuedBy = interaction.user.tag;
      if (sub === "weather") {
        const weatherKey = interaction.options.getString("type", true);
        const duration = interaction.options.getInteger("duration") || 150;
        const payload = { weatherKey, duration };
        this.db.queueCommand("weather", payload, issuedBy);
        const oc = await this.getRobloxApi?.()?.publishOpenCloud("weather", payload, issuedBy);
        return interaction.reply({
          content: `Queued global weather **${weatherKey}** (${duration}s).\nDelivery: ${oc?.sent ? "Instant (Open Cloud) + Heartbeat backup" : "Within ~30s via Server Heartbeat"}`,
          ephemeral: true,
        });
      }
      if (sub === "boost") {
        const eventKey = interaction.options.getString("type", true);
        const multiplier = interaction.options.getNumber("multiplier") || 2;
        const duration = interaction.options.getInteger("duration") || 300;
        const payload = { eventKey, multiplier, duration };
        this.db.queueCommand("boost", payload, issuedBy);
        const oc = await this.getRobloxApi?.()?.publishOpenCloud("boost", payload, issuedBy);
        return interaction.reply({
          content: `Queued global event **${eventKey}** (${multiplier}x for ${duration}s).\nDelivery: ${oc?.sent ? "Instant (Open Cloud) + Heartbeat backup" : "Within ~30s via Server Heartbeat"}`,
          ephemeral: true,
        });
      }
    }

    if (name === "kick") {
      const target = interaction.options.getString("player", true);
      const reason = interaction.options.getString("reason") || "Removed by a game moderator.";
      const issuedBy = interaction.user.tag;
      const payload = { target, reason };
      this.db.queueCommand("kick", payload, issuedBy);
      const oc = await this.getRobloxApi?.()?.publishOpenCloud("kick", payload, issuedBy);
      return interaction.reply({
        content: `Queued global kick for \`${target}\` (Reason: ${reason}).\nDelivery: ${oc?.sent ? "Instant (Open Cloud) + Heartbeat backup" : "Within ~30s via Server Heartbeat"}`,
        ephemeral: true,
      });
    }
  }

  async #handleSelect(interaction) {
    if (interaction.customId === "server_select") {
      const jobId = interaction.values[0];
      const detail = this.db.getServerDetail(jobId);
      if (!detail) {
        return interaction.reply({ content: "That server has closed.", ephemeral: true });
      }
      return interaction.update({
        embeds: [embeds.buildServerDetailEmbed(detail)],
        components: [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setCustomId("servers_refresh")
              .setLabel("Back to All Servers")
              .setStyle(ButtonStyle.Secondary)
          ),
        ],
      });
    }
  }

  #buildBugActionRow(bugId, currentStatus = "open") {
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`bug_status:${bugId}:investigating`)
        .setLabel("Investigating")
        .setStyle(ButtonStyle.Primary)
        .setDisabled(currentStatus === "investigating"),
      new ButtonBuilder()
        .setCustomId(`bug_status:${bugId}:fixed`)
        .setLabel("Fixed")
        .setStyle(ButtonStyle.Success)
        .setDisabled(currentStatus === "fixed"),
      new ButtonBuilder()
        .setCustomId(`bug_status:${bugId}:wontfix`)
        .setLabel("Won't Fix")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(currentStatus === "wontfix")
    );
  }

  #buildDashboardComponents() {
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("dashboard_refresh")
        .setLabel("🔄 Refresh Now")
        .setStyle(ButtonStyle.Secondary)
    );
  }

  async #handleButton(interaction) {
    if (interaction.customId === "dashboard_refresh") {
      this.db.setMeta("dashboard_channel_id", interaction.channelId);
      this.db.setMeta("dashboard_message_id", interaction.message.id);
      this.dashboardLastUpdatedAt = Math.floor(Date.now() / 1000);
      this.dashboardLastError = "";
      return interaction.update({
        embeds: [embeds.buildExecutiveEmbed(this.db.getExecutiveStats(), true)],
        components: [this.#buildDashboardComponents()],
      });
    }

    if (interaction.customId === "servers_refresh") {
      const servers = this.db.getActiveServers();
      return interaction.update({
        embeds: [embeds.buildServersOverviewEmbed(servers)],
        components: this.#buildServerComponents(servers),
      });
    }

    if (interaction.customId.startsWith("bug_status:")) {
      if (!this.#isAdmin(interaction)) {
        return interaction.reply({ content: "You need Manage Server or the configured Admin role to update bug tickets.", ephemeral: true });
      }
      const [, rawId, nextStatus] = interaction.customId.split(":");
      const updated = this.db.updateBugReportStatus(Number(rawId), nextStatus, interaction.user.tag);
      if (!updated) {
        return interaction.reply({ content: `Bug report #${rawId} not found.`, ephemeral: true });
      }
      return interaction.update({
        embeds: [embeds.buildBugTicketEmbed(updated)],
        components: [this.#buildBugActionRow(updated.id, updated.status)],
      });
    }
  }

  async #sendToChannel(kind, embed, components = null) {
    if (!this.ready) return null;
    const chanId = this.config.resolveChannel(kind);
    if (!chanId) return null;
    try {
      const ch = await this.client.channels.fetch(chanId);
      if (ch && ch.isTextBased()) {
        const msgOpts = { embeds: [embed] };
        if (components) msgOpts.components = components;
        return await ch.send(msgOpts);
      }
    } catch (err) {
      console.warn(`[Discord] Failed sending to ${kind} (${chanId}):`, err.message);
    }
    return null;
  }

  async handleTelemetryEvent(type, payload, result) {
    if (!this.ready) return;

    if (type === "purchase") {
      const embed = new EmbedBuilder()
        .setTitle("💸 New Purchase!")
        .setColor(0xffbe0b)
        .setDescription(`**@${payload.username}** bought **${payload.itemName}** (${payload.itemKind})`)
        .addFields(
          { name: "Price", value: `\`R$ ${embeds.fmtInt(payload.robux)}\``, inline: true },
          { name: "Into Session", value: `\`${embeds.fmtDur(payload.sessionSec)}\``, inline: true },
          { name: "Server", value: `\`${String(payload.jobId || "").slice(0, 8)}\``, inline: true }
        )
        .setTimestamp();
      await this.#sendToChannel("purchases", embed);
    } else if (type === "rare_pull") {
      const titleTag = [payload.mutation, payload.sizeName !== "Normal" ? payload.sizeName : "", payload.plantName]
        .filter(Boolean)
        .join(" ");
      const embed = new EmbedBuilder()
        .setTitle("🌟 Rare Exotic Pull!")
        .setColor(0xc77dff)
        .setDescription(`**@${payload.username}** just pulled **${titleTag}**!`)
        .addFields(
          { name: "Rarity", value: `\`${payload.rarity}\``, inline: true },
          { name: "Odds", value: `\`1 in ${embeds.fmtInt(payload.oddsOneIn)}\``, inline: true },
          { name: "Biome", value: `\`${payload.biomeName || "Unknown"}\``, inline: true }
        )
        .setTimestamp();
      await this.#sendToChannel("pulls", embed);
    } else if ((type === "server_error" || type === "client_error") && result?.shouldAlert) {
      const isClient = type === "client_error";
      const devStr = embeds.fmtDeviceCounts(result.deviceCounts);
      const embed = new EmbedBuilder()
        .setTitle(`🚨 ${isClient ? "[CLIENT]" : "[SERVER]"} Script Error (${result.count}x)`)
        .setColor(isClient ? 0xf77f00 : 0xe63946)
        .setDescription(`\`\`\`\n${String(payload.message || "").slice(0, 800)}\n\`\`\``)
        .addFields(
          { name: "Server", value: `\`${String(payload.jobId || "").slice(0, 12)}\` (v${payload.placeVersion || "?"})`, inline: true },
          { name: "Devices", value: devStr || "Unknown", inline: true }
        )
        .setTimestamp();
      if (payload.sampleContext) {
        embed.addFields({ name: "Context", value: String(payload.sampleContext).slice(0, 250), inline: false });
      }
      await this.#sendToChannel("bugs", embed);
    } else if (type === "bug_report" && result?.report) {
      const sent = await this.#sendToChannel(
        "bugs",
        embeds.buildBugTicketEmbed(result.report),
        [this.#buildBugActionRow(result.report.id, result.report.status)]
      );
      if (sent && sent.id) {
        this.db.setBugReportMessageId(result.report.id, sent.id);
      }
    } else if (type === "softlock" && result?.shouldAlert) {
      await this.#sendToChannel("bugs", embeds.buildSoftlockEmbed(payload));
    } else if (type === "lag_event" && result?.shouldAlert) {
      await this.#sendToChannel("bugs", embeds.buildLagAlertEmbed(payload, result));
    } else if (type === "player_join") {
      if (result?.rejoinLoop) {
        await this.#sendToChannel("bugs", embeds.buildRejoinLoopEmbed(payload, result.rejoinLoop));
      }
      const isVip = payload.hasVerifiedBadge || (result?.totalRobuxSpent || 0) >= this.config.vipRobuxThreshold;
      if (isVip) {
        const embed = new EmbedBuilder()
          .setTitle("👑 VIP / High-Value Player Joined!")
          .setColor(0xffd166)
          .setDescription(
            `**@${payload.username}** joined server \`${String(payload.jobId || "").slice(0, 8)}\`\nLifetime Spend: \`R$ ${embeds.fmtInt(
              result.totalRobuxSpent
            )}\` | Verified: ${payload.hasVerifiedBadge ? "Yes" : "No"}`
          )
          .setTimestamp();
        await this.#sendToChannel("alerts", embed);
      }
      if (this.config.channels.serverLogs) {
        const isPrem = Boolean(payload.isPremium);
        const logEmbed = new EmbedBuilder()
          .setColor(isPrem ? 0x00f5d4 : 0x3bd16f)
          .setDescription(
            isPrem
              ? `💎 **PLUS / PREMIUM PLAYER JOINED!** **@${payload.username}** joined \`${String(payload.jobId || "").slice(0, 8)}\` (${
                  result?.isReturning ? "Returning" : "New Player"
                })`
              : `🟢 **@${payload.username}** joined \`${String(payload.jobId || "").slice(0, 8)}\` (${
                  result?.isReturning ? "Returning" : "New Player"
                })`
          )
          .setTimestamp();
        await this.#sendToChannel("serverLogs", logEmbed);
      }
    } else if (type === "player_leave") {
      if (result?.premiumPayout) {
        await this.#sendToChannel("purchases", embeds.buildPremiumPayoutEmbed(payload, result.premiumPayout));
      }
      if (this.config.channels.serverLogs) {
        const dev = embeds.deviceBadge(payload.deviceType);
        const prem = payload.isPremium ? " 💎" : "";
        const bc = payload.lastBreadcrumb ? ` • Last: \`${payload.lastBreadcrumb}\`` : "";
        const logEmbed = new EmbedBuilder()
          .setColor(result?.isQuickQuit ? 0xf72585 : 0x6c757d)
          .setDescription(
            `${result?.isQuickQuit ? "⚡" : "🔴"} **@${payload.username}**${prem} (${dev}) left \`${String(payload.jobId || "").slice(0, 8)}\` after \`${embeds.fmtDur(
              payload.sessionSec
            )}\`${bc}`
          )
          .setTimestamp();
        await this.#sendToChannel("serverLogs", logEmbed);
      }
    }
  }

  async handleApiAlert(alert) {
    if (!this.ready) return;
    if (alert.kind === "ccu_milestone") {
      await this.#sendToChannel(
        "alerts",
        new EmbedBuilder()
          .setTitle(`🎉 CCU Milestone Reached: ${embeds.fmtInt(alert.milestone)} Players!`)
          .setColor(0x3bd16f)
          .setDescription(`Live CCU just hit **${embeds.fmtInt(alert.ccu)}** (Total Visits: \`${embeds.fmtInt(alert.visits)}\`).`)
          .setTimestamp()
      );
    } else if (alert.kind === "ccu_surge") {
      await this.#sendToChannel(
        "alerts",
        new EmbedBuilder()
          .setTitle("🚀 Sudden CCU Surge Detected!")
          .setColor(0x00bbf9)
          .setDescription(`CCU jumped from **${alert.fromCcu}** → **${alert.toCcu}** in under 15 minutes!`)
          .setTimestamp()
      );
    } else if (alert.kind === "like_drop") {
      await this.#sendToChannel(
        "alerts",
        new EmbedBuilder()
          .setTitle("⚠️ Like Ratio Drop Warning")
          .setColor(0xe63946)
          .setDescription(
            `Like Ratio dropped from **${alert.prevRatio}%** → **${alert.newRatio}%** (${alert.upVotes} 👍 / ${alert.downVotes} 👎). Check \`/errors\` and \`/funnel\`!`
          )
          .setTimestamp()
      );
    }
  }

  async #recoverDashboardMessage() {
    if (!this.ready) return;
    let chId = this.db.getMeta("dashboard_channel_id", this.config.channels.dashboard);
    let msgId = this.db.getMeta("dashboard_message_id", this.config.dashboardMessageId);

    if (this.config.dashboardMessageId && !this.db.getMeta("dashboard_message_id", "")) {
      this.db.setMeta("dashboard_message_id", this.config.dashboardMessageId);
      msgId = this.config.dashboardMessageId;
    }
    if (chId && msgId) return;
    if (!chId) return;

    try {
      const ch = await this.client.channels.fetch(chId);
      if (!ch || !ch.isTextBased()) return;
      const pinned = await ch.messages.fetchPinned();
      const match = pinned.find(
        (m) =>
          m.author?.id === this.client.user?.id &&
          m.embeds?.[0]?.title?.includes("Live Dashboard")
      );
      if (match) {
        this.db.setMeta("dashboard_channel_id", chId);
        this.db.setMeta("dashboard_message_id", match.id);
        console.log(`[Dashboard] Recovered pinned dashboard message ${match.id} in ${chId}`);
      }
    } catch (err) {
      this.dashboardLastError = err.message;
      console.warn("[Dashboard] Auto-recovery skipped:", err.message);
    }
  }

  async #refreshDashboard() {
    if (!this.ready) return;
    let chId = this.db.getMeta("dashboard_channel_id", this.config.channels.dashboard);
    let msgId = this.db.getMeta("dashboard_message_id", this.config.dashboardMessageId);
    if (!chId || !msgId) {
      await this.#recoverDashboardMessage();
      chId = this.db.getMeta("dashboard_channel_id", this.config.channels.dashboard);
      msgId = this.db.getMeta("dashboard_message_id", this.config.dashboardMessageId);
      if (!chId || !msgId) return;
    }

    try {
      const ch = await this.client.channels.fetch(chId);
      if (!ch || !ch.isTextBased()) return;
      await ch.messages.edit(msgId, {
        embeds: [embeds.buildExecutiveEmbed(this.db.getExecutiveStats(), true)],
        components: [this.#buildDashboardComponents()],
      });
      this.dashboardLastUpdatedAt = Math.floor(Date.now() / 1000);
      this.dashboardLastError = "";
    } catch (err) {
      this.dashboardLastError = err.message;
      console.warn("[Dashboard] Refresh failed:", err.message);
    }
  }

  #startDashboardLoop() {
    if (this.dashboardTimer) return;
    setTimeout(() => {
      this.#refreshDashboard();
    }, 5000);
    this.dashboardTimer = setInterval(() => {
      this.#refreshDashboard();
    }, 45000);
  }

  async start() {
    if (!this.config.discordToken) {
      console.log("[Discord] DISCORD_TOKEN not set in .env — running HTTP telemetry API & Roblox poller only.");
      return;
    }
    await this.client.login(this.config.discordToken);
  }

  stop() {
    if (this.dashboardTimer) {
      clearInterval(this.dashboardTimer);
      this.dashboardTimer = null;
    }
    this.client.destroy();
  }
}

module.exports = DiscordBot;
