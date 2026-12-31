import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
const require = createRequire(import.meta.url);
const modules = new Map();
let state;
const realState = React.useState;
function load(name) {
  if (modules.has(name)) return modules.get(name);
  const fileName = name + (name.endsWith("tracker") ? ".tsx" : ".ts");
  const source = readFileSync(new URL("../app/" + fileName, import.meta.url), "utf8");
  const code = ts.transpileModule(source, { fileName, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  }}).outputText;
  const mod = {};
  const resolver = id => id === "react" && name === "health-tracker"
    ? { ...React, useState: initial => state.length ? [state.shift(), () => {}] : realState(initial) }
    : /^(\.\/|@\/app\/)/.test(id) ? load(id.split("/").pop()) : require(id);
  new Function("require", "exports", code)(resolver, mod);
  modules.set(name, mod);
  return mod;
}
const { PastHealthCard } = load("health-tracker");
const day = "2026-12-29";
const props = {
  careDayKey: day, now: new Date("2026-12-31T09:00Z"), settings: {preferredBpArm:"left"},
  weightEntries:[{id:"old", measuredAt:"2026-12-29T10:00:14Z",weightKg:83,createdAt:"2026-12-29T10:01Z"}],
  bloodPressureSessions:[], dietCheckIns:[], waistEntries:[], activityCheckIns:[], exerciseSessions:[],
  sleepSessions:[{id:"night",kind:"main",startedAt:"2026-12-28T19:30Z",endedAt:"2026-12-29T03:30Z"}],
};
function card(section, id=null, extra={}) {
  state = [section,id];
  return PastHealthCard({...props,...extra});
}
test("all seven past health forms render, excluding live actions", () => {
  for (const section of ["Weight","Blood pressure","Diet","Waist","Activity","Exercise","Sleep"]) {
    const html = renderToStaticMarkup(card(section));
    assert.match(html,/Health check-in/);
    assert.doesNotMatch(html,/Start sleeping now|Save reading 1 &amp; start/);
    if (section==="Sleep") assert.match(html,/Main sleep/);
    if (section==="Blood pressure") assert.match(html,/Save past readings/);
  }
});
test("historical edits retain ID and timestamp and enforce the noon boundary",async()=>{
  let saved;
  const tree=card("Weight","old",{onAddWeight:v=>{saved=v;}});
  const form=tree.props.children.at(-1).props.children.find(child=>child?.props?.onAdd);
  const update=measuredAt=>form.props.onAdd({id:"new",weightKg:80,measuredAt});
  await update("2026-12-29T10:00:00Z");
  assert.equal(saved.id,"old");
  assert.equal(saved.measuredAt,props.weightEntries[0].measuredAt);
  assert.equal(saved.weightKg,80);
  await update("2026-12-30T08:29:00Z");
  assert.equal(saved.careDayKey,day);
  await assert.rejects(update("2026-12-30T08:30:00Z"),/noon/);
});
