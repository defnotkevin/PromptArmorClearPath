const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)],
  el = (id) => document.getElementById(id);
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const icon = (n) => `<i data-lucide="${n}"></i>`,
  icons = () => lucide.createIcons(),
  btn = (a, t, i = "", cl = "") =>
    `<button type="button" class="${cl}" data-a="${esc(a)}" aria-label="${esc(t || a.split(":")[0])}">${i ? icon(i) : ""}${esc(t)}</button>`;
const logo = `<div class="brand"><svg viewBox="0 0 40 40" fill="none"><path d="M31 9A15 15 0 1 0 33 29" stroke="#41dec9" stroke-width="6"/><path d="m13 20 6 6L36 7" stroke="white" stroke-width="4.5"/></svg>ClearPath</div>`;
const fmt = (d) =>
    new Date(d.length == 10 ? d + "T12:00" : d).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
  stamp = (d) =>
    fmt(d) +
    " · " +
    new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const options = (list, value) =>
  list
    .map((x) => {
      let [k, v] = Array.isArray(x) ? x : [x, x];
      return `<option ${k === value ? "selected" : ""} value="${esc(k)}">${esc(v)}</option>`;
    })
    .join("");
const field = (label, html) => `<label>${esc(label)}${html}</label>`,
  input = (name, value = "", extra = "") =>
    `<input name="${name}" value="${esc(value)}" ${extra}>`,
  select = (name, list, value) =>
    `<select name="${name}">${options(list, value)}</select>`;
const check = (name, text, value = "", checked = false, extra = "") =>
  `<label class="check"><input type="checkbox" name="${name}" value="${esc(value)}" ${checked ? "checked" : ""} ${extra}>${esc(text)}</label>`;
let D,
  staff,
  manager,
  page = "Dashboard",
  filter = "All requests",
  query = "",
  sort = "priority",
  dir = -1,
  pg = 0,
  pref,
  cols,
  filters = {},
  item,
  v,
  run,
  draft,
  selection,
  editable,
  timer;
const root = el("root"),
  modal = el("modal"),
  small = el("small");
const defaults = ["risk", "status", "campaign", "product", "name", "email"],
  columns = {
    risk: "Risk",
    status: "Status",
    campaign: "Campaign",
    product: "Product",
    name: "Submitter name",
    email: "Submitter email",
    ref: "Submission ID",
    launch: "Expected launch",
    reviewer: "Reviewer",
    number: "Version",
    priority: "Priority",
    queued: "Submitted",
    processing: "Processing",
    type: "Submitter type",
    org: "Organization",
    contact: "ClearPath contact",
    contactEmail: "Contact email",
    states: "States",
    channels: "Channels",
    id: "Submission UUID",
    campaign_id: "Campaign UUID",
    submitter_id: "Submitter UUID",
    contact_id: "Contact UUID",
    version: "Version UUID",
    run: "Scan UUID",
    findings: "Findings",
    waiting: "Hours in queue",
  };
function notify(text) {
  let t = el("toast");
  (small.open ? small : modal.open ? modal : document.body).append(t);
  t.hidden = false;
  t.textContent = text;
  clearTimeout(timer);
  timer = setTimeout(() => (t.hidden = true), 4400);
}
async function api(path, b) {
  let r = await fetch(
    "/" + path,
    b === undefined
      ? {}
      : {
          method: "POST",
          headers: {
            "X-ClearPath": "1",
            ...(b instanceof FormData
              ? {}
              : { "Content-Type": "application/json" }),
          },
          body: b instanceof FormData ? b : JSON.stringify(b),
        },
  );
  let data = await r
    .json()
    .catch(() => ({ detail: "Request failed. Refresh and try again." }));
  if (!r.ok) {
    if (r.status === 401 && path != "login") await login();
    throw Error(
      typeof data.detail == "string" ? data.detail : "Please check all fields",
    );
  }
  return data;
}
window.addEventListener("unhandledrejection", (e) => notify(e.reason.message));
function pop(title, body, foot = "", mini = false, wide = false) {
  let m = mini ? small : modal;
  document.body.append(el("toast"));
  m.className = wide ? "wide" : "";
  m.innerHTML = `<div class="bar"><h2>${esc(title)}</h2>${btn("close", "", "x", "plain")}</div><div class="body">${body}</div>${foot ? `<div class="foot">${foot}</div>` : ""}`;
  if (!m.open) m.showModal();
  m.querySelector(".body").scrollTop = 0;
  icons();
}
async function login() {
  modal.close();
  small.close();
  let local = (await api("health")).local;
  root.innerHTML = `<div class="login"><div>${logo}<form id="login"><span class="over">MARKETING COMPLIANCE</span><h1>Welcome back</h1>${field("Username", local ? select("login", ["reviewer", "marketing", "manager", "affiliate"]) : input("login", "", 'required autocomplete="username"'))}${local ? "" : field("Password", input("password", "", 'type="password" required autocomplete="current-password"'))}<button class="primary">Sign in ${icon("arrow-right")}</button><p>Use fictional campaign data only. All policies are simulated.</p></form></div></div>`;
  icons();
}
const person = (id) => D.people.find((p) => p.id == id)?.name || "Unassigned";
const badge = (x) =>
  `<span class="badge ${esc(x.split(" ")[0])}">${esc(x)}</span>`;
const pending = (s) => !["Approved", "Changes requested"].includes(s.status);
const tabs = ["All requests", "My queue", "Unassigned", "Resubmissions"];
function nav(p, i) {
  return btn("nav:" + p, p, i, page === p ? "active" : "");
}
async function refresh() {
  D = await api("state");
  staff = ["Reviewer", "Manager"].includes(D.me.role);
  manager = D.me.role === "Manager";
  pref = "cp:" + D.me.id;
  cols = JSON.parse(localStorage.getItem(pref) || "null") || defaults.slice();
}
async function home() {
  await refresh();
  let m = D.me;
  root.innerHTML = `<aside>${logo}<div class="over">WORKSPACE</div>${nav("Dashboard", "layout-dashboard")}${staff ? nav("My reviews", "inbox") : nav("Revisions", "message-square")}${nav("Campaigns", "folder-open")}${nav("Activity", "bell")}${staff ? `<div class="over">COMPLIANCE</div>${nav("Knowledge bank", "book-open")}${nav("Analytics", "chart-no-axes-combined")}${nav("Audit log", "history")}` : ""}<div class="bottom"><div class="mode">${icon("shield-check")} Simulated policies</div><div class="row"><b class="avatar">${m.name
    .split(" ")
    .map((t) => t[0])
    .join(
      "",
    )}</b><div>${esc(m.name)}<small>${m.role}</small></div>${btn("logout", "", "log-out", "plain")}</div></div></aside>
<section class="workspace"><header><div class="row">${icon("panel-left")} Compliance <span>/</span> <b>${page}</b></div><div class="row">${btn("nav:Activity", "", "bell", "plain")}${btn("new", D.intakeDraft ? "Resume draft" : "New submission", "plus", "primary")}</div></header><article id="page"></article></section>`;
  draw();
  icons();
}
function draw() {
  let a = D.items,
    p = a.filter(pending),
    h = el("page");
  let title =
    page === "Dashboard"
      ? staff
        ? "Review dashboard"
        : "My submissions"
      : page;
  h.innerHTML = `<div class="row spread"><h1>${title}</h1><small>${fmt(new Date().toISOString())}</small></div>`;
  if (page == "Activity" || page == "Audit log") {
    h.innerHTML += historyList(D.events);
    return;
  }
  if (page == "Knowledge bank") {
    bank();
    return;
  }
  if (page == "Analytics") {
    analytics();
    return;
  }
  if (page == "Campaigns") {
    h.innerHTML += `<div class="grid">${[
      ...new Set(a.map((s) => s.campaign_id)),
    ]
      .map((id) => {
        let list = a.filter((s) => s.campaign_id == id);
        return `<div class="panel"><h3>${esc(list[0].campaign)}</h3>${list.map((s) => btn("open:" + s.id, s.ref + " · " + s.status, "file-text", "plain")).join("")}</div>`;
      })
      .join("")}</div>`;
    return;
  }
  let metrics = [
    [staff ? "Open reviews" : "In review", p.length, "inbox", "open"],
    staff
      ? [
          "High risk",
          p.filter((s) => ["High", "Critical"].includes(s.risk)).length,
          "triangle-alert",
          "risk",
        ]
      : [
          "Needs revision",
          a.filter((s) => s.status == "Changes requested").length,
          "pen-line",
          "changes",
        ],
    ["Launch in 7 days", p.filter(soon).length, "calendar-clock", "soon"],
    [
      "Approved",
      a.filter((s) => s.status == "Approved").length,
      "circle-check",
      "approved",
    ],
  ];
  h.innerHTML += `<div class="metrics">${metrics.map(([t, n, i, k]) => `<button data-a="metric:${k}" class="${filter == k ? "chosen" : ""}"><span>${t}<strong>${n}</strong></span><em>${icon(i)}</em></button>`).join("")}</div>
<div class="panel tablepanel"><div class="tabs">${(staff ? tabs : ["All requests", "Changes requested", "Approved"]).map((t) => btn("tab:" + t, t, "", filter === t ? "current" : "")).join("")}</div>
<div class="tools"><div class="search">${icon("search")}<input id="search" placeholder="Search submissions…" value="${esc(query)}"></div>${btn("filter", "Filters" + (Object.values(filters).filter(Boolean).length ? " •" : ""), "sliders-horizontal")}${btn("views", "Views", "bookmark")}${btn("reorder", "Reorder columns", "arrow-left-right")}</div><div id="table"></div></div>`;
  table();
}
function soon(s) {
  let days = (new Date(s.launch + "T23:59") - Date.now()) / 86400000;
  return days >= 0 && days <= 7;
}
function table() {
  let list = D.items.filter(
    (s) =>
      (page != "My reviews" || s.reviewer === D.me.id) &&
      (page != "Revisions" || s.status == "Changes requested") &&
      (!query ||
        [s.campaign, s.ref, s.name, s.email, s.product, s.id]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase())) &&
      Object.entries(filters).every(([k, x]) => !x || s[k] === x) &&
      ({
        "My queue": s.reviewer === D.me.id && pending(s),
        Unassigned: !s.reviewer && pending(s),
        Resubmissions: s.number > 1,
        open: pending(s),
        risk: pending(s) && ["High", "Critical"].includes(s.risk),
        soon: pending(s) && soon(s),
        approved: s.status == "Approved",
        changes: s.status == "Changes requested",
        "All requests": true,
      }[filter] ??
        s.status === filter),
  );
  let val = (s, k) =>
    k == "reviewer"
      ? person(s[k])
      : k == "risk"
        ? ["Unassessed", "Low", "Medium", "High", "Critical"].indexOf(s.risk)
        : s[k];
  list.sort((a, b) =>
    sort == "priority" && pending(a) != pending(b)
      ? Number(pending(b)) - Number(pending(a))
      : dir *
        String(val(a, sort)).localeCompare(String(val(b, sort)), undefined, {
          numeric: true,
        }),
  );
  let cell = (s, k) =>
    ["risk", "status"].includes(k)
      ? badge(s[k])
      : k == "campaign"
        ? `<b>${esc(s.campaign)}</b><small>${s.ref} · v${s.number}</small>`
        : ["launch", "queued"].includes(k)
          ? fmt(s[k])
          : esc(val(s, k));
  pg = Math.max(0, Math.min(pg, Math.ceil(list.length / 12) - 1));
  el("table").innerHTML =
    `<div class="scroll"><table><thead><tr><th>${btn("columns", "", "plus", "compact")}</th>${cols.map((k) => `<th data-col="${k}"><span class="resize"></span><button data-a="sort:${k}">${columns[k]} ${icon(sort == k ? (dir > 0 ? "arrow-up" : "arrow-down") : "chevrons-up-down")}</button></th>`).join("")}</tr></thead><tbody>${list
      .slice(pg * 12, pg * 12 + 12)
      .map(
        (s) =>
          `<tr data-a="open:${s.id}"><td>${btn("open:" + s.id, "", "square-pen", "plain")}</td>${cols.map((k) => `<td>${cell(s, k)}</td>`).join("")}</tr>`,
      )
      .join(
        "",
      )}</tbody></table></div>${list.length ? "" : '<p class="pad">No matching requests. Clear filters or create a submission.</p>'}<div class="row spread pad"><small>${list.length} submissions · Sorted by ${columns[sort]}</small><div class="row">${btn("prev", "", "chevron-left", "compact")} ${pg + 1} / ${Math.max(1, Math.ceil(list.length / 12))} ${btn("next", "", "chevron-right", "compact")}</div></div>`;
  icons();
  let widths = JSON.parse(localStorage.getItem(pref + "widths") || "{}");
  for (let h of $$("th[data-col]")) {
    let k = h.dataset.col;
    if (widths[k]) h.style.minWidth = widths[k] + "px";
    h.querySelector(".resize").onpointerdown = (e) => {
      let x = e.clientX,
        w = h.offsetWidth;
      document.onpointermove = (ev) => {
        widths[k] = Math.max(76, Math.min(1000, w + ev.clientX - x));
        h.style.minWidth = widths[k] + "px";
      };
      document.onpointerup = () => {
        document.onpointermove = null;
        document.onpointerup = null;
        localStorage.setItem(pref + "widths", JSON.stringify(widths));
      };
    };
  }
}
function historyList(events) {
  return `<div class="panel">${events.map((e) => `<div class="event" ${e.submission ? `data-a="open:${e.submission}"` : ""}>${icon("activity")}<div><b>${esc(e.action)}</b> ${esc(D.items.find((s) => s.id == e.submission)?.campaign || "")} ${e.version ? "· v" + e.version : ""}<small>${esc(e.actor)} · ${stamp(e.at)}</small></div></div>`).join("") || "No activity"}</div>`;
}
function saveCols() {
  localStorage.setItem(pref, JSON.stringify(cols));
  small.close();
  draw();
  icons();
}
function live() {
  return `<div class="hint">${check("live", "Use live AI", "yes", false, D.ai ? "" : "disabled")}<small>${D.ai ? "Sends copy and rendered pages to OpenAI. Off uses keywords only." : "No server key configured. Keyword screening is available."} Review attachments manually when off.</small></div>`;
}

function intake(revise = false) {
  let s = revise ? item.s : D.intakeDraft || {},
    data = revise ? v : s,
    people = staff
      ? D.people.filter((p) => ["Marketing", "Affiliate"].includes(p.role))
      : [D.me];
  let multi = (name, list) =>
    `<div class="multi ${name}">${list.map((x) => check(name, x, x, data[name]?.includes(x))).join("")}</div>`;
  pop(
    revise ? "Submit revision · v" + (s.number + 1) : "New submission",
    `<form id="intake" class="form">
${!revise && D.intakeDraft ? '<div class="hint">Restored draft. Reattach files before submitting.</div>' : ""}
${revise ? `<div class="hint"><b>${esc(s.campaign)}</b>${feedback(v)}</div>${field("Response to reviewer", input("response", "", "maxlength=2000"))}` : ""}
<h3>Submitter</h3><div class="grid">${field(
      "Submitter name",
      select(
        "submitter_id",
        people.map((p) => [p.id, p.name]),
        s.submitter_id,
      ),
    )}<div id="identity"></div></div>
<h3>ClearPath point of contact</h3>${check("same", "Same as submitter")}<div class="grid">${field(
      "Contact full name",
      select(
        "contact_id",
        D.people
          .filter((p) => p.org === "ClearPath")
          .map((p) => [p.id, p.name]),
        s.contact_id || D.people.find((p) => p.role == "Marketing").id,
      ),
    )}<div id="email"></div></div>
<h3>Campaign</h3><div id="camp"></div>
<div class="grid">${field("Financial product", select("product", D.products, data.product))}${field("Content title", input("title", data.title, 'maxlength="120"'))}${field("Expected launch date", input("launch", data.launch, 'required type="date"'))}${field("End date (optional)", input("end", data.end, 'type="date"'))}</div>
<h3>Marketing content</h3>${field("Marketing copy", `<textarea name="copy" rows="6" maxlength="20000" placeholder="Paste your exact campaign copy here…">${esc(data.copy)}</textarea>`)}
${(data.files || []).map((f) => check("keep", "Keep " + f.name, f.id, true)).join("")}
${field("Additional files", input("files", "", 'type="file" multiple accept=".pdf,.png,.jpg,.jpeg"'))}
<small>PDF, JPG or PNG · 8 MB each · Up to 5 files and 12 pages total</small>
${field("Additional context", input("context", data.context))}
<h3>Distribution</h3><b>Marketing channels</b>${multi("channels", D.channels)}
<div class="row spread"><b>States and DC</b>${btn("allstates", "Toggle all")}</div>${multi("states", D.states)}${live()}</form>`,
    (revise
      ? ""
      : (D.intakeDraft ? btn("discardForm", "Discard draft") : "") +
        btn("saveForm", "Save draft")) +
      btn("close", "Cancel") +
      '<button form="intake" class="primary">Submit for review</button>',
  );
  let f = el("intake"),
    e = f.elements;
  function contact() {
    el("email").innerHTML = field(
      "Contact email",
      input(
        "",
        D.people.find((p) => p.id === e.contact_id.value).email,
        "readonly",
      ),
    );
  }
  function identity() {
    let p = D.people.find((x) => x.id === e.submitter_id.value);
    el("identity").innerHTML =
      `<b>${p.role} · ${esc(p.org)}</b><small>${esc(p.email)}</small>`;
    e.same.checked = p.id === e.contact_id.value;
    e.same.disabled = revise || p.org !== "ClearPath";
    e.contact_id.disabled = revise || e.same.checked;
    e.submitter_id.disabled = revise;
    let camps = D.items.filter((s) => s.submitter_id == p.id);
    el("camp").innerHTML = revise
      ? ""
      : field(
          "Campaign",
          select("campaign_id", [
            ["", "Create a campaign"],
            ...new Map(camps.map((x) => [x.campaign_id, x.campaign])).entries(),
          ]),
        ) +
        field(
          "Campaign name",
          input("campaign", s.campaign, 'required maxlength="100"'),
        );
    if (!revise)
      e.campaign_id.onchange = () => {
        e.campaign.disabled = !!e.campaign_id.value;
        e.campaign.value =
          camps.find((x) => x.campaign_id === e.campaign_id.value)?.campaign ||
          "";
      };
    contact();
  }
  e.submitter_id.onchange = identity;
  e.contact_id.onchange = contact;
  e.same.onchange = () => {
    if (e.same.checked) e.contact_id.value = e.submitter_id.value;
    e.contact_id.disabled = e.same.checked;
    contact();
  };
  identity();
  if (!revise && s.campaign_id) {
    e.campaign_id.value = s.campaign_id;
    e.campaign_id.onchange();
  }
}
function feedback(ver) {
  return ver.reviews
    .map(
      (r) =>
        `<div class="note"><div class="row spread">${badge(r.decision)} <small>${esc(r.author)} · ${stamp(r.at)}</small></div><p>${esc(r.summary)}</p>${r.comments.map(note).join("")}${
          staff
            ? Object.values(r.actions)
                .map((x) => `<small>${esc(x)}</small>`)
                .join("")
            : ""
        }</div>`,
    )
    .join("");
}
function note(m) {
  return `<div class="note"><small>${m.private ? "Internal note" : m.required ? "Required change" : "Suggestion"} ${esc(v.files.find((f) => f.id === m.file)?.name || "")}</small>${m.quote ? `<q>${esc(m.quote)}</q>` : ""}<p>${esc(m.text)}</p></div>`;
}
async function openItem(id, num) {
  item = await api("item/" + id);
  location.hash = id;
  v = item.versions.find((x) => x.number == num) || item.versions.at(-1);
  let s = item.s;
  run = v.scans?.at(-1);
  draft =
    v.draft?.run === s.run
      ? v.draft
      : {
          comments: [],
          actions: {},
          summary: "",
          decision: "Changes requested",
        };
  editable =
    staff &&
    v.id === s.version &&
    pending(s) &&
    s.submitter_id !== D.me.id &&
    (manager ||
      ((!s.reviewer || s.reviewer === D.me.id) && s.status != "Escalated"));
  reviewUI();
}
function highlighted() {
  let ranges = [];
  for (let f of run?.findings || []) {
    if (f.source === "Copy" && f.quote) {
      let i = v.copy.indexOf(f.quote);
      if (i >= 0) ranges.push([i, i + f.quote.length]);
    }
  }
  for (let m of [...v.reviews.flatMap((r) => r.comments), ...draft.comments]) {
    if (m.quote) {
      let i = [...v.copy].slice(0, m.offset).join("").length;
      ranges.push([i, i + m.quote.length]);
    }
  }
  let out = "",
    p = 0;
  for (let [i, j] of ranges.sort((a, b) => a[0] - b[0])) {
    if (i < p) continue;
    out +=
      esc(v.copy.slice(p, i)) + "<mark>" + esc(v.copy.slice(i, j)) + "</mark>";
    p = j;
  }
  return out + esc(v.copy.slice(p));
}
function reviewUI() {
  let s = item.s,
    previous = item.versions[v.number - 2],
    current = v.id === s.version;
  let compare = previous
    ? `<details><summary>Changes since v${v.number - 1}</summary><p>${Diff.diffWords(
        previous.copy,
        v.copy,
      )
        .map((x) =>
          x.added
            ? `<ins>${esc(x.value)}</ins>`
            : x.removed
              ? `<del>${esc(x.value)}</del>`
              : esc(x.value),
        )
        .join("")}</p>${[
        "product",
        "launch",
        "end",
        "states",
        "channels",
        "context",
      ]
        .filter((k) => String(v[k]) != String(previous[k]))
        .map((k) => `<p>${k} · ${esc(previous[k])} → ${esc(v[k])}</p>`)
        .join("")}${previous.files
        .filter((a) => !v.files.some((b) => a.digest == b.digest))
        .map((a) => `<del>${esc(a.name)}</del>`)
        .join("")}${v.files
        .filter((a) => !previous.files.some((b) => a.digest == b.digest))
        .map((a) => `<ins>${esc(a.name)}</ins>`)
        .join("")}${feedback(previous)}</details>`
    : "";
  let body = `<div class="strip row">${badge(current ? s.status : v.reviews.at(-1)?.decision || "Past version")} ${badge(run?.risk || (current ? s.risk : "Unassessed"))} ${select(
    "version",
    item.versions.map((x) => [String(x.number), "Version " + x.number]),
    String(v.number),
  )} <small>${esc(person(s.reviewer))}</small>
${current && pending(s) && staff ? (manager ? btn("assign", "Assign") : !s.reviewer && s.status != "Escalated" ? btn("claim", "Assign to me") : "") : ""}${btn("history", "History", "history")}</div>
<div class="split"><div class="left"><div class="grid details">${[
    ["Product", v.product],
    ["Expected launch", fmt(v.launch)],
    ["Submitter", s.name + " · " + s.email],
    ["ClearPath contact", s.contact + " · " + s.contactEmail],
    ["Channels", v.channels.join(", ")],
    ["States", v.states.join(", ")],
  ]
    .map(([k, x]) => `<div><small>${k}</small>${esc(x)}</div>`)
    .join("")}</div>
${compare}<div class="row spread"><h3>Marketing copy</h3>${editable ? btn("comment", "Comment", "message-square-plus") : ""}</div><strong>${esc(v.title)}</strong><div class="copy" id="copy">${highlighted() || "No copy supplied"}</div>${editable ? "<small>Select text to anchor a comment, or comment on the entire submission.</small>" : ""}
<p>${esc(v.context)}</p>${v.response ? `<div class="hint"><b>Submitter response</b><p>${esc(v.response)}</p></div>` : ""}<h3>Attachments (${v.files.length})</h3>${v.files.map((a, i) => `<div class="attachment row"><img src="/file/${a.id}?page=0" alt="Preview"><div><b>${i + 1}. ${esc(a.name)}</b><small>${a.pages} page(s) · ${Math.ceil(a.size / 1024)} KB</small><div class="row">${btn("preview:" + i, "Preview")}<a href="/file/${a.id}" download="${esc(a.name)}">Download</a>${editable ? btn("comment:" + a.id, "", "message-square-plus") : ""}</div></div></div>`).join("")}
<details><summary>Version record</summary>${esc(v.id)}<p>SHA-256 · ${v.digest}</p>${(v.scans || []).map((x) => `<p>${stamp(x.at)} · ${esc(x.state)} · ${x.findings.length} findings · ${x.rules.length} rules</p>`).join("")}</details></div>
<div class="right">${staff ? `<div class="row spread"><h3>Findings (${run.findings.length})</h3>${current && pending(s) ? btn("scan", s.processing === "Queued" ? "Refresh" : "Rescan", "refresh-cw") : ""}</div><div class="hint">${esc(run.state)} · ${run.rules.length} simulated rules ${run.state != "Complete" ? "<small>Verify all content manually, including images and PDFs.</small>" : ""}</div><div id="findings"></div>` : ""}
${feedback(v)}${editable ? `<h3>Review notes</h3><div id="notes"></div><div class="form">${field("Decision", select("decision", ["Changes requested", "Approved", "Escalated"], draft.proposed || draft.decision))}${field("Review summary", `<textarea id="summary" rows="4" placeholder="Explain your decision…">${esc(draft.summary)}</textarea>`)}${run.state != "Complete" ? check("manual", "I reviewed all content manually", "", draft.manual) : ""}</div>` : ""}</div></div>`;
  pop(
    s.ref + "  /  " + s.campaign,
    body,
    editable
      ? btn("save", "Save draft") +
          btn("confirm", "Submit review", "check", "primary")
      : current && s.submitter_id === D.me.id && !pending(s)
        ? btn("revise", "Create revision", "plus", "primary")
        : btn("close", "Done"),
    false,
    true,
  );
  $("[name=version]").onchange = (e) => openItem(s.id, +e.target.value);
  selection = null;
  el("copy").onmouseup = () => {
    let z = getSelection();
    selection = null;
    if (
      !z.rangeCount ||
      !z.toString() ||
      !el("copy").contains(z.getRangeAt(0).commonAncestorContainer)
    )
      return;
    let r = z.getRangeAt(0).cloneRange();
    r.selectNodeContents(el("copy"));
    r.setEnd(z.getRangeAt(0).startContainer, z.getRangeAt(0).startOffset);
    selection = { quote: z.toString(), offset: [...r.toString()].length };
  };
  if (staff) notes();
}
function notes() {
  el("findings").innerHTML =
    run.findings
      .map(
        (f, i) =>
          `<div class="finding">${badge(f.severity)} <b>${esc(f.code)} · v${f.version}</b><small>${esc(f.method)} · ${esc(f.source)}</small><q>${esc(f.quote || "Possible omission")}</q><p>${esc(f.reason)}</p><details><summary>Policy evidence</summary>${esc(f.policy)}</details><p><b>Suggested revision</b><br>${esc(f.fix)}</p>${draft.actions[f.id] ? `<small>${esc(draft.actions[f.id])}</small>` : ""}${editable ? `<div class="row">${btn("accept:" + i, "Edit & accept") + btn("dismiss:" + i, "Dismiss")}</div>` : ""}</div>`,
      )
      .join("") || "<p>No findings returned. Check screening coverage.</p>";
  if (editable) {
    el("notes").innerHTML =
      draft.comments
        .map(
          (m, i) =>
            `<div>${note(m)}${btn("remove:" + i, "Remove", "trash-2", "plain")}</div>`,
        )
        .join("") || "<small>No notes yet</small>";
    el("copy").innerHTML = highlighted() || "No copy supplied";
  }
  icons();
}
function addNote(file = "", finding = null) {
  let anchor = file ? null : selection;
  if (finding) {
    let i = finding.source == "Copy" ? v.copy.indexOf(finding.quote) : -1;
    anchor =
      i >= 0 && finding.quote
        ? { quote: finding.quote, offset: [...v.copy.slice(0, i)].length }
        : null;
    if (finding.source.startsWith("File "))
      file = v.files[+finding.source.split(" ")[1] - 1]?.id || "";
  }
  pop(
    "Add feedback",
    `<form id="note" class="form">${anchor ? `<q>${esc(anchor.quote)}</q>` : ""}${field("Comment", `<textarea required rows="5" name="text">${finding ? esc(finding.code + " · " + finding.source + " — " + finding.fix) : ""}</textarea>`)}${check("required", "Required change", "", !!finding)}${check("private", "Internal note • hidden from submitter")}</form>`,
    '<button class="primary" form="note">Add comment</button>',
    true,
  );
  el("note").onsubmit = (e) => {
    e.preventDefault();
    let f = e.target.elements;
    draft.comments.push({
      id: crypto.randomUUID(),
      text: f.text.value,
      required: f.required.checked,
      private: f.private.checked,
      file,
      ...anchor,
      finding: finding?.id,
    });
    if (finding) draft.actions[finding.id] = "Accepted";
    notes();
    small.close();
    selection = null;
  };
}

function bank() {
  el("page").innerHTML +=
    `<div class="panel"><div class="row spread"><div><h3>Policies & keyword rules</h3><small>Simulated guidance · edits apply to new scans only</small></div>${manager ? btn("rule", "Add rule", "plus", "primary") : badge("Read only")}</div><div class="tools"><input id="ruleSearch" placeholder="Search by keyword, policy, jurisdiction…"></div><div id="rules"></div></div>`;
  let show = () => {
    el("rules").innerHTML = D.rules
      .filter((r) =>
        [r.code, r.policy, r.keyword, r.scope, r.product]
          .join(" ")
          .toLowerCase()
          .includes(el("ruleSearch").value.toLowerCase()),
      )
      .map(
        (r) =>
          `<div class="event"><div class="grow"><b>${esc(r.code)} · ${esc(r.scope)} · v${r.version}</b> ${badge(r.enabled ? r.severity : "Disabled")}<p>${esc(r.policy)}</p><small>${esc(r.product)} · ${esc(r.channel)} · ${esc(r.keyword.split("|").join(" / ") || "Contextual check")}</small></div>${btn("rule:" + r.id, manager ? "Edit" : "View")}</div>`,
      )
      .join("");
  };
  el("ruleSearch").oninput = show;
  show();
}
function rule(id) {
  let r = D.rules.find((r) => r.id == id) || {
    start: new Date().toISOString().slice(0, 10),
    enabled: true,
  };
  pop(
    id ? "Policy & keywords" : "New policy",
    `<form id="rule" class="form"><fieldset ${manager ? "" : "disabled"}><div class="grid">${field("Code", input("code", r.code, id ? "readonly" : 'required pattern="[A-Z0-9\\-]{2,25}"'))}${field("Jurisdiction", select("scope", ["Internal", "Federal", ...D.states], r.scope))}${field("Product", select("product", ["All", ...D.products], r.product))}${field("Channel", select("channel", ["All", ...D.channels], r.channel))}${field("Effective", input("start", r.start, 'type="date" required'))}${field("Expires", input("end", r.end, 'type="date"'))}</div>${field("Severity", select("severity", ["Low", "Medium", "High", "Critical"], r.severity))}${field("Keywords • separate phrases with |", input("keyword", r.keyword))}${field("Policy evidence", `<textarea required name="policy" rows="4">${esc(r.policy)}</textarea>`)}${field("Suggested revision", input("suggestion", r.suggestion, "required"))}${check("enabled", "Enabled", "", r.enabled)}</fieldset></form>`,
    manager
      ? '<button class="primary" form="rule">Publish version</button>'
      : "",
  );
  el("rule").onsubmit = async (e) => {
    e.preventDefault();
    await api("rule", {
      ...r,
      ...Object.fromEntries(new FormData(e.target)),
      enabled: e.target.elements.enabled.checked,
    });
    modal.close();
    await home();
    notify("Policy saved");
  };
}
function analytics() {
  let items = D.items,
    approved = items.filter((s) => s.status == "Approved"),
    decisions = D.events.filter((e) =>
      ["Approved", "Changes requested"].includes(e.action),
    ),
    avg = approved.map((s) => {
      let e = decisions.find((x) => x.submission == s.id);
      return e ? (Date.parse(e.at) - Date.parse(s.queued)) / 3600000 : 0;
    });
  el("page").innerHTML += `<div class="grid">${[
    [
      "Decisions today",
      decisions.filter((e) => fmt(e.at) == fmt(new Date().toISOString()))
        .length,
    ],
    [
      "Average approval time",
      avg.length
        ? (avg.reduce((a, b) => a + b, 0) / avg.length).toFixed(1) + " h"
        : "—",
    ],
    [
      "Open over 48 hours",
      items.filter(
        (s) => pending(s) && Date.now() - Date.parse(s.queued) > 172800000,
      ).length,
    ],
    ["Revision rounds", items.reduce((n, s) => n + s.number - 1, 0)],
    ["Findings accepted", D.metrics.accepted],
    ["Findings dismissed", D.metrics.dismissed],
  ]
    .map(([t, n]) => `<div class="panel">${t}<h1>${n}</h1></div>`)
    .join("")}</div><div class="panel"><h3>Open workload</h3>${[
    "",
    ...D.people
      .filter((p) => ["Reviewer", "Manager"].includes(p.role))
      .map((p) => p.id),
  ]
    .map((id) => {
      let n = items.filter((s) => s.reviewer === id && pending(s)).length;
      return `<p>${esc(person(id))} · ${n}</p><progress value="${n}" max="${items.length || 1}"></progress>`;
    })
    .join(
      "",
    )}<h3>Most frequent findings</h3>${D.metrics.common.map(([code, n]) => `<p>${esc(code)} · ${n} across all scans</p>`).join("")}<p>Includes sample submissions.</p></div>`;
}
function getDraft() {
  return {
    ...draft,
    summary: el("summary").value,
    decision: $("[name=decision]").value,
    manual: !!$("[name=manual]")?.checked,
    run: run.id,
    version: v.id,
  };
}
async function sendReview(save) {
  let data = getDraft();
  if (save) {
    data.proposed = data.decision;
    data.decision = "Draft";
  }
  await api("review/" + item.s.id, data);
  small.close();
  modal.close();
  await home();
  notify(save ? "Draft saved" : "Decision recorded");
}
modal.onclose = () => history.replaceState(null, "", location.pathname);
function formBox(title, html, action, label = "Apply") {
  pop(
    title,
    `<form id="box" class="form">${html}</form>`,
    `<button class="primary" form="box">${label}</button>`,
    true,
  );
  el("box").onsubmit = async (e) => {
    e.preventDefault();
    await action(Object.fromEntries(new FormData(e.target)));
    small.close();
  };
}
function reorder() {
  pop(
    "Reorder columns",
    `<div id="order">${cols.map((k) => `<div class="drag row" draggable="true" data-key="${k}">${icon("grip-vertical")}${columns[k]}</div>`).join("")}</div>`,
    btn("ordered", "Apply", "", "primary"),
    true,
  );
  let drag;
  for (let x of $$(".drag")) {
    x.ondragstart = () => (drag = x);
    x.ondragover = (e) => {
      e.preventDefault();
      if (drag && x !== drag)
        x[
          e.clientY < x.getBoundingClientRect().top + x.offsetHeight / 2
            ? "before"
            : "after"
        ](drag);
    };
  }
}
document.addEventListener("click", async (e) => {
  let t = e.target.closest("[data-a]");
  if (!t) return;
  let [a, k] = t.dataset.a.split(":"),
    s = item?.s;
  let reset = () => {
    filter = "All requests";
    pg = 0;
    filters = {};
    query = "";
  };
  let act = async (b) => {
    await api("action/" + s.id, b);
    await home();
    await openItem(s.id);
  };
  switch (a) {
    case "logout":
      await api("logout", {});
      location.href = "/";
      break;
    case "close":
      t.closest("dialog").close();
      break;
    case "nav":
      page = k;
      reset();
      await home();
      break;
    case "tab":
    case "metric":
      reset();
      filter = k;
      draw();
      icons();
      break;
    case "new":
      intake();
      break;
    case "discardForm":
      await api("form-draft", {});
      modal.close();
      await home();
      break;
    case "saveForm": {
      let e = el("intake").elements,
        fd = new FormData(el("intake")),
        b = Object.fromEntries(fd);
      delete b.files;
      delete b.live;
      b.contact_id = e.contact_id.value;
      for (let k of ["states", "channels"]) b[k] = fd.getAll(k);
      await api("form-draft", b);
      modal.close();
      await home();
      notify("Draft saved. Reattach files when ready.");
      break;
    }
    case "revise":
      intake(true);
      break;
    case "allstates": {
      let x = $$("input[name=states]"),
        all = x.every((z) => z.checked);
      x.forEach((z) => (z.checked = !all));
      break;
    }
    case "open":
      small.close();
      await openItem(k);
      break;
    case "sort":
      dir = sort == k ? -dir : 1;
      sort = k;
      table();
      break;
    case "prev":
      pg--;
      table();
      break;
    case "next":
      pg++;
      table();
      break;
    case "columns":
      formBox(
        "Customize columns",
        `<input id="colSearch" placeholder="Find a column">${btn("resetCols", "Reset defaults")}${Object.entries(
          columns,
        )
          .map(([k, t]) => check("col", t, k, cols.includes(k)))
          .join("")}`,
        () => {
          let list = $$("input[name=col]:checked").map((x) => x.value);
          if (!list.length) throw Error("Select a column");
          cols = [
            ...cols.filter((k) => list.includes(k)),
            ...list.filter((k) => !cols.includes(k)),
          ];
          saveCols();
        },
      );
      break;
    case "resetCols":
      localStorage.removeItem(pref + "widths");
      cols = defaults.slice();
      saveCols();
      break;
    case "reorder":
      reorder();
      break;
    case "ordered":
      cols = $$(".drag").map((x) => x.dataset.key);
      saveCols();
      break;
    case "filter":
      formBox(
        "Filter requests",
        ["risk", "status", "product", "type"]
          .map((k) =>
            field(
              columns[k],
              select(
                k,
                [["", "All"], ...new Set(D.items.map((s) => s[k]))],
                filters[k],
              ),
            ),
          )
          .join("") + btn("resetFilters", "Clear all"),
        (b) => {
          filters = b;
          pg = 0;
          draw();
          icons();
        },
      );
      break;
    case "resetFilters":
      reset();
      small.close();
      draw();
      icons();
      break;
    case "views": {
      let list = JSON.parse(localStorage.getItem(pref + "views") || "[]");
      formBox(
        "Saved views",
        list.map((x, i) => btn("load:" + i, x.title, "bookmark")).join("") +
          field(
            "Save current view as",
            input("title", "", 'required maxlength="40"'),
          ),
        (b) =>
          localStorage.setItem(
            pref + "views",
            JSON.stringify([
              ...list,
              { ...b, cols, filters, sort, dir, filter, query },
            ]),
          ),
        "Save view",
      );
      break;
    }
    case "load":
      ({ cols, filters, sort, dir, filter, query } = JSON.parse(
        localStorage.getItem(pref + "views"),
      )[k]);
      saveCols();
      break;
    case "rule":
      rule(k);
      break;
    case "comment":
      addNote(k);
      break;
    case "accept":
      addNote("", run.findings[k]);
      break;
    case "dismiss":
      formBox(
        "Dismiss finding",
        field("Reason", input("why", "", "required")),
        (b) => {
          let id = run.findings[k].id;
          draft.actions[id] = "Dismiss: " + b.why;
          draft.comments = draft.comments.filter((m) => m.finding !== id);
          notes();
        },
      );
      break;
    case "remove":
      delete draft.actions[draft.comments[k].finding];
      draft.comments.splice(+k, 1);
      notes();
      break;
    case "history":
      pop(
        "Submission history",
        historyList(D.events.filter((e) => e.submission == s.id)),
        "",
        true,
      );
      break;
    case "preview": {
      let f = v.files[k];
      pop(
        f.name,
        Array.from(
          { length: f.pages },
          (_, p) =>
            `<img class="full" src="/file/${f.id}?page=${p}" alt="Page ${p + 1}">`,
        ).join(""),
        "",
        true,
      );
      break;
    }
    case "claim":
      await act({ assign: D.me.id });
      break;
    case "assign":
      formBox(
        "Assign review",
        select(
          "assign",
          D.people
            .filter((p) => ["Reviewer", "Manager"].includes(p.role))
            .map((p) => [p.id, p.name]),
        ),
        act,
      );
      break;
    case "scan":
      if (s.processing === "Queued") await openItem(s.id);
      else
        formBox(
          "Start new scan",
          live() +
            "<small>Replaces current findings for review. Save any feedback separately before proceeding.</small>",
          (b) => act({ live: !!b.live }),
          "Run scan",
        );
      break;
    case "save":
      await sendReview(true);
      break;
    case "confirm": {
      let b = getDraft();
      if (!b.summary.trim()) {
        el("summary").focus();
        throw Error("Add a review summary");
      }
      pop(
        b.decision == "Escalated"
          ? "Escalate internally"
          : "Preview submitter feedback",
        badge(b.decision) +
          `<p>${esc(b.summary)}</p>` +
          b.comments
            .filter((m) => !m.private)
            .map(note)
            .join(""),
        btn("close", "Back") +
          btn("publish", "Confirm decision", "", "primary"),
        true,
      );
      break;
    }
    case "publish":
      t.disabled = true;
      try {
        await sendReview(false);
      } finally {
        t.disabled = false;
      }
      break;
  }
});
document.oninput = (e) => {
  if (e.target.id === "search") {
    query = e.target.value;
    pg = 0;
    table();
  }
  if (e.target.id === "colSearch")
    $$("#box .check").forEach(
      (l) =>
        (l.hidden = !l.textContent
          .toLowerCase()
          .includes(e.target.value.toLowerCase())),
    );
};
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  let f = e.target,
    fd = new FormData(f),
    b = Object.fromEntries(fd);
  if (f.id === "login") {
    await api("login", b);
    await home();
    return;
  }
  if (f.id != "intake") return;
  let body = new FormData(),
    rev = !!f.elements.submitter_id.disabled;
  for (let k of ["states", "channels", "keep"]) b[k] = fd.getAll(k);
  b.live = !!b.live;
  b.contact_id = f.elements.contact_id.value;
  b.submitter_id = f.elements.submitter_id.value;
  if (rev) {
    b.id = item.s.id;
    b.version = v.id;
  }
  delete b.files;
  body.append("payload", JSON.stringify(b));
  for (let file of f.elements.files.files) body.append("files", file);
  e.submitter.disabled = true;
  try {
    let s = await api("submit", body);
    pg = 0;
    modal.close();
    page = "Dashboard";
    filter = "All requests";
    filters = {};
    query = "";
    await home();
    notify("Submitted • " + s.ref);
  } finally {
    e.submitter.disabled = false;
  }
});
async function init() {
  try {
    await home();
    if (location.hash) await openItem(location.hash.slice(1));
  } catch (e) {
    if (!el("login")) notify(e.message);
  }
}
init();
setInterval(async () => {
  if (
    el("table") &&
    !modal.open &&
    !small.open &&
    D.items.some((s) => s.processing === "Queued")
  ) {
    await refresh();
    table();
  }
}, 3000);
