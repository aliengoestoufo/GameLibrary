"use strict";
const $ = (id) => document.getElementById(id);
let games = [];
let admin = false;
let token = "";
let editing = null;
let draftRating = 0;
let device = ""; // "" means all devices
const previews = {}; // new covers, before GitHub Pages rebuilds
// Works out the repository from the address: username.github.io/repository/
const owner = location.hostname.split(".")[0];
const first = location.pathname.split("/")[1];
const repo = first && !first.endsWith(".html") ? first : `${owner}.github.io`;
const API = `https://api.github.com/repos/${owner}/${repo}`;
async function gh(path, method = "GET", body) {
    const res = await fetch(API + path, {
        method, cache: "no-store",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
        body: body ? JSON.stringify(body) : undefined
    });
    if (!res.ok)
        throw new Error(String(res.status));
    return res.json();
}
const toBase64 = (bytes) => { let s = ""; bytes.forEach(b => s += String.fromCharCode(b)); return btoa(s); };
const fromBase64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, "")), c => c.charCodeAt(0)));
async function readGames() {
    try {
        const file = await gh("/contents/games.json");
        return { list: JSON.parse(fromBase64(file.content)), sha: file.sha };
    }
    catch (e) {
        if (e.message === "404")
            return { list: [] };
        throw e;
    }
}
// Saves run one at a time, each starting from the newest games.json.
let queue = Promise.resolve();
function commit(change) {
    const run = queue.then(async () => {
        const file = await readGames();
        const next = change(file.list);
        await gh("/contents/games.json", "PUT", { message: "Update games", sha: file.sha, content: toBase64(new TextEncoder().encode(JSON.stringify(next, null, 2))) });
        games = next;
        render();
    });
    queue = run.catch(() => { });
    return run;
}
const save = (g) => commit(list => [...list.filter(x => x.id !== g.id), g]);
async function removeCover(path) {
    try {
        const file = await gh(`/contents/${path}`);
        await gh(`/contents/${path}`, "DELETE", { message: "Remove cover", sha: file.sha });
    }
    catch { /* an unused image is harmless */ }
}
function el(tag, cls = "", text = "") {
    const n = document.createElement(tag);
    n.className = cls;
    n.textContent = text;
    return n;
}
function hearts(value, onPick) {
    const row = el("div", "hearts");
    if (!onPick) {
        row.setAttribute("role", "img");
        row.setAttribute("aria-label", `${value} of 5 hearts`);
    }
    for (let i = 1; i <= 5; i++) {
        const heart = el("span", `heart ${value >= i ? "full" : value >= i - 0.5 ? "half" : "empty"}`);
        // left half of a heart picks the half rating, right half picks the whole one
        if (onPick)
            for (const n of [i - 0.5, i]) {
                const b = el("button", n === i ? "right" : "left");
                b.type = "button";
                b.setAttribute("aria-label", `Rate ${n} of 5`);
                b.setAttribute("aria-pressed", String(n === value));
                b.onclick = () => onPick(n === value ? 0 : n);
                heart.append(b);
            }
        row.append(heart);
    }
    return row;
}
const fail = (msg) => { $("status").textContent = msg; };
function render() {
    const q = $("search").value.trim().toLowerCase();
    const dev = device;
    const shown = games
        .filter(g => g.title.toLowerCase().includes(q) && (!dev || g.devices.includes(dev)))
        .sort((a, b) => b.added - a.added);
    $("grid").replaceChildren(...shown.map(g => {
        const card = el("article");
        const open = el("button", "cover");
        open.setAttribute("aria-label", `Open ${g.title}`);
        if (g.cover) {
            const img = el("img");
            img.src = previews[g.cover] ?? g.cover;
            img.alt = "";
            open.append(img);
        }
        else
            open.textContent = g.title;
        open.onclick = () => show(g);
        const rate = admin ? (n) => save({ ...g, rating: n }).catch(() => fail("Rating not saved. Try again.")) : undefined;
        card.append(open, el("h2", "", g.title), hearts(g.rating, rate), statusTag(g.status), el("p", "device", g.devices.join(", ")));
        return card;
    }));
    fail(shown.length ? "" : games.length ? "No games match your search." : admin ? "No games yet. Press + Add game to start." : "No games yet.");
}
const icon = (name) => { const i = el("img", "icon"); i.src = `icons/${name}icon.png`; i.alt = ""; return i; };
function statusTag(status = "") {
    const p = el("p", "tag", status);
    if (status === "Completed")
        p.prepend(icon("check"));
    if (status === "Still playing")
        p.prepend(icon("ehh"));
    return p;
}
// The owner chooses between viewing and editing; visitors go straight to the view.
function show(g) {
    if (!admin)
        return view(g);
    const box = $("choice");
    $("choiceTitle").textContent = g.title;
    $("doView").onclick = () => { box.close(); view(g); };
    $("doEdit").onclick = () => { box.close(); edit(g); };
    box.showModal();
}
function view(g) {
    const art = el("div", "art");
    if (g.cover) {
        const img = el("img");
        img.src = previews[g.cover] ?? g.cover;
        img.alt = `${g.title} cover`;
        art.append(img);
    }
    const info = el("div", "info");
    const meta = el("div", "meta");
    meta.append(hearts(g.rating), statusTag(g.status));
    info.append(el("h2", "", g.title), meta, el("p", "device", g.devices.length ? `Played on ${g.devices.join(", ")}` : ""), el("p", "review", g.review || "No review yet."));
    $("viewBody").replaceChildren(art, info);
    $("view").showModal();
}
function preview(src) {
    const img = $("preview");
    img.hidden = !src;
    if (src)
        img.src = src;
}
function drawDraft() {
    $("rating").replaceChildren(hearts(draftRating, n => { draftRating = n; drawDraft(); }));
}
function edit(g) {
    editing = g;
    draftRating = g?.rating ?? 0;
    $("form").reset();
    $("formTitle").textContent = g ? "Edit game" : "Add game";
    $("title").value = g?.title ?? "";
    $("review").value = g?.review ?? "";
    document.querySelectorAll("[name=device]").forEach(c => c.checked = !!g?.devices.includes(c.value));
    document.querySelectorAll("[name=status]").forEach(r => r.checked = r.value === (g?.status ?? "Still playing"));
    $("remove").hidden = !g;
    $("remove").textContent = "Delete game";
    $("formError").textContent = "";
    preview(g?.cover ? previews[g.cover] ?? g.cover : "");
    $("fileName").textContent = g?.cover ? "Current cover" : "No file chosen";
    drawDraft();
    $("editor").showModal();
}
// Crop to 3:4 and shrink so uploads stay small.
async function prepare(file) {
    const img = await createImageBitmap(file);
    const c = document.createElement("canvas");
    c.width = 600;
    c.height = 800;
    const s = Math.max(c.width / img.width, c.height / img.height);
    c.getContext("2d").drawImage(img, (c.width - img.width * s) / 2, (c.height - img.height * s) / 2, img.width * s, img.height * s);
    return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("image")), "image/jpeg", 0.85));
}
let pending = 0;
window.addEventListener("beforeunload", e => { if (pending)
    e.preventDefault(); });
function toast(text, hideAfter = 0) {
    const t = $("toast");
    t.textContent = text;
    t.hidden = !text;
    if (hideAfter)
        setTimeout(() => { if (t.textContent === text)
            t.hidden = true; }, hideAfter);
}
// The window closes at once; GitHub is updated in the background.
$("form").onsubmit = async (e) => {
    e.preventDefault();
    const title = $("title").value.trim();
    if (!title) {
        $("formError").textContent = "Enter a title.";
        return;
    }
    const before = editing;
    const old = before?.cover ?? "";
    const file = $("cover").files?.[0];
    const game = {
        id: before?.id ?? crypto.randomUUID(), title, cover: old, rating: draftRating,
        status: document.querySelector("[name=status]:checked")?.value,
        devices: [...document.querySelectorAll("[name=device]:checked")].map(c => c.value),
        review: $("review").value.trim(), added: before?.added ?? Date.now()
    };
    if (file) {
        game.cover = `covers/${Date.now()}.jpg`;
        previews[game.cover] = URL.createObjectURL(file);
    }
    const editor = $("editor");
    editor.close();
    games = [...games.filter(x => x.id !== game.id), game];
    render();
    pending++;
    toast("Saving…");
    try {
        if (file) {
            const blob = await prepare(file);
            await gh(`/contents/${game.cover}`, "PUT", { message: "Add cover", content: toBase64(new Uint8Array(await blob.arrayBuffer())) });
        }
        await save(game);
        if (file && old)
            await removeCover(old);
        toast("Saved", 1500);
    }
    catch {
        games = games.filter(x => x.id !== game.id);
        if (before)
            games.push(before);
        render();
        toast(`Couldn’t save ${title}. Check your connection and try again.`, 6000);
        // bring the typed text back, unless another window is already open
        if (!document.querySelector("dialog[open]")) {
            editing = before;
            editor.showModal();
        }
    }
    finally {
        pending--;
    }
};
$("remove").onclick = async () => {
    if (!editing)
        return;
    if ($("remove").textContent === "Delete game") {
        $("remove").textContent = "Confirm delete";
        return;
    }
    const gone = editing;
    $("editor").close();
    games = games.filter(x => x.id !== gone.id);
    render();
    pending++;
    toast("Deleting…");
    try {
        await commit(list => list.filter(x => x.id !== gone.id));
        if (gone.cover)
            await removeCover(gone.cover);
        toast("Deleted", 1500);
    }
    catch {
        games.push(gone);
        render();
        toast("Couldn’t delete. Try again.", 6000);
    }
    finally {
        pending--;
    }
};
$("cover").onchange = () => {
    const file = $("cover").files?.[0];
    if (!file)
        return;
    $("fileName").textContent = file.name;
    preview(URL.createObjectURL(file));
};
$("add").onclick = () => edit(null);
$("search").oninput = render;
const toggle = $("deviceToggle");
const options = [...document.querySelectorAll("#deviceMenu button")];
function openMenu(open) {
    $("deviceMenu").hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
}
toggle.onclick = () => openMenu(!!$("deviceMenu").hidden);
options.forEach(o => o.onclick = () => {
    device = o.value;
    options.forEach(x => x.setAttribute("aria-pressed", String(x === o)));
    toggle.textContent = o.textContent;
    openMenu(false);
    render();
});
document.addEventListener("click", e => { if (!e.target.closest(".picker"))
    openMenu(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape")
    openMenu(false); });
document.querySelectorAll("[data-close]").forEach(b => b.onclick = () => b.closest("dialog").close());
async function signIn(value) {
    token = value;
    try {
        const info = await gh("");
        if (!info.permissions?.push)
            throw new Error("read only");
        games = (await readGames()).list;
        localStorage.setItem("token", token);
        admin = true;
    }
    catch {
        token = "";
    }
    $("add").hidden = !admin;
    $("signOut").hidden = !admin;
    render();
    return admin;
}
$("loginForm").onsubmit = async (e) => {
    e.preventDefault();
    $("loginError").textContent = "Checking…";
    if (await signIn($("token").value.trim())) {
        $("login").close();
        history.replaceState(null, "", location.pathname);
    }
    else
        $("loginError").textContent = "That token didn’t work. Check that it has access to this repository.";
};
$("signOut").onclick = () => { localStorage.removeItem("token"); location.reload(); };
const askLogin = () => { if (location.hash === "#admin" && !admin)
    $("login").showModal(); };
window.addEventListener("hashchange", askLogin);
(async () => {
    fail("Loading games…");
    try {
        const res = await fetch(`games.json?t=${Date.now()}`);
        if (!res.ok && res.status !== 404)
            throw new Error();
        games = res.ok ? await res.json() : [];
        render();
    }
    catch {
        fail("Couldn’t load games. Refresh to try again.");
    }
    const saved = localStorage.getItem("token");
    if (saved)
        await signIn(saved);
    askLogin();
})();
