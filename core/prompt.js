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

  // Панель промпта внизу редактора: описание -> (выбор вида, если
  // «авто») -> сборка промпта по шаблону вида -> /api/generate ->
  // код UML в редактор. Состояние по шагам + пульсирующая иконка ИИ
  // + таймер в строке «ПРОМПТ».
  bindPromptPanel() {
    const ta = document.getElementById("prompt-in");
    const grow = () => {
      ta.style.height = "44px";
      ta.style.height = Math.min(ta.scrollHeight, 180) + "px";
    };
    ta.addEventListener("input", grow);

    this.$cap = document.getElementById("prompt-caption");
    this.$ico = document.getElementById("prompt-state-ico");
    this.$time = document.getElementById("prompt-time");
    this.$menu = document.getElementById("kind-menu");
    this._tmr = null;

    document.getElementById("prompt-run").addEventListener("click", () => this.runPrompt());
    document.addEventListener("click", ev => {
      if (!ev.target.closest("#kind-menu") && !ev.target.closest("#prompt-run"))
        this.$menu.classList.remove("open");
    });
  },

  state(text, active) {
    this.$cap.textContent = text;
    this.$ico.hidden = !active;
    this.$ico.classList.toggle("pulse", !!active);
  },

  timerStart() {
    const t0 = performance.now();
    this.$time.textContent = "0,0 с";
    clearInterval(this._tmr);
    this._tmr = setInterval(() => {
      this.$time.textContent = ((performance.now() - t0) / 1000).toFixed(1).replace(".", ",") + " с";
    }, 100);
    return t0;
  },

  timerStop(t0) {
    clearInterval(this._tmr);
    this._tmr = null;
    const secs = ((performance.now() - t0) / 1000).toFixed(1).replace(".", ",");
    this.$time.textContent = secs + " с";
    return secs;
  },

  openKindMenu(cb) {
    const uml = window.UML;
    this.$menu.innerHTML = "";
    for (const m of uml.modules) {
      const b = document.createElement("button");
      b.textContent = m.title;
      b.addEventListener("click", () => {
        this.$menu.classList.remove("open");
        cb(m.id);
      });
      this.$menu.appendChild(b);
    }
    this.$menu.classList.add("open");
  },

  // Сборка промпта по шаблону вида: «до» + текст пользователя + «после»,
  // переменные — по цепочке формы «Генерация промпта» (параметры ->
  // дефолты шаблона).
  buildFor(viewId, userText) {
    const t = this.templates[viewId];
    if (!t) return null;
    const pre = t["до"] || "", post = t["после"] || "";
    const defs = {};
    for (const b of [pre, post]) {
      for (const m of b.matchAll(/\{([^{}]+?)\}/g)) {
        const p = this.parseVar(m[1]);
        if (p && !(p.name in defs)) defs[p.name] = p.def;
      }
    }
    const resolved = {};
    for (const [name, def] of Object.entries(defs)) {
      if (this.vars[name] !== undefined && this.vars[name] !== "") resolved[name] = this.vars[name];
      else if (def !== null) resolved[name] = def;
    }
    const out = [pre, userText, post]
      .filter(b => b.trim() !== "")
      .join("\n")
      .replace(/\{([^{}]+?)\}/g, (tok, inner) => {
        const p = this.parseVar(inner);
        if (!p) return tok;
        return p.name in resolved ? resolved[p.name] : tok;
      });
    return out;
  },

  async runPrompt(viewId) {
    const uml = window.UML;
    if (viewId === undefined) {
      const kind = uml.$kind.value;
      if (kind !== "auto") viewId = kind;
      else { this.openKindMenu(v => this.runPrompt(v)); return; }
    }
    const ta = document.getElementById("prompt-in");
    const userText = ta.value.trim();
    if (!userText) {
      uml.note("введите описание в поле промпта");
      this.state("Промпт", false);
      return;
    }
    const t0 = this.timerStart();
    this.state("сборка промпта…", true);
    const prompt = this.buildFor(viewId, userText);
    if (!prompt) {
      this.timerStop(t0);
      this.state("нет шаблона для вида", false);
      uml.note("нет шаблона промпта для вида: " + viewId);
      return;
    }
    this.state("запрос к ИИ…", true);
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
      this.timerStop(t0);
      this.state("ошибка: сервер недоступен", false);
      uml.note("не удалось выполнить промпт: " + e.message);
      return;
    }
    if (!ok) {
      this.timerStop(t0);
      this.state("ошибка запроса", false);
      uml.note("ИИ: " + (data.error || "http " + data.status));
      return;
    }
    const text = (data.text || "").trim();
    const block = text.match(/@startuml[\s\S]*?@enduml/);
    const secs = this.timerStop(t0);
    if (!block) {
      this.state("в ответе нет кода UML", false);
      uml.note("ИИ вернул текст без блока @startuml…@enduml");
      return;
    }
    this.state("вставка кода…", true);
    uml.$src.value = block[0];
    uml.schedule();
    this.state("готово — " + secs + " с", false);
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
