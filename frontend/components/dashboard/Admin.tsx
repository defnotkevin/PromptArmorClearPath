import { useState } from "react";
import { Activity, FileText } from "lucide-react";
import { api, stamp, pending, staff } from "@/lib/api";
import type { State, Log, Rule } from "@/types";
import { Badge, Modal, ErrorText } from "../ui";
export function Events({
  events,
  data,
  open,
}: {
  events: Log[];
  data: State;
  open?: (id: string) => void;
}) {
  return (
    <div className="panel">
      {events.map((e) => (
        <div
          key={e.id}
          className="event"
          data-a={open && e.submission ? "open" : undefined}
          onClick={() => e.submission && open?.(e.submission)}
        >
          <Activity />
          <div>
            <b>{e.action}</b>{" "}
            {data.items.find((s) => s.id === e.submission)?.campaign}{" "}
            {e.version ? "· v" + e.version : ""}
            <small>
              {e.actor} · {stamp(e.at)}
            </small>
          </div>
        </div>
      ))}
    </div>
  );
}
export default function Admin({
  data,
  page,
  open,
  refresh,
}: {
  data: State;
  page: string;
  open: (id: string) => void;
  refresh: () => Promise<void>;
}) {
  const [rule, edit] = useState<Partial<Rule>>(),
    [q, search] = useState(""),
    [error, fail] = useState("");
  const manager = data.me.role === "Manager",
    items = data.items;
  if (page === "Campaigns")
    return (
      <div className="grid">
        {Array.from(new Set(items.map((s) => s.campaign_id))).map((id) => {
          const list = items.filter((s) => s.campaign_id === id);
          return (
            <div key={id} className="panel">
              <h3>{list[0].campaign}</h3>
              {list.map((s) => (
                <button className="plain" key={s.id} onClick={() => open(s.id)}>
                  <FileText />
                  {s.ref} · {s.status}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    );
  if (page === "Analytics") {
    const decisions = data.events.filter((e) =>
      ["Approved", "Changes requested"].includes(e.action),
    );
    const hours = items
      .filter((s) => s.status === "Approved")
      .map(
        (s) =>
          (Date.parse(
            decisions.find((e) => e.submission === s.id)?.at || s.queued,
          ) -
            Date.parse(s.queued)) /
          3600000,
      );
    return (
      <>
        <div className="grid">
          {[
            [
              "Decisions today",
              decisions.filter(
                (e) =>
                  e.at.slice(0, 10) === new Date().toISOString().slice(0, 10),
              ).length,
            ],
            [
              "Average approval time",
              hours.length
                ? (hours.reduce((a, b) => a + b, 0) / hours.length).toFixed(1) +
                  " h"
                : "—",
            ],
            ["Open over 48 hours", items.filter((s) => s.waiting > 48).length],
            ["Revision rounds", items.reduce((n, s) => n + s.number - 1, 0)],
            ["Findings accepted", data.metrics.accepted],
            ["Findings dismissed", data.metrics.dismissed],
          ].map(([k, v]) => (
            <div key={k} className="panel">
              {k}
              <h1>{v}</h1>
            </div>
          ))}
        </div>
        <div className="panel">
          <h3>Open workload</h3>
          {[...data.people.filter(staff), { id: "", name: "Unassigned" }].map(
            (p) => {
              const n = items.filter(
                (s) => pending(s) && s.reviewer === p.id,
              ).length;
              return (
                <div key={p.id}>
                  <p>
                    {p.name} · {n}
                  </p>
                  <progress value={n} max={items.length || 1} />
                </div>
              );
            },
          )}
          <h3>Most frequent findings</h3>
          {data.metrics.common.map(([k, n]) => (
            <p key={k}>
              {k} · {n} across all scans
            </p>
          ))}
          <small>Includes sample submissions.</small>
        </div>
      </>
    );
  }
  if (page !== "Knowledge bank")
    return <Events data={data} events={data.events} open={open} />;
  return (
    <div className="panel">
      <div className="row spread">
        <div>
          <h3>Policies & keyword rules</h3>
          <small>Simulated guidance · changes apply to new scans only</small>
        </div>
        {manager && (
          <button
            className="primary"
            onClick={() =>
              edit({
                enabled: true,
                start: new Date().toISOString().slice(0, 10),
              })
            }
          >
            Add rule
          </button>
        )}
      </div>
      <div className="tools">
        <input
          placeholder="Search by keyword, policy or jurisdiction…"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      {data.rules
        .filter((r) =>
          [r.code, r.keyword, r.policy, r.scope, r.product]
            .join(" ")
            .toLowerCase()
            .includes(q.toLowerCase()),
        )
        .map((r) => (
          <div className="event" key={r.id}>
            <div className="grow">
              <b>
                {r.code} · {r.scope} · v{r.version}
              </b>{" "}
              <Badge value={r.enabled ? r.severity : "Disabled"} />
              <p>{r.policy}</p>
              <small>
                {r.product} · {r.channel} ·{" "}
                {r.keyword.split("|").join(" / ") || "Contextual check"}
              </small>
            </div>
            <button onClick={() => edit(r)}>{manager ? "Edit" : "View"}</button>
          </div>
        ))}
      {rule && (
        <Modal
          title="Policy & keywords"
          close={() => {
            edit(undefined);
            fail("");
          }}
        >
          <form
            className="form"
            onSubmit={async (e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              try {
                await api("rule", {
                  ...rule,
                  ...Object.fromEntries(fd),
                  enabled: fd.has("enabled"),
                });
                await refresh();
                edit(undefined);
                fail("");
              } catch (e) {
                fail((e as Error).message);
              }
            }}
          >
            <fieldset disabled={!manager}>
              <div className="grid">
                <label>
                  Code
                  <input
                    required
                    name="code"
                    readOnly={!!rule.id}
                    defaultValue={rule.code}
                  />
                </label>
                {Object.entries({
                  scope: ["Internal", "Federal", ...data.states],
                  product: ["All", ...data.products],
                  channel: ["All", ...data.channels],
                  severity: ["Low", "Medium", "High", "Critical"],
                }).map(([k, values]) => (
                  <label key={k}>
                    {k}
                    <select
                      name={k}
                      defaultValue={String(rule[k as keyof Rule] ?? values[0])}
                    >
                      {values.map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                ))}
                <label>
                  Effective
                  <input
                    name="start"
                    required
                    type="date"
                    defaultValue={rule.start}
                  />
                </label>
                <label>
                  Expires
                  <input name="end" type="date" defaultValue={rule.end} />
                </label>
              </div>
              <label>
                Keywords · separate phrases with |
                <input name="keyword" defaultValue={rule.keyword} />
              </label>
              <label>
                Policy evidence
                <textarea
                  required
                  name="policy"
                  rows={4}
                  defaultValue={rule.policy}
                />
              </label>
              <label>
                Suggested revision
                <input
                  required
                  name="suggestion"
                  defaultValue={rule.suggestion}
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={rule.enabled}
                />
                Enabled
              </label>
              <ErrorText error={error} />
              {manager && <button className="primary">Publish version</button>}
            </fieldset>
          </form>
        </Modal>
      )}
    </div>
  );
}
