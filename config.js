// ============ 配置 ============
// 可用环境变量覆盖，或直接改这里的默认值
// 本地开发：复制 .env.example 为 .env 填入密钥（.env 已被 .gitignore 排除）

// 轻量 .env 加载（无需 dotenv 依赖）
const fs = require("fs");
const path = require("path");
const envFile = path.join(__dirname, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

module.exports = {
  // ---- Minecraft 服务器 ----
  mc: {
    host: process.env.MC_HOST || "go.muzhou.top",
    port: parseInt(process.env.MC_PORT || "25565"),
    username: process.env.MC_USERNAME || "AI_Agent",
    // 服务器为 Java 1.21.11（兼容 1.17+）。mineflayer 对最新版本支持常有滞后，
    // 先留 false 自动探测；连不上或版本报错时，到
    // https://prismarinejs.github.io/mineflayer/#/ 查看已支持版本后在此写死，如 "1.21.4"
    version: process.env.MC_VERSION || false,
    auth: process.env.MC_AUTH || "offline", // 服务器若开了正版验证，需改 "microsoft"
  },

  // ---- 登录插件（/login /register）----
  login: {
    // ⚠️ 游戏内账号密码：从环境变量 MC_PASSWORD 读取，不写入代码
    password: process.env.MC_PASSWORD || "",
    registerDelayMs: 3000, // 进服后等待再发指令
  },

  // ---- LLM（OpenAI 兼容接口）----
  llm: {
    baseUrl: process.env.LLM_BASE_URL || "https://api.openai.com/v1",
    apiKey: process.env.LLM_API_KEY || "", // ⚠️ 密钥请用环境变量，勿写入代码
    model: process.env.LLM_MODEL || "gpt-4o",
    temperature: 0.2,
    maxTokens: 2048,
  },

  // ---- Agent 行为 ----
  agent: {
    maxStepsPerTask: 25,
    maxSkillRetry: 4,
  },

  // ---- 技能库 ----
  skillLibrary: {
    path: process.env.SKILL_LIB_PATH || "./skills",
    maxRetrieved: 3,
  },

  // ---- 沙箱 ----
  sandbox: {
    timeoutMs: 180000,
    allowedModules: ["mineflayer-pathfinder", "mineflayer-collectblock", "mineflayer-tool", "vec3"],
  },
};
