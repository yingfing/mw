// ============ 技能库：AI 自写代码的持久化存储与检索 ============
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const config = require("../config");

class SkillLibrary {
  constructor() {
    this.dir = path.resolve(config.skillLibrary.path);
    fs.mkdirSync(this.dir, { recursive: true });
    this.indexFile = path.join(this.dir, "index.json");
    this.index = this._loadIndex();
  }

  _loadIndex() {
    try {
      return JSON.parse(fs.readFileSync(this.indexFile, "utf8"));
    } catch (_) {
      return [];
    }
  }

  _saveIndex() {
    fs.writeFileSync(this.indexFile, JSON.stringify(this.index, null, 2));
  }

  list() { return this.index; }

  save(task, code, description) {
    const existing = this.index.find(
      (s) => s.name === description || s.task === task);
    if (existing) {
      existing.task = task;
      existing.description = description;
      existing.file = existing.file || this._writeFile(code);
      existing.updatedAt = Date.now();
      this._saveIndex();
      return existing;
    }
    const name = this._nameOf(description);
    const entry = {
      id: crypto.randomUUID(),
      name,
      task,
      description,
      file: this._writeFile(code),
      createdAt: Date.now(),
      uses: 0,
      success: 0,
    };
    this.index.push(entry);
    this._saveIndex();
    return entry;
  }

  _writeFile(code) {
    const file = path.join(this.dir, `skill_${Date.now()}.js`);
    fs.writeFileSync(file, code);
    return file;
  }

  _nameOf(description) {
    const m = description.match(/skill:\s*([a-zA-Z0-9_]+)/);
    if (m) return m[1];
    return description.slice(0, 40).replace(/\s+/g, "_");
  }

  // 检索：关键词重叠 + 中文单字重叠计分（零依赖；升级向量检索时替换此函数）
  retrieve(taskText, k = config.skillLibrary.maxRetrieved) {
    const words = new Set(taskText.toLowerCase().split(/[^a-z0-9\u4e00-\u9fff]+/));
    return this.index
      .map((s) => {
        const dText = (s.task + " " + s.description).toLowerCase();
        const dWords = new Set(dText.split(/[^a-z0-9\u4e00-\u9fff]+/));
        let score = 0;
        for (const w of words) if (dWords.has(w)) score++;
        const dCJK = new Set((dText.match(/[^\x00-\x7F]/g) || []).filter((c) => /\p{Script=Han}/u.test(c)));
        const tCJK = new Set((taskText.match(/[^\x00-\x7F]/g) || []).filter((c) => /\p{Script=Han}/u.test(c)));
        for (const c of tCJK) if (dCJK.has(c)) score += 0.5;
        return { ...s, score };
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }

  readCode(entry) {
    try {
      return fs.readFileSync(path.resolve(this.dir, path.basename(entry.file)), "utf8");
    } catch (_) {
      return null;
    }
  }

  record(entry, ok) {
    const e = this.index.find((s) => s.id === entry.id);
    if (e) {
      e.uses++;
      if (ok) e.success++;
      this._saveIndex();
    }
  }
}

module.exports = { SkillLibrary };
