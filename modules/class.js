"use strict";
// Модуль «Диаграмма классов» (modules/class.js).
// Подмножество PlantUML: class/interface/abstract/enum с полями и методами,
// связи <|-- (наследование), <|.. (реализация), *-- (композиция),
// o-- (агрегация), --> (ассоциация, с меткой), ..> (зависимость).
// Строки-комментарии ' … — описание СЛЕДУЮЩЕГО класса/связи (хинт).
// Не поддерживается (уходит в notes): package, множественности "1" --> "*",
// generics, skinparam, обратная запись --|>.
(() => {
const G = UML_GEO;

UML.register({
  id: "class",
  title: "Class (классы)",
  keywords: ["class", "interface"],

  render(text) {
    const model = parse(text);
    if (model.error) return { error: model.error };
    return { svg: draw(model), notes: model.notes };
  },
});

// ── разбор ─────────────────────────────────────────────────────────────
function parse(text) {
  // Вход может содержать несколько склеенных блоков @startuml…@enduml
  // (копипаста подряд). Разбираем ПОСЛЕДНИЙ — это и есть рабочий фрагмент.
  const classes = new Map();   // key -> cls
  const edges = [];
  const notes = [];
  let direction = "TB";
  let title = null;
  let pending = [];
  let cur = null;              // класс, чьё тело сейчас читаем

  const starts = [...text.matchAll(/@startuml/g)].map(m => m.index);
  if (starts.length > 1) {
    notes.push("вход содержит " + starts.length + " блоков @startuml — разобран последний");
    text = text.slice(starts[starts.length - 1] + "@startuml".length);
    const end = text.indexOf("@enduml");
    if (end >= 0) text = text.slice(0, end);
  }

  const key = s => s.trim().replace(/[«»"]/g, "").replace(/\s+/g, " ");
  const firstName = s => {
    s = s.trim();
    if (s.startsWith("«")) return s.slice(1, s.lastIndexOf("»")).trim();
    if (s.startsWith('"')) return s.slice(1, s.lastIndexOf('"')).trim();
    return s;
  };
  const getCls = name => {
    const k = key(name);
    if (!classes.has(k)) classes.set(k, { id: k, name: firstName(name), kind: "class", fields: [], methods: [], note: "" });
    return classes.get(k);
  };

  const REL = /^(.+?)\s*(<\|--|<\|\.\.|\*--|o--|-->|\.\.>)\s*(.+?)(?:\s*:\s*(.+))?$/;
  const KIND_OP = {
    "<|--": "inherit", "<|..": "realize", "*--": "compose",
    "o--": "aggregate", "-->": "associate", "..>": "depend",
  };

  const takeBody = (head, rest) => {
    // head: 'class Имя' / 'interface Имя' / 'abstract class Имя' / 'enum Имя'
    const asSplit = head.split(/\s+as\s+/);
    const decl = asSplit[0].trim();
    const alias = asSplit[1] ? asSplit[1].trim() : null;
    let kind = "class";
    let namePart = decl;
    if (/^interface\b/.test(decl)) { kind = "interface"; namePart = decl.replace(/^interface\s*/, ""); }
    else if (/^abstract\s+class\b/.test(decl)) { kind = "abstract"; namePart = decl.replace(/^abstract\s+class\s*/, ""); }
    else if (/^enum\b/.test(decl)) { kind = "enum"; namePart = decl.replace(/^enum\s*/, ""); }
    else if (/^class\b/.test(decl)) { namePart = decl.replace(/^class\s*/, ""); }
    else return null;
    if (!namePart) return null;
    const id = alias || key(namePart);
    if (classes.has(id) && classes.get(id).hasBody) return { dup: true };
    const cls = getCls(namePart);
    if (alias) { cls.id = key(alias); classes.delete(key(namePart)); classes.set(cls.id, cls); }
    cls.kind = kind;
    cls.hasBody = true;
    // тело может начаться на этой же строке: 'class A { +x: T'
    if (rest && rest.trim()) fillBody(cls, rest.replace(/\}\s*$/, "").trim());
    return cls;
  };

  const fillBody = (cls, inner) => {
    if (cls.kind === "enum") {
      for (const v of inner.split(/[\s,]+/)) if (v) cls.fields.push({ vis: "", text: v });
      return;
    }
    for (let raw of inner.split(/\n/)) {
      const line = raw.trim();
      if (!line || line === "}") continue;
      const m = line.match(/^([+\-#~])?\s*(.+?)\s*(?:\((.*?)\))?(?:\s*:\s*(.+))?$/);
      if (!m) { notes.push("не разобрано в теле " + cls.name + ": " + line); continue; }
      const vis = m[1] || "";
      const nameType = m[2] + (m[3] !== undefined ? "(" + m[3] + ")" : "") + (m[4] ? ": " + m[4] : "");
      (m[3] !== undefined ? cls.methods : cls.fields).push({ vis, text: nameType });
    }
  };

  for (let raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    if (line.startsWith("'")) { pending.push(line.slice(1).trim()); continue; }
    if (/^@(start|end)uml/.test(line)) continue;
    if (/left to right direction/.test(line)) { direction = "LR"; continue; }
    if (/top to bottom direction/.test(line)) { direction = "TB"; continue; }
    const tm = line.match(/^title\s+(.+)$/);
    if (tm) { title = firstName(tm[1]); continue; }

    const rel = line.match(REL);
    if (rel && !/^(class|interface|enum|abstract)\b/.test(line)) {
      const a = key(rel[1]), b = key(rel[3]);
      edges.push({ a, b, kind: KIND_OP[rel[2]], label: rel[4] ? rel[4].trim().replace(/<<(.+?)>>/g, "«$1»") : "", note: pending.join("\n") });
      pending = [];
      getCls(rel[1]); getCls(rel[3]);   // классы из связей тоже рисуем
      continue;
    }

    if (cur) {
      if (line === "}") { cur = null; continue; }
      fillBody(cur, line.replace(/\}\s*$/, ""));
      if (/\}\s*$/.test(line)) cur = null;
      continue;
    }

    const open = line.match(/^(.*?)\s*\{(.*)$/);
    if (open && /^(class|interface|enum|abstract\s+class)\b/.test(open[1].trim())) {
      const cls = takeBody(open[1].trim(), open[2]);
      if (!cls) { notes.push("не поддерживается: " + line); continue; }
      if (!cls.note) cls.note = pending.join("\n");
      pending = [];
      if (!/\}\s*$/.test(line)) cur = cls;
      continue;
    }

    if (/^(class|interface|enum|abstract\s+class)\b/.test(line)) {
      const cls = takeBody(line, "");
      if (!cls) { notes.push("не поддерживается: " + line); continue; }
      if (!cls.note) cls.note = pending.join("\n");
      pending = [];
      continue;
    }

    notes.push("не поддерживается: " + line);
  }

  if (!classes.size) return { error: "не найдено ни одного класса (class)" };
  return { classes: [...classes.values()], edges, notes, direction, title };
}

// ── раскладка ──────────────────────────────────────────────────────────
// Слоистая: родители/владельцы выше (TB) или левее (LR). Порядок
// «выше»: inherit/realize — родитель выше потомка; compose/aggregate —
// владелец выше части; associate/depend — откуда выше куда.
function layout(model) {
  const byId = new Map(model.classes.map(c => [c.id, c]));
  const above = new Map(model.classes.map(c => [c.id, new Set()])); // кто выше меня
  const below = new Map(model.classes.map(c => [c.id, new Set()])); // кто ниже меня
  const skipRank = [];

  for (const e of model.edges) {
    // <|-- / <|.. : родитель у наконечника — это e.a, потомок — e.b.
    // compose/aggregate : владелец (ромб) — e.a, часть — e.b.
    // --> / ..> : от e.a к e.b.
    const hi = e.a;
    const lo = e.b;
    if (!byId.has(hi) || !byId.has(lo)) continue;
    if (reaches(below, lo, hi)) { skipRank.push(e); continue; }  // цикл
    above.get(lo).add(hi);
    below.get(hi).add(lo);
  }
  function reaches(adj, from, to, seen = new Set()) {
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    for (const n of adj.get(from) || []) if (reaches(adj, n, to, seen)) return true;
    return false;
  }

  // Ранжировка: жёсткие связи (наследование/реализация/композиция/
  // агрегация) задают слой строго (max по предкам + 1); мягкие
  // (ассоциация/зависимость) — по БЛИЖАЙШЕМУ предку (min + 1): класс
  // тянется к самому верхнему связующему, а не к самому глубокому —
  // иначе короткие ассоциации «от верха» превращаются в петли через
  // весь лоток.
  const HARD = new Set(["inherit", "realize", "compose", "aggregate"]);
  const layerOf = new Map();
  const layer = id => {
    if (layerOf.has(id)) return layerOf.get(id);
    layerOf.set(id, 0);                       // страховка от циклов
    const ups = [...above.get(id)];
    const hard = ups.filter(u => HARD.has(edgeKind(u, id)));
    const soft = ups.filter(u => !HARD.has(edgeKind(u, id)));
    let L = 0;
    if (hard.length) L = Math.max(L, 1 + Math.max(...hard.map(layer)));
    if (soft.length) L = Math.max(L, 1 + Math.min(...soft.map(layer)));
    layerOf.set(id, L);
    return L;
  };
  const kindOf = new Map(model.edges.map(e => [e.a + "" + e.b, e.kind]));
  function edgeKind(a, b) { return kindOf.get(a + "" + b) || "associate"; }
  model.classes.forEach(c => layer(c.id));

  const L = Math.max(...layerOf.values()) + 1;
  const rows = Array.from({ length: L }, () => []);
  for (const c of model.classes) rows[layerOf.get(c.id)].push(c);

  // размеры классов
  const PADX = 10, H_NAME = 26, H_STER = 14, H_SEC = 17, GAPY = 64, GAPX = 44, M = 40;
  for (const c of model.classes) {
    const ster = c.kind !== "class" ? c.kind === "abstract" ? "«abstract»" : "«" + c.kind + "»" : "";
    c.ster = ster;
    const nameW = G.tw(c.name, 13, true);
    const sterW = ster ? G.tw(ster, 10) + 6 : 0;
    const bodyW = Math.max(0, ...c.fields.map(f => G.tw(f.vis + " " + f.text, 12)),
                              ...c.methods.map(m2 => G.tw(m2.vis + " " + m2.text, 12)));
    c.w = Math.max(110, sterW, nameW, bodyW + 14) + PADX * 2;
    c.h = H_NAME + (ster ? H_STER : 0)
        + (c.fields.length ? c.fields.length * H_SEC + 6 : 0)
        + (c.methods.length ? c.methods.length * H_SEC + 6 : 0)
        + 10;
  }

  const rowH = rows.map(r => Math.max(...r.map(c => c.h)));
  const rowW = rows.map(r => r.reduce((s, c) => s + c.w, 0) + (r.length - 1) * GAPX);
  const colW = rows.map(r => Math.max(...r.map(c => c.w)));
  const colH = rows.map(r => r.reduce((s, c) => s + c.h, 0) + (r.length - 1) * GAPY);
  // TB: строки идут по вертикали — W = самая широкая строка, H = сумма рядов.
  // LR: строки (слои) идут по горизонтали — W = сумма слоёв, H = самый высокий.
  const TB = model.direction === "TB";
  const TITLE_H = model.title ? 34 : 0;   // строка заголовка над полем
  const W = TB
    ? Math.max(420, ...rowW) + M * 2
    : colW.reduce((s, w) => s + w, 0) + (L - 1) * GAPX * 2 + M * 2;
  const H = (TB
    ? M + rowH.reduce((s, h) => s + h, 0) + (L - 1) * GAPY + M
    : Math.max(320, ...colH) + M * 2) + TITLE_H;

  if (model.direction === "TB") {
    let y = M + TITLE_H;
    for (let k = 0; k < L; k++) {
      const rowW = rows[k].reduce((s, c) => s + c.w, 0) + (rows[k].length - 1) * GAPX;
      let x = (W - rowW) / 2;
      for (const c of rows[k]) { c.x = x; c.y = y; x += c.w + GAPX; }
      y += rowH[k] + GAPY;
    }
  } else {
    let x = M;
    for (let k = 0; k < L; k++) {
      const colW = Math.max(...rows[k].map(c => c.w));
      const colH = rows[k].reduce((s, c) => s + c.h, 0) + (rows[k].length - 1) * GAPY;
      let y = (H - colH) / 2;
      for (const c of rows[k]) { c.x = x; c.y = y; y += c.h + GAPY; }
      x += colW + GAPX * 2;
    }
  }
  for (const c of model.classes) { c.cx = c.x + c.w / 2; c.cy = c.y + c.h / 2; }
  return { W, H, L, skipRank };
}

// ── стрелки ────────────────────────────────────────────────────────────
// Все связи — ортогональные ломаные через коридор между слоями; выход и
// вход сдвигаются вдоль грани по индексу ребра (никаких наложений концов).
// Рёбра между несоседними слоями — через боковой лоток вне поля.
const LANE = 22;
const CORNER = 9;

function route(model, lay) {
  const byId = new Map(model.classes.map(c => [c.id, c]));
  const TB = model.direction === "TB";
  const coordLayer = c => TB ? c.y : c.x;

  // Счётчики точек на гранях: каждая грань получает столько позиций,
  // сколько стрелок через неё реально проходит. Выходы bottom(A)/right(A)
  // — по числу ИСХОДЯЩИХ из A; входы top(B)/left(B) — по числу
  // ВХОДЯЩИХ в B (у наследования стороны у потомка/родителя зеркальны).
  const degT = new Map(), degB = new Map(), degL = new Map(), degR = new Map();
  const bump = (m, id) => m.set(id, (m.get(id) || 0) + 1);
  for (const e of model.edges) {
    if (TB) {
      if (e.kind === "inherit" || e.kind === "realize") { bump(degT, e.b); bump(degB, e.a); }
      else { bump(degB, e.a); bump(degT, e.b); }
    } else {
      if (e.kind === "inherit" || e.kind === "realize") { bump(degL, e.b); bump(degR, e.a); }
      else { bump(degR, e.a); bump(degL, e.b); }
    }
  }
  const usedT = new Map(), usedB = new Map(), usedL = new Map(), usedR = new Map();

  const sidePoint = (c, side, total, used) => {
    const i = used.get(c.id) || 0;
    used.set(c.id, i + 1);
    if (side === "top") return [c.x + c.w * (i + 0.5) / total, c.y];
    if (side === "bottom") return [c.x + c.w * (i + 0.5) / total, c.y + c.h];
    if (side === "left") return [c.x, c.y + c.h * (i + 0.5) / total];
    return [c.x + c.w, c.y + c.h * (i + 0.5) / total];
  };

  // Рёбра внутри одного слоя (ряда/колонки) — отдельные счётчики:
  // проводятся короткой горизонталью/вертикалью по зазору в ряду.
  const srA = new Map(), srB = new Map();
  for (const e of model.edges) {
    if (e.kind === "inherit" || e.kind === "realize") continue;
    const A0 = byId.get(e.a), B0 = byId.get(e.b);
    if (!A0 || !B0) continue;
    const same = TB ? Math.abs(A0.y - B0.y) < 1 : Math.abs(A0.x - B0.x) < 1;
    if (same) { bump(srA, e.a); bump(srB, e.b); }
  }
  const usedSrA = new Map(), usedSrB = new Map();

  const trayX = lay.W + 30;   // боковой лоток (TB — справа, LR — снизу)
  const trayY = lay.H + 30;
  const trayUsed = new Map();
  const traySlot = k => {
    const n = trayUsed.get(k) || 0;
    trayUsed.set(k, n + 1);
    return n;
  };

  const routed = [];
  for (const e of model.edges) {
    const A = byId.get(e.a), B = byId.get(e.b);
    if (!A || !B) continue;
    const inherit = e.kind === "inherit" || e.kind === "realize"; // стрелка к родителю
    const start = inherit ? A : A;        // линия всегда от a к b
    const owner = e.kind === "compose" || e.kind === "aggregate" ? A : null; // ромб у владельца

    // стороны выхода/входа: для TB наследование — от top(a) к bottom(b);
    // остальные — от bottom(a) к top(b); LR — зеркально. Ребро внутри
    // одного слоя — коротким путём по зазору в ряду/колонке.
    const sameRow = TB ? Math.abs(A.y - B.y) < 1 : Math.abs(A.x - B.x) < 1;
    let p0, p3, pts, mid;
    if (sameRow && !inherit && e.kind !== "compose" && e.kind !== "aggregate") {
      if (TB) {
        if (A.cx > B.cx) {
          p0 = sidePoint(A, "left", srA.get(A.id) || 1, usedSrA);
          p3 = sidePoint(B, "right", srB.get(B.id) || 1, usedSrB);
        } else {
          p0 = sidePoint(A, "right", srA.get(A.id) || 1, usedSrA);
          p3 = sidePoint(B, "left", srB.get(B.id) || 1, usedSrB);
        }
      } else {
        if (A.cy > B.cy) {
          p0 = sidePoint(A, "top", srA.get(A.id) || 1, usedSrA);
          p3 = sidePoint(B, "bottom", srB.get(B.id) || 1, usedSrB);
        } else {
          p0 = sidePoint(A, "bottom", srA.get(A.id) || 1, usedSrA);
          p3 = sidePoint(B, "top", srB.get(B.id) || 1, usedSrB);
        }
      }
      pts = [p0, p3];
      mid = [(p0[0] + p3[0]) / 2, (p0[1] + p3[1]) / 2];
      routed.push({ e, pts, mid, start: p0, end: p3, owner: null });
      continue;
    }
    if (inherit) {
      // от потомка (b, ниже) к родителю (a, выше); наконечник у родителя
      if (TB) { p0 = sidePoint(B, "top", degT.get(B.id) || 1, usedT); p3 = sidePoint(A, "bottom", degB.get(A.id) || 1, usedB); }
      else { p0 = sidePoint(B, "left", degL.get(B.id) || 1, usedL); p3 = sidePoint(A, "right", degR.get(A.id) || 1, usedR); }
    } else if (TB) {
      p0 = sidePoint(A, "bottom", degB.get(A.id) || 1, usedB); p3 = sidePoint(B, "top", degT.get(B.id) || 1, usedT);
    } else {
      p0 = sidePoint(A, "right", degR.get(A.id) || 1, usedR); p3 = sidePoint(B, "left", degL.get(B.id) || 1, usedL);
    }

    // соседние слои: грань ближе, чем зазор коридора
    const close = TB
      ? Math.abs((inherit ? B.y : A.y + A.h) - (inherit ? A.y + A.h : B.y)) <= 90
      : Math.abs((inherit ? B.x : A.x + A.w) - (inherit ? A.x + A.w : B.x)) <= 140;

    if (close) {
      // прямой маршрут: выход -> коридор -> вход
      if (TB) {
        const yMid = (p0[1] + p3[1]) / 2;
        pts = [[p0[0], p0[1]], [p0[0], yMid], [p3[0], yMid], [p3[0], p3[1]]];
      } else {
        const xMid = (p0[0] + p3[0]) / 2;
        pts = [[p0[0], p0[1]], [xMid, p0[1]], [xMid, p3[1]], [p3[0], p3[1]]];
      }
      mid = TB ? [(p0[0] + p3[0]) / 2, (p0[1] + p3[1]) / 2] : [(p0[0] + p3[0]) / 2, (p0[1] + p3[1]) / 2];
    } else {
      // дальние/поперёк — боковой лоток
      const k = Math.min(coordLayer(A), coordLayer(B));
      const n = traySlot(k);
      if (TB) {
        const xt = trayX + n * LANE;
        pts = [p0, [p0[0], p0[1] + 20], [xt, p0[1] + 20], [xt, p3[1] - 20], [p3[0], p3[1] - 20], p3];
      } else {
        const yt = trayY + n * LANE;
        pts = [p0, [p0[0] + 20, p0[1]], [p0[0] + 20, yt], [p3[0] - 20, yt], [p3[0] - 20, p3[1]], p3];
      }
      mid = pts[3];
    }
    routed.push({ e, pts, mid, start: p0, end: p3, owner: owner ? p0 : null });
  }
  return { routed, trayUsedMax: Math.max(0, ...trayUsed.values()) };
}

// ── отрисовка ──────────────────────────────────────────────────────────
function draw(model) {
  const lay = layout(model);
  const { routed, trayUsedMax } = route(model, lay);
  // боковой лоток живёт за правым/нижним краем поля — место под него
  if (model.direction === "TB") lay.W += trayUsedMax * LANE + 70;
  else lay.H += trayUsedMax * LANE + 70;
  const TB = model.direction === "TB";
  const byId = new Map(model.classes.map(c => [c.id, c]));

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${lay.W}" height="${lay.H}" viewBox="0 0 ${lay.W} ${lay.H}" font-family="'Segoe UI',Arial,sans-serif">`;
  svg += `<defs>` +
    `<marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#9db3e8"/></marker>` +
    `<marker id="tri" viewBox="0 0 14 12" refX="12" refY="6" markerWidth="13" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0,0 L14,6 L0,12 z" fill="#1b1f26" stroke="#9db3e8" stroke-width="1.2"/></marker>` +
    `<marker id="diaF" viewBox="0 0 16 12" refX="1" refY="6" markerWidth="15" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M1,6 L15,0 L15,12 z" fill="#9db3e8"/></marker>` +
    `<marker id="dia" viewBox="0 0 16 12" refX="1" refY="6" markerWidth="15" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M1,6 L15,0 L15,12 z" fill="#1b1f26" stroke="#9db3e8" stroke-width="1.2"/></marker>` +
    `</defs>`;
  svg += `<style>` +
    `g.cls:hover rect{stroke:#aab8dd;stroke-width:2}` +
    `g.cls:hover text.name{fill:#fff}` +
    `g.edge:hover path.vis{stroke:#cdd8ff;stroke-width:2.4}` +
    `g.edge:hover rect.lb{stroke:#8a93a5}` +
    `g.edge:hover text{fill:#ffd97a}</style>`;
  svg += `<rect x="0" y="0" width="${lay.W}" height="${lay.H}" fill="#14161a"/>`;
  if (model.title) {
    svg += `<text x="${(lay.W / 2).toFixed(1)}" y="26" fill="#dfe7f0" font-size="15" font-weight="bold" text-anchor="middle">${G.esc(model.title)}</text>`;
  }

  // ── размещение меток (до отрисовки) ──
  // Метка не должна пересекаться ни с классами, ни с чужими путями,
  // ни с уже принятыми метками. Кандидаты по приоритету: слева/справа
  // от самого длинного вертикального сегмента (со сдвигом по высоте),
  // затем над/под парой классов с подложкой, затем середина.
  const placed = [];
  const rectHit = (x0, y0, w2, rects) =>
    rects.some(R => x0 < R[1] && x0 + w2 > R[0] && y0 < R[3] && y0 + 17 > R[2]);
  const clsRects = model.classes.map(c => [c.x, c.x + c.w, c.y, c.y + c.h]);
  const pathRects = [];
  for (const r2 of routed)
    for (let i = 0; i < r2.pts.length - 1; i++) {
      const a = r2.pts[i], b = r2.pts[i + 1];
      pathRects.push([Math.min(a[0], b[0]) - 2, Math.max(a[0], b[0]) + 2,
                      Math.min(a[1], b[1]) - 2, Math.max(a[1], b[1]) + 2]);
    }
  for (const r of routed) {
    const e = r.e;
    r.lbl = null;
    if (!e.label) continue;
    const t = e.label;
    const w = G.tw(t, 12) + 10;
    let seg = null, segLen = 0;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      const len = Math.abs(b[1] - a[1]);
      if (Math.abs(b[0] - a[0]) < 0.5 && len > segLen) {
        seg = [a[0], (a[1] + b[1]) / 2];
        segLen = len;
      }
    }
    const A2 = byId.get(e.a), B2 = byId.get(e.b);
    const topY = Math.min(A2.y, B2.y), botY = Math.max(A2.y + A2.h, B2.y + B2.h);
    const mx = G.clamp(r.mid[0], w / 2 + 6, lay.W - w / 2 - 6);
    const cand = [];
    if (seg) {
      for (const dy of [0, 20, -20, 40, -40]) {
        const cy = G.clamp(seg[1] + 4 + dy, 16, lay.H - 10);
        cand.push({ x: seg[0] - 10 - w, y: cy - 13, anchor: "end", tx: seg[0] - 10, ty: cy });
        cand.push({ x: seg[0] + 10, y: cy - 13, anchor: "start", tx: seg[0] + 10, ty: cy });
      }
    }
    cand.push({ x: mx - w / 2, y: topY - 30, anchor: "middle", tx: mx, ty: topY - 14, mid: true });
    cand.push({ x: mx - w / 2, y: botY + 12, anchor: "middle", tx: mx, ty: botY + 28, mid: true });
    cand.push({ x: mx - w / 2, y: G.clamp(r.mid[1], 16, lay.H - 10) - 13, anchor: "middle", tx: mx, ty: G.clamp(r.mid[1], 16, lay.H - 10), mid: true });
    let done = null;
    for (const c of cand) {
      if (c.x < 2 || c.x + w > lay.W - 2) continue;
      if (rectHit(c.x, c.y, w, clsRects)) continue;
      if (rectHit(c.x, c.y, w, pathRects)) continue;
      if (rectHit(c.x, c.y, w, placed)) continue;
      done = c;
      break;
    }
    if (done) {
      placed.push([done.x, done.x + w, done.y, done.y + 17]);
      r.lbl = { ...done, t, w };
    }
  }

  // стрелки под классами
  for (const r of routed) {
    const e = r.e;
    const dashed = e.kind === "depend" || e.kind === "realize";
    let marker = "arr", startMarker = "";
    if (e.kind === "inherit" || e.kind === "realize") marker = "tri";
    if (e.kind === "compose") { marker = ""; startMarker = ' marker-start="url(#diaF)"'; }
    if (e.kind === "aggregate") { marker = ""; startMarker = ' marker-start="url(#dia)"'; }
    const d = G.smoothPath(r.pts, CORNER);
    const tip = e.note ? ` data-tip="${G.escA(e.note)}"` : "";
    svg += `<g class="edge"${tip}>`;
    svg += `<path class="hot" d="${d}" fill="none" stroke="transparent" stroke-width="12"/>`;
    svg += `<path class="vis" d="${d}" fill="none" stroke="#9db3e8" stroke-width="1.5"${dashed ? ' stroke-dasharray="6 4"' : ""}${startMarker}${marker ? ` marker-end="url(#${marker})"` : ""}/>`;
    if (r.lbl) {
      const L = r.lbl;
      if (L.mid) {
        svg += `<rect class="lb" x="${L.x.toFixed(1)}" y="${L.y.toFixed(1)}" width="${L.w.toFixed(1)}" height="17" fill="#1b1e24" stroke="#3a3f47" stroke-width="0.6"/>`;
      }
      svg += `<text x="${L.tx.toFixed(1)}" y="${(L.ty + 4).toFixed(1)}" fill="#e0b45c" font-size="12" text-anchor="${L.anchor}">${G.esc(L.t)}</text>`;
    }
    svg += `</g>`;
  }

  // классы
  for (const c of model.classes) {
    const tip = c.note ? ` data-tip="${G.escA(c.note)}"` : "";
    svg += `<g class="cls"${tip}>`;
    svg += `<rect x="${c.x.toFixed(1)}" y="${c.y.toFixed(1)}" width="${c.w.toFixed(1)}" height="${c.h.toFixed(1)}" rx="3" fill="#1b1f26" stroke="#46505d" stroke-width="1.2"/>`;
    let y = c.y + 18;
    const italic = c.kind === "interface" || c.kind === "abstract" ? ' font-style="italic"' : "";
    if (c.ster) {
      svg += `<text x="${c.cx.toFixed(1)}" y="${(y - 4).toFixed(1)}" fill="#6b7585" font-size="10" text-anchor="middle">${G.esc(c.ster)}</text>`;
      y += 13;
    }
    svg += `<text class="name" x="${c.cx.toFixed(1)}" y="${y.toFixed(1)}" fill="#dfe7f0" font-size="13" font-weight="bold" text-anchor="middle"${italic}>${G.esc(c.name)}</text>`;
    y += 8;
    let secY = c.y + (c.ster ? 26 + 14 : 26);
    const line = yy => `<line x1="${c.x.toFixed(1)}" y1="${yy.toFixed(1)}" x2="${(c.x + c.w).toFixed(1)}" y2="${yy.toFixed(1)}" stroke="#323943" stroke-width="1"/>`;
    if (c.fields.length) {
      secY += 4;
      svg += line(secY - 10);
      for (const f of c.fields) {
        svg += `<text x="${(c.x + 10).toFixed(1)}" y="${secY.toFixed(1)}" fill="#c6d2e6" font-size="12">${G.esc((f.vis ? f.vis + " " : "") + f.text)}</text>`;
        secY += 17;
      }
      secY -= 3;
    }
    if (c.methods.length) {
      secY += 9;
      svg += line(secY - 13);
      for (const m of c.methods) {
        svg += `<text x="${(c.x + 10).toFixed(1)}" y="${secY.toFixed(1)}" fill="#c6d2e6" font-size="12">${G.esc(m.vis + " " + m.text)}</text>`;
        secY += 17;
      }
    }
    svg += `</g>`;
  }

  svg += `</svg>`;
  return svg;
}
})();
