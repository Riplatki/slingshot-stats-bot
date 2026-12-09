const { REST, Routes } = require("discord.js");
const config = require("./config");
const { commandsJson } = require("./commands");

async function main() {
  if (!config.discordToken || !config.clientId) {
    console.error("Missing DISCORD_TOKEN or DISCORD_CLIENT_ID in .env");
    process.exit(1);
  }
  const rest = new REST({ version: "10" }).setToken(config.discordToken);
  if (config.guildId) {
    console.log(`Registering ${commandsJson.length} guild commands to ${config.guildId}...`);
    await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), { body: commandsJson });
    console.log("Guild commands registered immediately!");
  } else {
    console.log(`Registering ${commandsJson.length} global commands...`);
    await rest.put(Routes.applicationCommands(config.clientId), { body: commandsJson });
    console.log("Global commands registered (may take up to 1 hour to appear across Discord).");
  }
}

main().catch((err) => {
  console.error("Failed to deploy commands:", err);
  process.exit(1);
});
