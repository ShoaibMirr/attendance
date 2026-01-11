import "dotenv/config";
import express from "express";
import {
  Client,
  GatewayIntentBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} from "discord.js";

const app = express();
app.use(express.json());

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
});

client.once("ready", () => {
  console.log(`✅ Logged in as ${client.user.tag}`);
});

app.get("/", (req, res) => res.send("OK"));

// n8n will call this
app.post("/send", async (req, res) => {
  try {
    const { threadId, type } = req.body;

    if (!threadId || !type) {
      return res.status(400).json({ ok: false, error: "threadId and type required" });
    }
    if (!["checkin", "checkout"].includes(type)) {
      return res.status(400).json({ ok: false, error: "type must be checkin/checkout" });
    }

    const thread = await client.channels.fetch(threadId);

    const label = type === "checkout" ? "Check Out" : "Check In";
    const customId = `att_${type}_${threadId}`;

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(customId)
        .setLabel(label)
        .setStyle(type === "checkout" ? ButtonStyle.Danger : ButtonStyle.Success)
    );

    await thread.send({
      content: `⏰ Attendance Reminder: Click ${label}`,
      components: [row],
      allowedMentions: { parse: [] },
    });

    return res.json({ ok: true });
  } catch (e) {
    console.error("SEND ERROR:", e);
    return res.status(500).json({ ok: false, error: e.message });
  }
});

// remove ALL reminder messages (checkin + checkout) so only records remain
async function cleanupAllReminders(thread) {
  const msgs = await thread.messages.fetch({ limit: 100 });

  for (const [, msg] of msgs) {
    if (!msg.author?.bot) continue;

    const isReminder = typeof msg.content === "string" && msg.content.startsWith("⏰ Attendance Reminder:");
    const hasButtons = msg.components && msg.components.length > 0;

    if (isReminder && hasButtons) {
      try {
        await msg.delete();
      } catch (err) {
        // fallback: at least remove UI
        try {
          await msg.edit({ content: "", components: [] });
        } catch {}
      }
    }
  }
}

client.on("interactionCreate", async (interaction) => {
  try {
    if (!interaction.isButton()) return;

    const [prefix, type] = interaction.customId.split("_");
    if (prefix !== "att") return;

    const thread = interaction.channel;
    const user = interaction.user;

    const now = new Date().toLocaleString("en-PK", { timeZone: "Asia/Karachi" });

    const recordMsg =
      type === "checkout"
        ? `🟦 **${user.username}** checked out at **${now}**`
        : `✅ **${user.username}** checked in at **${now}**`;

    // 1) ACK fast (no "Recorded" message)
    await interaction.deferUpdate();

    // 2) Delete the clicked reminder message (button + reminder gone)
    try {
      await interaction.message.delete();
    } catch (err) {
      // if delete fails, replace same message as record
      try {
        await interaction.message.edit({ content: "", components: [] });
      } catch {}
    }

    // 3) Send ONLY record line
    await thread.send({ content: recordMsg, allowedMentions: { parse: [] } });

    // 4) (Optional) remove any other pending reminders so ONLY records remain
    await cleanupAllReminders(thread);

  } catch (e) {
    console.error("INTERACTION ERROR:", e);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));

client.login(process.env.DISCORD_TOKEN);
