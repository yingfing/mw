// ============ 主入口：mineflayer bot + Agent 决策循环 ============
// 用法: node src/bot.js "任务"  或 node src/bot.js（交互模式）
// 游戏内玩家发 "@AI 任务" 也可触发
const mineflayer = require("mineflayer");
const readline = require("readline");
const config = require("../config");
const fs = require("fs");
const path = require("path");
const { snapshot, attachChatLog, attachUiText } = require("./snapshot");
const { SkillLibrary } = require("./skills");
const { decide, executeWithRepair, createHelpers } = require("./agent");
const { runSkill } = require("./sandbox");

// ---- 审计日志：所有游戏内聊天、字幕、AI决策落盘，供人工检查注入攻击 ----
const LOG_DIR = path.join(__dirname, "..", "logs");
fs.mkdirSync(LOG_DIR, { recursive: true });
function audit(tag, text) {
  const line = `[${new Date().toISOString()}] [${tag}] ${text}\n`;
  fs.appendFileSync(path.join(LOG_DIR, "audit.log"), line);
}

// 可选：环境说明文件
let ENV_TEXT = "";
try {
  ENV_TEXT = fs.readFileSync("./environment.md", "utf8");
} catch (_) {
  ENV_TEXT = "原版/常见插件混合服务器。";
}

function createBot() {
  const bot = mineflayer.createBot({ ...config.mc });

  bot.once("spawn", () => {
    console.log(`[bot] 已进入服务器: ${config.mc.host}，玩家: ${bot.username}`);

    // ---- 登录插件自动 /login、/register ----
    const pwd = config.login.password;
    let authDone = false;
    function tryAuth(cmd) {
      console.log(`[bot] 认证: ${cmd.split(" ")[0]}`);
      bot.chat(cmd);
    }
    if (pwd) {
      setTimeout(() => { if (!authDone) tryAuth(`/login ${pwd}`); }, config.login.registerDelayMs);
      bot.on("message", (msg) => {
        const text = String(msg && msg.toString ? msg.toString() : "").toLowerCase();
        if (!text || authDone) return;
        if (/未注册|尚未注册|没有注册|not registered|please register|请先注册|/l </.test(text)) {
          if (!authDone && /未注册|尚未注册|没有注册|not registered|please register|请先注册/.test(text)) {
            tryAuth(`/register ${pwd} ${pwd}`);
          }
        } else if (/注册成功|登录成功|welcome back|logged in|已登录/.test(text)) {
          authDone = true;
          console.log("[bot] ✅ 登录插件认证通过");
        }
      });
    }

    const lib = new SkillLibrary();
    const helpers = createHelpers(bot);
    attachChatLog(bot);
    attachUiText(bot);

    // 全量审计：聊天、系统消息、字幕
    bot.on("message", (msg) => {
      const text = String(msg && msg.toString ? msg.toString() : "").trim();
      if (text) audit("chat", text);
    });
    bot.on("title", (text, type) => { if (text) audit("ui", `[${type}] ${text}`); });
    bot.on("whisper", (from, msg) => audit("whisper", `<${from}> ${msg}`));

    async function runTask(task) {
      console.log(`\n[agent] 开始任务: ${task}`);
      let lastResult = null;

      for (let step = 0; step < config.agent.maxStepsPerTask; step++) {
        const retrieved = lib.retrieve(task);
        const skillExamples = retrieved
          .map((s) => {
            const code = lib.readCode(s);
            return `### 技能「${s.name}」（任务: ${s.task}，成功率 ${s.uses ? Math.round(s.success / s.uses * 100) : "未知"}%）\n${code || ""}`;
          })
          .join("\n\n") || null;

        let decision;
        try {
          decision = await decide(ENV_TEXT, snapshot(bot), task, skillExamples, lastResult);
        } catch (e) {
          console.error("[agent] LLM 决策失败:", e.message);
          return;
        }

        console.log(`[agent] step ${step}: ${decision.action} — ${decision.reason || ""}`);
        audit("decision", `${decision.action} ${decision.reason || ""}`);

        if (decision.action === "done") {
          console.log(`[agent] ✅ 任务完成: ${decision.message}`);
          if (decision.message) bot.chat(decision.message);
          return;
        }

        if (decision.action === "write_skill") {
          console.log("[agent] → 编写并测试新技能...");
          audit("skill_code", `${(decision.description || task).slice(0, 80)}\n${decision.code}`);
          const result = await executeWithRepair(
            bot, helpers, decision.description || task, decision.code, ENV_TEXT,
            (i, r) => console.log(`  尝试#${i + 1}: ${r.ok ? "成功" : "失败 " + (r.error || "").split("\n")[0]}`));

          if (result.ok) {
            const entry = lib.save(task, result.code, decision.description || task);
            lib.record(entry, true);
            console.log(`[agent] 💾 技能已入库: ${entry.name}`);
            lastResult = `新技能已成功执行并入库（${entry.name}）`;
          } else {
            lastResult = `技能编写失败:\n${result.error}`;
            console.log(`[agent] ❌ ${lastResult}`);
          }
        } else if (decision.action === "use_skill") {
          const entry = lib.list().find((s) => s.name === decision.skill);
          if (!entry) {
            lastResult = `找不到技能 ${decision.skill}，可用: ${lib.list().map((s) => s.name).join(", ")}`;
            continue;
          }
          const code = lib.readCode(entry);
          const result = await runSkill(bot, helpers, code);
          lib.record(entry, result.ok);
          lastResult = result.ok
            ? `技能 ${entry.name} 执行成功`
            : `技能 ${entry.name} 执行失败: ${result.error}`;
          console.log(`[agent] ${lastResult}`);
        } else {
          lastResult = `未知动作 ${decision.action}`;
        }
      }
      console.log("[agent] ⚠ 达到最大步数，任务中止");
    }

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.on("line", (line) => {
      const task = line.trim();
      if (!task) return;
      runTask(task).catch((e) => console.error("[agent]", e));
    });

    const argTask = process.argv.slice(2).join(" ");
    if (argTask) runTask(argTask);

    bot.on("chat", (username, message) => {
      const m = message.match(/^@ai\s+(.+)/i);
      if (m) runTask(m[1]);
    });
  });

  // 把 NBT 样式的聊天组件拍平成纯文本
  function flattenKick(r) {
    const collect = (o, acc = []) => {
      if (!o || typeof o !== "object") return acc;
      if (typeof o.text === "string" && o.value === undefined) acc.push(o.text);
      else if (o.text && o.text.value !== undefined) acc.push(o.text.value);
      for (const v of Object.values(o || {})) collect(v, acc);
      return acc;
    };
    return collect(r).join("");
  }

  bot.on("kicked", (r) => {
    console.log("[bot] 被踢出，完整消息:\n" + flattenKick(r));
    console.log("[bot] 15 秒后自动重连...");
    setTimeout(() => { createBot(); }, 15000);
  });
  bot.on("error", (e) => console.log("[bot] 错误:", e.message));
  return bot;
}

if (require.main === module) createBot();
module.exports = { createBot };
