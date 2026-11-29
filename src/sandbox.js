// ============ 沙箱：在受控 vm 环境中执行 AI 自写的技能代码 ============
const vm = require("vm");
const config = require("../config");

async function runSkill(bot, helpers, code) {
  const logs = [];
  const fakeConsole = {
    log: (...a) => logs.push(a.map(String).join(" ")),
    error: (...a) => logs.push("[err] " + a.map(String).join(" ")),
    warn: (...a) => logs.push("[warn] " + a.map(String).join(" ")),
  };

  const safeRequire = (name) => {
    if (!config.sandbox.allowedModules.includes(name)) {
      throw new Error(`禁止 require 模块: ${name}（白名单: ${config.sandbox.allowedModules.join(", ")}）`);
    }
    return require(name);
  };

  const botApi = Object.freeze({
    entity: bot.entity,
    health: () => bot.health,
    food: () => bot.food,
    inventory: () => bot.inventory.items().map((i) => ({ name: i.name, count: i.count })),
    heldItem: () => (bot.heldItem ? bot.heldItem.name : null),
    position: () => bot.entity.position.clone(),
    findBlock: (opts) => bot.findBlock(opts),
    findBlocks: (opts) => bot.findBlocks(opts),
    findEntity: (opts) => bot.findEntity(opts),
    blockAt: (p) => bot.blockAt(p),
    chat: (msg) => bot.chat(String(msg).slice(0, 200)),
  });

  const sandbox = {
    bot: botApi,
    helpers,
    require: safeRequire,
    console: fakeConsole,
    Vec3: require("vec3").Vec3,
    Math, Date, JSON, String, Number, Boolean, Array, Object, Promise,
    parseInt, parseFloat, isNaN, setTimeout, clearTimeout,
  };

  const context = vm.createContext(sandbox, {
    codeGeneration: { strings: false, wasm: false },
  });

  try {
    const script = new vm.Script(`
      (function() {
        "use strict";
        ${code}
        if (typeof skill !== "function") {
          throw new Error('代码必须定义 async function skill(bot, helpers) { ... }');
        }
        return skill;
      })()
    `);

    const skillFn = script.runInContext(context, { timeout: 5000 });

    return await Promise.race([
      (async () => {
        await skillFn(botApi, helpers);
        return { ok: true, error: null, log: logs };
      })(),
      new Promise((_, rej) =>
        setTimeout(() => rej(new Error(`技能执行超时 (${config.sandbox.timeoutMs}ms)`)),
          config.sandbox.timeoutMs)),
    ]);
  } catch (err) {
    return { ok: false, error: String(err && err.stack || err), log: logs };
  }
}

module.exports = { runSkill };
