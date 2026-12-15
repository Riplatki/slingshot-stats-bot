const express = require("express");

function createHttpServer(config, db, bot) {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  function checkAuth(req, res, next) {
    if (!config.apiSecret) return next();
    const got = req.header("x-api-secret") || "";
    if (got !== config.apiSecret) {
      return res.status(401).json({ ok: false, error: "Unauthorized" });
    }
    return next();
  }

  app.get("/health", (_req, res) => {
    const stats = db.getExecutiveStats();
    res.json({
      ok: true,
      ccu: stats.ccu,
      activeServers: stats.activeServers,
      uptimeSec: Math.floor(process.uptime()),
      dashboardLastUpdatedAt: bot?.dashboardLastUpdatedAt || 0,
      dashboardLastError: bot?.dashboardLastError || "",
    });
  });

  app.post("/api/heartbeat", checkAuth, (req, res) => {
    try {
      const result = db.upsertHeartbeat(req.body || {});
      res.json({ ok: true, ccu: result.ccu, commands: result.commands });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post("/api/event", checkAuth, async (req, res) => {
    try {
      const { type, payload } = req.body || {};
      if (!type) return res.status(400).json({ ok: false, error: "Missing event type" });
      const result = db.recordEvent(type, payload || {});
      if (bot && typeof bot.handleTelemetryEvent === "function") {
        bot.handleTelemetryEvent(type, payload || {}, result).catch((err) => {
          console.warn("[BotAlert] Error handling event:", err.message);
        });
      }
      res.json({ ok: true, result });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  return app;
}

module.exports = createHttpServer;
