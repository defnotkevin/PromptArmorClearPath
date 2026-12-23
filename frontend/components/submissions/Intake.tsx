import { useState, useRef } from "react";
import { api, staff } from "@/lib/api";
import type { Detail, State } from "@/types";
import { Modal, Live, ErrorText } from "../ui";
export default function Intake({
  data,
  detail,
  close,
  done,
}: {
  data: State;
  detail?: Detail;
  close: () => void;
  done: () => Promise<void>;
}) {
  const s = detail?.s,
    v = detail?.versions.at(-1),
    draft = s ? undefined : data.intakeDraft,
    x = v || draft;
  const people = staff(data.me)
      ? data.people.filter((p) => !staff(p))
      : [data.me],
    contacts = data.people.filter((p) => p.org === "ClearPath");
  const [owner, change] = useState(
      s?.submitter_id || draft?.submitter_id || people[0].id,
    ),
    [contact, setContact] = useState(
      s?.contact_id ||
        draft?.contact_id ||
        contacts.find((p) => p.role === "Marketing")!.id,
    );
  const [campaign, setCamp] = useState(draft?.campaign_id || ""),
    [states, setStates] = useState(x?.states || []),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const person = people.find((p) => p.id === owner)!,
    ref = useRef<HTMLFormElement>(null);
  const [same, toggle] = useState(owner === contact);
  const camps = Array.from(
    new Map(
      data.items
        .filter((i) => i.submitter_id === owner)
        .map((i) => [i.campaign_id, i.campaign]),
    ),
  );
  async function submit(mode: string) {
    setBusy(true);
    setError("");
    try {
      const fd = new FormData(ref.current!),
        files = fd.getAll("files");
      fd.delete("files");
      const payload = {
        ...Object.fromEntries(fd),
        submitter_id: owner,
        contact_id: same ? owner : contact,
        channels: fd.getAll("channels"),
        states,
        keep: fd.getAll("keep"),
        id: s?.id,
        version: v?.id,
        live: fd.has("live"),
      };
      if (mode !== "submit")
        await api("form-draft", mode === "save" ? payload : {});
      else {
        const body = new FormData();
        body.append("payload", JSON.stringify(payload));
        for (const file of files)
          if (file instanceof File && file.size) body.append("files", file);
        await api("submit", body);
      }
      await done();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={s ? "Submit revision · v" + (s.number + 1) : "New submission"}
      close={close}
      footer={
        <>
          <ErrorText error={error} />
          {!s && (
            <>
              {draft && (
                <button disabled={busy} onClick={() => submit("discard")}>
                  Discard draft
                </button>
              )}
              <button disabled={busy} onClick={() => submit("save")}>
                Save draft
              </button>
            </>
          )}
          <button className="primary" form="intake" disabled={busy}>
            {busy ? "Saving…" : "Submit for review"}
          </button>
        </>
      }
    >
      <form
        id="intake"
        className="form"
        ref={ref}
        onSubmit={(e) => {
          e.preventDefault();
          void submit("submit");
        }}
      >
        {draft && (
          <div className="hint">Draft restored. Please reattach files.</div>
        )}
        {v && (
          <>
            <div className="hint">
              <b>{s?.campaign}</b>
              {v.reviews.map((r, i) => (
                <div key={i}>
                  <p>{r.summary}</p>
                  {r.comments.map((m) => (
                    <p key={m.id}>
                      {m.quote && <q>{m.quote}</q>}
                      {m.text}
                    </p>
                  ))}
                </div>
              ))}
            </div>
            <label>
              Response to reviewer
              <input name="response" />
            </label>
          </>
        )}
        <h3>Submitter</h3>
        <div className="grid">
          <label>
            Submitter name
            <select
              value={owner}
              disabled={!!s || !staff(data.me)}
              onChange={(e) => {
                change(e.target.value);
                toggle(false);
                setCamp("");
              }}
            >
              {people.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <div>
            <b>
              {person.role} · {person.org}
            </b>
            <small>{person.email}</small>
          </div>
        </div>
        <h3>ClearPath point of contact</h3>
        <label className="check">
          <input
            type="checkbox"
            checked={same}
            disabled={!!s || person.org !== "ClearPath"}
            onChange={(e) => toggle(e.target.checked)}
          />
          Same as submitter
        </label>
        <div className="grid">
          <label>
            Contact full name
            <select
              disabled={same || !!s}
              value={same ? owner : contact}
              onChange={(e) => setContact(e.target.value)}
            >
              {contacts.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Contact email
            <input
              readOnly
              value={
                contacts.find((p) => p.id === (same ? owner : contact))
                  ?.email || ""
              }
            />
          </label>
        </div>
        <h3>Campaign</h3>
        {s ? (
          <b>{s.campaign}</b>
        ) : (
          <>
            <select
              name="campaign_id"
              value={campaign}
              onChange={(e) => setCamp(e.target.value)}
            >
              <option value="">Create a campaign</option>
              {camps.map(([id, t]) => (
                <option key={id} value={id}>
                  {t}
                </option>
              ))}
            </select>
            {!campaign && (
              <label>
                Campaign name
                <input
                  required
                  name="campaign"
                  maxLength={100}
                  defaultValue={draft?.campaign}
                />
              </label>
            )}
          </>
        )}
        <div className="grid">
          <label>
            Financial product
            <select name="product" defaultValue={x?.product}>
              {data.products.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Content title
            <input name="title" defaultValue={x?.title} />
          </label>
          <label>
            Expected launch date
            <input
              required
              type="date"
              name="launch"
              defaultValue={x?.launch}
            />
          </label>
          <label>
            End date (optional)
            <input type="date" name="end" defaultValue={x?.end} />
          </label>
        </div>
        <h3>Marketing content</h3>
        <label>
          Marketing copy
          <textarea
            rows={6}
            name="copy"
            maxLength={20000}
            defaultValue={x?.copy}
          />
        </label>
        {v?.files.map((f) => (
          <label className="check" key={f.id}>
            <input type="checkbox" name="keep" value={f.id} defaultChecked />
            Keep {f.name}
          </label>
        ))}
        <label>
          Additional files
          <input
            name="files"
            type="file"
            multiple
            accept=".pdf,.png,.jpeg,.jpg"
          />
        </label>
        <small>
          PDF, JPEG or PNG · 8 MB each · Up to 5 files and 12 pages total
        </small>
        <label>
          Additional context
          <input name="context" defaultValue={x?.context} />
        </label>
        <h3>Distribution</h3>
        <b>Marketing channels</b>
        <div className="multi channels">
          {data.channels.map((c) => (
            <label className="check" key={c}>
              <input
                type="checkbox"
                name="channels"
                defaultChecked={x?.channels?.includes(c)}
                value={c}
              />
              {c}
            </label>
          ))}
        </div>
        <div className="row spread">
          <b>States and DC</b>
          <button
            type="button"
            onClick={() =>
              setStates(states.length === data.states.length ? [] : data.states)
            }
          >
            Toggle all
          </button>
        </div>
        <div className="multi states">
          {data.states.map((c) => (
            <label key={c} className="check">
              <input
                type="checkbox"
                checked={states.includes(c)}
                onChange={() =>
                  setStates(
                    states.includes(c)
                      ? states.filter((t) => t !== c)
                      : [...states, c],
                  )
                }
              />
              {c}
            </label>
          ))}
        </div>
        <Live enabled={data.ai} />
      </form>
    </Modal>
  );
}
