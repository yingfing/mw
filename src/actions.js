// ============ 内置工具集（helpers）：技能代码可调用的高层动作 ============
const { pathfinder, Movements, goals: { GoalNear, GoalBlock } } = require("mineflayer-pathfinder");
const { Vec3 } = require("vec3");

function createHelpers(bot) {
  bot.loadPlugin(pathfinder); // 幂等

  // 兼容三种调用姿势：goto(x,y,z) / goto([x,y,z]) / goto([x,y,z], range)
  async function goto(x, y, z, range = 0) {
    if (Array.isArray(x)) {
      if (typeof y === "number" && z === undefined) { range = y; }
      [x, y, z] = x;
    }
    const movements = new Movements(bot);
    bot.pathfinder.setMovements(movements);
    const goal = range > 0 ? new GoalNear(x, y, z, range) : new GoalBlock(x, y, z);
    await bot.pathfinder.goto(goal);
  }

  return {
    goto,

    async dig(x, y, z) {
      await goto(x, y, z, 3);
      const block = bot.blockAt(new Vec3(x, y, z));
      if (!block || block.name === "air") throw new Error(`(${x},${y},${z}) 没有可挖方块`);
      await bot.dig(block);
      return `已挖掉 ${block.name}`;
    },

    async collect(blockName, count = 1, maxDistance = 64) {
      const collectBlock = require("mineflayer-collectblock");
      bot.loadPlugin(collectBlock);
      const blocks = bot.findBlocks({
        matching: (b) => b.name === blockName,
        maxDistance, count: count * 3,
      });
      if (!blocks.length) throw new Error(`范围内没有找到 ${blockName}`);
      const targets = blocks.slice(0, count).map((p) => bot.blockAt(p));
      await bot.collectBlock.collect(targets);
      return `已收集 ${count} 个 ${blockName}`;
    },

    async place(blockName, x, y, z) {
      const target = bot.inventory.items().find((i) => i.name === blockName);
      if (!target) throw new Error(`背包里没有 ${blockName}`);
      await bot.equip(target, "hand");
      const ref = bot.blockAt(new Vec3(x, y, z));
      if (!ref) throw new Error("目标位置无效");
      await goto(x, y, z + 1, 2);
      await bot.placeBlock(ref, new Vec3(0, 1, 0));
      return `已放置 ${blockName}`;
    },

    async craft(itemName, count = 1) {
      const itemId = (bot.registry.itemsByName[itemName] || {}).id;
      if (!itemId) throw new Error(`未知物品: ${itemName}`);
      const recipe = bot.recipesAll(itemId, null, null)[0];
      if (!recipe) throw new Error(`没有 ${itemName} 的配方或缺少材料`);
      if (recipe.requiresTable) {
        const table = bot.findBlock({ matching: (b) => b.name === "crafting_table", maxDistance: 8 });
        if (!table) throw new Error("合成需要工作台，但附近 8 格内没有");
      }
      await bot.craft(recipe, count);
      return `已合成 ${count} 个 ${itemName}`;
    },

    async equip(itemName) {
      const item = bot.inventory.items().find((i) => i.name === itemName);
      if (!item) throw new Error(`背包里没有 ${itemName}`);
      await bot.equip(item, "hand");
      return `已手持 ${itemName}`;
    },

    async attack(entityName) {
      const target = Object.values(bot.entities).find(
        (e) => (e.name || "").includes(entityName)
          && e.position.distanceTo(bot.entity.position) < 8);
      if (!target) throw new Error(`附近没有 ${entityName}`);
      for (let i = 0; i < 6; i++) {
        await bot.lookAt(target.position.offset(0, target.height, 0));
        bot.attack(target);
        await new Promise((r) => setTimeout(r, 500));
        if (!bot.entities[target.id]) break;
      }
      return "攻击完成";
    },

    async sleep() {
      const bed = bot.findBlock({ matching: (b) => b.name.includes("bed"), maxDistance: 32 });
      if (!bed) throw new Error("附近 32 格内没有床");
      await bot.sleep(bed);
    },

    say(msg) {
      bot.chat(String(msg).slice(0, 200));
      return "已发送";
    },
  };
}

module.exports = { createHelpers };
