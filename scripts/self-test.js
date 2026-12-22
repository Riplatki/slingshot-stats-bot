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
        placeVersion: 42,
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
            deviceType: "Phone",
            screenRes: "844x390",
            clientFps: 45,
            pingMs: 92,
            memMb: 410,
            loadSec: 3.2,
            clientReady: true,
            lastBreadcrumb: "LaunchStarted",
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

    // Events endpoint: purchase, rare_pull, funnel_step, code_redeem, server_error, client_error, bug_report, softlock, quick-quit + rejoin-loop
    for (const ev of [
      { type: "funnel_step", payload: { userId: 101, step: 1, stepName: "Player Joined" } },
      { type: "funnel_step", payload: { userId: 101, step: 2, stepName: "First Launch" } },
      { type: "purchase", payload: { userId: 101, username: "BuilderOne", itemName: "DoubleCash", itemKind: "GamePass", robux: 399, sessionSec: 400, jobId: "job-alpha-1234" } },
      { type: "rare_pull", payload: { userId: 101, username: "BuilderOne", plantName: "Voidheart Rose", rarity: "Exotic", mutation: "Rainbow", sizeName: "Giant", oddsOneIn: 250000, biomeName: "Umbral Hollow", jobId: "job-alpha-1234" } },
      { type: "code_redeem", payload: { userId: 101, username: "BuilderOne", code: "RELEASE" } },
      { type: "server_error", payload: { message: "Test server error line 1", jobId: "job-alpha-1234", placeVersion: 42 } },
      { type: "client_error", payload: { userId: 101, username: "BuilderOne", message: "Test client error line 9", deviceType: "Phone", screenRes: "844x390", sampleContext: "@BuilderOne | Phone 844x390 | Biome #7", jobId: "job-alpha-1234", placeVersion: 42 } },
      { type: "bug_report", payload: { userId: 101, username: "BuilderOne", category: "Controls / Mobile UI", description: "Button feels small on phone", deviceType: "Phone", screenRes: "844x390", clientFps: 42, pingMs: 95, memMb: 420, sessionSec: 120, tutorialStep: 2, biomeIndex: 7, slingshotName: "Cedar Sling", fertilizerName: "Kelp Tonic", fenceLevel: 3, recentErrors: ["Test client error"], breadcrumbs: ["Joined", "ClientLoaded", "LaunchStarted"], jobId: "job-alpha-1234", placeVersion: 42 } },
      { type: "softlock", payload: { userId: 202, username: "StuckPlayer", kind: "LaunchStuck", detail: "Busy > 45s", deviceType: "Phone", screenRes: "844x390", sessionSec: 48, lastBreadcrumb: "LaunchStarted", jobId: "job-alpha-1234", placeVersion: 42 } },
      { type: "player_leave", payload: { userId: 202, username: "StuckPlayer", sessionSec: 25, deviceType: "Phone", screenRes: "844x390", clientReady: false, loadSec: 0, lastFps: 18, lastPingMs: 220, lastBreadcrumb: "Joining", hadError: true, jobId: "job-alpha-1234", placeVersion: 42 } },
    ]) {
      const r = await fetch(`${baseUrl}/api/event`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-secret": "test-secret-123" },
        body: JSON.stringify(ev),
      });
      assert.strictEqual(r.status, 200, `Event ${ev.type} failed`);
    }

    // Second join for StuckPlayer should detect rejoinLoop
    const rejoinRes = await fetch(`${baseUrl}/api/event`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-secret": "test-secret-123" },
      body: JSON.stringify({ type: "player_join", payload: { userId: 202, username: "StuckPlayer", displayName: "Stuck", jobId: "job-alpha-1234", placeVersion: 42 } }),
    });
    const rejoinJson = await rejoinRes.json();
    assert(rejoinJson.result.rejoinLoop && rejoinJson.result.rejoinLoop.attempts >= 2, "Expected rejoinLoop detection");

    // Premium ("Plus") join & leave payout checks (<40m = no payout, >=40m = >=10 Robux payout)
    const premShort = db.recordEvent("player_leave", { userId: 303, username: "PlusShort", sessionSec: 900, isPremium: true, deviceType: "PC", jobId: "job-alpha-1234" });
    assert.strictEqual(premShort.isPremium, true);
    assert.strictEqual(premShort.premiumPayout, null, "Expected no payout under 40 mins");

    const premLong = db.recordEvent("player_leave", { userId: 304, username: "PlusLong", sessionSec: 2700, isPremium: true, deviceType: "Phone", jobId: "job-alpha-1234" });
    assert.strictEqual(premLong.isPremium, true);
    assert(premLong.premiumPayout && premLong.premiumPayout.estimatedRobux >= 10, "Expected >= 10 Robux estimated payout for 45m Premium session");

    // Lag event ingestion, rate-limit, hotspot & stats
    const lag1 = db.recordEvent("lag_event", {
      userId: 101,
      username: "BuilderOne",
      severity: "lag_bomb",
      fps: 11,
      minFps: 5,
      maxStallMs: 920,
      durationSec: 4.5,
      spikeCount: 7,
      spikesPerMin: 14,
      memMb: 2100,
      pingMs: 85,
      deviceType: "Console",
      screenRes: "1920x1080",
      world: 2,
      area: "World2Portal",
      biome: "World 2 Portal",
      action: "Going to World 2",
      sessionSec: 420,
      lastBreadcrumb: "W2@415s",
      jobId: "job-alpha-1234",
      placeVersion: 42,
    });
    assert.strictEqual(lag1.shouldAlert, true, "First lag_bomb should alert");
    const lag2 = db.recordEvent("lag_event", {
      userId: 101,
      username: "BuilderOne",
      severity: "lag_bomb",
      fps: 14,
      minFps: 8,
      maxStallMs: 650,
      world: 2,
      area: "World2Portal",
      biome: "World 2 Portal",
      action: "Going to World 2",
      jobId: "job-alpha-1234",
    });
    assert.strictEqual(lag2.shouldAlert, false, "Duplicate lag_bomb inside cooldown should be rate-limited");
    const lag3 = db.recordEvent("lag_event", {
      userId: 202,
      username: "StuckPlayer",
      severity: "lag_spike",
      fps: 22,
      minFps: 14,
      maxStallMs: 320,
      spikeCount: 4,
      spikesPerMin: 9,
      world: 2,
      area: "World2Portal",
      biome: "World 2 Portal",
      action: "Going to World 2",
      jobId: "job-alpha-1234",
    });
    assert.strictEqual(lag3.recentAreaPlayers, 2, "Expected hotspot count of 2 distinct players");

    const updatedBug = db.updateBugReportStatus(1, "fixed", "Admin#0001");
    assert.strictEqual(updatedBug.status, "fixed", "Expected bug status update");

    // Verify all analytics & embed builders run cleanly
    assert(embeds.buildExecutiveEmbed(db.getExecutiveStats(), true));
    assert(embeds.buildServersOverviewEmbed(db.getActiveServers()));
    assert(embeds.buildServerDetailEmbed(db.getServerDetail("job-alpha-1234")));
    assert(embeds.buildPlayerEmbed(db.getPlayerProfile("BuilderOne")));
    assert(embeds.buildHealthEmbed(db.getSessionHealth()));
    assert(embeds.buildFunnelEmbed(db.getFunnelStats("Phone"), "Phone"));
    assert(embeds.buildRetentionEmbed(db.getRetentionStats()));
    assert(embeds.buildRevenueEmbed(db.getRevenueStats()));
    assert(embeds.buildProgressionEmbed(db.getProgressionStats()));
    assert(embeds.buildErrorsEmbed(db.getRecentErrors(8, "client"), "client"));
    assert(embeds.buildDevicesEmbed(db.getDeviceStats(86400)));
    assert(embeds.buildQuickQuitsEmbed(db.getQuickQuitAutopsy(86400)));
    assert(embeds.buildBugsListEmbed(db.getBugReports("all", 10), "all"));
    assert(embeds.buildBugTicketEmbed(updatedBug));
    assert(embeds.buildRejoinLoopEmbed({ username: "StuckPlayer", jobId: "job-alpha-1234", placeVersion: 42 }, rejoinJson.result.rejoinLoop));
    assert(embeds.buildSoftlockEmbed({ username: "StuckPlayer", kind: "LaunchStuck", deviceType: "Phone", screenRes: "844x390", sessionSec: 48, lastBreadcrumb: "LaunchStarted", jobId: "job-alpha-1234", placeVersion: 42 }));
    assert(embeds.buildPremiumPayoutEmbed({ username: "PlusLong", deviceType: "Phone", jobId: "job-alpha-1234" }, premLong.premiumPayout));
    assert(embeds.buildLagAlertEmbed({ username: "BuilderOne", severity: "lag_bomb", fps: 11, minFps: 5, maxStallMs: 920, durationSec: 4.5, spikeCount: 7, spikesPerMin: 14, memMb: 2100, pingMs: 85, deviceType: "Console", world: 2, area: "World2Portal", biome: "World 2 Portal", action: "Going to World 2", jobId: "job-alpha-1234", placeVersion: 42 }, lag3));
    assert(embeds.buildLagStatsEmbed(db.getLagStats(86400), "24h"));
    assert.strictEqual(commandsJson.length, 18, "Expected 18 slash commands");

    // Live Roblox Public API check
    const api = new RobloxApiClient(testConfig, db, () => {});
    const snap = await api.pollOnce();
    assert(snap && typeof snap.visits === "number", "Expected live Roblox API snapshot");
    assert(embeds.buildGrowthEmbed(db.getGrowthVelocity()));

    console.log(`ALL SELF-TESTS PASSED! (17 slash commands, HTTP auth/heartbeat/events, devices/quits/bugs/rejoin-loop, SQLite analytics, live Roblox API visits=${snap.visits})`);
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
