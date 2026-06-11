// ================================================================
//  DISCORD SHOP BOT  ·  v2.0
//  Features: Legit Check · Website · Restock · Tickets · Giveaways
//            Feedback System · Keep-Alive (Render + UptimeRobot)
//  Stack:    discord.js v14  ·  Node 18+
// ================================================================

"use strict";

const {
  Client, GatewayIntentBits, Partials,
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  PermissionFlagsBits, SlashCommandBuilder, REST, Routes,
  ModalBuilder, TextInputBuilder, TextInputStyle,
  StringSelectMenuBuilder, ChannelType, AttachmentBuilder,
  Collection,
} = require("discord.js");

const http = require("http");

// ──────────────────────────────────────────────────────────────
//  CONFIG  —  Fill these in before running
// ──────────────────────────────────────────────────────────────
const CONFIG = {
  TOKEN:         process.env.TOKEN         || "YOUR_BOT_TOKEN",
  CLIENT_ID:     process.env.CLIENT_ID     || "YOUR_CLIENT_ID",
  GUILD_ID:      process.env.GUILD_ID      || "YOUR_GUILD_ID",
  STAFF_ROLE_ID: process.env.STAFF_ROLE_ID || "YOUR_STAFF_ROLE_ID",
  PORT:          process.env.PORT          || 3000,   // Render sets PORT automatically
};

// Brand colours used across all embeds
const COLORS = {
  primary:  0x5865F2,   // blurple
  success:  0x57F287,   // green
  warning:  0xFEE75C,   // yellow
  danger:   0xED4245,   // red
  info:     0x00B0F4,   // light blue
  neutral:  0x2F3136,   // dark grey
  gold:     0xFFD700,
  purple:   0x9B59B6,
};

// ──────────────────────────────────────────────────────────────
//  KEEP-ALIVE  —  Render free tier / UptimeRobot
//  Point UptimeRobot to:  https://<your-app>.onrender.com/ping
// ──────────────────────────────────────────────────────────────
const keepAliveServer = http.createServer((req, res) => {
  const uptime = process.uptime();
  const h = Math.floor(uptime / 3600);
  const m = Math.floor((uptime % 3600) / 60);
  const s = Math.floor(uptime % 60);

  if (req.url === "/ping") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("pong");
    return;
  }

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({
    status:  "online",
    bot:     client.user?.tag || "starting…",
    uptime:  `${h}h ${m}m ${s}s`,
    guilds:  client.guilds?.cache?.size || 0,
    ping:    client.ws?.ping || 0,
  }));
});

keepAliveServer.listen(CONFIG.PORT, () =>
  console.log(`🌐 Keep-alive server running on port ${CONFIG.PORT}`)
);

// ──────────────────────────────────────────────────────────────
//  IN-MEMORY STORE
//  For production replace with SQLite / MongoDB
// ──────────────────────────────────────────────────────────────
const store = {
  legitChecks: new Map(),  // msgId → { item, imageUrl, legitVoters:[], notLegitUsers:[], requesterId }
  website:     null,       // { url, channelId, messageId }
  tickets:     new Map(),  // channelId → { userId, claimed, claimedAt, shopName, category, createdAt, ticketNumber }
  giveaways:   new Map(),  // msgId → { prize, winnersCount, endTime, entries:Set, channelId, ended, hostedBy }
  feedbacks:   [],         // [{ userId, stars, reason, timestamp }]
  transcripts: null,       // channelId
  feedbackCh:  null,       // channelId
  shopName:    "Shop",
  ticketCounter: 0,
};

// ──────────────────────────────────────────────────────────────
//  CLIENT
// ──────────────────────────────────────────────────────────────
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

// ──────────────────────────────────────────────────────────────
//  HELPERS
// ──────────────────────────────────────────────────────────────
const isStaff = (member) =>
  member.permissions.has(PermissionFlagsBits.Administrator) ||
  member.roles.cache.has(CONFIG.STAFF_ROLE_ID);

function parseDuration(str) {
  const m = str.match(/^(\d+)(s|m|h|d)$/i);
  if (!m) return null;
  const n = parseInt(m[1]);
  return { s: n * 1e3, m: n * 6e4, h: n * 36e5, d: n * 864e5 }[m[2].toLowerCase()];
}

function fmtDuration(ms) {
  const d = Math.floor(ms / 864e5);
  const h = Math.floor((ms % 864e5) / 36e5);
  const m = Math.floor((ms % 36e5) / 6e4);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

const STAR_MAP = ["", "⭐", "⭐⭐", "⭐⭐⭐", "⭐⭐⭐⭐", "⭐⭐⭐⭐⭐"];

function avgStars() {
  if (!store.feedbacks.length) return 0;
  return (store.feedbacks.reduce((a, f) => a + f.stars, 0) / store.feedbacks.length).toFixed(1);
}

// ──────────────────────────────────────────────────────────────
//  SLASH COMMANDS
// ──────────────────────────────────────────────────────────────
const commandDefs = [
  // ── Legit Check ──
  new SlashCommandBuilder()
    .setName("legitcheck")
    .setDescription("Post a legit check (staff only)")
    .addStringOption(o => o.setName("item").setDescription("Item name").setRequired(true))
    .addStringOption(o => o.setName("image").setDescription("Image URL of the item").setRequired(false)),

  // ── Website ──
  new SlashCommandBuilder()
    .setName("websiteset")
    .setDescription("Set the shop website (staff only)")
    .addStringOption(o => o.setName("url").setDescription("Website URL").setRequired(true))
    .addStringOption(o => o.setName("description").setDescription("Short shop description").setRequired(false)),

  // ── Restock ──
  new SlashCommandBuilder()
    .setName("restock")
    .setDescription("Announce a restock (staff only)")
    .addStringOption(o => o.setName("item").setDescription("Item name").setRequired(true))
    .addIntegerOption(o => o.setName("amount").setDescription("Stock amount").setRequired(true))
    .addStringOption(o => o.setName("image").setDescription("Image URL").setRequired(false))
    .addStringOption(o => o.setName("price").setDescription("Price (optional)").setRequired(false)),

  // ── Ticket Panel ──
  new SlashCommandBuilder()
    .setName("ticketpanel")
    .setDescription("Post the ticket panel (staff only)")
    .addStringOption(o => o.setName("shopname").setDescription("Shop name").setRequired(true))
    .addChannelOption(o => o.setName("transcripts").setDescription("Transcript log channel").setRequired(true))
    .addChannelOption(o => o.setName("feedbackchannel").setDescription("Feedback log channel").setRequired(false))
    .addStringOption(o => o.setName("category").setDescription("Ticket category ID (optional)").setRequired(false)),

  // ── Feedback ──
  new SlashCommandBuilder()
    .setName("feedback")
    .setDescription("Leave feedback about the shop")
    .addIntegerOption(o =>
      o.setName("stars").setDescription("Rating (1–5 stars)").setRequired(true)
        .addChoices(
          { name: "⭐ 1 star", value: 1 },
          { name: "⭐⭐ 2 stars", value: 2 },
          { name: "⭐⭐⭐ 3 stars", value: 3 },
          { name: "⭐⭐⭐⭐ 4 stars", value: 4 },
          { name: "⭐⭐⭐⭐⭐ 5 stars", value: 5 },
        ))
    .addStringOption(o => o.setName("reason").setDescription("Why this rating?").setRequired(true)),

  // ── Feedback Stats ──
  new SlashCommandBuilder()
    .setName("feedbackstats")
    .setDescription("View feedback statistics (staff only)"),

  // ── Giveaway ──
  new SlashCommandBuilder()
    .setName("gcreate")
    .setDescription("Create a giveaway (staff only)")
    .addStringOption(o => o.setName("prize").setDescription("What are you giving away?").setRequired(true))
    .addStringOption(o => o.setName("duration").setDescription("Duration e.g. 10m 2h 1d").setRequired(true))
    .addIntegerOption(o => o.setName("winners").setDescription("Number of winners").setRequired(true))
    .addStringOption(o => o.setName("image").setDescription("Prize image URL").setRequired(false)),

  new SlashCommandBuilder()
    .setName("gend")
    .setDescription("End a giveaway immediately (staff only)")
    .addStringOption(o => o.setName("message_id").setDescription("Giveaway message ID").setRequired(true)),

  new SlashCommandBuilder()
    .setName("greroll")
    .setDescription("Reroll a giveaway winner (staff only)")
    .addStringOption(o => o.setName("message_id").setDescription("Giveaway message ID").setRequired(true)),

  // ── Help ──
  new SlashCommandBuilder()
    .setName("help")
    .setDescription("View all bot commands"),

].map(c => c.toJSON());

// ──────────────────────────────────────────────────────────────
//  REGISTER COMMANDS
// ──────────────────────────────────────────────────────────────
async function registerCommands() {
  const rest = new REST({ version: "10" }).setToken(CONFIG.TOKEN);
  try {
    console.log("📡 Registering slash commands…");
    await rest.put(Routes.applicationGuildCommands(CONFIG.CLIENT_ID, CONFIG.GUILD_ID), { body: commandDefs });
    console.log("✅ Slash commands registered!");
  } catch (e) {
    console.error("❌ Failed to register commands:", e);
  }
}

// ──────────────────────────────────────────────────────────────
//  EMBED BUILDERS
// ──────────────────────────────────────────────────────────────

function legitEmbed(item, legitVoters, notLegitCount, imageUrl) {
  const count = legitVoters.length;
  const bar = count === 0 ? "░░░░░░░░░░" : "█".repeat(Math.min(count, 10)) + "░".repeat(Math.max(0, 10 - count));
  return new EmbedBuilder()
    .setTitle("🔍  Legit Check")
    .setDescription(
      `> **Item:** \`${item}\`\n\u200b`
    )
    .addFields(
      { name: "✅  Legit Votes", value: `**${count}** vote${count !== 1 ? "s" : ""}\n\`${bar}\``, inline: true },
      { name: "❌  Not Legit Reports", value: `**${notLegitCount}** report${notLegitCount !== 1 ? "s" : ""}`, inline: true },
      { name: "\u200b", value: "React below — **✅ Legit** or **❌ Not Legit** (proof required for ❌)" },
    )
    .setColor(count >= 5 ? COLORS.success : count >= 1 ? COLORS.info : COLORS.primary)
    .setImage(imageUrl || null)
    .setTimestamp()
    .setFooter({ text: "Legit Check System" });
}

function websiteEmbed(url, desc, guildName) {
  return new EmbedBuilder()
    .setTitle(`🛒  ${guildName} — Official Store`)
    .setDescription(
      `${desc ? `> ${desc}\n\n` : ""}` +
      `**Ready to shop?** Visit our website below for the full catalogue, secure payments and fast delivery.\n\u200b`
    )
    .addFields({ name: "🔗  Website", value: url })
    .setColor(COLORS.warning)
    .setTimestamp()
    .setFooter({ text: "Official Store • Secure Checkout" });
}

function restockEmbed(item, amount, price, imageUrl, websiteUrl, guildName) {
  return new EmbedBuilder()
    .setTitle("📦  RESTOCK ALERT!")
    .setDescription(`**${item}** is back in stock — grab yours before it's gone!`)
    .addFields(
      { name: "🔢  Available", value: `**${amount}** unit${amount !== 1 ? "s" : ""}`, inline: true },
      { name: "💰  Price", value: price || "Check website", inline: true },
      { name: "🛒  Shop", value: websiteUrl ? `[Click to buy](${websiteUrl})` : "Check our website channel", inline: true },
    )
    .setColor(COLORS.danger)
    .setImage(imageUrl || null)
    .setTimestamp()
    .setFooter({ text: `${guildName} • Restock Alert` });
}

function ticketOpenEmbed(user, category, shopName, ticketNumber) {
  const icons = { "Payment Support": "💳", "General Support": "💬", "Order Issue": "📦", "Other": "❓" };
  return new EmbedBuilder()
    .setTitle(`${icons[category] || "🎫"}  Ticket #${ticketNumber} — ${category}`)
    .setDescription(
      `Welcome, <@${user.id}>! A staff member will be with you shortly.\n\u200b`
    )
    .addFields(
      { name: "👤  Opened by", value: `<@${user.id}>`, inline: true },
      { name: "🏷️  Category", value: category, inline: true },
      { name: "🏪  Shop", value: shopName, inline: true },
      { name: "\u200b", value: "Please describe your issue in detail. Include order IDs, screenshots or any other relevant info." },
    )
    .setColor(COLORS.primary)
    .setTimestamp()
    .setFooter({ text: `${shopName} Support • Ticket #${ticketNumber}` });
}

function ticketTranscriptEmbed(channel, ticket, reason, msgCount) {
  return new EmbedBuilder()
    .setTitle(`📋  Transcript — ${channel.name}`)
    .addFields(
      { name: "👤  User", value: `<@${ticket.userId}>`, inline: true },
      { name: "📂  Category", value: ticket.category, inline: true },
      { name: "🎫  Ticket #", value: `${ticket.ticketNumber}`, inline: true },
      { name: "📌  Claimed by", value: ticket.claimed ? `<@${ticket.claimed}>` : "Unclaimed", inline: true },
      { name: "💬  Messages", value: `${msgCount}`, inline: true },
      { name: "⏱️  Duration", value: `${fmtDuration(Date.now() - ticket.createdAt)}`, inline: true },
      ...(reason ? [{ name: "📝  Close Reason", value: reason }] : []),
    )
    .setColor(COLORS.neutral)
    .setTimestamp()
    .setFooter({ text: "Ticket Transcript" });
}

function giveawayEmbed(prize, winnersCount, endTime, entries, hostedBy, imageUrl) {
  return new EmbedBuilder()
    .setTitle("🎉  GIVEAWAY")
    .setDescription(`**Prize:** ${prize}\n\u200b`)
    .addFields(
      { name: "🏆  Winners", value: `${winnersCount}`, inline: true },
      { name: "👥  Entries", value: `${entries}`, inline: true },
      { name: "⏰  Ends", value: `<t:${Math.floor(endTime / 1000)}:R>`, inline: true },
      { name: "🎁  Hosted by", value: hostedBy, inline: true },
    )
    .setColor(COLORS.gold)
    .setImage(imageUrl || null)
    .setTimestamp(endTime)
    .setFooter({ text: `${winnersCount} winner(s) • Click the button to enter!` });
}

function feedbackEmbed(user, stars, reason) {
  return new EmbedBuilder()
    .setTitle(`${STAR_MAP[stars]}  New Feedback`)
    .setDescription(`> ${reason}`)
    .addFields(
      { name: "👤  From", value: `<@${user.id}> (${user.tag})`, inline: true },
      { name: "⭐  Rating", value: `${stars}/5`, inline: true },
    )
    .setColor(stars >= 4 ? COLORS.success : stars >= 3 ? COLORS.warning : COLORS.danger)
    .setThumbnail(user.displayAvatarURL())
    .setTimestamp()
    .setFooter({ text: "Feedback System" });
}

// ──────────────────────────────────────────────────────────────
//  READY
// ──────────────────────────────────────────────────────────────
client.once("ready", async () => {
  console.log(`\n✅  Logged in as ${client.user.tag}`);
  console.log(`📡  Serving ${client.guilds.cache.size} guild(s)`);
  client.user.setActivity("🛒 Managing the shop", { type: 3 }); // WATCHING
  await registerCommands();
  checkGiveaways();
});

// ──────────────────────────────────────────────────────────────
//  INTERACTION HANDLER
// ──────────────────────────────────────────────────────────────
client.on("interactionCreate", async (interaction) => {

  // ════════════════════════════════
  //  SLASH COMMANDS
  // ════════════════════════════════
  if (interaction.isChatInputCommand()) {
    const { commandName, member, guild, channel } = interaction;

    // Staff-only guard (skip for /feedback and /help)
    const publicCommands = ["feedback", "help"];
    if (!publicCommands.includes(commandName) && !isStaff(member)) {
      return interaction.reply({
        embeds: [new EmbedBuilder()
          .setDescription("❌  You don't have permission to use this command.")
          .setColor(COLORS.danger)],
        ephemeral: true,
      });
    }

    // ── /help ──────────────────────────────────────────────
    if (commandName === "help") {
      const embed = new EmbedBuilder()
        .setTitle("📖  Bot Commands")
        .setColor(COLORS.primary)
        .addFields(
          { name: "🔍  Legit Check", value: "`/legitcheck [item] [image?]`", inline: false },
          { name: "🌐  Website", value: "`/websiteset [url] [description?]`", inline: false },
          { name: "📦  Restock", value: "`/restock [item] [amount] [image?] [price?]`", inline: false },
          { name: "🎫  Ticket Panel", value: "`/ticketpanel [shopname] [#transcripts] [#feedback?] [category_id?]`", inline: false },
          { name: "⭐  Feedback", value: "`/feedback [1-5 stars] [reason]` — anyone can use", inline: false },
          { name: "📊  Feedback Stats", value: "`/feedbackstats` — staff only", inline: false },
          { name: "🎉  Giveaways", value: "`/gcreate [prize] [duration] [winners] [image?]`\n`/gend [message_id]` · `/greroll [message_id]`", inline: false },
        )
        .setFooter({ text: "Staff-only commands require the Staff role." })
        .setTimestamp();
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    // ── /legitcheck ───────────────────────────────────────
    if (commandName === "legitcheck") {
      const item    = interaction.options.getString("item");
      const imgUrl  = interaction.options.getString("image") || null;
      const embed   = legitEmbed(item, [], 0, imgUrl);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("legit_yes").setLabel("✅  Legit").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("legit_no").setLabel("❌  Not Legit").setStyle(ButtonStyle.Danger),
      );
      await interaction.reply({ embeds: [new EmbedBuilder().setDescription("✅  Legit check posted!").setColor(COLORS.success)], ephemeral: true });
      const msg = await channel.send({ embeds: [embed], components: [row] });
      store.legitChecks.set(msg.id, { item, imgUrl, legitVoters: [], notLegitUsers: [], requesterId: member.id });
    }

    // ── /websiteset ────────────────────────────────────────
    if (commandName === "websiteset") {
      const url  = interaction.options.getString("url");
      const desc = interaction.options.getString("description") || null;
      const embed = websiteEmbed(url, desc, guild.name);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setLabel("🌐  Visit Store").setStyle(ButtonStyle.Link).setURL(url),
      );
      await interaction.reply({ embeds: [new EmbedBuilder().setDescription("✅  Website set!").setColor(COLORS.success)], ephemeral: true });
      const msg = await channel.send({ embeds: [embed], components: [row] });
      store.website = { url, channelId: channel.id, messageId: msg.id };
    }

    // ── /restock ───────────────────────────────────────────
    if (commandName === "restock") {
      const item   = interaction.options.getString("item");
      const amount = interaction.options.getInteger("amount");
      const imgUrl = interaction.options.getString("image") || null;
      const price  = interaction.options.getString("price") || null;
      const wsUrl  = store.website?.url || null;
      const embed  = restockEmbed(item, amount, price, imgUrl, wsUrl, guild.name);
      const components = wsUrl
        ? [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel("🛒  Buy Now").setStyle(ButtonStyle.Link).setURL(wsUrl))]
        : [];
      await interaction.reply({ embeds: [new EmbedBuilder().setDescription("✅  Restock announced!").setColor(COLORS.success)], ephemeral: true });
      await channel.send({ content: "@everyone", embeds: [embed], components });
    }

    // ── /ticketpanel ───────────────────────────────────────
    if (commandName === "ticketpanel") {
      const shopName         = interaction.options.getString("shopname");
      const transcriptsCh    = interaction.options.getChannel("transcripts");
      const feedbackCh       = interaction.options.getChannel("feedbackchannel");
      const ticketCategoryId = interaction.options.getString("category") || null;

      store.shopName    = shopName;
      store.transcripts = transcriptsCh.id;
      store.feedbackCh  = feedbackCh?.id || null;
      store.ticketCategoryId = ticketCategoryId;

      const embed = new EmbedBuilder()
        .setTitle(`🎫  ${shopName} — Support Center`)
        .setDescription(
          "Need help? Open a ticket and our team will assist you ASAP!\n\u200b"
        )
        .addFields(
          { name: "💳  Payment Support", value: "Issues with payments, billing or refunds", inline: false },
          { name: "💬  General Support", value: "General questions and inquiries", inline: false },
          { name: "📦  Order Issue", value: "Problems with your order or delivery", inline: false },
          { name: "❓  Other", value: "Anything else", inline: false },
        )
        .setColor(COLORS.primary)
        .setTimestamp()
        .setFooter({ text: `${shopName} Support • Average response < 24h` });

      const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("ticket_payment").setLabel("💳  Payment Support").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId("ticket_general").setLabel("💬  General Support").setStyle(ButtonStyle.Secondary),
      );
      const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("ticket_order").setLabel("📦  Order Issue").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId("ticket_other").setLabel("❓  Other").setStyle(ButtonStyle.Secondary),
      );

      await interaction.reply({ embeds: [new EmbedBuilder().setDescription("✅  Ticket panel posted!").setColor(COLORS.success)], ephemeral: true });
      await channel.send({ embeds: [embed], components: [row1, row2] });
    }

    // ── /feedback ──────────────────────────────────────────
    if (commandName === "feedback") {
      const stars  = interaction.options.getInteger("stars");
      const reason = interaction.options.getString("reason");
      const user   = interaction.user;

      store.feedbacks.push({ userId: user.id, stars, reason, timestamp: Date.now() });

      const publicEmbed = new EmbedBuilder()
        .setTitle(`${STAR_MAP[stars]}  Thank you for your feedback!`)
        .setDescription(`Your **${stars}/5** rating has been recorded.`)
        .setColor(stars >= 4 ? COLORS.success : stars >= 3 ? COLORS.warning : COLORS.danger)
        .setFooter({ text: `Total reviews: ${store.feedbacks.length} · Avg: ${avgStars()}⭐` })
        .setTimestamp();

      await interaction.reply({ embeds: [publicEmbed] });

      // Log to feedback channel
      if (store.feedbackCh) {
        const logCh = interaction.guild?.channels.cache.get(store.feedbackCh);
        if (logCh) await logCh.send({ embeds: [feedbackEmbed(user, stars, reason)] });
      }
    }

    // ── /feedbackstats ─────────────────────────────────────
    if (commandName === "feedbackstats") {
      if (!store.feedbacks.length) {
        return interaction.reply({
          embeds: [new EmbedBuilder().setDescription("No feedback yet.").setColor(COLORS.neutral)],
          ephemeral: true,
        });
      }
      const counts = [0, 0, 0, 0, 0, 0]; // index 1–5
      store.feedbacks.forEach(f => counts[f.stars]++);
      const total = store.feedbacks.length;
      const bars = [5, 4, 3, 2, 1].map(s => {
        const pct = Math.round((counts[s] / total) * 10);
        return `${STAR_MAP[s]}  ${"█".repeat(pct)}${"░".repeat(10 - pct)}  **${counts[s]}**`;
      }).join("\n");
      const embed = new EmbedBuilder()
        .setTitle("📊  Feedback Statistics")
        .setDescription(`**${total}** total review${total !== 1 ? "s" : ""} · Average: **${avgStars()}** ⭐\n\u200b\n${bars}`)
        .setColor(COLORS.info)
        .setTimestamp()
        .setFooter({ text: "Feedback System" });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    // ── /gcreate ───────────────────────────────────────────
    if (commandName === "gcreate") {
      const prize    = interaction.options.getString("prize");
      const durStr   = interaction.options.getString("duration");
      const winners  = interaction.options.getInteger("winners");
      const imgUrl   = interaction.options.getString("image") || null;
      const ms       = parseDuration(durStr);

      if (!ms) {
        return interaction.reply({
          embeds: [new EmbedBuilder().setDescription("❌  Invalid duration. Use e.g. `10m`, `2h`, `1d`.").setColor(COLORS.danger)],
          ephemeral: true,
        });
      }

      const endTime = Date.now() + ms;
      const embed   = giveawayEmbed(prize, winners, endTime, 0, `<@${interaction.user.id}>`, imgUrl);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("giveaway_enter").setLabel("🎉  Enter Giveaway").setStyle(ButtonStyle.Success),
      );

      await interaction.reply({ embeds: [new EmbedBuilder().setDescription("✅  Giveaway started!").setColor(COLORS.success)], ephemeral: true });
      const msg = await channel.send({ embeds: [embed], components: [row] });

      store.giveaways.set(msg.id, {
        prize, winnersCount: winners, endTime, imgUrl,
        entries: new Set(), channelId: channel.id,
        ended: false, hostedBy: `<@${interaction.user.id}>`,
      });

      setTimeout(() => endGiveaway(msg.id, guild), ms);
    }

    // ── /gend ──────────────────────────────────────────────
    if (commandName === "gend") {
      const msgId = interaction.options.getString("message_id");
      if (!store.giveaways.has(msgId)) {
        return interaction.reply({
          embeds: [new EmbedBuilder().setDescription("❌  Giveaway not found.").setColor(COLORS.danger)],
          ephemeral: true,
        });
      }
      await endGiveaway(msgId, guild);
      return interaction.reply({ embeds: [new EmbedBuilder().setDescription("✅  Giveaway ended!").setColor(COLORS.success)], ephemeral: true });
    }

    // ── /greroll ───────────────────────────────────────────
    if (commandName === "greroll") {
      const msgId = interaction.options.getString("message_id");
      const gw = store.giveaways.get(msgId);
      if (!gw?.ended) {
        return interaction.reply({
          embeds: [new EmbedBuilder().setDescription("❌  Giveaway not found or not ended.").setColor(COLORS.danger)],
          ephemeral: true,
        });
      }
      const entries = [...gw.entries];
      if (!entries.length) return interaction.reply({ embeds: [new EmbedBuilder().setDescription("❌  No entries.").setColor(COLORS.danger)], ephemeral: true });
      const winner = entries[Math.floor(Math.random() * entries.length)];
      const ch = guild.channels.cache.get(gw.channelId);
      const embed = new EmbedBuilder()
        .setTitle("🎉  Giveaway Reroll")
        .setDescription(`New winner: <@${winner}>\n**Prize:** ${gw.prize}`)
        .setColor(COLORS.gold).setTimestamp();
      if (ch) ch.send({ embeds: [embed] });
      return interaction.reply({ embeds: [new EmbedBuilder().setDescription(`✅  New winner: <@${winner}>`).setColor(COLORS.success)], ephemeral: true });
    }
  }

  // ════════════════════════════════
  //  BUTTONS
  // ════════════════════════════════
  if (interaction.isButton()) {
    const { customId, user, guild, message, channel, member } = interaction;

    // ── Legit Check ────────────────────────────────────────
    if (customId === "legit_yes" || customId === "legit_no") {
      const data = store.legitChecks.get(message.id);
      if (!data) return interaction.reply({ embeds: [new EmbedBuilder().setDescription("❌  Data not found.").setColor(COLORS.danger)], ephemeral: true });

      if (customId === "legit_yes") {
        const idx = data.legitVoters.indexOf(user.id);
        if (idx !== -1) {
          data.legitVoters.splice(idx, 1);
          await interaction.reply({ embeds: [new EmbedBuilder().setDescription("✅  Vote removed.").setColor(COLORS.neutral)], ephemeral: true });
        } else {
          data.legitVoters.push(user.id);
          await interaction.reply({ embeds: [new EmbedBuilder().setDescription("✅  Voted **Legit**!").setColor(COLORS.success)], ephemeral: true });
        }
        await message.edit({ embeds: [legitEmbed(data.item, data.legitVoters, data.notLegitUsers.length, data.imgUrl)] });
      }

      if (customId === "legit_no") {
        if (data.notLegitUsers.includes(user.id)) {
          return interaction.reply({ embeds: [new EmbedBuilder().setDescription("⚠️  You already reported this item.").setColor(COLORS.warning)], ephemeral: true });
        }
        data.notLegitUsers.push(user.id);
        await message.edit({ embeds: [legitEmbed(data.item, data.legitVoters, data.notLegitUsers.length, data.imgUrl)] });

        try {
          const dmEmbed = new EmbedBuilder()
            .setTitle("⚠️  Proof Required")
            .setDescription(
              `You clicked **Not Legit** on item \`${data.item}\` in **${guild.name}**.\n\n` +
              `You must submit proof (screenshot/video) in this DM.\n` +
              `**Failure to provide proof will result in a permanent ban.**`
            )
            .setColor(COLORS.danger)
            .setTimestamp();
          const dmRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`proof_yes_${message.id}`).setLabel("📎  I have proof").setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId(`proof_no_${message.id}`).setLabel("❌  I have no proof").setStyle(ButtonStyle.Danger),
          );
          const dm = await user.createDM();
          await dm.send({ embeds: [dmEmbed], components: [dmRow] });
          await interaction.reply({ embeds: [new EmbedBuilder().setDescription("⚠️  Check your DMs for instructions.").setColor(COLORS.warning)], ephemeral: true });
        } catch {
          await interaction.reply({ embeds: [new EmbedBuilder().setDescription("❌  Couldn't DM you. Enable DMs from server members.").setColor(COLORS.danger)], ephemeral: true });
        }
      }
      return;
    }

    // ── Proof buttons (DM) ─────────────────────────────────
    if (customId.startsWith("proof_no_")) {
      const msgId = customId.slice(9);
      const data  = store.legitChecks.get(msgId);
      await interaction.reply({ embeds: [new EmbedBuilder().setDescription("🔨  Processing ban…").setColor(COLORS.danger)] });
      for (const g of client.guilds.cache.values()) {
        try {
          const target = await g.members.fetch(user.id).catch(() => null);
          if (target) await target.ban({ reason: `No proof for Not Legit claim — item: ${data?.item || "unknown"}` });
        } catch {}
      }
      return;
    }

    if (customId.startsWith("proof_yes_")) {
      await interaction.reply({
        embeds: [new EmbedBuilder()
          .setTitle("📎  Submit Your Proof")
          .setDescription("Send your screenshot or video as the **next message** in this DM. Staff will review it.")
          .setColor(COLORS.info)],
      });
      return;
    }

    // ── Ticket create buttons ──────────────────────────────
    const ticketMap = {
      ticket_payment: "Payment Support",
      ticket_general: "General Support",
      ticket_order:   "Order Issue",
      ticket_other:   "Other",
    };
    if (ticketMap[customId]) {
      await createTicket(interaction, guild, user, ticketMap[customId]);
      return;
    }

    // ── Ticket controls ────────────────────────────────────
    if (customId === "ticket_claim") {
      if (!isStaff(member)) {
        return interaction.reply({ embeds: [new EmbedBuilder().setDescription("❌  Staff only.").setColor(COLORS.danger)], ephemeral: true });
      }
      const ticket = store.tickets.get(channel.id);
      if (!ticket) return;
      ticket.claimed   = user.id;
      ticket.claimedAt = Date.now();
      const embed = new EmbedBuilder()
        .setDescription(`📌  Ticket claimed by <@${user.id}>`)
        .setColor(COLORS.info);
      return interaction.reply({ embeds: [embed] });
    }

    if (customId === "ticket_close") {
      return closeTicket(interaction, guild, channel, null);
    }

    if (customId === "ticket_close_reason") {
      const modal = new ModalBuilder().setCustomId("modal_close_reason").setTitle("Close Ticket — Reason");
      modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId("close_reason").setLabel("Reason for closing").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(500),
      ));
      return interaction.showModal(modal);
    }

    if (customId === "ticket_fastanswer") {
      if (!isStaff(member)) return interaction.reply({ embeds: [new EmbedBuilder().setDescription("❌  Staff only.").setColor(COLORS.danger)], ephemeral: true });
      const modal = new ModalBuilder().setCustomId("modal_fastanswer").setTitle("Fast Answer");
      modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId("fast_text").setLabel("Message to send").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000),
      ));
      return interaction.showModal(modal);
    }

    if (customId === "ticket_addnote") {
      if (!isStaff(member)) return interaction.reply({ embeds: [new EmbedBuilder().setDescription("❌  Staff only.").setColor(COLORS.danger)], ephemeral: true });
      const modal = new ModalBuilder().setCustomId("modal_addnote").setTitle("Add Internal Note");
      modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId("note_text").setLabel("Internal note (only staff can see)").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(500),
      ));
      return interaction.showModal(modal);
    }

    // ── Giveaway enter ─────────────────────────────────────
    if (customId === "giveaway_enter") {
      const gw = store.giveaways.get(message.id);
      if (!gw) return interaction.reply({ embeds: [new EmbedBuilder().setDescription("❌  Giveaway not found.").setColor(COLORS.danger)], ephemeral: true });
      if (gw.ended) return interaction.reply({ embeds: [new EmbedBuilder().setDescription("❌  This giveaway has ended.").setColor(COLORS.danger)], ephemeral: true });

      if (gw.entries.has(user.id)) {
        gw.entries.delete(user.id);
        await interaction.reply({ embeds: [new EmbedBuilder().setDescription("✅  You have left the giveaway.").setColor(COLORS.neutral)], ephemeral: true });
      } else {
        gw.entries.add(user.id);
        await interaction.reply({ embeds: [new EmbedBuilder().setDescription(`🎉  Entered! **${gw.entries.size}** participant${gw.entries.size !== 1 ? "s" : ""} so far.`).setColor(COLORS.success)], ephemeral: true });
      }
      // Update entry count on embed
      try {
        const updated = giveawayEmbed(gw.prize, gw.winnersCount, gw.endTime, gw.entries.size, gw.hostedBy, gw.imgUrl);
        await message.edit({ embeds: [updated] });
      } catch {}
      return;
    }
  }

  // ════════════════════════════════
  //  MODALS
  // ════════════════════════════════
  if (interaction.isModalSubmit()) {
    if (interaction.customId === "modal_close_reason") {
      const reason = interaction.fields.getTextInputValue("close_reason");
      return closeTicket(interaction, interaction.guild, interaction.channel, reason);
    }

    if (interaction.customId === "modal_fastanswer") {
      const text = interaction.fields.getTextInputValue("fast_text");
      await interaction.reply({
        embeds: [new EmbedBuilder()
          .setTitle("⚡  Staff Response")
          .setDescription(text)
          .setColor(COLORS.info)
          .setTimestamp()],
      });
      return;
    }

    if (interaction.customId === "modal_addnote") {
      const note = interaction.fields.getTextInputValue("note_text");
      await interaction.reply({
        embeds: [new EmbedBuilder()
          .setTitle("📝  Internal Note")
          .setDescription(note)
          .setColor(COLORS.neutral)
          .setTimestamp()
          .setFooter({ text: `Note by ${interaction.user.tag}` })],
      });
      return;
    }
  }
});

// ──────────────────────────────────────────────────────────────
//  CREATE TICKET
// ──────────────────────────────────────────────────────────────
async function createTicket(interaction, guild, user, category) {
  const existing = [...store.tickets.entries()].find(([, t]) => t.userId === user.id);
  if (existing) {
    return interaction.reply({
      embeds: [new EmbedBuilder()
        .setDescription(`❌  You already have an open ticket: <#${existing[0]}>`)
        .setColor(COLORS.danger)],
      ephemeral: true,
    });
  }

  store.ticketCounter++;
  const num = String(store.ticketCounter).padStart(4, "0");

  const channelOptions = {
    name: `ticket-${num}-${user.username.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16)}`,
    type: ChannelType.GuildText,
    permissionOverwrites: [
      { id: guild.roles.everyone,    deny:  [PermissionFlagsBits.ViewChannel] },
      { id: user.id,                 allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] },
      { id: CONFIG.STAFF_ROLE_ID,    allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages] },
    ],
  };

  // Place in ticket category if set
  if (store.ticketCategoryId) {
    const cat = guild.channels.cache.get(store.ticketCategoryId);
    if (cat?.type === ChannelType.GuildCategory) channelOptions.parent = store.ticketCategoryId;
  }

  const ticketChannel = await guild.channels.create(channelOptions);

  store.tickets.set(ticketChannel.id, {
    userId: user.id, claimed: null, claimedAt: null,
    shopName: store.shopName, category,
    createdAt: Date.now(), ticketNumber: num,
  });

  const embed = ticketOpenEmbed(user, category, store.shopName, num);
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket_claim").setLabel("📌  Claim").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("ticket_close").setLabel("🔒  Close").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId("ticket_close_reason").setLabel("📝  Close w/ Reason").setStyle(ButtonStyle.Secondary),
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket_fastanswer").setLabel("⚡  Fast Answer").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("ticket_addnote").setLabel("🗒️  Add Note").setStyle(ButtonStyle.Secondary),
  );

  await ticketChannel.send({ content: `<@${user.id}> <@&${CONFIG.STAFF_ROLE_ID}>`, embeds: [embed], components: [row1, row2] });
  return interaction.reply({
    embeds: [new EmbedBuilder()
      .setDescription(`✅  Ticket opened: <#${ticketChannel.id}>`)
      .setColor(COLORS.success)],
    ephemeral: true,
  });
}

// ──────────────────────────────────────────────────────────────
//  CLOSE TICKET
// ──────────────────────────────────────────────────────────────
async function closeTicket(interaction, guild, channel, reason) {
  const ticket = store.tickets.get(channel.id);
  if (!ticket) {
    return interaction.reply({
      embeds: [new EmbedBuilder().setDescription("❌  This is not a ticket channel.").setColor(COLORS.danger)],
      ephemeral: true,
    });
  }

  await interaction.deferReply();

  // Fetch messages for transcript
  const fetched = await channel.messages.fetch({ limit: 100 });
  const lines = [...fetched.values()].reverse().map(m =>
    `[${new Date(m.createdTimestamp).toISOString()}] ${m.author.tag}: ${m.content || (m.attachments.size ? "[attachment]" : "[embed]")}`
  );
  const transcriptText = lines.join("\n");

  // Send transcript
  if (store.transcripts) {
    const trCh = guild.channels.cache.get(store.transcripts);
    if (trCh) {
      const buf  = Buffer.from(transcriptText, "utf-8");
      const file = new AttachmentBuilder(buf, { name: `transcript-${channel.name}.txt` });
      await trCh.send({ embeds: [ticketTranscriptEmbed(channel, ticket, reason, fetched.size)], files: [file] });
    }
  }

  // DM the ticket creator
  try {
    const ticketMember = await guild.members.fetch(ticket.userId);
    const dmEmbed = new EmbedBuilder()
      .setTitle("🔒  Your Ticket Has Been Closed")
      .addFields(
        { name: "🎫  Ticket",   value: `#${ticket.ticketNumber} — ${ticket.category}`, inline: true },
        { name: "🏪  Shop",     value: ticket.shopName, inline: true },
        ...(reason ? [{ name: "📝  Reason", value: reason }] : []),
      )
      .setColor(COLORS.neutral)
      .setTimestamp()
      .setFooter({ text: "Need more help? Open a new ticket." });
    await ticketMember.user.send({ embeds: [dmEmbed] }).catch(() => {});
  } catch {}

  store.tickets.delete(channel.id);

  await interaction.editReply({
    embeds: [new EmbedBuilder().setDescription("🔒  Ticket closing in 5 seconds…").setColor(COLORS.neutral)],
  });
  setTimeout(() => channel.delete().catch(() => {}), 5000);
}

// ──────────────────────────────────────────────────────────────
//  END GIVEAWAY
// ──────────────────────────────────────────────────────────────
async function endGiveaway(msgId, guild) {
  const gw = store.giveaways.get(msgId);
  if (!gw || gw.ended) return;
  gw.ended = true;

  const channel = guild.channels.cache.get(gw.channelId);
  if (!channel) return;

  const entries = [...gw.entries];

  if (!entries.length) {
    const embed = new EmbedBuilder()
      .setTitle("🎉  Giveaway Ended")
      .setDescription(`**Prize:** ${gw.prize}\n\n❌  No entries — no winner.`)
      .setColor(COLORS.neutral).setTimestamp();
    return channel.send({ embeds: [embed] });
  }

  const shuffled = entries.sort(() => Math.random() - 0.5);
  const winners  = shuffled.slice(0, Math.min(gw.winnersCount, entries.length));
  const mentions = winners.map(id => `<@${id}>`).join(", ");

  const embed = new EmbedBuilder()
    .setTitle("🎉  Giveaway Ended!")
    .setDescription(`**Prize:** ${gw.prize}\n**Winner${winners.length > 1 ? "s" : ""}:** ${mentions}`)
    .setColor(COLORS.success).setTimestamp()
    .setFooter({ text: "Congratulations! 🎊" });

  await channel.send({ content: `🎉  ${mentions}`, embeds: [embed] });

  // DM winners
  for (const id of winners) {
    try {
      const m = await guild.members.fetch(id);
      await m.user.send({
        embeds: [new EmbedBuilder()
          .setTitle("🎉  You Won!")
          .setDescription(`You won the giveaway in **${guild.name}**!\n**Prize:** ${gw.prize}\n\nContact staff to claim your prize.`)
          .setColor(COLORS.gold).setTimestamp()],
      });
    } catch {}
  }

  // Disable button on original message
  try {
    const msg = await channel.messages.fetch(msgId);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("giveaway_enter").setLabel("🎉  Giveaway Ended").setStyle(ButtonStyle.Secondary).setDisabled(true),
    );
    await msg.edit({ components: [row] });
  } catch {}
}

// ──────────────────────────────────────────────────────────────
//  RESUME GIVEAWAYS ON RESTART
// ──────────────────────────────────────────────────────────────
function checkGiveaways() {
  for (const [id, gw] of store.giveaways) {
    if (gw.ended) continue;
    const remaining = gw.endTime - Date.now();
    client.guilds.cache.forEach(g => {
      if (remaining <= 0) endGiveaway(id, g);
      else setTimeout(() => endGiveaway(id, g), remaining);
    });
  }
}

// ──────────────────────────────────────────────────────────────
//  ERROR HANDLING
// ──────────────────────────────────────────────────────────────
process.on("unhandledRejection", err => console.error("Unhandled rejection:", err));
process.on("uncaughtException",  err => console.error("Uncaught exception:", err));

client.on("error", err => console.error("Client error:", err));

// ──────────────────────────────────────────────────────────────
//  LOGIN
// ──────────────────────────────────────────────────────────────
client.login(CONFIG.TOKEN).catch(err => {
  console.error("❌  Login failed:", err.message);
  process.exit(1);
});
