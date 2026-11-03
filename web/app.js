// capycapy demo: a one-at-a-time slideshow over the capycapy API.
// Behaviour follows Agent-Memory/Design/Guidelines/capycapy-style-guide.md (section 7).
// Nothing essential depends on IntersectionObserver or requestAnimationFrame, so the
// first fetch and the timer work in a background tab. rAF is not used at all: the yuzu
// line is a CSS transition.

const START_URL = "/v1/capybaras?limit=20";
const INTERVALS = [3, 5, 10, 30];
const DEFAULT_INTERVAL = 5;
const STORAGE_KEY = "capycapy.interval";
const HISTORY_CAP = 200;
const QUEUE_LOW = 3;
const PRELOAD = 2;
const FADE_MS = 240;
const IDLE_MS = 2500;
const FULLSCREEN_TIMEOUT_MS = 800;
const RETRY_DELAYS = [5000, 10000, 30000];

// Rendered widths of each image size, per source, for srcset.
const WIDTHS = {
    inaturalist: { small: 240, medium: 500, large: 1024 },
    wikimedia: { small: 330, medium: 960, large: 1920 },
};
const SIZES_NORMAL = "(max-width: 599px) calc(100vw - 24px), 992px";
const SIZES_FULL = "100vw";

const $ = (id) => document.getElementById(id);
const stage = $("stage");
const frame = $("frame");
const frameMsg = $("frameMsg");
const creditEl = $("credit");
const progressBar = $("progressBar");
const live = $("live");
const controls = $("controls");
const prevBtn = $("prev");
const playBtn = $("play");
const nextBtn = $("next");
const fsBtn = $("fs");
const fsLabel = $("fsLabel");
const countdownEl = $("countdown");
const hintEl = $("hint");
const radios = [...document.querySelectorAll('input[name="interval"]')];

const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const reducedMotion = () => reducedMotionQuery.matches;

// ---------- state ----------

let intervalSec = loadInterval();
let userPaused = false;
let creditHold = false;
let isFull = false;

const queue = [];
const history = [];
let index = -1;
let nextUrl = START_URL;
let fetching = false;
let fetchFailures = 0;
let fetchError = false;
let retryTimer = 0;
let waiting = false; // an advance is waiting for the next photo to be ready
let navToken = 0;
let currentImg = null;
let slideReady = false; // current image has loaded; the countdown may run
const ready = new Map(); // id -> Promise<boolean>

// timer
let elapsed = 0;
let startedAt = 0;
let running = false;
let timeoutId = 0;
let tickId = 0;

// ---------- storage ----------

function loadInterval() {
    try {
        const v = Number(localStorage.getItem(STORAGE_KEY));
        if (INTERVALS.includes(v)) return v;
    } catch { /* storage unavailable */ }
    return DEFAULT_INTERVAL;
}

function saveInterval(v) {
    try { localStorage.setItem(STORAGE_KEY, String(v)); } catch { /* ignore */ }
}

// ---------- helpers ----------

function authorOf(item) {
    return String(item.author || "").trim() || "an unknown photographer";
}

function sizesAttr() {
    return isFull ? SIZES_FULL : SIZES_NORMAL;
}

function srcsetOf(item) {
    const widths = WIDTHS[item.source];
    if (!widths) return "";
    return Object.entries(widths).map(([size, w]) => `${item.images[size]} ${w}w`).join(", ");
}

function applySources(img, item) {
    const srcset = srcsetOf(item);
    if (srcset) {
        img.sizes = sizesAttr();
        img.srcset = srcset;
    }
    img.src = item.images.medium || item.images.large || item.images.small || item.images.original;
}

// ---------- feed ----------

async function fetchMore() {
    if (fetching || fetchError && retryTimer) return;
    fetching = true;
    try {
        const res = await fetch(nextUrl, { headers: { accept: "application/json" } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = await res.json();
        const items = Array.isArray(body.data) ? body.data : [];
        if (!items.length) throw new Error("empty page");
        queue.push(...items);
        nextUrl = body.links?.next || START_URL;
        fetchFailures = 0;
        fetchError = false;
        clearTimeout(retryTimer);
        retryTimer = 0;
    } catch (err) {
        console.warn("capycapy: fetch failed", err);
        fetchError = true;
        const delay = RETRY_DELAYS[Math.min(fetchFailures, RETRY_DELAYS.length - 1)];
        fetchFailures++;
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => { retryTimer = 0; pump(); }, delay);
    } finally {
        fetching = false;
    }
    renderMessage();
    pump();
}

function preload(item) {
    let p = ready.get(item.id);
    if (p) return p;
    p = new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
            // Decode when possible, but never let a hidden tab stall us.
            const decoded = typeof img.decode === "function" ? img.decode().catch(() => {}) : Promise.resolve();
            Promise.race([decoded, new Promise((r) => setTimeout(r, 1500))]).then(() => resolve(true));
        };
        img.onerror = () => { console.warn("capycapy: image failed", item.id); resolve(false); };
        applySources(img, item);
    });
    ready.set(item.id, p);
    return p;
}

// Keep the queue topped up and the next two photos preloading.
function pump() {
    if (queue.length < QUEUE_LOW && !fetching && !retryTimer) fetchMore();
    for (const item of queue.slice(0, PRELOAD)) preload(item);
    if (waiting) tryAdvance();
}

// ---------- navigation ----------

function go(delta, user) {
    if (delta < 0) {
        if (index <= 0) return;
        navToken++;
        waiting = false;
        show(index - 1, user);
        return;
    }
    navToken++;
    if (index < history.length - 1) {
        waiting = false;
        show(index + 1, user);
        return;
    }
    waiting = true;
    pendingUser = user;
    renderStatus();
    tryAdvance();
}

let pendingUser = false;
let advancing = false;

async function tryAdvance() {
    if (advancing || !waiting) return;
    advancing = true;
    const token = navToken;
    try {
        while (waiting && token === navToken) {
            const item = queue[0];
            if (!item) { pump(); renderMessage(); return; }
            const ok = await preload(item);
            if (token !== navToken || !waiting) return;
            queue.shift();
            ready.delete(item.id);
            if (!ok) continue; // skip silently
            history.push(item);
            if (history.length > HISTORY_CAP) { history.shift(); shownBase++; }
            waiting = false;
            show(history.length - 1, pendingUser);
            pump();
            return;
        }
    } finally {
        advancing = false;
        // A newer navigation may have arrived while we were awaiting.
        if (waiting && token !== navToken) tryAdvance();
    }
}

function show(i, user) {
    index = i;
    const item = history[i];
    const img = document.createElement("img");
    img.alt = `Capybara photographed by ${authorOf(item)}`;
    img.decoding = "async";
    if (item.width && item.height) {
        img.width = item.width;
        img.height = item.height;
    }
    slideReady = false;
    stopTimer(true);
    elapsed = 0;
    resetProgress();

    img.addEventListener("load", () => swapIn(img, item, user), { once: true });
    img.addEventListener("error", () => {
        console.warn("capycapy: image failed", item.id);
        if (img !== loadingImg) return;
        // Skip this photo: drop it from history and carry on forward.
        const at = history.indexOf(item);
        if (at >= 0) history.splice(at, 1);
        index = at - 1;
        go(1, user);
    }, { once: true });
    loadingImg = img;
    applySources(img, item);
    renderControls();
    renderMessage();
    renderStatus();
}

let loadingImg = null;

function swapIn(img, item, user) {
    if (img !== loadingImg) return;
    const old = currentImg;
    currentImg = img;
    frame.append(img);
    frameMsg.hidden = true;
    frame.setAttribute("aria-label", `Photo ${absoluteNumber()}`);
    renderCredit(item);
    if (user || userPaused) live.textContent = `Photo ${absoluteNumber()}, by ${authorOf(item)}`;
    if (reducedMotion()) {
        img.classList.add("is-in");
        old?.remove();
    } else {
        void img.offsetWidth;
        img.classList.add("is-in");
        if (old) {
            old.classList.remove("is-in");
            old.classList.add("is-out");
            setTimeout(() => old.remove(), FADE_MS + 40);
        }
    }
    slideReady = true;
    elapsed = 0;
    renderControls();
    renderStatus();
    sync();
    pump();
}

// The photo number counts every photo shown this session, not the capped history index.
let shownBase = 0;
function absoluteNumber() { return shownBase + index + 1; }

function renderCredit(item) {
    creditEl.textContent = "";
    const a = document.createElement("a");
    a.href = item.sourceUrl;
    // CC0 attributions from iNaturalist are just "no rights reserved"; credit the photographer anyway.
    const author = String(item.author || "").trim();
    a.textContent = author && !item.attribution.includes(author) ? `${author}, ${item.attribution}` : item.attribution;
    const lic = document.createElement("span");
    lic.className = "lic";
    const sep = document.createElement("span");
    sep.className = "sep";
    sep.setAttribute("aria-hidden", "true");
    sep.textContent = "·";
    const l = document.createElement("a");
    l.href = item.license?.url || item.sourceUrl;
    l.textContent = item.license?.name || "License";
    lic.append(sep, document.createTextNode(" "), l);
    creditEl.append(a, " ", lic);
}

// ---------- timer ----------

function shouldRun() {
    return !userPaused && !document.hidden && !creditHold && slideReady && !waiting;
}

function elapsedNow() {
    return running ? elapsed + (performance.now() - startedAt) : elapsed;
}

function sync() {
    if (shouldRun()) startTimer();
    else stopTimer(false);
    renderStatus();
}

function startTimer() {
    if (running) return;
    running = true;
    startedAt = performance.now();
    const total = intervalSec * 1000;
    const remaining = Math.max(0, total - elapsed);
    paintProgress(elapsed / total, remaining);
    clearTimeout(timeoutId);
    timeoutId = setTimeout(onExpire, remaining);
    clearInterval(tickId);
    tickId = setInterval(tick, 1000);
    renderStatus();
}

function stopTimer(reset) {
    if (running) {
        elapsed = elapsedNow();
        running = false;
    }
    clearTimeout(timeoutId);
    clearInterval(tickId);
    if (reset) return;
    paintProgress(Math.min(1, elapsed / (intervalSec * 1000)), 0);
}

function onExpire() {
    elapsed = intervalSec * 1000;
    running = false;
    clearInterval(tickId);
    paintProgress(1, 0);
    go(1, false);
}

function tick() {
    if (reducedMotion()) paintProgress(Math.min(1, elapsedNow() / (intervalSec * 1000)), 0);
    renderStatus();
}

// The yuzu line: a CSS transition, restarted per slide, frozen on pause.
function paintProgress(fraction, remainingMs) {
    progressBar.style.transition = "none";
    progressBar.style.transform = `scaleX(${fraction})`;
    if (remainingMs > 0 && !reducedMotion()) {
        void progressBar.offsetWidth;
        progressBar.style.transition = `transform ${remainingMs}ms linear`;
        progressBar.style.transform = "scaleX(1)";
    }
}

function resetProgress() {
    paintProgress(0, 0);
}

// ---------- rendering ----------

function renderStatus() {
    let text;
    if (waiting) text = fetchError && !queue.length ? "The capybaras wandered off for a moment" : "Fetching the next one";
    else if (userPaused || document.hidden || creditHold) text = userPaused ? "Paused" : `Next in ${secondsLeft()}s`;
    else text = `Next in ${secondsLeft()}s`;
    if (countdownEl.textContent !== text) countdownEl.textContent = text;
}

function secondsLeft() {
    return Math.max(0, Math.ceil((intervalSec * 1000 - elapsedNow()) / 1000));
}

function renderControls() {
    const atStart = index <= 0;
    prevBtn.setAttribute("aria-disabled", String(atStart));
    const paused = userPaused;
    playBtn.setAttribute("aria-label", paused ? "Play" : "Pause");
    $("iconPause").hidden = paused;
    $("iconPlay").hidden = !paused;
    radios.forEach((r) => { r.checked = Number(r.value) === intervalSec; });
    fsBtn.setAttribute("aria-label", isFull ? "Exit full screen" : "Full screen");
    fsLabel.textContent = isFull ? "Exit full screen" : "Full screen";
    $("iconMax").hidden = isFull;
    $("iconMin").hidden = !isFull;
}

// The in-mat message: first load, or failure when there is nothing to show.
function renderMessage() {
    const nothingShown = !currentImg || !currentImg.isConnected;
    const stuck = fetchError && !queue.length && (nothingShown || waiting);
    if (stuck) {
        frameMsg.textContent = "";
        const p = document.createElement("span");
        p.textContent = "The capybaras wandered off for a moment.";
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn";
        b.textContent = "Try again";
        b.addEventListener("click", retryNow);
        frameMsg.append(p, b);
        frameMsg.hidden = false;
    } else if (nothingShown) {
        frameMsg.textContent = "Finding a capybara";
        frameMsg.hidden = false;
    } else {
        frameMsg.hidden = true;
    }
}

function retryNow() {
    clearTimeout(retryTimer);
    retryTimer = 0;
    fetchFailures = 0;
    fetchMore();
}

// ---------- controls ----------

function togglePause() {
    userPaused = !userPaused;
    renderControls();
    sync();
}

function setInterval_(v) {
    if (!INTERVALS.includes(v)) return;
    intervalSec = v;
    saveInterval(v);
    elapsed = 0;
    stopTimer(true);
    resetProgress();
    renderControls();
    sync();
}

prevBtn.addEventListener("click", () => { if (prevBtn.getAttribute("aria-disabled") !== "true") go(-1, true); });
nextBtn.addEventListener("click", () => go(1, true));
playBtn.addEventListener("click", togglePause);
fsBtn.addEventListener("click", toggleFull);
radios.forEach((r) => r.addEventListener("change", () => { if (r.checked) setInterval_(Number(r.value)); }));

creditEl.addEventListener("pointerenter", () => { creditHold = true; sync(); });
creditEl.addEventListener("pointerleave", () => { creditHold = creditEl.contains(document.activeElement); sync(); });
creditEl.addEventListener("focusin", () => { creditHold = true; sync(); });
creditEl.addEventListener("focusout", () => { creditHold = creditEl.matches(":hover"); sync(); });

document.addEventListener("visibilitychange", sync);

reducedMotionQuery.addEventListener?.("change", () => {
    if (running) { const e = elapsedNow(); stopTimer(false); elapsed = e; startTimer(); }
});

// ---------- keyboard ----------

function inTextField(t) {
    return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.type !== "radio");
}

// Space activates a focused control natively (the play button's click already toggles).
const onControl = (t) => t instanceof Element && !!t.closest("button, a, input");

document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (inTextField(e.target)) return;
    const onRadio = e.target instanceof HTMLInputElement && e.target.type === "radio";
    switch (e.key) {
        case " ":
            if (onControl(e.target)) return;
        // falls through
        case "k":
        case "K":
            e.preventDefault();
            if (!e.repeat) togglePause();
            wake();
            break;
        case "ArrowLeft":
            if (onRadio) return;
            e.preventDefault();
            go(-1, true);
            wake();
            break;
        case "ArrowRight":
            if (onRadio) return;
            e.preventDefault();
            go(1, true);
            wake();
            break;
        case "f":
        case "F":
            e.preventDefault();
            toggleFull();
            break;
        case "Escape":
            if (isFull && stage.classList.contains("is-immersive")) exitFull();
            else wake();
            break;
        default:
            wake();
    }
});
// Keep the page from scrolling on Space; focused controls keep their native activation.
document.addEventListener("keyup", (e) => { if (e.key === " " && !inTextField(e.target) && !onControl(e.target)) e.preventDefault(); });

// ---------- swipe ----------

let swipe = null;
frame.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch") return;
    swipe = { x: e.clientX, y: e.clientY, t: performance.now() };
});
frame.addEventListener("pointerup", (e) => {
    if (!swipe || e.pointerType !== "touch") return;
    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    const dt = performance.now() - swipe.t;
    swipe = null;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > 1.5 * Math.abs(dy) && dt < 600) {
        suppressTap = true;
        go(dx < 0 ? 1 : -1, true);
    }
});
frame.addEventListener("pointercancel", () => { swipe = null; });

// ---------- full screen ----------

const fsEnabled = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
let idleTimer = 0;
let suppressTap = false;
let lastPointerType = "mouse";

function toggleFull() {
    if (isFull) exitFull(); else enterFull();
}

async function enterFull() {
    if (isFull) return;
    if (fsEnabled) {
        const req = stage.requestFullscreen?.bind(stage, { navigationUI: "hide" }) || stage.webkitRequestFullscreen?.bind(stage);
        if (req) {
            try {
                // Some embedders leave the request pending forever; don't make the user wait.
                const settled = await Promise.race([
                    Promise.resolve(req()).then(() => true),
                    new Promise((r) => setTimeout(() => r(false), FULLSCREEN_TIMEOUT_MS)),
                ]);
                // fullscreenchange applies the layout
                if (settled || fsElement() === stage) return;
                console.warn("capycapy: fullscreen request did not settle, using immersive mode");
            } catch (err) {
                console.warn("capycapy: fullscreen refused, using immersive mode", err);
            }
        }
    }
    if (isFull) return;
    stage.classList.add("is-immersive");
    document.body.style.overflow = "hidden";
    applyFull(true);
    showIosHint();
}

function exitFull() {
    if (fsElement() === stage) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        return;
    }
    if (stage.classList.contains("is-immersive")) {
        stage.classList.remove("is-immersive");
        document.body.style.overflow = "";
        applyFull(false);
    }
}

function onFullChange() {
    const nowFull = fsElement() === stage;
    // A request that resolved after we fell back to immersive mode: hand over to native.
    if (nowFull && stage.classList.contains("is-immersive")) {
        stage.classList.remove("is-immersive");
        document.body.style.overflow = "";
        return;
    }
    if (nowFull !== isFull && !stage.classList.contains("is-immersive")) applyFull(nowFull);
}
document.addEventListener("fullscreenchange", onFullChange);
document.addEventListener("webkitfullscreenchange", onFullChange);

function applyFull(on) {
    const hadFocus = controls.contains(document.activeElement) ? document.activeElement.id : null;
    isFull = on;
    stage.classList.toggle("is-full", on);
    if (on) stage.append(controls);
    else stage.after(controls);
    if (currentImg) currentImg.sizes = sizesAttr();
    renderControls();
    const target = (hadFocus && $(hadFocus)) || fsBtn;
    target.focus({ preventScroll: true });
    if (on) { wake(); } else {
        clearTimeout(idleTimer);
        stage.classList.remove("is-idle");
        hintEl.hidden = true;
    }
}

function showIosHint() {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const standalone = window.navigator.standalone === true;
    if (!ios || standalone) return;
    hintEl.hidden = false;
    setTimeout(() => { hintEl.hidden = true; }, 4000);
}

// Controls fade after 2.5s idle in full screen; the credit never hides.
function wake(type) {
    if (!isFull) return;
    stage.classList.remove("is-idle");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(goIdle, IDLE_MS);
}

function goIdle() {
    if (!isFull) return;
    if (controls.matches(":hover") || controls.contains(document.activeElement) && document.activeElement.matches(":focus-visible")) {
        idleTimer = setTimeout(goIdle, IDLE_MS);
        return;
    }
    stage.classList.add("is-idle");
}

stage.addEventListener("pointermove", (e) => { lastPointerType = e.pointerType; if (e.pointerType !== "touch") wake(); });
stage.addEventListener("pointerdown", (e) => {
    lastPointerType = e.pointerType;
    if (e.pointerType !== "touch") wake();
    else if (isFull && controls.contains(e.target)) wake();
});
controls.addEventListener("focusin", () => wake());
// Tap on the photo (touch): first tap shows controls, a tap while shown hides them.
frame.addEventListener("click", (e) => {
    if (suppressTap) { suppressTap = false; return; }
    if (!isFull || lastPointerType !== "touch") return;
    if (e.target.closest(".frame-msg button")) return;
    if (stage.classList.contains("is-idle")) wake();
    else { clearTimeout(idleTimer); stage.classList.add("is-idle"); }
});

// ---------- boot ----------

renderControls();
renderStatus();
renderMessage();
fetchMore().then(() => {
    // Show the first photo as soon as one is ready.
    go(1, false);
});
