const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");

const TelemetryDB = require("../src/db");
const createHttpServer = require("../src/httpServer");
const RobloxApiClient = require("../src/robloxApi");
const { commandsJson } = require("../src/commands");
const embeds = require("../src/embeds");

async function run() {
  const tmpDb = path.join(os.tmpdir(), `slingshot_test_${Date.now()}.sqlite`);
  const db = new TelemetryDB(tmpDb);

  const testConfig = {
    apiSecret: "test-secret-123",
    universeId: "10780934155",
    placeId: "82842620795855",
    openCloudKey: "",
    channels: {},
    resolveChannel: () => "",
  };

  // 1. Test command queuing + heartbeat ingestion + command delivery
  const cmdId = db.queueCommand("announce", { message: "Hello Players!", color: "#FFD166" }, "Admin#0001");
  assert(cmdId > 0, "Command ID should be positive");

  const app = createHttpServer(testConfig, db, null);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Unauthorized heartbeat should return 401
    const unauth = await fetch(`${baseUrl}/api/heartbeat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jobId: "job-1" }),
    });
    assert.strictEqual(unauth.status, 401, "Expected 401 without x-api-secret");

    // Authorized heartbeat should return 200 and deliver queued command once
    const hb1 = await fetch(`${baseUrl}/api/heartbeat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-secret": "test-secret-123" },
      body: JSON.stringify({
        jobId: "job-alpha-1234",
        placeId: 82842620795855,
        serverCreatedAt: Math.floor(Date.now() / 1000) - 320,
        maxPlayers: 12,
        fps: 59.8,
        weather: "Starfall",
        activeBoosts: { Luck: 2 },
        players: [
          {
            userId: 101,
            username: "BuilderOne",
            displayName: "Builder",
            sessionSec: 420,
            lifetimePlaytimeSec: 3600,
            isNew: false,
            throwLevel: 12,
            highestBiome: 7,
            slingshotId: 8,
            slingshotName: "Cedar Sling",
            fertilizerId: 6,
            fertilizerName: "Kelp Tonic",
            fenceLevel: 3,
            placedCount: 15,
            incomePerSec: 125000,
            cash: 9000000,
            dailyStreak: 4,
            redeemedCodesCount: 2,
            accountAge: 500,
            hasVerifiedBadge: false,
          },
        ],
      }),
    });
    assert.strictEqual(hb1.status, 200, "Expected 200 on valid heartbeat");
    const hb1Json = await hb1.json();
    assert.strictEqual(hb1Json.ccu, 1);
    assert.strictEqual(hb1Json.commands.length, 1);
    assert.strictEqual(hb1Json.commands[0].type, "announce");

    // Second heartbeat from same server should NOT re-deliver same command
    const hb2 = await fetch(`${baseUrl}/api/heartbeat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-secret": "test-secret-123" },
      body: JSON.stringify({ jobId: "job-alpha-1234", players: [] }),
    });
    const hb2Json = await hb2.json();
    assert.strictEqual(hb2Json.commands.length, 0);

    // Events endpoint: purchase, rare_pull, funnel_step, code_redeem, server_error
    for (const ev of [
      { type: "funnel_step", payload: { userId: 101, step: 1, stepName: "Player Joined" } },
      { type: "funnel_step", payload: { userId: 101, step: 2, stepName: "First Launch" } },
      { type: "purchase", payload: { userId: 101, username: "BuilderOne", itemName: "DoubleCash", itemKind: "GamePass", robux: 399, sessionSec: 400, jobId: "job-alpha-1234" } },
      { type: "rare_pull", payload: { userId: 101, username: "BuilderOne", plantName: "Voidheart Rose", rarity: "Exotic", mutation: "Rainbow", sizeName: "Giant", oddsOneIn: 250000, biomeName: "Umbral Hollow", jobId: "job-alpha-1234" } },
      { type: "code_redeem", payload: { userId: 101, username: "BuilderOne", code: "RELEASE" } },
      { type: "server_error", payload: { message: "Test error line 1", jobId: "job-alpha-1234" } },
    ]) {
      const r = await fetch(`${baseUrl}/api/event`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-secret": "test-secret-123" },
        body: JSON.stringify(ev),
      });
      assert.strictEqual(r.status, 200, `Event ${ev.type} failed`);
    }

    // Verify all analytics & embed builders run cleanly
    assert(embeds.buildExecutiveEmbed(db.getExecutiveStats(), true));
    assert(embeds.buildServersOverviewEmbed(db.getActiveServers()));
    assert(embeds.buildServerDetailEmbed(db.getServerDetail("job-alpha-1234")));
    assert(embeds.buildPlayerEmbed(db.getPlayerProfile("BuilderOne")));
    assert(embeds.buildHealthEmbed(db.getSessionHealth()));
    assert(embeds.buildFunnelEmbed(db.getFunnelStats()));
    assert(embeds.buildRetentionEmbed(db.getRetentionStats()));
    assert(embeds.buildRevenueEmbed(db.getRevenueStats()));
    assert(embeds.buildProgressionEmbed(db.getProgressionStats()));
    assert(embeds.buildErrorsEmbed(db.getRecentErrors()));
    assert.strictEqual(commandsJson.length, 14, "Expected 14 slash commands");

    // Live Roblox Public API check
    const api = new RobloxApiClient(testConfig, db, () => {});
    const snap = await api.pollOnce();
    assert(snap && typeof snap.visits === "number", "Expected live Roblox API snapshot");
    assert(embeds.buildGrowthEmbed(db.getGrowthVelocity()));

    console.log(`ALL SELF-TESTS PASSED! (14 slash commands, HTTP auth/heartbeat/events, SQLite analytics, live Roblox API visits=${snap.visits})`);
  } finally {
    server.close();
    db.db.close();
    for (const ext of ["", "-wal", "-shm"]) {
      const f = tmpDb + ext;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }
}

run().catch((err) => {
  console.error("SELF-TEST FAILED:", err);
  process.exit(1);
});
