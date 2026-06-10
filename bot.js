// ============================================================
//  COMPLETE DISCORD BOT - bot.js
//  Requires: discord.js v14
//  Install:  npm install
//  Run:      node bot.js
// ============================================================

const http = require("http");
const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  SlashCommandBuilder,
  REST,
  Routes,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ChannelType,
  AttachmentBuilder,
} = require("discord.js");

// ──────────────────────────────────────────────
//  CONFIG - use environment variables in production
//  Set `BOT_TOKEN`, `CLIENT_ID`, `STAFF_ROLE_ID`, `GUILD_ID` in your host.
//  For Render: set them in the service Environment section.
// ──────────────────────────────────────────────
const CONFIG = {
  TOKEN: process.env.BOT_TOKEN || "",
  CLIENT_ID: process.env.CLIENT_ID || "",
  STAFF_ROLE_ID: process.env.STAFF_ROLE_ID || "",
  GUILD_ID: process.env.GUILD_ID || "",
};

// ──────────────────────────────────────────────
//  IN-MEMORY STORAGE  (replace with a DB for production)
// ──────────────────────────────────────────────
const store = {
  legitChecks: new Map(),
  websiteUrl: null,
  tickets: new Map(),
  giveaways: new Map(),
  transcripts: null,
  shopName: null,
};

// ──────────────────────────────────────────────
//  CLIENT
// ──────────────────────────────────────────────
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMessageReactions,
  ],
  partials: [Partials.Channel, Partials.Message, Partials.Reaction],
});

// ──────────────────────────────────────────────
//  HELPER: check staff role
// ──────────────────────────────────────────────
function isStaff(member) {
  return (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.roles.cache.has(CONFIG.STAFF_ROLE_ID)
  );
}

// ──────────────────────────────────────────────
//  SLASH COMMANDS
// ──────────────────────────────────────────────
const commands = [
  new SlashCommandBuilder()
    .setName("legitcheck")
    .setDescription("Create a legit check message (staff only)")
    .addStringOption((o) => o.setName("item").setDescription("Item name").setRequired(true)),

  new SlashCommandBuilder()
    .setName("websiteset")
    .setDescription("Set the shop website (staff only)")
    .addStringOption((o) => o.setName("website").setDescription("Website URL").setRequired(true)),

  new SlashCommandBuilder()
    .setName("restock")
    .setDescription("Announce a restock (staff only)")
    .addStringOption((o) => o.setName("item").setDescription("Item name").setRequired(true))
    .addIntegerOption((o) => o.setName("hoeveel").setDescription("Quantity in stock").setRequired(true)),

  new SlashCommandBuilder()
    .setName("ticketpanel")
    .setDescription("Create the ticket panel (staff only)")
    .addStringOption((o) => o.setName("shopnaam").setDescription("Shop name").setRequired(true))
    .addChannelOption((o) => o.setName("transcripts").setDescription("Channel for transcript logs").setRequired(true)),

  new SlashCommandBuilder()
    .setName("gcreate")
    .setDescription("Create a giveaway (staff only)")
    .addStringOption((o) => o.setName("prijs").setDescription("What is the prize?").setRequired(true))
    .addStringOption((o) => o.setName("duur").setDescription("Duration (e.g. 10m, 1h, 1d)").setRequired(true))
    .addIntegerOption((o) => o.setName("winnaars").setDescription("Number of winners").setRequired(true)),

  new SlashCommandBuilder()
    .setName("gend")
    .setDescription("End a giveaway now (staff only)")
    .addStringOption((o) => o.setName("message_id").setDescription("Message ID of the giveaway").setRequired(true)),

  new SlashCommandBuilder()
    .setName("greroll")
    .setDescription("Reroll a giveaway winner (staff only)")
    .addStringOption((o) => o.setName("message_id").setDescription("Message ID of the giveaway").setRequired(true)),
].map((c) => c.toJSON());

// ──────────────────────────────────────────────
//  REGISTER SLASH COMMANDS
// ──────────────────────────────────────────────
async function registerCommands() {
  if (!CONFIG.TOKEN || !CONFIG.CLIENT_ID || !CONFIG.GUILD_ID) {
    console.warn("Skipping command registration: missing environment variables.");
    return;
  }
  const rest = new REST({ version: "10" }).setToken(CONFIG.TOKEN);
  try {
    console.log("Registering slash commands...");
    await rest.put(Routes.applicationGuildCommands(CONFIG.CLIENT_ID, CONFIG.GUILD_ID), {
      body: commands,
    });
    console.log("Slash commands registered!");
  } catch (err) {
    console.error("Error registering commands:", err);
  }
}

// ──────────────────────────────────────────────
//  DURATION PARSER (10m / 1h / 1d → ms)
// ──────────────────────────────────────────────
function parseDuration(str) {
  const match = str.match(/^(\d+)(m|h|d)$/i);
  if (!match) return null;
  const val = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === "m") return val * 60_000;
  if (unit === "h") return val * 3_600_000;
  if (unit === "d") return val * 86_400_000;
  return null;
}

function formatDuration(ms) {
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

// ──────────────────────────────────────────────
//  LEGIT CHECK EMBED BUILDER
// ──────────────────────────────────────────────
function buildLegitEmbed(item, legitCount) {
  return new EmbedBuilder()
    .setTitle("🔍 Legit Check")
    .setDescription(
      `**Item:** ${item}\n\n` +
        `✅ **${legitCount} ${legitCount === 1 ? "person" : "people"} marked this as legit**\n\n` +
        `Click ✅ if you think it's legit.\nClick ❌ if you think it's not (evidence required).`
    )
    .setColor(legitCount > 0 ? 0x57f287 : 0x5865f2)
    .setTimestamp()
    .setFooter({ text: "Legit Check System" });
}

// ──────────────────────────────────────────────
//  CLIENT READY
// ──────────────────────────────────────────────
client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag}`);
  await registerCommands();
  checkGiveaways();
});

// ──────────────────────────────────────────────
//  SIMPLE HEALTH ENDPOINT for Render / UptimeRobot
// ──────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
const server = http.createServer((req, res) => {
  if (req.url === "/" || req.url === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("ok");
    return;
  }
  res.writeHead(404);
  res.end();
});
server.listen(PORT, () => console.log(`Health server listening on port ${PORT}`));

// ──────────────────────────────────────────────
//  INTERACTION HANDLER (slash commands, buttons, modals)
// ──────────────────────────────────────────────
client.on("interactionCreate", async (interaction) => {
  if (interaction.isChatInputCommand()) {
    const { commandName, member, guild, channel } = interaction;

    if (!isStaff(member)) {
      return interaction.reply({ content: "❌ You do not have permission to use this command.", ephemeral: true });
    }

    if (commandName === "legitcheck") {
      const item = interaction.options.getString("item");
      const embed = buildLegitEmbed(item, 0);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("legit_yes").setLabel("✅ Legit").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("legit_no").setLabel("❌ Not Legit").setStyle(ButtonStyle.Danger)
      );
      await interaction.reply({ content: "✅ Legit check posted!", ephemeral: true });
      const msg = await channel.send({ embeds: [embed], components: [row] });
      store.legitChecks.set(msg.id, { item, legitVoters: [], notLegitUsers: [] });
    }

    if (commandName === "websiteset") {
      const url = interaction.options.getString("website");
      const embed = new EmbedBuilder()
        .setTitle("🛒 Our Shop")
        .setDescription(`Visit our shop to order!\n\n🔗 **[Click here to buy](${url})**\n\n` + 
          `> Secure payments • Fast shipping • Top quality`)
        .setColor(0xfee75c)
        .setTimestamp()
        .setFooter({ text: "Shop" });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setLabel("🌐 Visit shop").setStyle(ButtonStyle.Link).setURL(url)
      );

      await interaction.reply({ content: "✅ Website set!", ephemeral: true });
      const msg = await channel.send({ embeds: [embed], components: [row] });
      store.websiteUrl = { url, channelId: channel.id, messageId: msg.id };
    }

    if (commandName === "restock") {
      const item = interaction.options.getString("item");
      const hoeveel = interaction.options.getInteger("hoeveel");

      let websiteLink = "Not set – use `/websiteset`";
      if (store.websiteUrl) {
        const wsCh = guild.channels.cache.get(store.websiteUrl.channelId);
        websiteLink = wsCh
          ? `[Order here](${store.websiteUrl.url}) • see <#${store.websiteUrl.channelId}>`
          : store.websiteUrl.url;
      }

      const embed = new EmbedBuilder()
        .setTitle("📦 RESTOCK!")
        .setDescription(`**${item}** is back in stock!\n\n` +
          `🔢 **Available:** ${hoeveel} pcs\n` +
          `🛒 **Order:** ${websiteLink}\n\n` +
          `⚡ While stocks last!`)
        .setColor(0xed4245)
        .setTimestamp()
        .setFooter({ text: "Restock Notification" });

      const row = store.websiteUrl
        ? new ActionRowBuilder().addComponents(
            new ButtonBuilder().setLabel("🛒 Buy now").setStyle(ButtonStyle.Link).setURL(store.websiteUrl.url)
          )
        : null;

      await interaction.reply({ content: "✅ Restock posted!", ephemeral: true });
      await channel.send({ embeds: [embed], components: row ? [row] : [] });
    }

    if (commandName === "ticketpanel") {
      const shopnaam = interaction.options.getString("shopnaam");
      const transcriptChannel = interaction.options.getChannel("transcripts");

      store.shopName = shopnaam;
      store.transcripts = transcriptChannel.id;

      const embed = new EmbedBuilder()
        .setTitle(`🎫 ${shopnaam} – Support`)
        .setDescription("Create a ticket for help!\n\n" +
          "📦 **Payment Support** – Help with payments\n" +
          "💬 **Regular Support** – General questions\n\n" +
          "Choose a category below.")
        .setColor(0x5865f2)
        .setTimestamp()
        .setFooter({ text: `${shopnaam} Ticket System` });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("ticket_payment").setLabel("💳 Payment Support").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("ticket_support").setLabel("💬 Regular Support").setStyle(ButtonStyle.Secondary)
      );

      await interaction.reply({ content: "✅ Ticket panel posted!", ephemeral: true });
      await channel.send({ embeds: [embed], components: [row] });
    }

    if (commandName === "gcreate") {
      const prize = interaction.options.getString("prijs");
      const duurStr = interaction.options.getString("duur");
      const winnersCount = interaction.options.getInteger("winnaars");
      const ms = parseDuration(duurStr);

      if (!ms) {
        return interaction.reply({ content: "❌ Invalid duration. Use e.g. `10m`, `1h`, `2d`.", ephemeral: true });
      }

      const endTime = Date.now() + ms;
      const embed = new EmbedBuilder()
        .setTitle("🎉 GIVEAWAY 🎉")
        .setDescription(`**Prize:** ${prize}\n` +
          `**Winners:** ${winnersCount}\n` +
          `**Ends:** <t:${Math.floor(endTime / 1000)}:R>\n\n` +
          `Click 🎉 to enter!`)
        .setColor(0xfee75c)
        .setTimestamp(endTime)
        .setFooter({ text: `${winnersCount} winner(s) • Ends` });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("giveaway_enter").setLabel("🎉 Enter").setStyle(ButtonStyle.Success)
      );

      await interaction.reply({ content: "✅ Giveaway started!", ephemeral: true });
      const msg = await channel.send({ embeds: [embed], components: [row] });

      store.giveaways.set(msg.id, { prize, winnersCount, endTime, entries: new Set(), channelId: channel.id, ended: false });

      setTimeout(() => endGiveaway(msg.id, guild), ms);
    }

    if (commandName === "gend") {
      const msgId = interaction.options.getString("message_id");
      if (!store.giveaways.has(msgId)) {
        return interaction.reply({ content: "❌ Giveaway not found.", ephemeral: true });
      }
      await endGiveaway(msgId, guild);
      interaction.reply({ content: "✅ Giveaway ended!", ephemeral: true });
    }

    if (commandName === "greroll") {
      const msgId = interaction.options.getString("message_id");
      const gw = store.giveaways.get(msgId);
      if (!gw || !gw.ended) {
        return interaction.reply({ content: "❌ Giveaway not found or not ended yet.", ephemeral: true });
      }
      const entries = [...gw.entries];
      if (entries.length === 0) {
        return interaction.reply({ content: "❌ No entries.", ephemeral: true });
      }
      const winner = entries[Math.floor(Math.random() * entries.length)];
      const ch = guild.channels.cache.get(gw.channelId);
      if (ch) ch.send(`🎉 New winner via reroll: <@${winner}>! Congratulations!`);
      interaction.reply({ content: `✅ New winner: <@${winner}>`, ephemeral: true });
    }
  }

  if (interaction.isButton()) {
    const { customId, user, guild, message, channel, member } = interaction;

    if (customId === "legit_yes" || customId === "legit_no") {
      const data = store.legitChecks.get(message.id);
      if (!data) return interaction.reply({ content: "❌ Data not found.", ephemeral: true });

      if (customId === "legit_yes") {
        if (data.legitVoters.includes(user.id)) {
          data.legitVoters = data.legitVoters.filter((id) => id !== user.id);
          await interaction.reply({ content: "✅ Vote removed.", ephemeral: true });
        } else {
          data.legitVoters.push(user.id);
          await interaction.reply({ content: "✅ You voted: **Legit**!", ephemeral: true });
        }
        const newEmbed = buildLegitEmbed(data.item, data.legitVoters.length);
        await message.edit({ embeds: [newEmbed] });
      }

      if (customId === "legit_no") {
        if (data.notLegitUsers.includes(user.id)) {
          return interaction.reply({ content: "⚠️ You already reported not-legit.", ephemeral: true });
        }
        data.notLegitUsers.push(user.id);

        try {
          const dmEmbed = new EmbedBuilder()
            .setTitle("⚠️ Evidence Required")
            .setDescription(`You clicked **Not Legit** on item: **${data.item}**\n\n` +
              `Please send your evidence here in this DM (screenshot, video, etc.).\n` +
              `If you have no evidence, this may result in a ban.`)
            .setColor(0xed4245);

          const dmRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`proof_submit_${message.id}`).setLabel("📎 I have evidence").setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId(`proof_none_${message.id}`).setLabel("❌ I have no evidence").setStyle(ButtonStyle.Danger)
          );

          const dm = await user.createDM();
          await dm.send({ embeds: [dmEmbed], components: [dmRow] });
          await interaction.reply({ content: "⚠️ You reported Not-Legit. Check your DMs for further instructions.", ephemeral: true });
        } catch {
          await interaction.reply({ content: "❌ Could not DM you. Check your privacy settings.", ephemeral: true });
        }
      }
      return;
    }

    if (customId.startsWith("proof_none_")) {
      const msgId = customId.replace("proof_none_", "");
      const data = store.legitChecks.get(msgId);
      if (!data) return interaction.reply({ content: "❌ Data not found.", ephemeral: true });

      try {
        const guilds = [...client.guilds.cache.values()];
        for (const g of guilds) {
          const target = await g.members.fetch(user.id).catch(() => null);
          if (target) {
            await target.ban({ reason: `No evidence for not-legit claim on item: ${data.item}` });
          }
        }
        await interaction.reply({ content: "🔨 The user has been banned for providing no evidence.", ephemeral: false });
      } catch (e) {
        await interaction.reply({ content: "⚠️ Ban failed. Possibly missing permissions.", ephemeral: true });
      }
      return;
    }

    if (customId.startsWith("proof_submit_")) {
      await interaction.reply({ content: "✅ Send your evidence (screenshot/video) in this DM. Staff will review it.", ephemeral: false });
      return;
    }

    if (customId === "ticket_payment" || customId === "ticket_support") {
      const category = customId === "ticket_payment" ? "Payment Support" : "Regular Support";
      await createTicket(interaction, guild, user, category);
      return;
    }

    if (customId === "ticket_claim") {
      const ticket = store.tickets.get(channel.id);
      if (!ticket) return;
      if (!isStaff(member)) {
        return interaction.reply({ content: "❌ Only staff can claim.", ephemeral: true });
      }
      ticket.claimed = user.id;
      await interaction.reply({ content: `✅ Ticket claimed by <@${user.id}>` });
      return;
    }

    if (customId === "ticket_close") {
      await closeTicket(interaction, guild, channel, null);
      return;
    }

    if (customId === "ticket_close_reason") {
      const modal = new ModalBuilder().setCustomId("modal_close_reason").setTitle("Close Ticket with Reason");
      const input = new TextInputBuilder().setCustomId("close_reason").setLabel("Reason for closing").setStyle(TextInputStyle.Paragraph).setRequired(true);
      modal.addComponents(new ActionRowBuilder().addComponents(input));
      await interaction.showModal(modal);
      return;
    }

    if (customId === "ticket_fastanswer") {
      const modal = new ModalBuilder().setCustomId("modal_fastanswer").setTitle("Fast Answer");
      const input = new TextInputBuilder().setCustomId("fast_text").setLabel("Send a quick reply").setStyle(TextInputStyle.Paragraph).setRequired(true);
      modal.addComponents(new ActionRowBuilder().addComponents(input));
      await interaction.showModal(modal);
      return;
    }

    if (customId === "giveaway_enter") {
      const gw = store.giveaways.get(message.id);
      if (!gw) return interaction.reply({ content: "❌ Giveaway not found.", ephemeral: true });
      if (gw.ended) return interaction.reply({ content: "❌ Giveaway has already ended!", ephemeral: true });

      if (gw.entries.has(user.id)) {
        gw.entries.delete(user.id);
        return interaction.reply({ content: "✅ You have been removed from the giveaway.", ephemeral: true });
      } else {
        gw.entries.add(user.id);
        return interaction.reply({ content: `🎉 You entered! **${gw.entries.size}** participants so far.`, ephemeral: true });
      }
    }

    if (customId === "ticket_reopen_dm") {
      await interaction.reply({ content: "This button is disabled outside of the server.", ephemeral: true });
      return;
    }
  }

  if (interaction.isModalSubmit()) {
    if (interaction.customId === "modal_close_reason") {
      const reason = interaction.fields.getTextInputValue("close_reason");
      await closeTicket(interaction, interaction.guild, interaction.channel, reason);
      return;
    }

    if (interaction.customId === "modal_fastanswer") {
      const text = interaction.fields.getTextInputValue("fast_text");
      await interaction.reply({ content: `📢 **Fast Answer:** ${text}` });
      return;
    }
  }
});

// ──────────────────────────────────────────────
//  CREATE TICKET
// ──────────────────────────────────────────────
async function createTicket(interaction, guild, user, category) {
  const existing = [...store.tickets.entries()].find(([, t]) => t.userId === user.id);
  if (existing) {
    return interaction.reply({ content: `❌ You already have an open ticket: <#${existing[0]}>`, ephemeral: true });
  }

  const ticketChannel = await guild.channels.create({
    name: `ticket-${user.username.toLowerCase().replace(/[^a-z0-9]/g, "")}`,
    type: ChannelType.GuildText,
    permissionOverwrites: [
      { id: guild.roles.everyone, deny: [PermissionFlagsBits.ViewChannel] },
      { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
      { id: CONFIG.STAFF_ROLE_ID, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
    ],
  });

  store.tickets.set(ticketChannel.id, { userId: user.id, claimed: null, shopName: store.shopName || "Shop", category });

  const embed = new EmbedBuilder()
    .setTitle(`🎫 ${category}`)
    .setDescription(`Welcome <@${user.id}>!\n\n` +
      `**Category:** ${category}\n` +
      `**Shop:** ${store.shopName || "Shop"}\n\n` +
      `Describe your issue and wait for a staff member.\n` +
      `Use the buttons below for ticket options.`)
    .setColor(0x5865f2)
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket_claim").setLabel("📌 Claim").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("ticket_close").setLabel("🔒 Close").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("ticket_close_reason").setLabel("📝 Close with Reason").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("ticket_fastanswer").setLabel("⚡ Fast Answer").setStyle(ButtonStyle.Success)
  );

  await ticketChannel.send({ embeds: [embed], components: [row] });
  await interaction.reply({ content: `✅ Your ticket has been created: <#${ticketChannel.id}>`, ephemeral: true });
}

// ──────────────────────────────────────────────
//  CLOSE TICKET
// ──────────────────────────────────────────────
async function closeTicket(interaction, guild, channel, reason) {
  const ticket = store.tickets.get(channel.id);
  if (!ticket) {
    return interaction.reply({ content: "❌ This is not a ticket channel.", ephemeral: true });
  }

  await interaction.deferReply();

  const messages = await channel.messages.fetch({ limit: 100 });
  const transcript = [...messages.values()]
    .reverse()
    .map((m) => `[${new Date(m.createdTimestamp).toLocaleString("en-US")}] ${m.author.tag}: ${m.content}`)
    .join("\n");

  if (store.transcripts) {
    const transcriptCh = guild.channels.cache.get(store.transcripts);
    if (transcriptCh) {
      const embed = new EmbedBuilder()
        .setTitle(`📋 Transcript – ${channel.name}`)
        .setDescription(`**User:** <@${ticket.userId}>\n` +
          `**Category:** ${ticket.category}\n` +
          `**Claimed by:** ${ticket.claimed ? `<@${ticket.claimed}>` : "Nobody"}\n` +
          (reason ? `**Reason:** ${reason}\n` : "") +
          `**Messages:** ${messages.size}`)
        .setColor(0x5865f2)
        .setTimestamp();

      const buf = Buffer.from(transcript, "utf-8");
      const attachment = new AttachmentBuilder(buf, { name: `${channel.name}.txt` });
      await transcriptCh.send({ embeds: [embed], files: [attachment] });
    }
  }

  try {
    const ticketUser = await guild.members.fetch(ticket.userId);
    const dmEmbed = new EmbedBuilder()
      .setTitle("🔒 Ticket Closed")
      .setDescription(`Your ticket **${channel.name}** has been closed.\n` + (reason ? `**Reason:** ${reason}\n\n` : "\n") + `If you still have a question, open a new ticket!`)
      .setColor(0xed4245)
      .setTimestamp();

    await ticketUser.user.send({ embeds: [dmEmbed] }).catch(() => {});
  } catch {}

  store.tickets.delete(channel.id);

  await interaction.editReply({ content: "🔒 Closing ticket..." });
  setTimeout(() => channel.delete().catch(() => {}), 3000);
}

// ──────────────────────────────────────────────
//  END GIVEAWAY
// ──────────────────────────────────────────────
async function endGiveaway(msgId, guild) {
  const gw = store.giveaways.get(msgId);
  if (!gw || gw.ended) return;
  gw.ended = true;

  const channel = guild.channels.cache.get(gw.channelId);
  if (!channel) return;

  const entries = [...gw.entries];
  if (entries.length === 0) {
    const embed = new EmbedBuilder().setTitle("🎉 GIVEAWAY ENDED").setDescription(`**Prize:** ${gw.prize}\n\n❌ No participants – no winner.`).setColor(0x95a5a6).setTimestamp();
    return channel.send({ embeds: [embed] });
  }

  const shuffled = entries.sort(() => Math.random() - 0.5);
  const winners = shuffled.slice(0, Math.min(gw.winnersCount, entries.length));
  const winnerMentions = winners.map((id) => `<@${id}>`).join(", ");

  const embed = new EmbedBuilder()
    .setTitle("🎉 GIVEAWAY ENDED")
    .setDescription(`**Prize:** ${gw.prize}\n` + `**Winner(s):** ${winnerMentions}\n\n` + `Congratulations! 🎊`)
    .setColor(0x57f287)
    .setTimestamp();

  await channel.send({ content: `🎉 ${winnerMentions}`, embeds: [embed] });

  for (const winnerId of winners) {
    try {
      const member = await guild.members.fetch(winnerId);
      await member.user.send(`🎉 You won a giveaway in **${guild.name}**!\n**Prize:** ${gw.prize}\nContact staff to claim your prize!`);
    } catch {}
  }

  try {
    const msg = await channel.messages.fetch(msgId);
    const disabledRow = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("giveaway_enter").setLabel("🎉 Giveaway Ended").setStyle(ButtonStyle.Secondary).setDisabled(true));
    await msg.edit({ components: [disabledRow] });
  } catch {}
}

// ──────────────────────────────────────────────
//  CHECK GIVEAWAYS ON RESTART
// ──────────────────────────────────────────────
function checkGiveaways() {
  for (const [msgId, gw] of store.giveaways) {
    if (!gw.ended) {
      const remaining = gw.endTime - Date.now();
      if (remaining <= 0) {
        client.guilds.cache.forEach((g) => endGiveaway(msgId, g));
      } else {
        client.guilds.cache.forEach((g) => {
          setTimeout(() => endGiveaway(msgId, g), remaining);
        });
      }
    }
  }
}

// ──────────────────────────────────────────────
//  START
// ──────────────────────────────────────────────
if (!CONFIG.TOKEN) {
  console.warn("No BOT_TOKEN set: bot will not log in. Health endpoint remains available.");
} else {
  client.login(CONFIG.TOKEN).catch((err) => console.error("Login error:", err));
}
// ============================================================
//  COMPLETE DISCORD BOT - bot.js
//  Requires: discord.js v14
//  Install:  npm install
//  Run:      node bot.js
// ============================================================

const http = require("http");
const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  SlashCommandBuilder,
  REST,
  Routes,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ChannelType,
  AttachmentBuilder,
} = require("discord.js");

// CONFIG - use environment variables
const CONFIG = {
  TOKEN: process.env.BOT_TOKEN || "",
  CLIENT_ID: process.env.CLIENT_ID || "",
  STAFF_ROLE_ID: process.env.STAFF_ROLE_ID || "",
  GUILD_ID: process.env.GUILD_ID || "",
};

// In-memory storage (replace with DB for production)
const store = {
  legitChecks: new Map(),
  websiteUrl: null,
  tickets: new Map(),
  giveaways: new Map(),
  transcripts: null,
  shopName: null,
};

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMessageReactions,
  ],
  partials: [Partials.Channel, Partials.Message, Partials.Reaction],
});

function isStaff(member) {
  return (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.roles.cache.has(CONFIG.STAFF_ROLE_ID)
  );
}

const commands = [
  new SlashCommandBuilder()
    .setName("legitcheck")
    .setDescription("Create a legit check message (staff only)")
    .addStringOption((o) => o.setName("item").setDescription("Item name").setRequired(true)),

  new SlashCommandBuilder()
    .setName("websiteset")
    .setDescription("Set the shop website (staff only)")
    .addStringOption((o) => o.setName("website").setDescription("Website URL").setRequired(true)),

  new SlashCommandBuilder()
    .setName("restock")
    .setDescription("Announce a restock (staff only)")
    .addStringOption((o) => o.setName("item").setDescription("Item name").setRequired(true))
    .addIntegerOption((o) => o.setName("hoeveel").setDescription("Quantity in stock").setRequired(true)),

  new SlashCommandBuilder()
    .setName("ticketpanel")
    .setDescription("Create the ticket panel (staff only)")
    .addStringOption((o) => o.setName("shopnaam").setDescription("Shop name").setRequired(true))
    .addChannelOption((o) => o.setName("transcripts").setDescription("Channel for transcript logs").setRequired(true)),

  new SlashCommandBuilder()
    .setName("gcreate")
    .setDescription("Create a giveaway (staff only)")
    .addStringOption((o) => o.setName("prijs").setDescription("Prize").setRequired(true))
    .addStringOption((o) => o.setName("duur").setDescription("Duration e.g. 10m, 1h, 1d").setRequired(true))
    .addIntegerOption((o) => o.setName("winnaars").setDescription("Number of winners").setRequired(true)),

  new SlashCommandBuilder()
    .setName("gend")
    .setDescription("End a giveaway now (staff only)")
    .addStringOption((o) => o.setName("message_id").setDescription("Message ID of the giveaway").setRequired(true)),

  new SlashCommandBuilder()
    .setName("greroll")
    .setDescription("Reroll a giveaway winner (staff only)")
    .addStringOption((o) => o.setName("message_id").setDescription("Message ID of the giveaway").setRequired(true)),
].map((c) => c.toJSON());

async function registerCommands() {
  if (!CONFIG.TOKEN || !CONFIG.CLIENT_ID || !CONFIG.GUILD_ID) {
    console.warn("Skipping command registration: missing CLIENT_ID, GUILD_ID, or BOT_TOKEN in env.");
    return;
  }
  const rest = new REST({ version: "10" }).setToken(CONFIG.TOKEN);
  try {
    console.log("Registering slash commands...");
    await rest.put(Routes.applicationGuildCommands(CONFIG.CLIENT_ID, CONFIG.GUILD_ID), { body: commands });
    console.log("Slash commands registered");
  } catch (err) {
    console.error("Error registering commands:", err);
  }
}

function parseDuration(str) {
  const match = str.match(/^(\d+)(m|h|d)$/i);
  if (!match) return null;
  const val = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === "m") return val * 60_000;
  if (unit === "h") return val * 3_600_000;
  if (unit === "d") return val * 86_400_000;
  return null;
}

function formatDuration(ms) {
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function buildLegitEmbed(item, legitCount) {
  return new EmbedBuilder()
    .setTitle("🔍 Legit Check")
    .setDescription(
      `**Item:** ${item}\n\n` +
        `✅ **${legitCount} ${legitCount === 1 ? "person" : "people"} marked this as legit**\n\n` +
        `Click ✅ if you think it's legit.\nClick ❌ if you think it's not (evidence required).`
    )
    .setColor(legitCount > 0 ? 0x57f287 : 0x5865f2)
    .setTimestamp()
    .setFooter({ text: "Legit Check System" });
}

client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag}`);
  await registerCommands();
  checkGiveaways();
});

client.on("interactionCreate", async (interaction) => {
  if (interaction.isChatInputCommand()) {
    const { commandName, member, guild, channel } = interaction;

    if (!isStaff(member)) {
      return interaction.reply({ content: "❌ You do not have permission to use this command.", ephemeral: true });
    }

    if (commandName === "legitcheck") {
      const item = interaction.options.getString("item");
      const embed = buildLegitEmbed(item, 0);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("legit_yes").setLabel("✅ Legit").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("legit_no").setLabel("❌ Not Legit").setStyle(ButtonStyle.Danger)
      );
      await interaction.reply({ content: "✅ Legit check posted!", ephemeral: true });
      const msg = await channel.send({ embeds: [embed], components: [row] });
      store.legitChecks.set(msg.id, { item, legitVoters: [], notLegitUsers: [] });
    }

    if (commandName === "websiteset") {
      const url = interaction.options.getString("website");
      const embed = new EmbedBuilder()
        .setTitle("🛒 Our Shop")
        .setDescription(`Visit our shop to order!\n\n🔗 **[Click here to buy](${url})**`)
        .setColor(0xfee75c)
        .setTimestamp()
        .setFooter({ text: "Shop" });
      const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel("🌐 Visit shop").setStyle(ButtonStyle.Link).setURL(url));
      await interaction.reply({ content: "✅ Website set!", ephemeral: true });
      const msg = await channel.send({ embeds: [embed], components: [row] });
      store.websiteUrl = { url, channelId: channel.id, messageId: msg.id };
    }

    if (commandName === "restock") {
      const item = interaction.options.getString("item");
      const hoeveel = interaction.options.getInteger("hoeveel");
      let websiteLink = "Not set – use `/websiteset`";
      if (store.websiteUrl) {
        const wsCh = guild.channels.cache.get(store.websiteUrl.channelId);
        websiteLink = wsCh ? `[Order here](${store.websiteUrl.url}) • See also <#${store.websiteUrl.channelId}>` : store.websiteUrl.url;
      }
      const embed = new EmbedBuilder()
        .setTitle("📦 RESTOCK!")
        .setDescription(`**${item}** is back in stock!\n\n🔢 **Available:** ${hoeveel} pcs\n🛒 **Order:** ${websiteLink}\n\n⚡ While stocks last!`)
        .setColor(0xed4245)
        .setTimestamp()
        .setFooter({ text: "Restock Notification" });
      const row = store.websiteUrl ? new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel("🛒 Buy Now").setStyle(ButtonStyle.Link).setURL(store.websiteUrl.url)) : null;
      await interaction.reply({ content: "✅ Restock posted!", ephemeral: true });
      await channel.send({ embeds: [embed], components: row ? [row] : [] });
    }

    if (commandName === "ticketpanel") {
      const shopnaam = interaction.options.getString("shopnaam");
      const transcriptChannel = interaction.options.getChannel("transcripts");
      store.shopName = shopnaam;
      store.transcripts = transcriptChannel.id;
      const embed = new EmbedBuilder()
        .setTitle(`🎫 ${shopnaam} – Support`)
        .setDescription("Create a ticket for help!\n\n📦 **Payment Support** – Help with payments\n💬 **Regular Support** – General questions\n\nChoose a category below.")
        .setColor(0x5865f2)
        .setTimestamp()
        .setFooter({ text: `${shopnaam} Ticket System` });
      const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("ticket_payment").setLabel("💳 Payment Support").setStyle(ButtonStyle.Primary), new ButtonBuilder().setCustomId("ticket_support").setLabel("💬 Regular Support").setStyle(ButtonStyle.Secondary));
      await interaction.reply({ content: "✅ Ticket panel posted!", ephemeral: true });
      await channel.send({ embeds: [embed], components: [row] });
    }

    if (commandName === "gcreate") {
      const prize = interaction.options.getString("prijs");
      const duurStr = interaction.options.getString("duur");
      const winnersCount = interaction.options.getInteger("winnaars");
      const ms = parseDuration(duurStr);
      if (!ms) return interaction.reply({ content: "❌ Invalid duration. Use e.g. `10m`, `1h`, `2d`.", ephemeral: true });
      const endTime = Date.now() + ms;
      const embed = new EmbedBuilder()
        .setTitle("🎉 GIVEAWAY 🎉")
        .setDescription(`**Prize:** ${prize}\n**Winners:** ${winnersCount}\n**Ends:** <t:${Math.floor(endTime / 1000)}:R>\n\nClick 🎉 to enter!`)
        .setColor(0xfee75c)
        .setTimestamp(endTime)
        .setFooter({ text: `${winnersCount} winner(s) • Ends` });
      const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("giveaway_enter").setLabel("🎉 Enter").setStyle(ButtonStyle.Success));
      await interaction.reply({ content: "✅ Giveaway started!", ephemeral: true });
      const msg = await channel.send({ embeds: [embed], components: [row] });
      store.giveaways.set(msg.id, { prize, winnersCount, endTime, entries: new Set(), channelId: channel.id, ended: false });
      setTimeout(() => endGiveaway(msg.id, guild), ms);
    }

    if (commandName === "gend") {
      const msgId = interaction.options.getString("message_id");
      if (!store.giveaways.has(msgId)) return interaction.reply({ content: "❌ Giveaway not found.", ephemeral: true });
      await endGiveaway(msgId, guild);
      interaction.reply({ content: "✅ Giveaway ended!", ephemeral: true });
    }

    if (commandName === "greroll") {
      const msgId = interaction.options.getString("message_id");
      const gw = store.giveaways.get(msgId);
      if (!gw || !gw.ended) return interaction.reply({ content: "❌ Giveaway not found or not ended yet.", ephemeral: true });
      const entries = [...gw.entries];
      if (entries.length === 0) return interaction.reply({ content: "❌ No entries.", ephemeral: true });
      const winner = entries[Math.floor(Math.random() * entries.length)];
      const ch = guild.channels.cache.get(gw.channelId);
      if (ch) ch.send(`🎉 New winner via reroll: <@${winner}>! Congratulations!`);
      interaction.reply({ content: `✅ New winner: <@${winner}>`, ephemeral: true });
    }
  }

  if (interaction.isButton()) {
    const { customId, user, guild, message, channel, member } = interaction;

    if (customId === "legit_yes" || customId === "legit_no") {
      const data = store.legitChecks.get(message.id);
      if (!data) return interaction.reply({ content: "❌ Data not found.", ephemeral: true });

      if (customId === "legit_yes") {
        if (data.legitVoters.includes(user.id)) {
          data.legitVoters = data.legitVoters.filter((id) => id !== user.id);
          await interaction.reply({ content: "✅ Vote removed.", ephemeral: true });
        } else {
          data.legitVoters.push(user.id);
          await interaction.reply({ content: "✅ You voted: **Legit**!", ephemeral: true });
        }
        const newEmbed = buildLegitEmbed(data.item, data.legitVoters.length);
        await message.edit({ embeds: [newEmbed] });
      }

      if (customId === "legit_no") {
        if (data.notLegitUsers.includes(user.id)) return interaction.reply({ content: "⚠️ You already reported not-legit.", ephemeral: true });
        data.notLegitUsers.push(user.id);
        try {
          const dmEmbed = new EmbedBuilder().setTitle("⚠️ Evidence Required").setDescription(`You clicked **Not Legit** on item: **${data.item}**\n\nPlease send your evidence here in this DM (screenshot, video, etc.).\nIf you have no evidence, this may result in a ban.`).setColor(0xed4245);
          const dmRow = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`proof_submit_${message.id}`).setLabel("📎 I have evidence").setStyle(ButtonStyle.Primary), new ButtonBuilder().setCustomId(`proof_none_${message.id}`).setLabel("❌ I have no evidence").setStyle(ButtonStyle.Danger));
          const dm = await user.createDM();
          await dm.send({ embeds: [dmEmbed], components: [dmRow] });
          await interaction.reply({ content: "⚠️ You reported Not-Legit. Check your DMs for further instructions.", ephemeral: true });
        } catch {
          await interaction.reply({ content: "❌ Could not DM you. Check your privacy settings.", ephemeral: true });
        }
      }
      return;
    }

    if (customId.startsWith("proof_none_")) {
      const msgId = customId.replace("proof_none_", "");
      const data = store.legitChecks.get(msgId);
      if (!data) return interaction.reply({ content: "❌ Data not found.", ephemeral: true });
      try {
        const guilds = [...client.guilds.cache.values()];
        for (const g of guilds) {
          const target = await g.members.fetch(user.id).catch(() => null);
          if (target) {
            await target.ban({ reason: `No evidence for not-legit claim on item: ${data.item}` });
          }
        }
        await interaction.reply({ content: "🔨 The user has been banned for providing no evidence.", ephemeral: false });
      } catch (e) {
        await interaction.reply({ content: "⚠️ Ban failed. Possibly missing permissions.", ephemeral: true });
      }
      return;
    }

    if (customId.startsWith("proof_submit_")) {
      await interaction.reply({ content: "✅ Send your evidence (screenshot/video) in this DM. Staff will review it.", ephemeral: false });
      return;
    }

    if (customId === "ticket_payment" || customId === "ticket_support") {
      const category = customId === "ticket_payment" ? "Payment Support" : "Regular Support";
      await createTicket(interaction, guild, user, category);
      return;
    }

    if (customId === "ticket_claim") {
      const ticket = store.tickets.get(channel.id);
      if (!ticket) return;
      if (!isStaff(member)) return interaction.reply({ content: "❌ Only staff can claim.", ephemeral: true });
      ticket.claimed = user.id;
      await interaction.reply({ content: `✅ Ticket claimed by <@${user.id}>` });
      return;
    }

    if (customId === "ticket_close") {
      await closeTicket(interaction, guild, channel, null);
      return;
    }

    if (customId === "ticket_close_reason") {
      const modal = new ModalBuilder().setCustomId("modal_close_reason").setTitle("Close Ticket with Reason");
      const input = new TextInputBuilder().setCustomId("close_reason").setLabel("Reason for closing").setStyle(TextInputStyle.Paragraph).setRequired(true);
      modal.addComponents(new ActionRowBuilder().addComponents(input));
      await interaction.showModal(modal);
      return;
    }

    if (customId === "ticket_fastanswer") {
      const modal = new ModalBuilder().setCustomId("modal_fastanswer").setTitle("Fast Answer");
      const input = new TextInputBuilder().setCustomId("fast_text").setLabel("Send a quick reply").setStyle(TextInputStyle.Paragraph).setRequired(true);
      modal.addComponents(new ActionRowBuilder().addComponents(input));
      await interaction.showModal(modal);
      return;
    }

    if (customId === "giveaway_enter") {
      const gw = store.giveaways.get(message.id);
      if (!gw) return interaction.reply({ content: "❌ Giveaway not found.", ephemeral: true });
      if (gw.ended) return interaction.reply({ content: "❌ Giveaway has already ended!", ephemeral: true });
      if (gw.entries.has(user.id)) {
        gw.entries.delete(user.id);
        return interaction.reply({ content: "✅ You have been removed from the giveaway.", ephemeral: true });
      } else {
        gw.entries.add(user.id);
        return interaction.reply({ content: `🎉 You entered! **${gw.entries.size}** participants so far.`, ephemeral: true });
      }
    }
  }

  if (interaction.isModalSubmit()) {
    if (interaction.customId === "modal_close_reason") {
      const reason = interaction.fields.getTextInputValue("close_reason");
      await closeTicket(interaction, interaction.guild, interaction.channel, reason);
      return;
    }

    if (interaction.customId === "modal_fastanswer") {
      const text = interaction.fields.getTextInputValue("fast_text");
      await interaction.reply({ content: `📢 **Fast Answer:** ${text}` });
      return;
    }
  }
});

async function createTicket(interaction, guild, user, category) {
  const existing = [...store.tickets.entries()].find(([, t]) => t.userId === user.id);
  if (existing) return interaction.reply({ content: `❌ You already have an open ticket: <#${existing[0]}>`, ephemeral: true });
  const ticketChannel = await guild.channels.create({ name: `ticket-${user.username.toLowerCase().replace(/[^a-z0-9]/g, "")}`, type: ChannelType.GuildText, permissionOverwrites: [ { id: guild.roles.everyone, deny: [PermissionFlagsBits.ViewChannel] }, { id: user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }, { id: CONFIG.STAFF_ROLE_ID, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }, ], });
  store.tickets.set(ticketChannel.id, { userId: user.id, claimed: null, shopName: store.shopName || "Shop", category });
  const embed = new EmbedBuilder().setTitle(`🎫 ${category}`).setDescription(`Welcome <@${user.id}>!\n\n**Category:** ${category}\n**Shop:** ${store.shopName || "Shop"}\n\nDescribe your issue and wait for a staff member.`).setColor(0x5865f2).setTimestamp();
  const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("ticket_claim").setLabel("📌 Claim").setStyle(ButtonStyle.Primary), new ButtonBuilder().setCustomId("ticket_close").setLabel("🔒 Close").setStyle(ButtonStyle.Danger), new ButtonBuilder().setCustomId("ticket_close_reason").setLabel("📝 Close with Reason").setStyle(ButtonStyle.Secondary), new ButtonBuilder().setCustomId("ticket_fastanswer").setLabel("⚡ Fast Answer").setStyle(ButtonStyle.Success));
  await ticketChannel.send({ embeds: [embed], components: [row] });
  await interaction.reply({ content: `✅ Your ticket has been created: <#${ticketChannel.id}>`, ephemeral: true });
}

async function closeTicket(interaction, guild, channel, reason) {
  const ticket = store.tickets.get(channel.id);
  if (!ticket) return interaction.reply({ content: "❌ This is not a ticket channel.", ephemeral: true });
  await interaction.deferReply();
  const messages = await channel.messages.fetch({ limit: 100 });
  const transcript = [...messages.values()].reverse().map((m) => `[${new Date(m.createdTimestamp).toLocaleString("en-US")}] ${m.author.tag}: ${m.content}`).join("\n");
  if (store.transcripts) {
    const transcriptCh = guild.channels.cache.get(store.transcripts);
    if (transcriptCh) {
      const embed = new EmbedBuilder().setTitle(`📋 Transcript – ${channel.name}`).setDescription(`**User:** <@${ticket.userId}>\n**Category:** ${ticket.category}\n**Claimed by:** ${ticket.claimed ? `<@${ticket.claimed}>` : "Nobody"}\n${reason ? `**Reason:** ${reason}\n` : ""}**Messages:** ${messages.size}`).setColor(0x5865f2).setTimestamp();
      const buf = Buffer.from(transcript, "utf-8");
      const attachment = new AttachmentBuilder(buf, { name: `${channel.name}.txt` });
      await transcriptCh.send({ embeds: [embed], files: [attachment] });
    }
  }
  try { const ticketUser = await guild.members.fetch(ticket.userId); const dmEmbed = new EmbedBuilder().setTitle("🔒 Ticket Closed").setDescription(`Your ticket **${channel.name}** has been closed.\n${reason ? `**Reason:** ${reason}\n\n` : "\n"}If you still need help open a new ticket.`).setColor(0xed4245).setTimestamp(); await ticketUser.user.send({ embeds: [dmEmbed] }).catch(() => {}); } catch {}
  store.tickets.delete(channel.id);
  await interaction.editReply({ content: "🔒 Ticket will be closed..." });
  setTimeout(() => channel.delete().catch(() => {}), 3000);
}

async function endGiveaway(msgId, guild) {
  const gw = store.giveaways.get(msgId);
  if (!gw || gw.ended) return;
  gw.ended = true;
  const channel = guild.channels.cache.get(gw.channelId);
  if (!channel) return;
  const entries = [...gw.entries];
  if (entries.length === 0) { const embed = new EmbedBuilder().setTitle("🎉 GIVEAWAY ENDED").setDescription(`**Prize:** ${gw.prize}\n\n❌ No participants – no winner.`).setColor(0x95a5a6).setTimestamp(); return channel.send({ embeds: [embed] }); }
  const shuffled = entries.sort(() => Math.random() - 0.5);
  const winners = shuffled.slice(0, Math.min(gw.winnersCount, entries.length));
  const winnerMentions = winners.map((id) => `<@${id}>`).join(", ");
  const embed = new EmbedBuilder().setTitle("🎉 GIVEAWAY ENDED").setDescription(`**Prize:** ${gw.prize}\n**Winner(s):** ${winnerMentions}\n\nCongratulations! 🎊`).setColor(0x57f287).setTimestamp();
  await channel.send({ content: `🎉 ${winnerMentions}`, embeds: [embed] });
  for (const winnerId of winners) { try { const member = await guild.members.fetch(winnerId); await member.user.send(`🎉 You won a giveaway in **${guild.name}**!\n**Prize:** ${gw.prize}\nPlease contact staff to claim your prize!`); } catch {} }
  try { const msg = await channel.messages.fetch(msgId); const disabledRow = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId("giveaway_enter").setLabel("🎉 Giveaway Ended").setStyle(ButtonStyle.Secondary).setDisabled(true)); await msg.edit({ components: [disabledRow] }); } catch {}
}

function checkGiveaways() {
  for (const [msgId, gw] of store.giveaways) {
    if (!gw.ended) {
      const remaining = gw.endTime - Date.now();
      if (remaining <= 0) {
        client.guilds.cache.forEach((g) => endGiveaway(msgId, g));
      } else {
        client.guilds.cache.forEach((g) => { setTimeout(() => endGiveaway(msgId, g), remaining); });
      }
    }
  }
}

// Start a tiny HTTP server for health checks (Render, UptimeRobot)
const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  if (req.url === "/") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    return res.end("OK\n");
  }
  res.writeHead(404);
  res.end();
}).listen(PORT, () => console.log(`Health server listening on port ${PORT}`));

if (!CONFIG.TOKEN) {
  console.error("No BOT_TOKEN environment variable set. The bot will not log in until you set it.");
} else {
  client.login(CONFIG.TOKEN).catch((err) => console.error("Login error:", err));
}
