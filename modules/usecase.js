"use strict";
// ============================================================================
// МОДУЛЬ: Use Case (варианты использования). uml-viewer.
// Поддерживаемое подмножество PlantUML:
//   left to right direction | top to bottom direction
//   actor «Имя»  (также actor "Имя", actor Имя)
//   rectangle «Система» { usecase «Имя» as UC1 | (Имя) as UC1 }
//   связи: A --> B : метка  (метки <<include>>/<<extend>>, extend — пунктир)
//   строки-комментарии ' … — пропускаются
//
// ЛОГИКА — канальная трассировка («кабельные лотки»):
// 1. Все длинные связи (включая актёр→прецедент ниже первой строки и
//    UC→внешний актёр) идут по ЛОТКАМ: внутри рамки слева/справа от
//    эллипсов (include/extend через ≥2 строки) и СНАРУЖИ рамки
//    (слева — от актёров, справа — к внешним актёрам). Число полос в
//    каждом лотке считается ТОЧНО (раскраска интервалов строк), полосы
//    назначаются в порядке целей — по свойству интервалов пересечений
//    внутри лотка НЕТ.
// 2. Связь выходит по НОРМАЛИ к объекту (вниз из низа, вбок из бока),
//    углы лотков скруглены. Зазор внутренних полос от эллипсов =
//    ширине метки — кривые не достают до чужих объектов.
// 3. Короткие прыжки (через 1 строку) и актёр→первый ряд — плавные
//    кривые Безье; метки таких стрелок ставятся СБОКУ от линии, чтобы
//    не закрывать саму стрелку.
// Неподдержанные строки — в заметки, не в пустоту.
// ============================================================================
UML.register({
  id: "usecase",
  title: "Use Case (варианты использования)",
  keywords: ["usecase", "actor", "rectangle"],

  render(text) {
    const model = parse(text);
    if (model.error) return { error: model.error };
    return { svg: draw(model), notes: model.notes };
  },
});

// ── разбор ──────────────────────────────────────────────────────────────
function parse(text) {
  const actors = new Map();
  const ucs = new Map();
  const links = [];
  const notes = [];
  let systemTitle = null;
  let direction = "TB";
  let inSystem = false;
  let autoN = 0;
  let pending = [];   // комментарии ' … — описание СЛЕДУЮЩЕГО объекта/связи

  const key = s => s.trim().replace(/[«»"]/g, "").replace(/\s+/g, " ");
  const firstName = s => {
    s = s.trim();
    if (s.startsWith("«")) return s.slice(1, s.lastIndexOf("»")).trim();
    if (s.startsWith('"')) return s.slice(1, s.lastIndexOf('"')).trim();
    if (s.startsWith("(")) return s.slice(1, s.indexOf(")")).trim();
    return s.trim();
  };

  for (let raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    if (line.startsWith("'")) { pending.push(line.slice(1).trim()); continue; }
    if (/^@(start|end)uml/.test(line)) continue;
    if (/left to right direction/.test(line)) { direction = "LR"; continue; }
    if (/top to bottom direction/.test(line)) { direction = "TB"; continue; }

    if (/^rectangle\b/.test(line) && /\{/.test(line)) {
      inSystem = true;
      const t = line.replace(/^rectangle\s*/, "").replace(/\{.*$/, "").trim();
      systemTitle = t ? firstName(t) : null;
      continue;
    }
    if (inSystem && line === "}") { inSystem = false; continue; }

    const asSplit = line.split(/\s+as\s+/);
    const head = asSplit[0].trim();
    const alias = asSplit[1] ? asSplit[1].trim() : null;

    if (inSystem && (/^usecase\b/.test(head) || head.startsWith("("))) {
      const name = firstName(head.replace(/^usecase\s*/, ""));
      const id = alias || "UC" + (++autoN);
      if (ucs.has(id) || actors.has(key(id))) return { error: "двойной идентификатор: " + id };
      ucs.set(id, { name, note: pending.join("\n") });
      pending = [];
      continue;
    }
    if (!inSystem && /^actor\b/.test(head)) {
      const name = firstName(head.replace(/^actor\s*/, ""));
      const id = alias || name;
      actors.set(key(id), { name, note: pending.join("\n") });
      pending = [];
      continue;
    }

    const m = line.match(/^(.+?)\s*(--?>)\s*(.+?)(?:\s*:\s*(.+))?$/);
    if (m) {
      const a = key(m[1]), b = key(m[3]);
      if (!ucs.has(a) && !actors.has(a)) actors.set(a, { name: firstName(m[1]) });
      if (!ucs.has(b) && !actors.has(b)) actors.set(b, { name: firstName(m[3]) });
      links.push({ a, b, label: m[4] ? m[4].trim() : "", note: pending.join("\n") });
      pending = [];
      continue;
    }
    notes.push("не поддерживается: " + line);
  }

  if (!ucs.size) return { error: "не найдено ни одного прецедента (usecase)" };
  return { actors: [...actors.entries()], ucs: [...ucs.entries()],
           links, notes, systemTitle, direction };
}

// ── измерение текста (офлайн, без зависимостей) ─────────────────────────
const _ctx = document.createElement("canvas").getContext("2d");
function tw(s, size = 13, bold = false) {
  _ctx.font = (bold ? "bold " : "") + size + 'px "Segoe UI", Arial';
  return _ctx.measureText(s).width;
}
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escA = s => esc(s).replace(/"/g, "&quot;");   // для атрибутов

// ── раскладка и трассировка ─────────────────────────────────────────────
const ARC = { left: [120, 240], right: [-60, 60], top: [210, 330], bottom: [30, 150] };
const STUB = 18;
const LANE_STEP = 20;
const TRAY_STEP = 20;
const CORNER = 9;
const LONG_JUMP = 2;

function draw(model) {
  const LR = model.direction === "LR";
  const ucNodes = model.ucs.map(([id, uc]) => ({
    id, name: uc.name, note: uc.note || "", w: Math.max(90, tw(uc.name) + 34), h: 38,
  }));
  const ucById = new Map(ucNodes.map(n => [n.id, n]));
  const isUc = id => ucById.has(id);
  const rowOf = new Map(ucNodes.map((n, i) => [n.id, i]));
  const rowsTotal = ucNodes.length;

  const actorNodes = model.actors.map(([id, a]) => ({
    id, name: a.name, note: a.note || "", w: Math.max(70, tw(a.name) + 12), h: 64,
  }));
  const actorById = new Map(actorNodes.map(n => [n.id, n]));

  const outA = new Set(), inA = new Set();
  for (const l of model.links) {
    if (!isUc(l.a) && isUc(l.b)) outA.add(l.a);
    else if (isUc(l.a) && !isUc(l.b)) inA.add(l.b);
  }
  const rightActors = LR ? actorNodes.filter(n => inA.has(n.id) && !outA.has(n.id)) : [];
  const mainActors = LR ? actorNodes.filter(n => !rightActors.includes(n)) : actorNodes;

  // ── связи: классификация ──────────────────────────────────────────────
  const edges = [];
  for (const l of model.links) {
    const A = ucById.get(l.a) || actorById.get(l.a);
    const B = ucById.get(l.b) || actorById.get(l.b);
    if (!A || !B || A === B) continue;
    const e = { A, B, label: l.label, note: l.note || "",
                dashed: /extend/i.test(l.label),
                p0: null, p3: null, pts: null, labelPos: null };
    const aUc = isUc(l.a), bUc = isUc(l.b);
    if (aUc && bUc) {
      e.long = Math.abs(rowOf.get(l.a) - rowOf.get(l.b)) >= LONG_JUMP;
      if (!e.long) {
        // направление — по СТРОКАМ: на классификации cy узлов ещё нет
        const down = rowOf.get(l.b) >= rowOf.get(l.a);
        e.aSide = down ? "bottom" : "top";
        e.bSide = down ? "top" : "bottom";
      }
    } else if (!aUc && bUc) {
      e.fromActor = true;
      e.tray = rowOf.get(l.b) >= 1;   // ниже первого ряда — через лоток
      if (!e.tray) { e.aSide = LR ? "figR" : "figB"; e.bSide = LR ? "left" : "top"; }
    } else if (aUc && !bUc) {
      e.toActor = true;
      e.rightCol = LR && rightActors.includes(B);
      if (e.rightCol) e.tray = true;
      else {
        // в TB актёры всегда сверху: выход из верха UC (y до раскладки недоступен)
        e.aSide = LR ? "right" : "top";
        e.bSide = LR ? "figR" : "figB";
      }
    } else {
      e.aSide = "any"; e.bSide = "any";
    }
    edges.push(e);
  }

  // ── лотки и ТОЧНЫЙ расчёт полос (раскраска интервалов строк) ──────────
  const labelHalf = e => (e.label ? tw(e.label.replace(/<<(.+?)>>/g, "«$1»"), 12) / 2 + 6 : 0);
  const iv = [];
  const longs = [];
  {
    const bySource = new Map();
    for (const e of edges) {
      if (!e.long) continue;
      longs.push(e);
      if (!bySource.has(e.A.id)) bySource.set(e.A.id, []);
      bySource.get(e.A.id).push(e);
    }
    for (const arr of bySource.values()) {
      arr.sort((p, q) => p.B.cy - q.B.cy);
      arr.forEach((e, i) => {
        e.corridor = i % 2 === 0 ? "right" : "left";
        iv.push({ e, corridor: e.corridor,
                  r1: Math.min(rowOf.get(e.A.id), rowOf.get(e.B.id)),
                  r2: Math.max(rowOf.get(e.A.id), rowOf.get(e.B.id)) });
      });
    }
  }
  for (const e of edges) {
    if (e.fromActor && e.tray)
      iv.push({ e, corridor: "actorL", r1: -1, r2: rowOf.get(e.B.id) });
    else if (e.toActor && e.tray)
      iv.push({ e, corridor: "actorR", r1: rowOf.get(e.A.id), r2: rowsTotal });
  }
  const lanesByCorr = { left: 0, right: 0, actorL: 0, actorR: 0 };
  for (const corridor of Object.keys(lanesByCorr)) {
    const evs = iv.filter(v => v.corridor === corridor)
      .sort((p, q) => p.r1 - q.r1 || p.r2 - q.r2);
    const free = [], active = [];
    let next = 0;
    for (const v of evs) {
      for (let i = active.length - 1; i >= 0; i--) {
        if (active[i].r2 <= v.r1) { free.push(active[i].lane); active.splice(i, 1); }
      }
      free.sort((a, b) => a - b);
      const lane = free.length ? free.shift() : next++;
      v.e.lane = lane;
      v.e.corridor = corridor;
      active.push({ r2: v.r2, lane });
      active.sort((a, b) => a.r2 - b.r2);
    }
    lanesByCorr[corridor] = next;
  }

  // ── геометрия ─────────────────────────────────────────────────────────
  const ml = { left: 0, right: 0 };
  for (const e of longs) ml[e.corridor] = Math.max(ml[e.corridor], labelHalf(e));
  const zone = side => lanesByCorr[side]
      ? 16 + ml[side] * 1.5 + lanesByCorr[side] * LANE_STEP + 12 : 34;
  const padL = zone("left"), padR = zone("right");
  const titleH = model.systemTitle ? 34 : 20, ucGap = 54;
  const maxUCW = Math.max(...ucNodes.map(n => n.w));
  const sysW = maxUCW + padL + padR;
  const stackH = ucNodes.reduce((s, n) => s + n.h, 0) + ucGap * (ucNodes.length - 1);
  const sysH = stackH + titleH + 45;

  const gapL = Math.max(90, 36 + lanesByCorr.actorL * TRAY_STEP + 20);
  const gapR = Math.max(90, 36 + lanesByCorr.actorR * TRAY_STEP + 20);
  let W, H, sysX, sysY;
  if (LR) {
    const leftW = colWidth(mainActors), rightW = colWidth(rightActors);
    W = 24 + leftW + gapL + sysW + (rightActors.length ? gapR + rightW + 24 : 24);
    H = Math.max(sysH + 70,
                 Math.max(mainActors.length, rightActors.length) * 150 + 70);
    sysX = 24 + leftW + gapL;
    sysY = (H - sysH) / 2;
    spreadV(mainActors, H, n => { n.x = 24 + leftW / 2; });
    spreadV(rightActors, H, n => { n.x = sysX + sysW + gapR + rightW / 2; });
  } else {
    const rowW = actorNodes.reduce((s, n) => s + n.w + 46, 0);
    W = Math.max(sysW + 60, rowW + 60);
    H = 24 + Math.max(130, 46 + lanesByCorr.actorL * TRAY_STEP + 20) + sysH + 30;
    sysX = (W - sysW) / 2;
    sysY = 24 + Math.max(130, 46 + lanesByCorr.actorL * TRAY_STEP + 20);
    let x = (W - rowW) / 2 + 23;
    for (const n of actorNodes) { n.x = x + n.w / 2; n.y = 24 + 30; x += n.w + 46; }
  }
  let y = sysY + titleH + 22;
  for (const n of ucNodes) {
    n.cx = sysX + padL + maxUCW / 2;
    n.cy = y + n.h / 2;
    y += n.h + ucGap;
  }
  const sys = { x: sysX, y: sysY, w: sysW, h: sysH };
  const ellLeft = sysX + padL, ellRight = sysX + padL + maxUCW;
  const laneC = (corr, k) => {
    if (LR) {
      if (corr === "left") return ellLeft - 8 - ml.left * 1.5 - k * LANE_STEP - 7;
      if (corr === "right") return ellRight + 8 + ml.right * 1.5 + k * LANE_STEP + 7;
      if (corr === "actorL") return sysX - 16 - k * TRAY_STEP;
      return sysX + sysW + 16 + k * TRAY_STEP;
    }
    if (corr === "left") return ellLeft - 6 - ml.left - k * LANE_STEP - 7;
    if (corr === "right") return ellRight + 6 + ml.right + k * LANE_STEP + 7;
    if (corr === "actorL") return sysY - 16 - k * TRAY_STEP;
    return sysY + sysH + 16 + k * TRAY_STEP;
  };

  // ── трассы лотков ─────────────────────────────────────────────────────
  // длинные include/extend: выход по нормали, полоса внутри рамки
  const srcGroup = new Map(), tgtGroup = new Map();
  for (const e of longs) {
    if (!srcGroup.has(e.A.id)) srcGroup.set(e.A.id, []);
    if (!tgtGroup.has(e.B.id)) tgtGroup.set(e.B.id, []);
    srcGroup.get(e.A.id).push(e);
    tgtGroup.get(e.B.id).push(e);
  }
  for (const [, arr] of srcGroup) {
    arr.sort((p, q) => p.B.cy - q.B.cy);
    const downAll = arr.every(e => e.B.cy >= e.A.cy);
    arr.forEach((e, i) => {
      const spread = (a0, a1) => a0 + (a1 - a0) * (i + 0.5) / arr.length;
      e.aDeg = downAll ? spread(30, 150) : spread(210, 330);
    });
  }
  for (const [, arr] of tgtGroup) {
    arr.sort((p, q) => p.A.cy - q.A.cy);
    const downAll = arr.every(e => e.B.cy >= e.A.cy);
    arr.forEach((e, i) => {
      const spread = (a0, a1) => a0 + (a1 - a0) * (i + 0.5) / arr.length;
      e.bDeg = downAll ? spread(210, 330) : spread(30, 150);
    });
  }
  for (const e of longs) {
    e.p0 = arcPointDeg(e.A, e.aDeg);
    e.p3 = arcPointDeg(e.B, e.bDeg);
    const lx = laneC(e.corridor, e.lane);
    const down = e.B.cy >= e.A.cy;
    const iA = srcGroup.get(e.A.id).indexOf(e);
    // стабы одного источника разведены по вертикали зазора — не сливаются
    const y1 = (down ? e.A.cy + e.A.h / 2 + STUB : e.A.cy - e.A.h / 2 - STUB)
             + (down ? 1 : -1) * iA * 5;
    const y2 = down ? e.B.cy - e.B.h / 2 - STUB : e.B.cy + e.B.h / 2 + STUB;
    e.pts = [e.p0, [e.p0[0], y1], [lx, y1], [lx, y2], [e.p3[0], y2], e.p3];
    // метка у хвоста: посередине первого стаба, со сдвигом от линии
    e.labelPos = [(e.p0[0] + lx) / 2, y1 + (down ? 13 : -13)];
  }
  // актёр → прецедент (лоток снаружи слева/сверху): нормаль в цель по
  // горизонтали на высоте её строки; якоря раскиданы без конкуренции
  {
    const perActor = new Map(), perUc = new Map();
    for (const e of edges) {
      if (!(e.fromActor && e.tray)) continue;
      if (!perActor.has(e.A.id)) perActor.set(e.A.id, []);
      if (!perUc.has(e.B.id)) perUc.set(e.B.id, []);
      perActor.get(e.A.id).push(e);
      perUc.get(e.B.id).push(e);
    }
    for (const [, arr] of perActor)
      arr.sort((p, q) => p.B.cy - q.B.cy);
    for (const [, arr] of perUc)
      arr.sort((p, q) => p.A.y - q.A.y);
    for (const e of edges) {
      if (!(e.fromActor && e.tray)) continue;
      const iA = perActor.get(e.A.id).indexOf(e);
      const cA = perActor.get(e.A.id).length;
      const iB = perUc.get(e.B.id).indexOf(e);
      const cB = perUc.get(e.B.id).length;
      const lx = laneC("actorL", e.lane);
      if (LR) {
        const ay = e.A.y - 12 + 24 * (iA + 0.5) / cA;
        e.p0 = [e.A.x + 14, ay];
        // входы нескольких связей в один эллипс раскладываются по высоте
        const ry = e.B.h / 2 + 2, rx = e.B.w / 2 + 2;
        const dy = cB > 1 ? clamp((iB - (cB - 1) / 2) * 22, -(ry - 4), ry - 4) : 0;
        e.p3 = [e.B.cx - rx * Math.sqrt(1 - (dy / ry) ** 2), e.B.cy + dy];
        e.pts = [e.p0, [lx, ay], [lx, e.p3[1]], e.p3];
      } else {
        const ax = e.A.x - 16 + 32 * (iA + 0.5) / cA;
        const ly = laneC("actorL", e.lane);
        e.p0 = [ax, e.A.y + 30];
        const rx = e.B.w / 2 + 2, ry = e.B.h / 2 + 2;
        const dx = cB > 1 ? clamp((iB - (cB - 1) / 2) * 22, -(rx - 4), rx - 4) : 0;
        e.p3 = [e.B.cx + dx, e.B.cy - ry * Math.sqrt(1 - (dx / rx) ** 2)];
        e.pts = [e.p0, [ax, ly], [e.p3[0], ly], e.p3];
      }
      if (e.label) e.labelPos = [lx, (e.p0[1] + e.p3[1]) / 2 + (e.lane % 2 ? 12 : -8)];
    }
  }
  // UC → правый актёр: внешний лоток справа, полосы со смещением
  {
    const perUc = new Map(), perActor = new Map();
    for (const e of edges) {
      if (!(e.toActor && e.tray)) continue;
      if (!perUc.has(e.A.id)) perUc.set(e.A.id, []);
      if (!perActor.has(e.B.id)) perActor.set(e.B.id, []);
      perUc.get(e.A.id).push(e);
      perActor.get(e.B.id).push(e);
    }
    for (const [, arr] of perUc) arr.sort((p, q) => p.B.y - q.B.y);
    for (const [, arr] of perActor) arr.sort((p, q) => p.A.cy - q.A.cy);
    for (const e of edges) {
      if (!(e.toActor && e.tray)) continue;
      const iA = perUc.get(e.A.id).indexOf(e);
      const cA = perUc.get(e.A.id).length;
      const iB = perActor.get(e.B.id).indexOf(e);
      const cB = perActor.get(e.B.id).length;
      const ox = laneC("actorR", e.lane);
      e.p0 = arcPointDeg(e.A, -20 + 40 * (iA + 0.5) / cA);
      e.p3 = [e.B.x - 14, e.B.y - 12 + 24 * (iB + 0.5) / cB];
      e.pts = [e.p0, [ox, e.p0[1]], [ox, e.p3[1]], e.p3];
      if (e.label) e.labelPos = [ox, (e.p0[1] + e.p3[1]) / 2];
    }
  }

  // ── остальные связи: кривые Безье с распределением по дугам ───────────
  const groups = new Map();
  for (const e of edges) {
    if (e.pts) continue;
    if (e.aSide === "any") { e.p0 = [e.A.x, e.A.y]; e.p3 = [e.B.x, e.B.y]; continue; }
    const put = (node, side, isA) => {
      const k = node.id + "|" + side;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push([e, isA]);
    };
    put(e.A, e.aSide, true);
    put(e.B, e.bSide, false);
  }
  for (const [, list] of groups) {
    list.sort((p, q) => {
      const np = p[1] ? p[0].B : p[0].A;
      const nq = q[1] ? q[0].B : q[0].A;
      return LR ? np.cy - nq.cy : np.cx - nq.cx;
    });
    const cnt = list.length;
    list.forEach(([e, isA], i) => {
      const node = isA ? e.A : e.B;
      const side = isA ? e.aSide : e.bSide;
      const pt = side.startsWith("fig") ? figPoint(node, side, i, cnt)
                                        : arcPoint(node, side, i, cnt);
      if (isA) e.p0 = pt; else e.p3 = pt;
    });
  }

  // ── отрисовка ─────────────────────────────────────────────────────────
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  svg += `<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#9db3e8"/></marker>`;
  svg += `<marker id="arrB" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#9db3e8"/></marker></defs>`;
  svg += `<style>g.uc:hover ellipse{stroke:#aab8dd;stroke-width:2}` +
         `g.act:hover line,g.act:hover circle{stroke:#f2f5fc}` +
         `g.edge:hover path.vis{stroke:#cdd8ff;stroke-width:2.4}` +
         `g.edge:hover rect.lb{stroke:#8a93a5}` +
         `g.edge:hover text{fill:#ffd97a}</style>`;
  svg += `<rect x="0" y="0" width="${W}" height="${H}" fill="#1b1e24"/>`;
  svg += `<rect x="${sys.x}" y="${sys.y}" width="${sys.w}" height="${sys.h}" fill="none" stroke="#8a93a5" stroke-width="1.4"/>`;
  if (model.systemTitle) {
    svg += `<text x="${sys.x + 10}" y="${sys.y + 22}" fill="#cdd6e4" font-size="13" font-weight="bold">${esc(model.systemTitle)}</text>`;
  }

  for (const e of edges) {
    let d, mid;
    if (e.pts) {
      d = smoothPath(e.pts, CORNER);
      mid = e.labelPos;
    } else {
      ({ d, mid } = curve(e.p0, e.p3, e.fromActor ? 0.3 : 0.45));
      // метка короткой вертикальной стрелки — СБОКУ, чтобы не закрывать
      const dxv = Math.abs(e.p3[0] - e.p0[0]);
      mid = dxv < 26 ? [mid[0] + 26, mid[1]] : [mid[0], mid[1] - 12];
    }
    const stroke = e.dashed ? ' stroke-dasharray="6 4"' : "";
    const tip = e.note ? ` data-tip="${escA(e.note)}"` : "";
    // короткие стрелки (хопы) — крупный наконечник и жирнее, иначе не читаются
    const len = Math.hypot(e.p3[0] - e.p0[0], e.p3[1] - e.p0[1]);
    const short = len < 120;
    const mk = short ? "arrB" : "arr";
    const wgt = short ? 1.8 : 1.5;
    // группа: невидимая «горячая» копия для наведения + видимая линия + метка
    svg += `<g class="edge"${tip}>`;
    svg += `<path class="hot" d="${d}" fill="none" stroke="transparent" stroke-width="12"/>`;
    svg += `<path class="vis" d="${d}" fill="none" stroke="#9db3e8" stroke-width="${wgt}"${stroke} marker-end="url(#${mk})"/>`;
    if (e.label && mid) {
      const t = e.label.replace(/<<(.+?)>>/g, "«$1»");
      const w = tw(t, 12) + 10;
      svg += `<rect class="lb" x="${mid[0] - w / 2}" y="${mid[1] - 9}" width="${w}" height="17" fill="#1b1e24" stroke="#3a3f47" stroke-width="0.6"/>`;
      svg += `<text x="${mid[0]}" y="${mid[1] + 4}" fill="#e0b45c" font-size="12" text-anchor="middle">${esc(t)}</text>`;
    }
    svg += `</g>`;
  }

  for (const n of ucNodes) {
    const tip = n.note ? ` data-tip="${escA(n.note)}"` : "";
    svg += `<g class="uc"${tip}><ellipse cx="${n.cx}" cy="${n.cy}" rx="${n.w / 2}" ry="${n.h / 2}" fill="#22262e" stroke="#7d879c" stroke-width="1.3"/>`;
    svg += `<text x="${n.cx}" y="${n.cy + 4}" fill="#dfe6f2" font-size="13" text-anchor="middle">${esc(n.name)}</text></g>`;
  }
  for (const n of actorNodes) svg += actorSvg(n);

  svg += "</svg>";
  return svg;
}

function colWidth(list) { return list.length ? Math.max(90, ...list.map(n => n.w)) + 24 : 0; }

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function spreadV(list, H, setX) {
  const step = 150;
  let y = (H - list.length * step) / 2 + step / 2 + 10;
  for (const n of list) { setX(n); n.y = y; y += step; }
}

function arcPoint(n, side, i, cnt) {
  const [a0, a1] = ARC[side];
  return arcPointDeg(n, a0 + (a1 - a0) * (i + 0.5) / cnt);
}

function arcPointDeg(n, deg) {
  const th = deg * Math.PI / 180;
  const rx = n.w / 2 + 2, ry = n.h / 2 + 2;
  return [n.cx + rx * Math.cos(th), n.cy + ry * Math.sin(th)];
}

function figPoint(n, side, i, cnt) {
  if (side === "figR") return [n.x + 14, n.y - 12 + 24 * (i + 0.5) / cnt];
  if (side === "figL") return [n.x - 14, n.y - 12 + 24 * (i + 0.5) / cnt];
  return [n.x - 16 + 32 * (i + 0.5) / cnt, n.y + 30];
}

function smoothPath(pts, r) {
  const f = v => v.toFixed(1);
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], a = pts[i - 1], b = pts[i + 1];
    const v1 = norm(p[0] - a[0], p[1] - a[1]);
    const v2 = norm(b[0] - p[0], b[1] - p[1]);
    const p1 = [p[0] - v1[0] * r, p[1] - v1[1] * r];
    const p2 = [p[0] + v2[0] * r, p[1] + v2[1] * r];
    d += ` L${f(p1[0])},${f(p1[1])} Q${f(p[0])},${f(p[1])} ${f(p2[0])},${f(p2[1])}`;
  }
  const last = pts[pts.length - 1];
  d += ` L${f(last[0])},${f(last[1])}`;
  return d;
}
function norm(x, y) {
  const len = Math.hypot(x, y) || 1;
  return [x / len, y / len];
}

function curve(p0, p3, kBase = 0.45) {
  const dx = p3[0] - p0[0], dy = p3[1] - p0[1];
  const k = Math.max(26, Math.min(130, kBase * Math.max(Math.abs(dx), Math.abs(dy))));
  let c1, c2;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const s = Math.sign(dx) || 1;
    c1 = [p0[0] + s * k, p0[1]];
    c2 = [p3[0] - s * k, p3[1]];
  } else {
    const s = Math.sign(dy) || 1;
    c1 = [p0[0], p0[1] + s * k];
    c2 = [p3[0], p3[1] - s * k];
  }
  const d = `M${p0[0].toFixed(1)},${p0[1].toFixed(1)} C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p3[0].toFixed(1)},${p3[1].toFixed(1)}`;
  const mid = [
    (p0[0] + 3 * c1[0] + 3 * c2[0] + p3[0]) / 8,
    (p0[1] + 3 * c1[1] + 3 * c2[1] + p3[1]) / 8,
  ];
  return { d, mid };
}

function actorSvg(n) {
  const x = n.x, y = n.y;
  const tip = n.note ? ` data-tip="${escA(n.note)}"` : "";
  let s = `<g class="act"${tip} stroke="#d5dbe8" stroke-width="1.6" fill="none">`;
  s += `<circle cx="${x}" cy="${y - 20}" r="7"/>`;
  s += `<line x1="${x}" y1="${y - 13}" x2="${x}" y2="${y + 8}"/>`;
  s += `<line x1="${x - 13}" y1="${y - 6}" x2="${x + 13}" y2="${y - 6}"/>`;
  s += `<line x1="${x}" y1="${y + 8}" x2="${x - 10}" y2="${y + 26}"/>`;
  s += `<line x1="${x}" y1="${y + 8}" x2="${x + 10}" y2="${y + 26}"/>`;
  s += `</g>`;
  s += `<text x="${x}" y="${y + 44}" fill="#dfe6f2" font-size="13" text-anchor="middle">${esc(n.name)}</text>`;
  return s;
}
