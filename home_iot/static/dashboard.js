import {plotSeries, readingState} from "./chart-data.mjs";
import {dashboardLocale, readingAge} from "./dashboard-locale.mjs";

const metrics = [
  {key: "temperature_c", unit: "°C", color: "#ac541e"},
  {key: "humidity_pct", unit: "%", color: "#187983"},
  {key: "pressure_hpa", unit: "hPa", color: "#77639f"},
];
const languageKey = "home-iot.language";
let preference;
try {
  preference = window.localStorage.getItem(languageKey);
} catch {
  // Storage can be disabled by the browser.
}
let ui = dashboardLocale(preference);
const byId = id => document.getElementById(id);
const languageButtons = document.querySelectorAll("[data-language]");
let period = new URLSearchParams(location.search).get("period") === "24h" ? "24h" : "1h";
let latest = null;
let availability = "loading";
let pending;
let historyRows = null;
let historyState = "loading";
const plots = new Map();

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function updateStatus() {
  const elapsed = latest ? Math.max(0, Date.now() - Date.parse(latest.collected_at)) : 0;
  const state = readingState(availability, latest, Date.now());
  byId("status").dataset.state = state;
  setText(byId("status"), ui.text[state]);
  setText(byId("age"), latest ? readingAge(elapsed, ui.relative) : "");
}

function showLatest(reading) {
  latest = reading;
  for (const {key} of metrics) setText(byId(key), reading ? ui.number.format(reading[key]) : "—");
  const time = byId("last-time");
  if (reading) time.dateTime = reading.collected_at;
  else time.removeAttribute("datetime");
  setText(time, reading ? ui.fullTime.format(Date.parse(reading.collected_at)) : "—");
}

function createPlot(metric) {
  const row = document.createElement("figure");
  row.className = "chart-row";
  row.style.setProperty("--ink", metric.color);
  row.innerHTML = '<figcaption><span class="chart-name"></span><span class="range"></span></figcaption>' +
    '<div class="plot"><canvas role="img"></canvas></div>';
  byId("chart-panel").append(row);
  const canvas = row.querySelector("canvas");
  const chart = new Chart(canvas, {
    type: "line",
    data: {datasets: [{label: ui.text[metric.key], data: [], parsing: false, borderColor: metric.color,
      backgroundColor: metric.color + "12", fill: "start", pointBackgroundColor: metric.color,
      pointBorderWidth: 0, pointHitRadius: 9, pointHoverRadius: 5, borderWidth: 2, spanGaps: false}]},
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, locale: ui.locale,
      plugins: {legend: {display: false}, tooltip: {displayColors: false, callbacks: {
        title: items => ui.fullTime.format(items[0].parsed.x),
        label: item => ui.number.format(item.parsed.y) + " " + (ui.text[metric.unit] ?? metric.unit),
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
  return {chart, canvas, name: row.querySelector(".chart-name"), range: row.querySelector(".range")};
}

function historyMessage(text) {
  byId("history-message").textContent = text;
  byId("history-message").hidden = false;
  byId("chart-panel").hidden = true;
}

function renderHistory() {
  const summary = byId("history-summary");
  const rows = historyRows;
  if (historyState === "loading") {
    summary.textContent = ui.text.historyLoading;
    historyMessage(ui.text.historyLoading);
    return;
  }
  summary.textContent = historyState === "error" ? ui.text.historyError : ui.text[period];
  if (!rows?.length) {
    historyMessage(historyState === "error" ? ui.text.historyUnavailable : ui.text.historyEmpty);
    return;
  }
  byId("history-message").hidden = true;
  byId("chart-panel").hidden = false;
  const times = rows.map(row => Date.parse(row.collected_at));
  const first = times[0], last = times[times.length - 1];
  if (historyState === "ok") summary.textContent += " · " + ui.fullTime.format(first) + " — " + ui.clock.format(last);
  // Fit all three plots to the same observation interval, even for a ten-second trial.
  const pad = first === last ? 30_000 : 0;
  const span = last - first + 2 * pad;
  const tickTime = span < 4000 ? ui.preciseClock : span < 300_000 ? ui.clock : ui.shortClock;
  for (const metric of metrics) {
    if (!plots.has(metric.key)) plots.set(metric.key, createPlot(metric));
    const {chart, canvas, name, range} = plots.get(metric.key);
    const {points, min, max} = plotSeries(rows, times, metric.key);
    range.textContent = (min === max ? ui.number.format(min) : ui.number.format(min) + " – " + ui.number.format(max)) + " " + (ui.text[metric.unit] ?? metric.unit);
    name.textContent = ui.text[metric.key];
    canvas.setAttribute("aria-label", name.textContent + ": " + range.textContent + ". " + ui.text.points + ": " + rows.length);
    chart.options.locale = ui.locale;
    const series = chart.data.datasets[0];
    series.label = name.textContent;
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
  historyState = history.status === "fulfilled" ? "ok" : "error";
  if (historyState === "ok") historyRows = history.value;
  renderHistory();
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
    historyRows = null;
    historyState = "loading";
    renderHistory();
    refresh();
  });
}
function renderLanguage() {
  document.documentElement.lang = ui.language;
  document.title = ui.text.room + " · Home IoT";
  for (const button of languageButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.language === ui.language));
  }
  for (const el of document.querySelectorAll("[data-text]")) setText(el, ui.text[el.dataset.text]);
  for (const el of document.querySelectorAll("[data-label]")) el.setAttribute("aria-label", ui.text[el.dataset.label]);
  showLatest(latest);
  updateStatus();
  renderHistory();
}

for (const button of languageButtons) {
  button.addEventListener("click", () => {
    if (button.dataset.language === ui.language) return;
    ui = dashboardLocale(button.dataset.language);
    try {
      window.localStorage.setItem(languageKey, ui.language);
    } catch {
      // The selection still applies to the current page.
    }
    renderLanguage();
  });
}
renderLanguage();
selectPeriod();
refresh();
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
setInterval(refresh, 10_000);
setInterval(updateStatus, 1000);
