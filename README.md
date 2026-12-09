# Slingshot Fertilizer For Plants! — Live Stats & Live-Ops Discord Bot

Real-time Discord analytics, live server/player inspector, Roblox algorithm health radar, and 2-way Live-Ops controller for **Slingshot Fertilizer For Plants!** (`PlaceId: 82842620795855`, `UniverseId: 10780934155`).

## 1. Setup Discord Bot
1. Go to the [Discord Developer Portal](https://discord.com/developers/applications) → **New Application** → **Bot** → **Reset Token** and copy your Bot Token.
2. Copy **Application ID** (`DISCORD_CLIENT_ID`) from **General Information**.
3. Invite the bot to your Discord server under **OAuth2 → URL Generator** with scopes `bot` + `applications.commands` and permissions: `Send Messages`, `Embed Links`, `Manage Messages` (for pinning dashboard), `Read Message History`.
4. Copy `.env.example` to `.env` and fill in:
   - `DISCORD_TOKEN`
   - `DISCORD_CLIENT_ID`
   - `DISCORD_GUILD_ID` *(right-click your Discord server → Copy Server ID for instant slash commands)*
   - `API_SECRET` *(any long random password)*
   - Channel IDs (`DASHBOARD_CHANNEL_ID`, `ALERTS_CHANNEL_ID`, and optional `PURCHASES_CHANNEL_ID`, `PULLS_CHANNEL_ID`, `BUG_ALERTS_CHANNEL_ID`, `SERVER_LOGS_CHANNEL_ID`).

## 2. Install, Register Commands & Start
```powershell
npm install
npm run deploy-commands
npm start
```
Then run `/setup-dashboard` in your `#live-dashboard` Discord channel to pin the auto-updating live stats embed!

## 3. Connect Roblox Studio (`DiscordTelemetryService`)
1. In Roblox Studio → **Game Settings → Security**, enable **Allow HTTP Requests**.
2. Open `ServerScriptService.Server.DiscordTelemetryService` and set:
   - `EndpointUrl = "https://your-bot-host.example.com"` *(or your `http://localhost:3000` / ngrok / Railway / Render URL)*
   - `ApiSecret = "<same API_SECRET as .env>"`
   - Set `SendInStudio = true` if you want to test telemetry from Studio Play Solo.
3. *(Optional)* Add `ROBLOX_OPEN_CLOUD_KEY` to `.env` for instant global `/announce`, `/event`, and `/kick` delivery via MessagingService (without it, commands still auto-deliver within ~30s via HTTP heartbeat).

## 4. Deploy 24/7 (Railway / Render / VPS)
- Push this folder (`slingshot-stats-bot`) to a private GitHub repo and deploy on **Railway** or **Render** (includes `Dockerfile` and `Procfile`).
- Set the environment variables from `.env` in your host's dashboard and copy your public `https://...` URL into `DiscordTelemetryService`.
