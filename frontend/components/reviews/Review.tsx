import { useRef, useState } from "react";
import { diffWords } from "diff";
import { History, MessageSquarePlus, RefreshCw, Check } from "lucide-react";
import type {
  Detail,
  Finding,
  Version,
  Note,
  State,
  Review as Decision,
} from "@/types";
import { api, staff, date, stamp, pending, base } from "@/lib/api";
import { Badge, Live, Modal, ErrorText } from "../ui";
import { Events } from "../dashboard/Admin";
function Comment({ m, v }: { m: Note; v: Version }) {
  return (
    <div className="note">
      <small>
        {m.private
          ? "Internal note"
          : m.required
            ? "Required change"
            : "Suggestion"}{" "}
        {v.files.find((a) => a.id === m.file)?.name}
      </small>
      {m.quote && <q>{m.quote}</q>}
      <p>{m.text}</p>
    </div>
  );
}
function Feedback({ v }: { v: Version }) {
  return v.reviews.map((r, i) => (
    <div className="note" key={i}>
      <div className="row spread">
        <Badge value={r.decision} />
        <small>
          {r.author} · {r.at && stamp(r.at)}
        </small>
      </div>
      <p>{r.summary}</p>
      {r.comments.map((m) => (
        <Comment key={m.id} m={m} v={v} />
      ))}
      {Object.values(r.actions || {}).map((x, j) => (
        <small key={j}>{x}</small>
      ))}
    </div>
  ));
}
function Diff({ v, prev }: { v: Version; prev: Version }) {
  return (
    <details>
      <summary>Changes since v{prev.number}</summary>
      <p>
        {diffWords(prev.copy, v.copy).map((x, i) =>
          x.added ? (
            <ins key={i}>{x.value}</ins>
          ) : x.removed ? (
            <del key={i}>{x.value}</del>
          ) : (
            <span key={i}>{x.value}</span>
          ),
        )}
      </p>
      {(
        [
          "product",
          "states",
          "channels",
          "launch",
          "end",
          "context",
          "title",
        ] as const
      ).map(
        (k) =>
          String(prev[k]) !== String(v[k]) && (
            <p key={k}>
              {k} · {String(prev[k])} → {String(v[k])}
            </p>
          ),
      )}
      {prev.files
        .filter((a) => !v.files.some((b) => b.digest === a.digest))
        .map((a) => (
          <p key={a.id}>
            <del>{a.name}</del>
          </p>
        ))}
      {v.files
        .filter((a) => !prev.files.some((b) => a.digest === b.digest))
        .map((a) => (
          <p key={a.id}>
            <ins>{a.name}</ins>
          </p>
        ))}
      <Feedback v={prev} />
    </details>
  );
}
function highlight(text: string, findings: Finding[], notes: Note[]) {
  const intervals: number[][] = [];
  for (const f of findings) {
    const i = text.indexOf(f.quote);
    if (f.source === "Copy" && f.quote && i >= 0)
      intervals.push([i, i + f.quote.length]);
  }
  for (const m of notes)
    if (m.quote) {
      const i = Array.from(text).slice(0, m.offset).join("").length;
      intervals.push([i, i + m.quote.length]);
    }
  let p = 0;
  const nodes: React.ReactNode[] = [];
  for (const [a, b] of intervals.sort((x, y) => x[0] - y[0])) {
    if (b <= p) continue;
    nodes.push(
      text.slice(p, Math.max(p, a)),
      <mark key={b}>{text.slice(Math.max(p, a), b)}</mark>,
    );
    p = b;
  }
  return [...nodes, text.slice(p)];
}
type Props = {
  initial: Detail;
  data: State;
  close: () => void;
  done: () => Promise<void>;
  revise: () => void;
};
export default function Review({ initial, data, close, done, revise }: Props) {
  const [detail, set] = useState(initial),
    [index, choose] = useState(initial.versions.length - 1),
    [popup, show] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const { s, versions } = detail,
    v = versions[index],
    run = v.scans?.at(-1),
    current = v.id === s.version,
    me = data.me,
    manager = me.role === "Manager",
    active = current && staff(me) && pending(s);
  const editable =
    active &&
    s.submitter_id !== me.id &&
    (manager ||
      ((!s.reviewer || s.reviewer === me.id) && s.status !== "Escalated"));
  const saved = initial.versions.at(-1)?.draft;
  const [draft, update] = useState<Decision>(
    saved?.run === s.run
      ? { ...saved, decision: saved.proposed || "Changes requested" }
      : {
          decision: "Changes requested",
          comments: [],
          actions: {},
          summary: "",
        },
  );
  const [note, setNote] = useState<Note>(),
    [finding, target] = useState<Finding>(),
    [file, preview] = useState<Version["files"][number]>();
  const copy = useRef<HTMLDivElement>(null),
    selection = useRef<{ quote: string; offset: number } | null>(null);
  function capture() {
    const z = getSelection();
    selection.current = null;
    if (
      !z?.rangeCount ||
      !z.toString() ||
      !copy.current?.contains(z.getRangeAt(0).commonAncestorContainer)
    )
      return;
    const r = z.getRangeAt(0).cloneRange();
    r.selectNodeContents(copy.current);
    r.setEnd(z.getRangeAt(0).startContainer, z.getRangeAt(0).startOffset);
    selection.current = {
      quote: z.toString(),
      offset: Array.from(r.toString()).length,
    };
  }
  function annotate(f?: Finding, file = "") {
    let anchor = file ? null : selection.current;
    if (f) {
      const i = f.source === "Copy" ? v.copy.indexOf(f.quote) : -1;
      anchor =
        i >= 0 && f.quote
          ? { quote: f.quote, offset: Array.from(v.copy.slice(0, i)).length }
          : null;
      if (f.source.startsWith("File "))
        file = v.files[Number(f.source.split(" ")[1]) - 1]?.id || "";
    }
    setNote({
      id: crypto.randomUUID(),
      text: f ? f.code + " · " + f.source + " — " + f.fix : "",
      file,
      private: false,
      required: !!f,
      finding: f?.id,
      ...anchor,
    });
    selection.current = null;
    show("Add feedback");
  }
  function hide() {
    show("");
    fail("");
  }
  async function perform(fn: () => Promise<void>) {
    wait(true);
    fail("");
    try {
      await fn();
      hide();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function action(body?: object) {
    return perform(async () => {
      if (body) await api("action/" + s.id, body);
      const fresh = await api<Detail>("item/" + s.id);
      set(fresh);
      if (body && "live" in body)
        update({ ...draft, actions: {}, manual: false });
    });
  }
  function save(asDraft: boolean) {
    return perform(async () => {
      await api("review/" + s.id, {
        ...draft,
        proposed: draft.decision,
        decision: asDraft ? "Draft" : draft.decision,
        version: v.id,
        run: s.run,
      });
      await done();
    });
  }
  const fn = run?.findings || [],
    notes = current ? draft.comments : [];
  return (
    <Modal
      wide
      title={s.ref + " / " + s.campaign}
      close={close}
      footer={
        <>
          <ErrorText error={error} />
          {editable ? (
            <>
              <button disabled={busy} onClick={() => save(true)}>
                Save draft
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={() => {
                  if (!draft.summary.trim()) {
                    fail("Explain your decision in the review summary.");
                    document.getElementById("summary")?.focus();
                    return;
                  }
                  show(
                    draft.decision === "Escalated"
                      ? "Escalate internally"
                      : "Preview submitter feedback",
                  );
                }}
              >
                <Check />
                Submit review
              </button>
            </>
          ) : current && s.submitter_id === me.id && !pending(s) ? (
            <button className="primary" onClick={revise}>
              Create revision
            </button>
          ) : (
            <button onClick={close}>Done</button>
          )}
        </>
      }
    >
      <div className="strip row">
        <Badge
          value={
            current ? s.status : v.reviews.at(-1)?.decision || "Past version"
          }
        />
        <Badge value={run?.risk || (current ? s.risk : "Unassessed")} />
        <select value={index} onChange={(e) => choose(+e.target.value)}>
          {versions.map((x, i) => (
            <option key={x.id} value={i}>
              Version {x.number}
            </option>
          ))}
        </select>
        <small>
          {data.people.find((p) => p.id === s.reviewer)?.name || "Unassigned"}
        </small>
        {active &&
          (manager ? (
            <button onClick={() => show("Assign review")}>Assign</button>
          ) : (
            !s.reviewer &&
            s.status !== "Escalated" && (
              <button onClick={() => action({ assign: me.id })}>
                Assign to me
              </button>
            )
          ))}
        <button onClick={() => show("Submission history")}>
          <History />
          History
        </button>
      </div>
      <div className="split">
        <div className="left">
          <div className="grid details">
            {[
              ["Product", v.product],
              ["Expected launch", date(v.launch)],
              ["Submitter", s.name + " · " + s.email],
              ["ClearPath contact", s.contact + " · " + s.contactEmail],
              ["Channels", v.channels.join(", ")],
              ["States", v.states.join(", ")],
            ].map(([k, x]) => (
              <div key={k}>
                <small>{k}</small>
                {x}
              </div>
            ))}
          </div>
          {index > 0 && <Diff v={v} prev={versions[index - 1]} />}
          <div className="row spread">
            <h3>Marketing copy</h3>
            {editable && (
              <button onClick={() => annotate()}>
                <MessageSquarePlus />
                Comment
              </button>
            )}
          </div>
          <strong>{v.title}</strong>
          <div
            className="copy"
            ref={copy}
            onMouseUp={capture}
            onKeyUp={capture}
          >
            {v.copy
              ? highlight(v.copy, fn, [
                  ...v.reviews.flatMap((r) => r.comments),
                  ...notes,
                ])
              : "No copy supplied"}
          </div>
          {editable && (
            <small>
              Select text to anchor a comment, or comment on the entire
              submission.
            </small>
          )}
          <p>{v.context}</p>
          {v.response && (
            <div className="hint">
              <b>Submitter response</b>
              <p>{v.response}</p>
            </div>
          )}
          <h3>Attachments ({v.files.length})</h3>
          {v.files.map((a, i) => (
            <div className="attachment row" key={a.id}>
              <img alt="Preview" src={base + "/file/" + a.id + "?page=0"} />
              <div>
                <b>
                  {i + 1}. {a.name}
                </b>
                <small>{a.pages} page(s)</small>
                <div className="row">
                  <button
                    onClick={() => {
                      preview(a);
                      show("Preview");
                    }}
                  >
                    Preview
                  </button>
                  <a download={a.name} href={base + "/file/" + a.id}>
                    Download
                  </a>
                  {editable && (
                    <button
                      aria-label="Add attachment comment"
                      onClick={() => annotate(undefined, a.id)}
                    >
                      <MessageSquarePlus />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          <details>
            <summary>Version record</summary>
            {v.id}
            <p>SHA-256 · {v.digest}</p>
            {v.scans?.map((x) => (
              <p key={x.id}>
                {stamp(x.at)} · {x.state} · {x.findings.length} findings ·{" "}
                {x.rules.length} rules
              </p>
            ))}
          </details>
        </div>
        <div className="right">
          {run && (
            <>
              <div className="row spread">
                <h3>Findings ({fn.length})</h3>
                {active && (
                  <button
                    onClick={() =>
                      s.processing === "Queued"
                        ? action()
                        : show("Start new scan")
                    }
                  >
                    <RefreshCw />
                    {s.processing === "Queued" ? "Refresh" : "Rescan"}
                  </button>
                )}
              </div>
              <div className="hint">
                {run.state} · {run.rules.length} simulated rules
                {run.state !== "Complete" && (
                  <small>
                    Verify all content manually, including images and PDFs.
                  </small>
                )}
              </div>
              {fn.map((f) => (
                <div className="finding" key={f.id}>
                  <Badge value={f.severity} />{" "}
                  <b>
                    {f.code} · v{f.version}
                  </b>
                  <small>
                    {f.method} · {f.source}
                  </small>
                  <q>{f.quote || "Possible omission"}</q>
                  <p>{f.reason}</p>
                  <details>
                    <summary>Policy evidence</summary>
                    {f.policy}
                  </details>
                  <p>
                    <b>Suggested revision</b>
                    <br />
                    {f.fix}
                  </p>
                  <small>{current && draft.actions[f.id]}</small>
                  {editable && (
                    <div className="row">
                      <button onClick={() => annotate(f)}>Edit & accept</button>
                      <button
                        onClick={() => {
                          target(f);
                          show("Dismiss finding");
                        }}
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
          <Feedback v={v} />
          {editable && (
            <>
              <h3>Review notes</h3>
              {notes.map((m) => (
                <div key={m.id}>
                  <Comment m={m} v={v} />
                  <button
                    className="plain"
                    onClick={() => {
                      const actions = { ...draft.actions };
                      if (m.finding) delete actions[m.finding];
                      update({
                        ...draft,
                        comments: notes.filter((x) => x !== m),
                        actions,
                      });
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <div className="form">
                <label>
                  Decision
                  <select
                    value={draft.decision}
                    onChange={(e) =>
                      update({ ...draft, decision: e.target.value })
                    }
                  >
                    {["Changes requested", "Approved", "Escalated"].map((d) => (
                      <option key={d}>{d}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Review summary
                  <textarea
                    id="summary"
                    rows={4}
                    value={draft.summary}
                    onChange={(e) =>
                      update({ ...draft, summary: e.target.value })
                    }
                  />
                </label>
                {run?.state !== "Complete" && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!!draft.manual}
                      onChange={(e) =>
                        update({ ...draft, manual: e.target.checked })
                      }
                    />
                    I reviewed all content manually
                  </label>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {popup && (
        <Modal title={popup === "Preview" ? file!.name : popup} close={hide}>
          <ErrorText error={error} />
          {popup === "Preview" &&
            file &&
            Array.from({ length: file.pages }, (_, i) => (
              <img
                className="full"
                key={i}
                alt={"Page " + (i + 1)}
                src={base + "/file/" + file.id + "?page=" + i}
              />
            ))}
          {popup === "Submission history" && (
            <Events
              events={data.events.filter((e) => e.submission === s.id)}
              data={data}
            />
          )}
          {popup === "Add feedback" && note && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                const actions = { ...draft.actions };
                if (note.finding) actions[note.finding] = "Accepted";
                update({
                  ...draft,
                  comments: [
                    ...notes.filter(
                      (m) => !note.finding || m.finding !== note.finding,
                    ),
                    note,
                  ],
                  actions,
                });
                hide();
              }}
            >
              {note.quote && <q>{note.quote}</q>}
              <label>
                Comment
                <textarea
                  autoFocus
                  required
                  rows={5}
                  value={note.text}
                  onChange={(e) => setNote({ ...note, text: e.target.value })}
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={note.required}
                  onChange={(e) =>
                    setNote({ ...note, required: e.target.checked })
                  }
                />
                Required change
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={note.private}
                  onChange={(e) =>
                    setNote({ ...note, private: e.target.checked })
                  }
                />
                Internal note · hidden from submitter
              </label>
              <button className="primary">Add comment</button>
            </form>
          )}
          {popup === "Dismiss finding" && finding && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                update({
                  ...draft,
                  actions: {
                    ...draft.actions,
                    [finding.id]:
                      "Dismiss: " + new FormData(e.currentTarget).get("why"),
                  },
                  comments: notes.filter((m) => m.finding !== finding.id),
                });
                hide();
              }}
            >
              <label>
                Reason
                <input required name="why" />
              </label>
              <button className="primary">Dismiss</button>
            </form>
          )}
          {popup === "Assign review" && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                void action({
                  assign: new FormData(e.currentTarget).get("assign"),
                });
              }}
            >
              <select name="assign">
                {data.people
                  .filter(
                    (p) =>
                      staff(p) &&
                      (s.status !== "Escalated" || p.role === "Manager"),
                  )
                  .map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
              <button className="primary" disabled={busy}>
                Assign
              </button>
            </form>
          )}
          {popup === "Start new scan" && (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                void action({
                  live: new FormData(e.currentTarget).has("live"),
                });
              }}
            >
              <Live enabled={data.ai} />
              <small>A new scan replaces current finding decisions.</small>
              <button className="primary" disabled={busy}>
                Run scan
              </button>
            </form>
          )}
          {(popup === "Preview submitter feedback" ||
            popup === "Escalate internally") && (
            <>
              <Badge value={draft.decision} />
              <p>{draft.summary}</p>
              {notes
                .filter((m) => !m.private)
                .map((m) => (
                  <Comment key={m.id} m={m} v={v} />
                ))}
              <button
                disabled={busy}
                className="primary"
                onClick={() => save(false)}
              >
                Confirm decision
              </button>
            </>
          )}
        </Modal>
      )}
    </Modal>
  );
}
