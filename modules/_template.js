"use strict";
// ============================================================================
// ШАБЛОН МОДУЛЯ uml-viewer. Скопируйте файл, замените <id>, дайте <имя>
// и реализуйте parse/layout/draw по образцу modules/usecase.js.
// Подключение: добавьте одну строку в core/registry.js — и только её.
// ============================================================================
UML.register({
  id: "<id>",
  title: "<Имя диаграммы>",
  keywords: ["ключ1", "ключ2"],   // для авто-определения вида

  render(text) {
    const model = parse(text);            // подмножество PlantUML -> модель
    if (model.error) return { error: model.error };
    return { svg: draw(model), notes: model.notes };
  },
});

function parse(text) {
  // Разбор построчно. Неподдержанные конструкции складывайте в notes:
  //   notes.push("не поддерживается: " + line);
  return { error: "модуль-шаблон: разбор не реализован", notes: [] };
}

function draw(model) {
  // Раскладка + строка SVG. См. modules/usecase.js: измерение текста
  // через canvas (tw), esc() для XML, маркер стрелки в <defs>.
  return "";
}
