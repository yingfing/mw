// ============ 状态快照：把 bot 当前状态压缩成简洁文本，供 LLM 决策 ============

const DANGER_MOBS = ["zombie", "skeleton", "spider", "creeper", "witch",
  "enderman", "drowned", "husk", "phantom", "pillager", "vindicator"];

// ---- 输入清洗：服务器传来的所有文本（聊天、物品名、实体名、GUI标题）都视为"数据"，
// ---- 剥掉控制字符/格式码/换行并截断，防止把伪装成指令的内容注入 LLM 上下文
const MAX_TEXT_LEN = 100;
function sanitize(text) {
  if (text == null) return "";
  return String(text)
    .replace(/\u00a7./g, "")
    .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "")
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .slice(0, MAX_TEXT_LEN);
}

// ============ 空中悬浮字幕 ============
// 全息显示插件把信息放在空中实体上：text_display/item_display/block_display 或 armor_stand
function entityText(e) {
  let out = "";
  for (const key of ["customName", "displayName"]) {
    const v = e[key];
    if (typeof v === "string" && v) out += v;
    else if (v && typeof v === "object" && typeof v.text === "string") out += v.text;
  }
  if (Array.isArray(e.metadata)) {
    for (const m of e.metadata) {
      if (!m) continue;
      if (typeof m === "string") out += m;
      else if (typeof m === "object") {
        if (typeof m.text === "string") out += m.text;
        else if (m.value && typeof m.value.text === "string") out += m.value.text;
      }
    }
  }
  return sanitize(out);
}

const HOLO_TYPES = ["text_display", "item_display", "block_display", "armor_stand"];

function collectHolograms(bot) {
  const pos = bot.entity.position;
  const found = [];
  for (const e of Object.values(bot.entities)) {
    if (e === bot.entity || !e.position || !e.type) continue;
    if (!HOLO_TYPES.includes(e.type)) continue;
    if (e.position.distanceTo(pos) > 24) continue;
    const text = entityText(e);
    if (!text) continue;
    if (!found.includes(text)) found.push(text);
  }
  return found;
}

// ============ 屏幕 UI 字幕采集 ============
function attachUiText(bot) {
  bot._ui = { title: "", subtitle: "", actionbar: "", bossbar: "" };
  const set = (k, v) => { bot._ui[k] = sanitize(v); };

  bot.on("title", (text, type) => {
    const t = String(type || "").toLowerCase();
    if (t.includes("title")) set("title", text);
    else if (t.includes("subtitle")) set("subtitle", text);
    else set("actionbar", text);
  });
  bot.on("message", (jsonMsg, position) => {
    const pos = typeof position === "number" ? position : (position && position.position);
    if (pos === 2) set("actionbar", jsonMsg ? jsonMsg.toString() : "");
  });
  bot._client.on("boss_bar", (packet) => {
    if (packet && packet.title) set("bossbar", packet.title.text || JSON.stringify(packet.title).slice(0, MAX_TEXT_LEN));
  });
  bot._client.on("bossbar", (packet) => {
    if (packet && packet.title) set("bossbar", packet.title.text || JSON.stringify(packet.title).slice(0, MAX_TEXT_LEN));
  });
  const expire = (k) => setTimeout(() => { bot._ui[k] = ""; }, 3000);
  bot.on("title", () => { expire("title"); expire("subtitle"); });
}

// 简易聊天记录（供快照用）。聊天是最高危的注入通道，标注来源并清洗。
function attachChatLog(bot) {
  bot._chatLog = [];
  bot.on("chat", (username, message) => {
    const u = sanitize(username);
    const m = sanitize(message);
    bot._chatLog.push(`<玩家:${u}> ${m}`);
    if (bot._chatLog.length > 10) bot._chatLog.shift();
  });
}

function snapshot(bot) {
  const lines = [];
  const pos = bot.entity.position;
  lines.push(`位置: (${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)})`);
  lines.push(`生命: ${bot.health}/20  饥饿: ${bot.food}/20`);

  const items = bot.inventory.items().map((i) => `${sanitize(i.name)} x${i.count}`);
  lines.push(`背包: ${items.length ? items.join(", ") : "(空)"}`);
  const held = bot.heldItem ? bot.heldItem.name : "空手";
  lines.push(`手持: ${held}`);

  const mobs = Object.values(bot.entities)
    .filter((e) => {
      if (!e.name || e === bot.entity) return false;
      if (!DANGER_MOBS.some((m) => sanitize(e.name).includes(m))) return false;
      return e.position.distanceTo(pos) < 16;
    })
    .map((e) => `${sanitize(e.name)}@(${e.position.x.toFixed(0)},${e.position.y.toFixed(0)},${e.position.z.toFixed(0)})`);
  if (mobs.length) lines.push(`⚠ 周围敌对生物: ${mobs.join(", ")}`);

  const players = Object.values(bot.players)
    .filter((p) => p.entity && p.entity !== bot.entity)
    .map((p) => p.username);
  if (players.length) lines.push(`附近玩家: ${players.join(", ")}`);

  try {
    const targets = [
      { name: "iron_ore", depth: 32 },
      { name: "coal_ore", depth: 16 },
      { name: "oak_log", depth: 24 },
      { name: "crafting_table", depth: 16 },
    ];
    const found = [];
    for (const t of targets) {
      const b = bot.findBlock({ matching: (block) => block.name === t.name, maxDistance: t.depth, count: 1 });
      if (b) found.push(`${t.name}@(${b.position.x.toFixed(0)},${b.position.y.toFixed(0)},${b.position.z.toFixed(0)})`);
    }
    if (found.length) lines.push(`附近资源: ${found.join(", ")}`);
  } catch (_) {}

  const holos = collectHolograms(bot);
  if (holos.length) lines.push(`空中字幕: ${holos.join(" | ")}`);

  const ui = bot._ui || {};
  const uiParts = Object.entries(ui).filter(([k, v]) => v);
  if (uiParts.length) lines.push(`屏幕字幕: ${uiParts.map(([k, v]) => `[${k}]${v}`).join(" | ")}`);

  const recent = bot._chatLog ? bot._chatLog.slice(-3) : [];
  if (recent.length) lines.push(`最近聊天: ${recent.join(" | ")}`);

  return lines.join("\n");
}

module.exports = { snapshot, attachChatLog, attachUiText, sanitize, entityText };
