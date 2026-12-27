type Device = "PC" | "Steam Deck" | "Mobile";
interface Game { id: string; title: string; cover: string; rating: number; devices: Device[]; status?: string; review: string; added: number }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21S3 15 3 8.8C3 6 5.100 4 7.600 4c1.900 0 3.500 1.100 4.400 2.700C12.900 5.100 14.500 4 16.400 4 18.900 4 21 6 21 8.800 21 15 12 21 12 21Z"/></svg>';

let games: Game[] = [];
let admin = false;
let token = "";
let editing: Game | null = null;
let draftRating = 0;
let device = ""; // "" means all devices
const previews: Record<string, string> = {}; // new covers, before GitHub Pages rebuilds

// Works out the repository from the address: username.github.io/repository/
const owner = location.hostname.split(".")[0];
const first = location.pathname.split("/")[1];
const repo = first && !first.endsWith(".html") ? first : `${owner}.github.io`;
const API = `https://api.github.com/repos/${owner}/${repo}`;

async function gh(path: string, method = "GET", body?: object): Promise<any> {
  const res = await fetch(API + path, {
    method, cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

const toBase64 = (bytes: Uint8Array) => { let s = ""; bytes.forEach(b => s += String.fromCharCode(b)); return btoa(s); };
const fromBase64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, "")), c => c.charCodeAt(0)));

// Saves run one at a time, each starting from the newest games.json.
let queue: Promise<unknown> = Promise.resolve();
function commit(change: (list: Game[]) => Game[]): Promise<void> {
  const run = queue.then(async () => {
    const file = await gh("/contents/games.json");
    const next = change(JSON.parse(fromBase64(file.content)));
    await gh("/contents/games.json", "PUT", { message: "Update games", sha: file.sha, content: toBase64(new TextEncoder().encode(JSON.stringify(next, null, 2))) });
    games = next;
    render();
  });
  queue = run.catch(() => {});
  return run;
}
const save = (g: Game) => commit(list => [...list.filter(x => x.id !== g.id), g]);

async function removeCover(path: string): Promise<void> {
  try {
    const file = await gh(`/contents/${path}`);
    await gh(`/contents/${path}`, "DELETE", { message: "Remove cover", sha: file.sha });
  } catch { /* an unused image is harmless */ }
}

function el(tag: string, cls = "", text = ""): HTMLElement {
  const n = document.createElement(tag);
  n.className = cls; n.textContent = text;
  return n;
}

function hearts(value: number, onPick?: (n: number) => void): HTMLElement {
  const row = el("div", "hearts");
  if (!onPick) { row.setAttribute("role", "img"); row.setAttribute("aria-label", `${value} of 5 hearts`); }
  for (let i = 1; i <= 5; i++) {
    const h = el(onPick ? "button" : "span", i <= value ? "on" : "");
    h.innerHTML = HEART;
    if (onPick) {
      (h as HTMLButtonElement).type = "button";
      h.setAttribute("aria-label", `Rate ${i} of 5`);
      h.setAttribute("aria-pressed", String(i === value));
      h.onclick = () => onPick(i === value ? 0 : i);
    }
    row.append(h);
  }
  return row;
}

const fail = (msg: string) => { $("status").textContent = msg; };

function render(): void {
  const q = $<HTMLInputElement>("search").value.trim().toLowerCase();
  const dev = device;
  const shown = games
    .filter(g => g.title.toLowerCase().includes(q) && (!dev || g.devices.includes(dev as Device)))
    .sort((a, b) => b.added - a.added);

  $("grid").replaceChildren(...shown.map(g => {
    const card = el("article");
    const open = el("button", "cover") as HTMLButtonElement;
    open.setAttribute("aria-label", `Open ${g.title}`);
    if (g.cover) { const img = el("img") as HTMLImageElement; img.src = previews[g.cover] ?? g.cover; img.alt = ""; open.append(img); }
    else open.textContent = g.title;
    open.onclick = () => show(g);
    const rate = admin ? (n: number) => save({ ...g, rating: n }).catch(() => fail("Rating not saved. Try again.")) : undefined;
    card.append(open, el("h2", "", g.title), hearts(g.rating, rate), el("p", "tag", g.status ?? ""), el("p", "device", g.devices.join(", ")));
    return card;
  }));
  fail(shown.length ? "" : games.length ? "No games match your search." : admin ? "No games yet. Press + Add game to start." : "No games yet.");
}

function show(g: Game): void {
  if (admin) return edit(g);
  const body = $("viewBody");
  body.replaceChildren(el("h2", "", g.title), hearts(g.rating), el("p", "tag", g.status ?? ""),
    el("p", "device", g.devices.length ? `Played on ${g.devices.join(", ")}` : ""),
    el("p", "review", g.review || "No review yet."));
  $<HTMLDialogElement>("view").showModal();
}

function drawDraft(): void {
  $("rating").replaceChildren(hearts(draftRating, n => { draftRating = n; drawDraft(); }));
}

function edit(g: Game | null): void {
  editing = g;
  draftRating = g?.rating ?? 0;
  $<HTMLFormElement>("form").reset();
  $("formTitle").textContent = g ? "Edit game" : "Add game";
  $<HTMLInputElement>("title").value = g?.title ?? "";
  $<HTMLTextAreaElement>("review").value = g?.review ?? "";
  document.querySelectorAll<HTMLInputElement>("[name=device]").forEach(c => c.checked = !!g?.devices.includes(c.value as Device));
  document.querySelectorAll<HTMLInputElement>("[name=status]").forEach(r => r.checked = r.value === (g?.status ?? "Still playing"));
  $("remove").hidden = !g;
  $("remove").textContent = "Delete game";
  $("formError").textContent = "";
  drawDraft();
  $<HTMLDialogElement>("editor").showModal();
}

// Crop to 3:4 and shrink so uploads stay small.
async function prepare(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const c = document.createElement("canvas");
  c.width = 600; c.height = 800;
  const s = Math.max(c.width / img.width, c.height / img.height);
  c.getContext("2d")!.drawImage(img, (c.width - img.width * s) / 2, (c.height - img.height * s) / 2, img.width * s, img.height * s);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error("image")), "image/jpeg", 0.85));
}

$<HTMLFormElement>("form").onsubmit = async e => {
  e.preventDefault();
  const title = $<HTMLInputElement>("title").value.trim();
  if (!title) { $("formError").textContent = "Enter a title."; return; }
  const button = $<HTMLButtonElement>("saveBtn");
  button.disabled = true;
  try {
    const old = editing?.cover ?? "";
    const file = $<HTMLInputElement>("cover").files?.[0];
    let cover = old;
    if (file) {
      const blob = await prepare(file);
      cover = `covers/${Date.now()}.jpg`;
      await gh(`/contents/${cover}`, "PUT", { message: "Add cover", content: toBase64(new Uint8Array(await blob.arrayBuffer())) });
      previews[cover] = URL.createObjectURL(blob);
    }
    await save({
      id: editing?.id ?? crypto.randomUUID(), title, cover, rating: draftRating,
      status: document.querySelector<HTMLInputElement>("[name=status]:checked")?.value,
      devices: [...document.querySelectorAll<HTMLInputElement>("[name=device]:checked")].map(c => c.value as Device),
      review: $<HTMLTextAreaElement>("review").value.trim(), added: editing?.added ?? Date.now()
    });
    if (file && old) await removeCover(old);
    $<HTMLDialogElement>("editor").close();
  } catch {
    $("formError").textContent = "Couldn’t save. Check your connection and the image, then try again.";
  } finally { button.disabled = false; }
};

$("remove").onclick = async () => {
  if (!editing) return;
  if ($("remove").textContent === "Delete game") { $("remove").textContent = "Confirm delete"; return; }
  try {
    const { id, cover } = editing;
    await commit(list => list.filter(x => x.id !== id));
    if (cover) await removeCover(cover);
    $<HTMLDialogElement>("editor").close();
  } catch { $("formError").textContent = "Couldn’t delete. Try again."; }
};

$("add").onclick = () => edit(null);
$("search").oninput = render;
const toggle = $<HTMLButtonElement>("deviceToggle");
const options = [...document.querySelectorAll<HTMLButtonElement>("#deviceMenu button")];
function openMenu(open: boolean): void {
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
document.addEventListener("click", e => { if (!(e.target as Element).closest(".picker")) openMenu(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape") openMenu(false); });
document.querySelectorAll<HTMLButtonElement>("[data-close]").forEach(b => b.onclick = () => b.closest("dialog")!.close());

async function signIn(value: string): Promise<boolean> {
  token = value;
  try {
    const info = await gh("");
    if (!info.permissions?.push) throw new Error("read only");
    const file = await gh("/contents/games.json");
    games = JSON.parse(fromBase64(file.content));
    localStorage.setItem("token", token);
    admin = true;
  } catch { token = ""; }
  $("add").hidden = !admin;
  $("signOut").hidden = !admin;
  render();
  return admin;
}

$<HTMLFormElement>("loginForm").onsubmit = async e => {
  e.preventDefault();
  $("loginError").textContent = "Checking…";
  if (await signIn($<HTMLInputElement>("token").value.trim())) {
    $<HTMLDialogElement>("login").close();
    history.replaceState(null, "", location.pathname);
  } else $("loginError").textContent = "That token didn’t work. Check that it has access to this repository.";
};
$("signOut").onclick = () => { localStorage.removeItem("token"); location.reload(); };
const askLogin = () => { if (location.hash === "#admin" && !admin) $<HTMLDialogElement>("login").showModal(); };
window.addEventListener("hashchange", askLogin);

(async () => {
  fail("Loading games…");
  try {
    games = await (await fetch(`games.json?t=${Date.now()}`)).json();
    render();
  } catch { fail("Couldn’t load games. Refresh to try again."); }
  const saved = localStorage.getItem("token");
  if (saved) await signIn(saved);
  askLogin();
})();
