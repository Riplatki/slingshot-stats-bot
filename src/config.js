const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "..", ".env") });

const config = {
  discordToken: (process.env.DISCORD_TOKEN || "").trim(),
  clientId: (process.env.DISCORD_CLIENT_ID || "").trim(),
  guildId: (process.env.DISCORD_GUILD_ID || "").trim(),
  adminRoleId: (process.env.ADMIN_ROLE_ID || "").trim(),

  apiSecret: (process.env.API_SECRET || "").trim(),
  port: Number(process.env.PORT || 3000),

  universeId: (process.env.ROBLOX_UNIVERSE_ID || "10780934155").trim(),
  placeId: (process.env.ROBLOX_PLACE_ID || "82842620795855").trim(),
  openCloudKey: (process.env.ROBLOX_OPEN_CLOUD_KEY || "").trim(),

  channels: {
    dashboard: (process.env.DASHBOARD_CHANNEL_ID || "").trim(),
    alerts: (process.env.ALERTS_CHANNEL_ID || "").trim(),
    purchases: (process.env.PURCHASES_CHANNEL_ID || "").trim(),
    pulls: (process.env.PULLS_CHANNEL_ID || "").trim(),
    bugs: (process.env.BUG_ALERTS_CHANNEL_ID || "").trim(),
    serverLogs: (process.env.SERVER_LOGS_CHANNEL_ID || "").trim(),
  },
  dashboardMessageId: (process.env.DASHBOARD_MESSAGE_ID || "").trim(),

  vipRobuxThreshold: Number(process.env.VIP_ROBUX_THRESHOLD || 1000),
  dbPath: (process.env.DB_PATH || path.resolve(__dirname, "..", "data", "telemetry.sqlite")).trim(),
};

/**
 * Resolve target channel ID for a category, falling back to ALERTS_CHANNEL_ID when unset.
 * Returns empty string if neither is configured.
 */
function resolveChannel(kind) {
  return config.channels[kind] || config.channels.alerts || "";
}

module.exports = {
  ...config,
  resolveChannel,
};
