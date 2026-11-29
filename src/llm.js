// ============ LLM 客户端：OpenAI 兼容接口（OpenAI / DeepSeek / Ollama 等） ============
const config = require("../config");

async function chat(messages, retries = 3) {
  const { baseUrl, apiKey, model, temperature, maxTokens } = config.llm;
  if (!apiKey) {
    throw new Error("请设置环境变量 LLM_API_KEY（OpenAI 兼容接口）");
  }
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model, temperature, max_tokens: maxTokens,
        messages,
      }),
    });
    // 限流/服务器错误：按提示等待后重试（指数退避）
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      let wait = (attempt + 1) * 5000;
      const body = await res.text().catch(() => "");
      const m = body.match(/resets at: ([\d\- :]+)/);
      if (res.status === 429 && m) {
        const resetAt = new Date(m[1].replace(" ", "T") + "Z").getTime();
        const delta = resetAt - Date.now();
        if (delta > 0 && delta < 60000) wait = delta + 1000;
      }
      console.log(`[llm] ${res.status} 限流，${Math.round(wait / 1000)}s 后重试 (${attempt + 1}/${retries})`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) {
      throw new Error(`LLM 请求失败 ${res.status}: ${await res.text()}`);
    }
    const data = await res.json();
    return data.choices[0].message.content;
  }
  throw new Error("LLM 重试次数用尽");
}

module.exports = { chat };
