"use strict";
// Вкладки, «Генерация промпта», «Параметры» и библиотека шаблонов.
// Хранение (settings.json рядом с server.py):
//   {"переменные": {"имя": "текст"},
//    "шаблоны": {"<вид>": {"название": "...", "до": "...", "после": "..."}}}
// Шаблоны поставляются в templates.json; переопределения живут в settings.json.
//
// ПЕРЕМЕННЫЕ В ТЕКСТАХ: {имя} и {имя="дефолт"}. Цепочка разрешения:
//   1. значение из панели переменных шаблона (если отлично от дефолта);
//   2. глобальный параметр из «Параметры»;
//   3. дефолт из текста шаблона;
//   4. ничего нет — оставить как есть + пометка.
const PromptTool = {
  vars: {},
  templates: {},

  boot() {
    document.querySelectorAll("#tabs button").forEach(b =>
      b.addEventListener("click", () => this.showTab(b.dataset.tab)));
    document.getElementById("build").addEventListener("click", () => this.build());
    document.getElementById("copy").addEventListener("click", () => this.copyResult());
    document.getElementById("gen-ai").addEventListener("click", () => this.generate());
    this.bindPromptPanel();
    document.getElementById("params-add").addEventListener("click", () => this.addRow("", ""));
    document.getElementById("params-save").addEventListener("click", () => this.save());
    document.getElementById("params-load").addEventListener("click", () => this.load(true));
    document.getElementById("tpl").addEventListener("change", () => this.onTemplate());
    this.load(false);
  },

  showTab(id) {
    document.querySelectorAll("#tabs button").forEach(b =>
      b.classList.toggle("active", b.dataset.tab === id));
    document.querySelectorAll("main > section.tab").forEach(s =>
      s.classList.toggle("active", s.id === "tab-" + id));
  },

  // ── шаблоны ─────────────────────────────────────────────────────────
  onTemplate() {
    const id = document.getElementById("tpl").value;
    const box = document.getElementById("tpl-vars");
    box.innerHTML = "";
    const t = this.templates[id];
    if (!t) return;
    document.getElementById("pre").value = t["до"] || "";
    document.getElementById("post").value = t["после"] || "";
    const seen = new Set();
    for (const text of [t["до"] || "", t["после"] || ""]) {
      for (const m of text.matchAll(/\{([^{}]+?)\}/g)) {
        const p = this.parseVar(m[1]);
        if (!p || seen.has(p.name)) continue;
        seen.add(p.name);
        box.appendChild(this.varRow(p));
      }
    }
  },

  varRow(p) {
    const row = document.createElement("div");
    row.className = "tvar";
    row.dataset.name = p.name;
    row.dataset.default = p.def === null ? "" : p.def;
    row.innerHTML =
      '<span class="brace">{</span><span class="tname"></span>' +
      '<span class="brace">}</span><input placeholder="значение">';
    row.querySelector(".tname").textContent = p.name;
    row.querySelector("input").value = p.def === null ? "" : p.def;
    return row;
  },

  parseVar(inner) {
    const m = String(inner).match(/^\s*([\wА-Яа-яЁё.-]+)\s*(?:=\s*"([^"]*)")?\s*$/);
    if (!m) return null;
    return { name: m[1], def: m[2] !== undefined ? m[2] : null };
  },

  // ── сборка ──────────────────────────────────────────────────────────
  build() {
    const unknown = new Set();
    const blocks = ["pre", "user", "post"]
      .map(i => document.getElementById(i).value);
    const defs = {};
    for (const b of blocks) {
      for (const m of b.matchAll(/\{([^{}]+?)\}/g)) {
        const p = this.parseVar(m[1]);
        if (p && !(p.name in defs)) defs[p.name] = p.def;
      }
    }
    const overrides = {};
    for (const row of document.querySelectorAll("#tpl-vars .tvar")) {
      const val = row.querySelector("input").value;
      if (val.trim() !== "" && val !== row.dataset.default) {
        overrides[row.dataset.name] = val;
      }
    }
    const resolved = {};
    for (const [name, def] of Object.entries(defs)) {
      if (overrides[name] !== undefined) resolved[name] = overrides[name];
      else if (this.vars[name] !== undefined && this.vars[name] !== "") resolved[name] = this.vars[name];
      else if (def !== null) resolved[name] = def;
    }
    const out = blocks
      .filter(b => b.trim() !== "")
      .join("\n")
      .replace(/\{([^{}]+?)\}/g, (tok, inner) => {
        const p = this.parseVar(inner);
        if (!p) return tok;
        if (p.name in resolved) return resolved[p.name];
        unknown.add(p.name);
        return tok;
      });
    document.getElementById("result").value = out;
    document.getElementById("prompt-notes").textContent =
      unknown.size ? "нет в параметрах (оставлены как есть): " + [...unknown].join(", ") : "";
  },

  copyResult() {
    const r = document.getElementById("result");
    navigator.clipboard.writeText(r.value).then(
      () => this.pnote("скопировано в буфер"),
      () => this.pnote("не удалось скопировать"));
  },

  // Панель промпта внизу редактора (стиль Engine-Win-UI). Пока только
  // ввод: рост поля 2→8 строк, кнопка отвечает, что выполнение не подключено.
  bindPromptPanel() {
    const ta = document.getElementById("prompt-in");
    const grow = () => {
      ta.style.height = "44px";
      const h = Math.min(ta.scrollHeight, 180);
      ta.style.height = h + "px";
    };
    ta.addEventListener("input", grow);
    document.getElementById("prompt-run").addEventListener("click", () => {
      const uml = window.UML;
      if (uml) uml.note("выполнение промпта пока не подключено");
    });
  },

  // Собранный промпт -> сервер /api/generate -> код в редактор диаграммы.
  // Ответ ИИ обрезаем до блока @startuml...@enduml, если он есть.
  async generate() {
    const prompt = document.getElementById("result").value;
    if (!prompt.trim()) { this.pnote("сначала соберите промпт"); return; }
    this.pnote("запрос к ИИ…");
    let data, ok;
    try {
      const r = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      ok = r.ok;
      data = await r.json();
    } catch (e) {
      this.pnote("сервер не доступен: " + e.message);
      return;
    }
    if (!ok) { this.pnote("ошибка: " + (data.error || "http")); return; }
    const text = (data.text || "").trim();
    if (!text) { this.pnote("ИИ вернул пустой ответ"); return; }
    const block = text.match(/@startuml[\s\S]*?@enduml/);
    window.UML.$src.value = block ? block[0] : text;
    window.UML.schedule();
    this.showTab("uml");
    this.pnote("код вставлен в редактор" +
      (data.secs != null ? " (" + data.secs + " с)" : "") +
      (data.model ? " — " + data.model : ""));
  },

  pnote(msg) {
    const el = document.getElementById("prompt-notes");
    el.textContent = (el.textContent + "\n" + msg).trim();
  },

  // ── параметры ───────────────────────────────────────────────────────
  addRow(name, text) {
    const row = document.createElement("div");
    row.className = "prow";
    row.innerHTML =
      '<span class="brace">{</span>' +
      '<input class="pname" placeholder="имя">' +
      '<span class="brace">}</span>' +
      '<textarea class="pval" rows="2" placeholder="текст замены"></textarea>' +
      '<button class="pdel" title="убрать">✕</button>';
    row.querySelector(".pname").value = name;
    row.querySelector(".pval").value = text;
    row.querySelector(".pdel").addEventListener("click", () => row.remove());
    document.getElementById("params-list").appendChild(row);
  },

  collect() {
    const vars = {};
    for (const r of document.querySelectorAll("#params-list .prow")) {
      const n = r.querySelector(".pname").value.trim();
      if (n) vars[n] = r.querySelector(".pval").value;
    }
    this.vars = vars;
  },

  renderList() {
    document.getElementById("params-list").innerHTML = "";
    for (const [name, text] of Object.entries(this.vars)) this.addRow(name, text);
    this.status(Object.keys(this.vars).length + " переменных");
  },

  renderTemplates() {
    const sel = document.getElementById("tpl");
    sel.innerHTML = '<option value="">— без шаблона —</option>';
    for (const [id, t] of Object.entries(this.templates)) {
      const o = document.createElement("option");
      o.value = id;
      o.textContent = t["название"] || id;
      sel.appendChild(o);
    }
  },

  async load(manual) {
    try {
      const r = await fetch("/api/settings");
      if (!r.ok) throw new Error("http " + r.status);
      const data = await r.json();
      this.vars = data["переменные"] || {};
      this.templates = data["шаблоны"] || {};
      this.renderList();
      this.renderTemplates();
      if (manual) this.status("загружено из settings.json");
    } catch (e) {
      if (manual) this.status("не прочиталось: запустите start.bat");
    }
  },

  async save() {
    this.collect();
    try {
      const r = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ "переменные": this.vars }),
      });
      this.status(r.ok ? "сохранено в settings.json" : "ошибка сохранения");
    } catch (e) {
      this.status("сервер не доступен — запустите start.bat");
    }
  },

  status(msg) { document.getElementById("params-status").textContent = msg; },
};

document.addEventListener("DOMContentLoaded", () => PromptTool.boot());
