"use strict";

const ROUTES = ["1434", "1981"];
const MOSCOW_OFFSET = 3 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;

const clock = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit",
});

const next = document.querySelector("#next");
const departures = document.querySelector("#departures");
const listMessage = document.querySelector("#list-message");
const today = document.querySelector("#today");
const todayDepartures = document.querySelector("#today-departures");
const todayMessage = document.querySelector("#today-message");
const status = document.querySelector("#status");
const refreshButton = document.querySelector("#refresh");
const template = document.querySelector("#departure-template");

let timetable = null;
let loading = false;
let installPrompt = null;
let rendered = "";
let renderedToday = "";

function validTimetable(data) {
  return typeof data?.checked === "string" && ROUTES.every(route =>
    data.routes?.[route]?.length === 7 && data.routes[route].every(day =>
      Array.isArray(day) && day.length > 0 &&
      day.every(minute => Number.isInteger(minute) && minute >= 0 && minute < 1440)
    )
  );
}

function scheduledTrips(now) {
  if (!timetable) return [];
  const local = new Date(now + MOSCOW_OFFSET);
  const localMidnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const weekday = (local.getUTCDay() + 6) % 7;
  const trips = [];
  for (let offset = 0; offset < 2; offset++) {
    for (const route of ROUTES) {
      for (const minute of timetable.routes[route][(weekday + offset) % 7]) {
        const at = localMidnight - MOSCOW_OFFSET + offset * DAY + minute * MINUTE;
        if (at >= Math.floor(now / MINUTE) * MINUTE) {
          trips.push({ route, at });
        }
      }
    }
  }
  return trips.sort((a, b) => a.at - b.at || a.route.localeCompare(b.route));
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value) node.textContent = value;
  return node;
}

function waitLabel(trip, now) {
  const minutes = Math.ceil((trip.at - now) / MINUTE);
  return minutes < 1 ? "Сейчас" : minutes < 60 ? minutes + " мин" :
    Math.floor(minutes / 60) + " ч " + minutes % 60 + " мин";
}

function fillTime(node, trip, now) {
  const tomorrow = Math.floor((trip.at + MOSCOW_OFFSET) / DAY) > Math.floor((now + MOSCOW_OFFSET) / DAY);
  node.textContent = (tomorrow ? "Завтра, " : "") + clock.format(trip.at);
  node.dateTime = new Date(trip.at).toISOString();
}

function departureRow(trip, now, showWait) {
  const row = template.content.cloneNode(true);
  const route = row.querySelector(".route");
  route.textContent = trip.route;
  route.setAttribute("aria-label", "Автобус " + trip.route);
  fillTime(row.querySelector("time"), trip, now);
  const wait = row.querySelector(".departure-wait");
  if (showWait) wait.textContent = waitLabel(trip, now);
  else wait.remove();
  return row;
}

function renderToday(trips, now) {
  if (!today.open) return;
  const midnight = (Math.floor((now + MOSCOW_OFFSET) / DAY) + 1) * DAY - MOSCOW_OFFSET;
  const remaining = trips.filter(trip => trip.at < midnight);
  const state = JSON.stringify([remaining, Boolean(timetable), loading]);
  if (renderedToday === state) return;
  renderedToday = state;
  todayDepartures.replaceChildren(...remaining.map(trip => departureRow(trip, now, false)));
  todayMessage.hidden = remaining.length > 0;
  if (!todayMessage.hidden) {
    todayMessage.textContent = timetable ? "На сегодня рейсов больше нет." :
      loading ? "Загружаем…" : "Расписание не загрузилось.";
  }
}

function render() {
  const now = Date.now();
  const allTrips = scheduledTrips(now);
  renderToday(allTrips, now);
  const trips = allTrips.slice(0, 5);
  const state = JSON.stringify([trips, trips.map(trip => waitLabel(trip, now)), loading]);
  if (rendered === state) return;
  rendered = state;
  departures.replaceChildren();
  listMessage.hidden = trips.length > 1;

  if (!trips.length) {
    next.replaceChildren(element("p", "board-message",
      loading ? "Загружаем табло…" : "Нет данных о ближайших рейсах"));
    listMessage.textContent = loading ? "Загружаем…" : "Попробуйте обновить табло или проверьте остановку на карте.";
    return;
  }

  const [first, ...later] = trips;
  const wait = waitLabel(first, now);
  const heading = element("div", "next-trip");
  const waitNode = element("p", "next-wait");
  const shortWait = /^(\d+) мин$/.exec(wait);
  if (shortWait) {
    waitNode.append(shortWait[1], element("small", "", " мин"));
  } else {
    waitNode.textContent = wait;
    waitNode.classList.add("next-wait-word");
  }

  const route = element("span", "route", first.route);
  route.setAttribute("aria-label", "Автобус " + first.route);
  heading.append(waitNode, route);
  const detail = element("p", "next-detail");
  const time = element("time");
  fillTime(time, first, now);
  detail.append(time, element("span", "source", "По расписанию"));
  next.replaceChildren(heading, detail);

  departures.append(...later.map(trip => departureRow(trip, now, true)));

  listMessage.textContent = "Пока нет данных о следующих рейсах.";
}

async function loadTimetable() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const response = await fetch("./schedule.json", {
      signal: controller.signal, cache: "no-cache", credentials: "omit",
    });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    if (!validTimetable(data)) throw new Error("Некорректное расписание");
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function refresh() {
  if (loading) return;
  loading = true;
  refreshButton.disabled = true;
  refreshButton.setAttribute("aria-busy", "true");
  render();

  try {
    timetable = await loadTimetable();
    updateStatus();
  } catch {
    status.textContent = timetable
      ? "Ошибка обновления. Показано прежнее расписание."
      : "Расписание не загрузилось. Проверьте подключение и нажмите «Обновить табло».";
  } finally {
    loading = false;
    refreshButton.disabled = false;
    refreshButton.removeAttribute("aria-busy");
    render();
  }
}

function updateStatus() {
  status.textContent = timetable && !navigator.onLine
    ? "Нет интернета. Показано сохранённое расписание."
    : "";
}

const install = document.querySelector("#install");
const installButton = document.querySelector("#install-app");
if (navigator.standalone) install.hidden = true;

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});
installButton.addEventListener("click", async () => {
  if (!installPrompt) return;
  const prompt = installPrompt;
  installPrompt = null;
  try {
    await prompt.prompt();
    if ((await prompt.userChoice).outcome === "accepted") install.hidden = true;
  } finally {
    installButton.hidden = true;
  }
});
window.addEventListener("appinstalled", () => { install.hidden = true; });

refreshButton.addEventListener("click", refresh);
today.addEventListener("toggle", render);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) render();
});
window.addEventListener("online", refresh);
window.addEventListener("offline", updateStatus);
setInterval(() => {
  if (!document.hidden) render();
}, 5_000);
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(error => console.warn("Офлайн-режим недоступен", error));
}
refresh();
