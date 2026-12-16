"use strict";
// Общая геометрия для модулей-рендереров (core/geom.js).
// Подключается ПЕРЕД modules/* через core/registry.js (UML_MODULES).
// Модули, которым нужны измерение текста, экранирование и плавные
// пути, берут функции отсюда; собственные копии держать не нужно.
// (usecase.js — самодостаточный, исторически держит свои; новые модули
// берут отсюда.)

const UML_GEO = (() => {
  const _ctx = document.createElement("canvas").getContext("2d");

  function tw(s, size = 13, bold = false) {
    _ctx.font = (bold ? "bold " : "") + size + 'px "Segoe UI", Arial, sans-serif';
    return _ctx.measureText(s).width;
  }

  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const escA = s => esc(s).replace(/"/g, "&quot;");   // для атрибутов

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function norm(x, y) {
    const len = Math.hypot(x, y) || 1;
    return [x / len, y / len];
  }

  // Плавная обводка ломаной: в каждой вершине — дуга радиуса r.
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

  // Одна кривая Безье между двумя точками (для прямых коротких связей).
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

  return { tw, esc, escA, clamp, norm, smoothPath, curve };
})();
