import {plotSeries, readingState} from "./chart-data.mjs";

const metrics = [
  {key: "temperature_c", label: "Температура", unit: "°C", color: "#ac541e"},
  {key: "humidity_pct", label: "Влажность", unit: "%", color: "#187983"},
  {key: "pressure_hpa", label: "Давление", unit: "гПа", color: "#77639f"},
];
const number = new Intl.NumberFormat("ru-RU", {maximumFractionDigits: 1, useGrouping: false});
const fullTime = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit",
});
const clock = new Intl.DateTimeFormat("ru-RU", {hour: "2-digit", minute: "2-digit", second: "2-digit"});
const shortClock = new Intl.DateTimeFormat("ru-RU", {hour: "2-digit", minute: "2-digit"});
const preciseClock = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 2,
});
const byId = id => document.getElementById(id);
let period = new URLSearchParams(location.search).get("period") === "24h" ? "24h" : "1h";
let latest = null;
let availability = "loading";
let pending;
let plottedPeriod = null;
const plots = new Map();

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function updateStatus() {
  const elapsed = latest ? Math.max(0, Date.now() - Date.parse(latest.collected_at)) : 0;
  const state = readingState(availability, latest, Date.now());
  const names = {loading: "Загрузка", fresh: "Данные актуальны", stale: "Данные устарели",
    empty: "Ещё нет измерений", offline: "Нет связи с API", error: "Ошибка чтения данных"};
  byId("status").dataset.state = state;
  setText(byId("status"), names[state]);
  let age = "";
  if (latest) {
    if (elapsed < 60_000) age = Math.floor(elapsed / 1000) + " с назад";
    else if (elapsed < 3_600_000) age = Math.floor(elapsed / 60_000) + " мин назад";
    else if (elapsed < 86_400_000) age = Math.floor(elapsed / 3_600_000) + " ч назад";
    else age = Math.floor(elapsed / 86_400_000) + " дн. назад";
  }
  setText(byId("age"), age);
}

function showLatest(reading) {
  latest = reading;
  for (const {key} of metrics) setText(byId(key), reading ? number.format(reading[key]) : "—");
  const time = byId("last-time");
  if (reading) time.dateTime = reading.collected_at;
  else time.removeAttribute("datetime");
  setText(time, reading ? fullTime.format(Date.parse(reading.collected_at)) : "—");
}

function createPlot(metric) {
  const row = document.createElement("figure");
  row.className = "chart-row";
  row.style.setProperty("--ink", metric.color);
  row.innerHTML = '<figcaption><span class="chart-name"></span><span class="range"></span></figcaption>' +
    '<div class="plot"><canvas role="img"></canvas></div>';
  row.querySelector(".chart-name").textContent = metric.label;
  byId("chart-panel").append(row);
  const canvas = row.querySelector("canvas");
  const chart = new Chart(canvas, {
    type: "line",
    data: {datasets: [{label: metric.label, data: [], parsing: false, borderColor: metric.color,
      backgroundColor: metric.color + "12", fill: "start", pointBackgroundColor: metric.color,
      pointBorderWidth: 0, pointHitRadius: 9, pointHoverRadius: 5, borderWidth: 2, spanGaps: false}]},
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, locale: "ru-RU",
      plugins: {legend: {display: false}, tooltip: {displayColors: false, callbacks: {
        title: items => fullTime.format(items[0].parsed.x),
        label: item => number.format(item.parsed.y) + " " + metric.unit,
      }}},
      scales: {
        x: {type: "linear", border: {display: false}, grid: {display: false},
          ticks: {count: 4, maxRotation: 0, color: "#607169", font: {size: 10}}},
        y: {afterFit: axis => { axis.width = 48; }, border: {display: false},
          grid: {color: "#e2e7dd", drawTicks: false},
          ticks: {maxTicksLimit: 4, padding: 6, color: "#607169", font: {size: 10}}},
      },
    },
  });
  return {chart, canvas, range: row.querySelector(".range")};
}

function historyMessage(text) {
  byId("history-message").textContent = text;
  byId("history-message").hidden = false;
  byId("chart-panel").hidden = true;
  plottedPeriod = null;
}

function showHistory(rows) {
  byId("history-summary").textContent = period === "1h" ? "За последний час" : "За последние сутки";
  if (!rows.length) {
    historyMessage("За выбранный период измерений нет");
    return;
  }
  byId("history-message").hidden = true;
  byId("chart-panel").hidden = false;
  plottedPeriod = period;
  const times = rows.map(row => Date.parse(row.collected_at));
  const first = times[0], last = times[times.length - 1];
  byId("history-summary").textContent += " · " + fullTime.format(first) + " — " + clock.format(last);
  // Fit all three plots to the same observation interval, even for a ten-second trial.
  const pad = first === last ? 30_000 : 0;
  const span = last - first + 2 * pad;
  const tickTime = span < 4000 ? preciseClock : span < 300_000 ? clock : shortClock;
  for (const metric of metrics) {
    if (!plots.has(metric.key)) plots.set(metric.key, createPlot(metric));
    const {chart, canvas, range} = plots.get(metric.key);
    const {points, min, max} = plotSeries(rows, times, metric.key);
    range.textContent = (min === max ? number.format(min) : number.format(min) + " – " + number.format(max)) + " " + metric.unit;
    canvas.setAttribute("aria-label", metric.label + ": " + range.textContent + ". Точек: " + rows.length);
    const series = chart.data.datasets[0];
    series.data = points;
    series.pointRadius = ctx => {
      if (rows.length <= 30) return 3;
      const i = ctx.dataIndex;
      return points[i - 1]?.y == null && points[i + 1]?.y == null ? 3 : 0;
    };
    const x = chart.options.scales.x;
    x.min = first - pad;
    x.max = last + pad;
    x.ticks.callback = value => tickTime.format(value);
    chart.update("none");
  }
}

async function getJSON(endpoint, signal) {
  const response = await fetch("/stations/desk/" + endpoint, {cache: "no-store", signal});
  if (!response.ok) throw new Error("api");
  return response.json();
}

async function refresh() {
  if (document.hidden) return;
  pending?.abort();
  const request = new AbortController();
  pending = request;
  const timeout = setTimeout(() => request.abort(), 7000);
  const [reading, history] = await Promise.allSettled([
    getJSON("latest", request.signal), getJSON("history?period=" + period, request.signal),
  ]);
  clearTimeout(timeout);
  if (pending !== request) return;
  if (reading.status === "fulfilled") {
    availability = "ok";
    showLatest(reading.value);
  } else {
    availability = reading.reason.message === "api" ? "error" : "offline";
  }
  updateStatus();
  if (history.status === "fulfilled") showHistory(history.value);
  else {
    byId("history-summary").textContent = "Не удалось обновить историю";
    if (plottedPeriod !== period) historyMessage("История временно недоступна");
  }
}

function selectPeriod() {
  for (const button of document.querySelectorAll("[data-period]")) {
    button.setAttribute("aria-pressed", String(button.dataset.period === period));
  }
}
for (const button of document.querySelectorAll("[data-period]")) {
  button.addEventListener("click", () => {
    if (period === button.dataset.period) return;
    period = button.dataset.period;
    selectPeriod();
    const url = new URL(location.href);
    url.searchParams.set("period", period);
    window.history.replaceState(null, "", url);
    pending?.abort();
    byId("history-summary").textContent = "Загрузка истории…";
    historyMessage("Загрузка истории…");
    refresh();
  });
}
selectPeriod();
refresh();
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
setInterval(refresh, 10_000);
setInterval(updateStatus, 1000);
