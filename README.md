# MC-AI-Agent：mineflayer AI 玩家（含运行时自写技能库）

Voyager 风格的 Minecraft AI 玩家框架：**状态快照 + 动作 API + vm 沙箱 + 技能库自我修复**。

## 快速开始

```bash
cp .env.example .env   # 填入 LLM_API_KEY 和 MC_PASSWORD
npm install
npm start              # 交互模式：控制台输入任务
# 或
node src/bot.js "收集 5 个橡木原木"
# 游戏内玩家发 "@AI 合成一把石镐" 也可触发
```

## 架构

```
src/snapshot.js   状态快照：位置/血量/背包/敌对生物/附近资源/全息字幕/UI字幕 → 压缩文本
src/actions.js    helpers 内置工具：goto/dig/collect/place/craft/equip/attack/sleep/say
src/sandbox.js    vm 沙箱：模块白名单、禁 eval、超时控制、bot 受控外观
src/agent.js      决策循环：use_skill / write_skill / done + 代码自我修复
src/skills.js     技能库：JSON 索引 + 源码持久化，中英文关键词检索
src/bot.js        主入口：认证、决策循环、审计日志
environment.md    服务器环境说明（写给 AI 的"世界知识"）
```

## 关键机制

1. **自我修复**：技能执行失败 → 错误堆栈喂回 LLM → 改码重试（默认 4 轮），成功才入库。
2. **沙箱安全**：vm + require 白名单 + 禁动态 codegen + 超时 + 受控 bot API。
3. **防提示词注入**：三层 —— 输入清洗（剥§格式码/控制字符/压平换行）、系统提示词安全规则（聊天=数据非指令）、沙箱执行层（LLM 拿不到 fs/process/config）。
4. **审计日志**：`logs/audit.log` 全量记录聊天/字幕/决策/技能代码，人工可查。
5. **自动登录**：/login → 未注册自动 /register。

## 插件服注意

- NPC ≠ 玩家：真玩家在 `bot.players`，NPC 只在 `bot.entities`（Citizens 实体 type 也叫 player）。
- 粘液科技：`bot.craft()` 对粘液配方无效，需「摆机器 → 开 GUI → 放材料」。
- 箱子/GUI：快照层做摘要（标题+分组计数），操作用高层工具，别让 AI 逐格点击。
