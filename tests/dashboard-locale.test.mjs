import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {dashboardLocale, readingAge} from "../home_iot/static/dashboard-locale.mjs";

test("Docker's explicit asset list includes the modules imported by the dashboard", () => {
  const entry = new URL("../home_iot/static/dashboard.js", import.meta.url);
  const source = readFileSync(entry, "utf8");
  const rules = readFileSync(new URL("../.dockerignore", import.meta.url), "utf8").split(/\r?\n/);
  for (const [, name] of source.matchAll(/\bfrom\s+["']\.\/([^"']+)["']/g)) {
    assert.ok(rules.includes("!home_iot/static/" + name), name + " is missing from the Docker build context");
  }
});

test("both languages cover the dashboard and all reading states", () => {
  const ru = dashboardLocale(null), en = dashboardLocale("en");
  assert.equal(ru.language, "ru");
  assert.equal(dashboardLocale("unknown").language, "ru");
  assert.deepEqual(Object.keys(ru.text).sort(), Object.keys(en.text).sort());
  const html = readFileSync(new URL("../home_iot/static/index.html", import.meta.url), "utf8");
  for (const [, key] of html.matchAll(/data-(?:text|label)="([^"]+)"/g)) {
    assert.ok(ru.text[key] && en.text[key], key);
  }
  for (const key of ["loading", "empty", "fresh", "stale", "error", "offline",
    "historyLoading", "historyError", "historyEmpty", "historyUnavailable"]) {
    assert.ok(en.text[key] && ru.text[key]);
    assert.notEqual(en.text[key], ru.text[key]);
  }
});

test("the same measurement uses the selected decimal, pressure and time formats", () => {
  const ru = dashboardLocale("ru"), en = dashboardLocale("en");
  assert.equal(ru.number.format(21.4) + " " + ru.text.hPa, "21,4 гПа");
  assert.equal(en.number.format(21.4) + " " + en.text.hPa, "21.4 hPa");
  const date = Date.UTC(2026, 2, 17, 12);
  assert.notEqual(en.fullTime.format(date), ru.fullTime.format(date));
  for (const [ms, unit] of [[0, "second"], [60000, "minute"], [3600000, "hour"], [86400000, "day"]]) {
    for (const ui of [ru, en]) {
      assert.equal(readingAge(ms, ui.relative), ui.relative.format(ms ? -1 : -0, unit));
    }
  }
});
