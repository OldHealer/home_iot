const staleAfter = 75_000;

export function readingState(availability, reading, now) {
  if (availability !== "ok") return availability;
  if (!reading) return "empty";
  return now - Date.parse(reading.collected_at) >= staleAfter ? "stale" : "fresh";
}

export function plotSeries(rows, times, key) {
  const points = [];
  let min = Infinity, max = -Infinity;
  rows.forEach((row, i) => {
    if (i && times[i] - times[i - 1] >= staleAfter) {
      points.push({x: (times[i - 1] + times[i]) / 2, y: null});
    }
    const value = row[key];
    points.push({x: times[i], y: value});
    min = Math.min(min, value);
    max = Math.max(max, value);
  });
  return {points, min, max};
}
