"use strict";
// Оболочка uml-viewer: открытие файла, выбор модуля, диспетчеризация.
// Оболочка не знает ни одного вида диаграммы — только контракт модуля:
//   UML.register({
//     id,                 // 'usecase'
//     title,              // человекочитаемое имя
//     keywords: [...],    // для авто-определения вида
//     render(text) -> { svg: string, notes: string[] }
//                      | { error: string }
//   })
// КАРКАС ДИАГРАММЫ ПО УМОЛЧАНИЮ (проверенный формат теста):
const DEFAULT_SRC = `@startuml
left to right direction
actor «Клиент»
actor «Приложение Карты»
actor «Госуслуги»
actor «Банк X»

rectangle «Приложение «Отдыхай с комфортом»» {
  usecase «Открыть каталог отелей» as UC1
  usecase «Выбрать отель» as UC2
  usecase «Отобразить локацию» as UC3
  usecase «Ввести данные бронирования» as UC4
  usecase «Подтвердить учетную запись» as UC5
  usecase «Оплатить отель» as UC6
}

«Клиент» --> UC1
«Клиент» --> UC2
«Клиент» --> UC4
«Клиент» --> UC6
«Приложение Карты» --> UC3
«Госуслуги» --> UC5
«Банк X» --> UC6

UC2 --> UC3 : <<include>>
UC6 --> UC5 : <<include>>
@enduml`;

const UML = {
  VERSION: "10",   // версия ресурсов — анти-кэш после правок
  modules: [],

  register(mod) {
    if (!mod || typeof mod.render !== "function") {
      throw new Error("модуль без render(): " + (mod && mod.id));
    }
    this.modules.push(mod);
  },

  loadScript(src) {
    return new Promise((ok, bad) => {
      const s = document.createElement("script");
      s.src = src + "?v=" + this.VERSION;
      s.onload = ok;
      s.onerror = () => bad(new Error("не загрузился модуль: " + src));
      document.head.appendChild(s);
    });
  },

  async boot() {
    this.$src = document.getElementById("src");
    this.$kind = document.getElementById("kind");
    this.$canvas = document.getElementById("canvas");
    this.$notes = document.getElementById("notes");
    const bad = [];
    for (const src of UML_MODULES) {
      try { await this.loadScript(src); }
      catch (e) { bad.push(e.message); }
    }
    for (const m of this.modules) {
      const o = document.createElement("option");
      o.value = m.id; o.textContent = m.title;
      this.$kind.appendChild(o);
    }
    const auto = document.createElement("option");
    auto.value = "auto"; auto.textContent = "авто-определение";
    this.$kind.prepend(auto);
    this.$kind.value = "auto";

    document.getElementById("file").addEventListener("change", ev => {
      const f = ev.target.files[0];
      if (f) this.readFile(f);
    });
    // меню-шестеренка: файл и экспорт
    this.$menu = document.getElementById("menu");
    document.getElementById("menu-btn").addEventListener("click", ev => {
      ev.stopPropagation();
      this.$menu.classList.toggle("open");
    });
    document.addEventListener("click", ev => {
      if (!ev.target.closest("#menu") && !ev.target.closest("#menu-btn"))
        this.$menu.classList.remove("open");
    });
    document.addEventListener("keydown", ev => {
      if (ev.key === "Escape") this.$menu.classList.remove("open");
    });
    const menuRun = (id, fn) => document.getElementById(id).addEventListener("click", () => {
      this.$menu.classList.remove("open");
      fn();
    });
    menuRun("m-open", () => document.getElementById("file").click());
    menuRun("m-save", () => this.saveCode());
    menuRun("m-svg", () => this.exportSvg());
    menuRun("m-png", () => this.exportPng());
    this.$src.addEventListener("input", () => this.schedule());
    this.$kind.addEventListener("change", () => this.schedule());

    // хинт с описанием объекта/связи (data-tip в SVG от модулей)
    this.$tip = document.getElementById("tip");
    this.$canvas.addEventListener("mousemove", ev => {
      const t = ev.target.closest && ev.target.closest("[data-tip]");
      if (!t) { this.$tip.style.display = "none"; return; }
      this.$tip.textContent = t.getAttribute("data-tip");
      this.$tip.style.display = "block";
      const r = this.$tip.getBoundingClientRect();
      let x = ev.clientX + 16, y = ev.clientY + 16;
      if (x + r.width > window.innerWidth - 8) x = ev.clientX - r.width - 12;
      if (y + r.height > window.innerHeight - 8) y = ev.clientY - r.height - 12;
      this.$tip.style.left = x + "px";
      this.$tip.style.top = y + "px";
    });
    this.$canvas.addEventListener("mouseleave", () => {
      this.$tip.style.display = "none";
    });

    // drag-and-drop файла в окно
    document.addEventListener("dragover", ev => { ev.preventDefault(); document.body.classList.add("drag"); });
    document.addEventListener("dragleave", ev => { if (ev.target === document) document.body.classList.remove("drag"); });
    document.addEventListener("drop", ev => {
      ev.preventDefault(); document.body.classList.remove("drag");
      const f = ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (f) this.readFile(f);
    });

    this.$src.value = DEFAULT_SRC;
    if (bad.length) this.note(bad.join("\n"));
    this.schedule();
  },

  dl(name, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },

  saveCode() {
    if (!this.$src.value.trim()) { this.note("нечего сохранять — редактор пуст"); return; }
    this.dl("diagram.puml", new Blob([this.$src.value],
                                     { type: "text/plain;charset=utf-8" }));
  },

  svgText() {
    const svg = this.$canvas.querySelector("svg");
    if (!svg) { this.note("нет диаграммы для экспорта"); return null; }
    return new XMLSerializer().serializeToString(svg);
  },

  exportSvg() {
    const text = this.svgText();
    if (text) this.dl("diagram.svg", new Blob([text],
                                              { type: "image/svg+xml;charset=utf-8" }));
  },

  exportPng() {
    const text = this.svgText();
    if (!text) return;
    const img = new Image();
    img.onload = () => {
      const scale = 2;   // ретина-запас
      const c = document.createElement("canvas");
      c.width = img.naturalWidth * scale;
      c.height = img.naturalHeight * scale;
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => this.dl("diagram.png", b), "image/png");
    };
    img.onerror = () => this.note("не удалось отрисовать PNG");
    img.src = URL.createObjectURL(new Blob([text],
                                           { type: "image/svg+xml;charset=utf-8" }));
  },

  readFile(file) {
    const r = new FileReader();
    r.onload = () => { this.$src.value = String(r.result); this.schedule(); };
    r.onerror = () => this.showError("не прочитался файл: " + file.name);
    r.readAsText(file, "utf-8");
  },

  detect(text) {
    // авто-определение по ПОСЛЕДНЕМУ блоку @startuml…@enduml: при склейке
    // двух диаграмм копипастой вид определяет свежий (нижний) блок
    const starts = [...text.matchAll(/@startuml/g)].map(m => m.index);
    if (starts.length > 1) text = text.slice(starts[starts.length - 1] + "@startuml".length);
    let best = null, bestScore = 0;
    for (const m of this.modules) {
      let score = 0;
      for (const kw of m.keywords || []) {
        if (text.includes(kw)) score++;
      }
      if (score > bestScore) { bestScore = score; best = m; }
    }
    return best;
  },

  schedule() {
    clearTimeout(this._t);
    this._t = setTimeout(() => this.renderNow(), 250);
  },

  renderNow() {
    const text = this.$src.value;
    let mod = this.$kind.value === "auto" ? this.detect(text)
                                            : this.modules.find(m => m.id === this.$kind.value);
    if (!mod) { this.showError("нет подходящего модуля для этого текста"); return; }
    let result;
    try { result = mod.render(text); }
    catch (e) { this.showError("ошибка модуля " + mod.id + ": " + e.message); return; }
    if (result.error) { this.showError(result.error); return; }
    this.$canvas.innerHTML = result.svg;
    this.$notes.textContent = (result.notes || []).join("\n");
  },

  showError(msg) {
    this.$canvas.innerHTML = '<div style="color:#e08080;padding:20px">' +
      this.esc(msg) + "</div>";
    this.$notes.textContent = "";
  },

  note(msg) {
    this.$notes.textContent = (this.$notes.textContent + "\n" + msg).trim();
  },

  esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
                    .replace(/>/g, "&gt;");
  },
};
window.UML = UML;
