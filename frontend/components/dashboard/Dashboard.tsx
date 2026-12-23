import { useState, useEffect } from "react";
import {
  Search,
  Plus,
  SlidersHorizontal,
  ArrowLeftRight,
  Bookmark,
  SquarePen,
  Inbox,
  CalendarClock,
  TriangleAlert,
  CircleCheck,
  ChevronsUpDown,
  ChevronLeft,
  ChevronRight,
  GripVertical,
} from "lucide-react";
import type { State, Submission } from "@/types";
import { pending, date, staff } from "@/lib/api";
import { Modal, Badge } from "../ui";
const columns = {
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
type Key = keyof typeof columns;
const keys = Object.keys(columns) as Key[];
const initial = keys.slice(0, 6);
const soon = (s: Submission) => {
  const days = (Date.parse(s.launch + "T23:59") - Date.now()) / 86400000;
  return pending(s) && days >= 0 && days <= 7;
};
const high = (s: Submission) =>
  pending(s) && ["High", "Critical"].includes(s.risk);
export default function Dashboard({
  data,
  page,
  open,
}: {
  data: State;
  page: string;
  open: (id: string) => void;
}) {
  const storage = "cp:" + data.me.id;
  const [cols, setCols] = useState<Key[]>(
    () => JSON.parse(localStorage.getItem(storage) || "null") || initial,
  );
  const [widths, setWidths] = useState<Record<string, number>>(() =>
    JSON.parse(localStorage.getItem(storage + "widths") || "{}"),
  );
  const [q, search] = useState(""),
    [tab, setTab] = useState("All requests"),
    [sort, setSort] = useState<Key>("priority"),
    [dir, setDir] = useState(-1),
    [pg, setPg] = useState(0),
    [popup, pop] = useState(""),
    [filters, setFilters] = useState<Record<string, string>>({}),
    [temp, change] = useState(cols),
    [term, setTerm] = useState("");
  const current = { cols, filters, tab, q, sort, dir };
  const [views, setViews] = useState<(typeof current & { title: string })[]>(
    () => JSON.parse(localStorage.getItem(storage + "-views") || "[]"),
  );
  useEffect(() => {
    localStorage.setItem(storage, JSON.stringify(cols));
    localStorage.setItem(storage + "widths", JSON.stringify(widths));
    localStorage.setItem(storage + "-views", JSON.stringify(views));
  }, [cols, widths, views, storage]);
  const reviewer = staff(data.me),
    items = data.items.filter((s) =>
      page === "My reviews"
        ? s.reviewer === data.me.id
        : page === "Revisions"
          ? s.status === "Changes requested"
          : true,
    );
  const metrics: [string, typeof Inbox, (s: Submission) => boolean][] = [
    ["Open reviews", Inbox, pending],
    reviewer
      ? ["High risk", TriangleAlert, high]
      : [
          "Changes requested",
          TriangleAlert,
          (s) => s.status === "Changes requested",
        ],
    ["Launch in 7 days", CalendarClock, soon],
    ["Approved", CircleCheck, (s) => s.status === "Approved"],
  ];
  const tabs = reviewer
    ? ["All requests", "My queue", "Unassigned", "Resubmissions"]
    : ["All requests", "Changes requested", "Approved"];
  function pick(t: string) {
    setTab(t);
    search("");
    setFilters({});
    setPg(0);
  }
  function value(s: Submission, k: Key) {
    return k === "reviewer"
      ? data.people.find((p) => p.id === s.reviewer)?.name || "Unassigned"
      : String(s[k] ?? "");
  }
  const list = items
    .filter(
      (s) =>
        (metrics.find((m) => m[0] === tab)?.[2](s) ??
          (tab === "All requests" ||
            (tab === "My queue" && pending(s) && s.reviewer === data.me.id) ||
            (tab === "Unassigned" && pending(s) && !s.reviewer) ||
            (tab === "Resubmissions" && s.number > 1))) &&
        Object.entries(filters).every(
          ([k, x]) => !x || value(s, k as Key) === x,
        ) &&
        keys.some((k) => value(s, k).toLowerCase().includes(q.toLowerCase())),
    )
    .sort((a, b) => {
      if (sort === "priority" && pending(a) !== pending(b))
        return Number(pending(b)) - Number(pending(a));
      const risk = ["Unassessed", "Low", "Medium", "High", "Critical"];
      return (
        dir *
        (sort === "risk"
          ? risk.indexOf(a.risk) - risk.indexOf(b.risk)
          : value(a, sort).localeCompare(value(b, sort), undefined, {
              numeric: true,
            }))
      );
    });
  const pageNo = Math.min(pg, Math.max(0, Math.ceil(list.length / 12) - 1));
  function box(title: string) {
    setTerm("");
    change(cols);
    pop(title);
  }
  return (
    <>
      <div className="metrics">
        {metrics.map(([label, Icon, test]) => (
          <button
            key={label}
            className={label === tab ? "chosen" : ""}
            onClick={() => pick(label)}
          >
            <span>
              {label}
              <strong>{items.filter(test).length}</strong>
            </span>
            <em>
              <Icon />
            </em>
          </button>
        ))}
      </div>
      <div className="panel tablepanel">
        <div className="tabs">
          {tabs.map((t) => (
            <button
              key={t}
              onClick={() => pick(t)}
              className={tab === t ? "current" : ""}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="tools">
          <div className="search">
            <Search />
            <input
              value={q}
              onChange={(e) => {
                search(e.target.value);
                setPg(0);
              }}
              placeholder="Search submissions…"
            />
          </div>
          <button onClick={() => box("Filters")}>
            <SlidersHorizontal />
            Filters {Object.values(filters).some(Boolean) && "•"}
          </button>
          <button onClick={() => box("Views")}>
            <Bookmark />
            Views
          </button>
          <button onClick={() => box("Reorder columns")}>
            <ArrowLeftRight />
            Reorder columns
          </button>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>
                  <button
                    aria-label="Choose columns"
                    onClick={() => box("Customize columns")}
                  >
                    <Plus />
                  </button>
                </th>
                {cols.map((k) => (
                  <th key={k} style={{ minWidth: widths[k] }}>
                    <button
                      onClick={() => {
                        setSort(k);
                        setDir(k === sort ? -dir : 1);
                      }}
                    >
                      {columns[k]}
                      {k === sort ? dir > 0 ? " ↑" : " ↓" : <ChevronsUpDown />}
                    </button>
                    <span
                      className="resize"
                      onPointerDown={(e) => {
                        const start = e.clientX,
                          w = e.currentTarget.parentElement!.offsetWidth;
                        document.onpointermove = (ev) =>
                          setWidths((old) => ({
                            ...old,
                            [k]: Math.max(70, w + ev.clientX - start),
                          }));
                        document.onpointerup = () => {
                          document.onpointermove = null;
                          document.onpointerup = null;
                        };
                      }}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.slice(pageNo * 12, pageNo * 12 + 12).map((s) => (
                <tr key={s.id} data-a="open" onClick={() => open(s.id)}>
                  <td>
                    <button className="plain" aria-label={"Open " + s.ref}>
                      <SquarePen />
                    </button>
                  </td>
                  {cols.map((k) => (
                    <td key={k}>
                      {k === "campaign" ? (
                        <>
                          <b>{s.campaign}</b>
                          <small>
                            {s.ref} · v{s.number}
                          </small>
                        </>
                      ) : k === "risk" || k === "status" ? (
                        <Badge value={s[k]} />
                      ) : k === "launch" || k === "queued" ? (
                        date(s[k])
                      ) : (
                        value(s, k)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row spread pad">
          <small>
            {list.length} submissions · Sorted by {columns[sort]}
          </small>
          <div className="row">
            <button
              disabled={!pageNo}
              className="compact"
              onClick={() => setPg(pageNo - 1)}
            >
              <ChevronLeft />
            </button>
            {pageNo + 1} / {Math.max(1, Math.ceil(list.length / 12))}
            <button
              className="compact"
              disabled={list.length <= (pageNo + 1) * 12}
              onClick={() => setPg(pageNo + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
      </div>
      {popup && (
        <Modal title={popup} close={() => pop("")}>
          <div className="form">
            {popup === "Customize columns" && (
              <>
                <input
                  placeholder="Find a column"
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                />
                <button
                  onClick={() => {
                    change(initial);
                    setWidths({});
                  }}
                >
                  Reset defaults
                </button>
                {keys
                  .filter((k) =>
                    columns[k].toLowerCase().includes(term.toLowerCase()),
                  )
                  .map((k) => (
                    <label className="check" key={k}>
                      <input
                        type="checkbox"
                        checked={temp.includes(k)}
                        onChange={() =>
                          change(
                            temp.includes(k)
                              ? temp.filter((t) => t !== k)
                              : [...temp, k],
                          )
                        }
                      />
                      {columns[k]}
                    </label>
                  ))}
              </>
            )}
            {popup === "Reorder columns" &&
              temp.map((k, i) => (
                <div
                  key={k}
                  className="drag row"
                  draggable
                  onDragStart={(e) =>
                    e.dataTransfer.setData("text/plain", String(i))
                  }
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const a = [...temp];
                    a.splice(
                      i,
                      0,
                      a.splice(+e.dataTransfer.getData("text/plain"), 1)[0],
                    );
                    change(a);
                  }}
                >
                  <GripVertical />
                  {columns[k]}
                </div>
              ))}
            {popup === "Filters" && (
              <>
                {(["risk", "status", "product", "type"] as Key[]).map((k) => (
                  <label key={k}>
                    {columns[k]}
                    <select
                      value={filters[k] || ""}
                      onChange={(e) =>
                        setFilters({ ...filters, [k]: e.target.value })
                      }
                    >
                      <option value="">All</option>
                      {Array.from(new Set(items.map((s) => value(s, k)))).map(
                        (x) => (
                          <option key={x}>{x}</option>
                        ),
                      )}
                    </select>
                  </label>
                ))}
                <button onClick={() => pick("All requests")}>
                  Clear filters
                </button>
              </>
            )}
            {popup === "Views" ? (
              <>
                {views.map((x, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setCols(x.cols);
                      setFilters(x.filters);
                      setTab(x.tab);
                      setDir(x.dir);
                      setSort(x.sort);
                      search(x.q);
                      pop("");
                    }}
                  >
                    {x.title}
                  </button>
                ))}
                <input
                  placeholder="Save current view as…"
                  onChange={(e) => setTerm(e.target.value)}
                />
                <button
                  className="primary"
                  disabled={!term.trim()}
                  onClick={() => {
                    setViews([...views, { ...current, title: term }]);
                    pop("");
                  }}
                >
                  Save view
                </button>
              </>
            ) : (
              <button
                className="primary"
                disabled={!temp.length}
                onClick={() => {
                  setCols(temp);
                  pop("");
                }}
              >
                Apply
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
