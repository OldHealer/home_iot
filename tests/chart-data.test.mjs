import assert from "node:assert/strict";
import test from "node:test";
import {plotSeries, readingState} from "../home_iot/static/chart-data.mjs";

test("freshness uses the time of the last successful reading", () => {
  const reading = {collected_at: "2026-01-01T00:00:00.000Z"};
  const initial = Date.parse(reading.collected_at);
  assert.equal(readingState("ok", reading, initial + 74_999), "fresh");
  assert.equal(readingState("ok", reading, initial + 75_000), "stale");
  assert.equal(readingState("offline", reading, initial + 75_000), "offline");
  assert.equal(readingState("error", null, initial), "error");
  assert.equal(readingState("ok", null, initial), "empty");
});

test("each metric breaks at 75 seconds and retains isolated readings", () => {
  const rows = [20, 20, 22].map(t => ({temperature_c: t, humidity_pct: 45, pressure_hpa: 1013}));
  for (const key of Object.keys(rows[0])) {
    const {points, min, max} = plotSeries(rows, [0, 74_999, 149_999], key);
    assert.deepEqual(points.map(p => p.y), [rows[0][key], rows[1][key], null, rows[2][key]]);
    assert.equal(points[2].x, 112_499);
    assert.equal(min, rows[0][key]);
    assert.equal(max, rows[2][key]);
  }
});
