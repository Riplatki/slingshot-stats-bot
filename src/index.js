const config = require("./config");
const TelemetryDB = require("./db");
const DiscordBot = require("./bot");
const RobloxApiClient = require("./robloxApi");
const createHttpServer = require("./httpServer");

async function start() {
  const db = new TelemetryDB(config.dbPath);
  let robloxApi = null;
  const bot = new DiscordBot(config, db, () => robloxApi);
  robloxApi = new RobloxApiClient(config, db, (alert) => bot.handleApiAlert(alert));

  const app = createHttpServer(config, db, bot);
  const server = app.listen(config.port, () => {
    console.log(`[HTTP] Telemetry API listening on port ${config.port}`);
  });

  robloxApi.start(120000);
  await bot.start();

  const shutdown = () => {
    console.log("Shutting down...");
    robloxApi.stop();
    bot.stop();
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exit(1);
});
