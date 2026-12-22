const { SlashCommandBuilder, PermissionFlagsBits } = require("discord.js");

const commands = [
  new SlashCommandBuilder()
    .setName("stats")
    .setDescription("Live executive overview, CCU, retention, revenue & Roblox algorithm breakout verdict"),

  new SlashCommandBuilder()
    .setName("servers")
    .setDescription("Browse all active game servers and inspect every player inside them"),

  new SlashCommandBuilder()
    .setName("player")
    .setDescription("Look up a player's live server, session time, lifetime playtime & progression")
    .addStringOption((opt) =>
      opt.setName("query").setDescription("Roblox Username or UserId").setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("health")
    .setDescription("Session length (1h/24h/7d avg & median) and 2m/5m/15m/30m survival benchmarks"),

  new SlashCommandBuilder()
    .setName("funnel")
    .setDescription("First-5-minute onboarding funnel drop-off across all 7 starter steps")
    .addStringOption((opt) =>
      opt
        .setName("device")
        .setDescription("Filter funnel by device type (default: All)")
        .addChoices(
          { name: "All Devices", value: "All" },
          { name: "Phone", value: "Phone" },
          { name: "Tablet", value: "Tablet" },
          { name: "PC", value: "PC" },
          { name: "Console", value: "Console" }
        )
    ),

  new SlashCommandBuilder()
    .setName("retention")
    .setDescription("New vs returning players, D1 return estimate, daily streaks & promo codes"),

  new SlashCommandBuilder()
    .setName("revenue")
    .setDescription("24h/7d/all-time Robux revenue, conversion rate, ARPPU & top-selling items"),

  new SlashCommandBuilder()
    .setName("progression")
    .setDescription("Biome, Fence, Slingshot & Fertilizer player distribution to spot balance walls"),

  new SlashCommandBuilder()
    .setName("growth")
    .setDescription("Roblox Games API velocity: Visits/hr, Favorites/hr, Like Ratio % & CCU trend"),

  new SlashCommandBuilder()
    .setName("errors")
    .setDescription("View recent deduplicated live server & client script errors")
    .addStringOption((opt) =>
      opt
        .setName("source")
        .setDescription("Filter by error source (default: All)")
        .addChoices(
          { name: "All Sources", value: "all" },
          { name: "Client Only", value: "client" },
          { name: "Server Only", value: "server" }
        )
    ),

  new SlashCommandBuilder()
    .setName("devices")
    .setDescription("Device & platform breakdown (Phone/Tablet/PC/Console): <60s quits, load time, FPS & 5m+ rate"),

  new SlashCommandBuilder()
    .setName("quits")
    .setDescription("<60s Quick-Quit & Rejoin-Loop autopsy: devices, last breadcrumbs, errors & softlocks"),

  new SlashCommandBuilder()
    .setName("bugs")
    .setDescription("View player-submitted bug reports with attached diagnostics")
    .addStringOption((opt) =>
      opt
        .setName("status")
        .setDescription("Filter by status (default: open)")
        .addChoices(
          { name: "Open", value: "open" },
          { name: "Investigating", value: "investigating" },
          { name: "Fixed", value: "fixed" },
          { name: "All", value: "all" }
        )
    ),

  new SlashCommandBuilder()
    .setName("lag")
    .setDescription("Live FPS, lag spikes, lag bombs & laggiest biomes/areas/actions")
    .addStringOption((opt) =>
      opt
        .setName("timeframe")
        .setDescription("Time window (default: 24h)")
        .addChoices(
          { name: "Last 1 Hour", value: "1h" },
          { name: "Last 24 Hours", value: "24h" },
          { name: "Last 7 Days", value: "7d" }
        )
    ),

  new SlashCommandBuilder()
    .setName("announce")
    .setDescription("[Admin] Send a global toast announcement to all active game servers")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((opt) =>
      opt.setName("message").setDescription("Announcement text shown in-game").setRequired(true).setMaxLength(180)
    )
    .addStringOption((opt) =>
      opt
        .setName("color")
        .setDescription("Banner hex color (default #FFD166)")
        .addChoices(
          { name: "Gold (#FFD166)", value: "#FFD166" },
          { name: "Green (#6BF178)", value: "#6BF178" },
          { name: "Cyan (#5CC8FF)", value: "#5CC8FF" },
          { name: "Red (#FF6B6B)", value: "#FF6B6B" },
          { name: "Purple (#C77DFF)", value: "#C77DFF" }
        )
    ),

  new SlashCommandBuilder()
    .setName("event")
    .setDescription("[Admin] Trigger live Weather, Boosts, or Critter Raid across all servers")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((sub) =>
      sub
        .setName("weather")
        .setDescription("Set live weather across all servers")
        .addStringOption((opt) =>
          opt
            .setName("type")
            .setDescription("Weather type")
            .setRequired(true)
            .addChoices(
              { name: "Clear", value: "Clear" },
              { name: "Rain", value: "Rain" },
              { name: "Sunburst", value: "Sunburst" },
              { name: "Thunderstorm", value: "Thunderstorm" },
              { name: "Rainbow Breeze", value: "RainbowBreeze" },
              { name: "Starfall", value: "Starfall" }
            )
        )
        .addIntegerOption((opt) =>
          opt.setName("duration").setDescription("Duration in seconds (default 150)").setMinValue(15).setMaxValue(3600)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("boost")
        .setDescription("Trigger an Admin Boost or Critter Raid across all servers")
        .addStringOption((opt) =>
          opt
            .setName("type")
            .setDescription("Boost / Event key")
            .setRequired(true)
            .addChoices(
              { name: "Cash Boost", value: "Cash" },
              { name: "Luck Boost", value: "Luck" },
              { name: "Mutation Luck Boost", value: "MutationLuck" },
              { name: "Critter Raid", value: "CritterRaid" },
              { name: "Stop All Events", value: "StopAll" }
            )
        )
        .addNumberOption((opt) =>
          opt.setName("multiplier").setDescription("Boost multiplier (e.g. 2, 5, 10)").setMinValue(1).setMaxValue(1000)
        )
        .addIntegerOption((opt) =>
          opt.setName("duration").setDescription("Duration in seconds (default 300)").setMinValue(10).setMaxValue(3600)
        )
    ),

  new SlashCommandBuilder()
    .setName("kick")
    .setDescription("[Admin] Kick a player from any live server")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((opt) =>
      opt.setName("player").setDescription("Username or UserId").setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("Kick reason shown to player").setMaxLength(150)
    ),

  new SlashCommandBuilder()
    .setName("setup-dashboard")
    .setDescription("[Admin] Post & pin the auto-updating live stats dashboard in the current channel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
];

module.exports = {
  commands,
  commandsJson: commands.map((c) => c.toJSON()),
};
