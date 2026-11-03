// Demo client for the Capycapy API: follows `links.next` forever.

const feed = document.getElementById("feed");
const statusEl = document.getElementById("status");
const sentinel = document.getElementById("sentinel");

// Rendered widths of each image size, per source, for srcset.
const WIDTHS = {
    inaturalist: { small: 240, medium: 500, large: 1024 },
    wikimedia: { small: 330, medium: 960, large: 1920 },
};

let next = "/v1/capybaras?limit=12";
let loading = false;

function card(capybara) {
    const figure = document.createElement("figure");
    figure.className = "card";

    const img = document.createElement("img");
    const widths = WIDTHS[capybara.source];
    img.src = capybara.images.medium;
    img.srcset = Object.entries(widths).map(([size, w]) => `${capybara.images[size]} ${w}w`).join(", ");
    img.sizes = "(max-width: 720px) 100vw, 688px";
    img.alt = "A capybara";
    img.loading = "lazy";
    img.decoding = "async";
    if (capybara.width && capybara.height) {
        img.width = capybara.width;
        img.height = capybara.height;
    }

    const caption = document.createElement("figcaption");
    const source = document.createElement("a");
    source.href = capybara.sourceUrl;
    source.textContent = capybara.attribution;
    const license = document.createElement("a");
    license.href = capybara.license.url;
    license.className = "license";
    license.textContent = capybara.license.name;
    caption.append(source, " · ", license);

    figure.append(img, caption);
    return figure;
}

async function loadMore() {
    if (loading) return;
    loading = true;
    statusEl.textContent = "Loading capybaras…";
    try {
        const res = await fetch(next);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = await res.json();
        feed.append(...body.data.map(card));
        next = body.links.next;
        statusEl.textContent = "";
    } catch (err) {
        statusEl.textContent = `Couldn't load more capybaras (${err.message}). Scroll to retry.`;
    } finally {
        loading = false;
    }
    // Keep filling until the sentinel is off screen (tall viewports).
    if (sentinel.getBoundingClientRect().top < window.innerHeight * 2 && !statusEl.textContent) loadMore();
}

// First page right away; the observer only drives the pages after it.
loadMore();

new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) loadMore();
}, { rootMargin: "1200px 0px" }).observe(sentinel);
