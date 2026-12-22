const messages = {
  ru: {
    room: "Климат комнаты", station: "Станция", language: "Язык", lastPoll: "Последний опрос",
    temperature_c: "Температура", humidity_pct: "Влажность", pressure_hpa: "Давление", hPa: "гПа",
    history: "История измерений", period: "Период истории", hour: "Час", day: "Сутки",
    "1h": "За последний час", "24h": "За последние сутки", points: "Точек",
    loading: "Загрузка", fresh: "Данные актуальны", stale: "Данные устарели",
    empty: "Ещё нет измерений", offline: "Нет связи с API", error: "Ошибка чтения данных",
    historyLoading: "Загрузка истории…", historyEmpty: "За выбранный период измерений нет",
    historyError: "Не удалось обновить историю", historyUnavailable: "История временно недоступна",
  },
  en: {
    room: "Room climate", station: "Station", language: "Language", lastPoll: "Last reading",
    temperature_c: "Temperature", humidity_pct: "Humidity", pressure_hpa: "Pressure", hPa: "hPa",
    history: "Measurement history", period: "History period", hour: "Hour", day: "Day",
    "1h": "Past hour", "24h": "Past 24 hours", points: "Readings",
    loading: "Loading", fresh: "Readings up to date", stale: "Readings out of date",
    empty: "No readings yet", offline: "API unreachable", error: "Could not read measurements",
    historyLoading: "Loading history…", historyEmpty: "No readings in this period",
    historyError: "Could not refresh history", historyUnavailable: "History temporarily unavailable",
  },
};

export function dashboardLocale(preference) {
  const language = preference === "en" ? "en" : "ru";
  const locale = language === "en" ? "en-GB" : "ru-RU";
  const time = {hour: "2-digit", minute: "2-digit"};
  const seconds = {...time, second: "2-digit"};
  return {
    language, locale, text: messages[language],
    number: new Intl.NumberFormat(locale, {maximumFractionDigits: 1, useGrouping: false}),
    fullTime: new Intl.DateTimeFormat(locale, {...seconds, day: "numeric", month: "short"}),
    clock: new Intl.DateTimeFormat(locale, seconds),
    shortClock: new Intl.DateTimeFormat(locale, time),
    preciseClock: new Intl.DateTimeFormat(locale, {...seconds, fractionalSecondDigits: 2}),
    relative: new Intl.RelativeTimeFormat(locale, {style: "short"}),
  };
}

export function readingAge(elapsed, relative) {
  for (const [unit, duration] of [["day", 86400000], ["hour", 3600000], ["minute", 60000]]) {
    if (elapsed >= duration) return relative.format(-Math.floor(elapsed / duration), unit);
  }
  return relative.format(-Math.floor(elapsed / 1000), "second");
}
