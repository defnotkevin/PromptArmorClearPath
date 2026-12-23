"use client";
import { useEffect, useState } from "react";
import {
  Bell,
  Plus,
  LayoutDashboard,
  PanelLeft,
  Inbox,
  FolderOpen,
  BookOpen,
  ChartColumn,
  History,
  ShieldCheck,
  LogOut,
  ArrowRight,
} from "lucide-react";
import { useWorkspace } from "@/hooks/useWorkspace";
import { api, date, staff } from "@/lib/api";
import type { Detail } from "@/types";
import { Logo, ErrorText } from "@/components/ui";
import Dashboard from "@/components/dashboard/Dashboard";
import Admin from "@/components/dashboard/Admin";
import Intake from "@/components/submissions/Intake";
import Review from "@/components/reviews/Review";

export default function Page() {
  const { data, refresh, setData, local, error, setError } = useWorkspace();
  const [portal, setPortal] = useState("reviewer"),
    [page, setPage] = useState("Dashboard"),
    [detail, setDetail] = useState<Detail>(),
    [form, setForm] = useState(false),
    [busy, setBusy] = useState(false);
  async function open(id: string) {
    try {
      const d = await api<Detail>("item/" + id);
      setDetail(d);
      history.replaceState(null, "", "#" + id);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    if (data && /^#[0-9a-f-]{36}$/.test(location.hash))
      void open(location.hash.slice(1));
  }, [data?.me.id]);
  function close() {
    setDetail(undefined);
    setForm(false);
    history.replaceState(null, "", location.pathname);
  }
  async function done() {
    close();
    setPage("Dashboard");
    await refresh();
  }
  if (!data)
    return (
      <div className="login">
        <div>
          <Logo />
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              setBusy(true);
              try {
                await api("login", {
                  ...Object.fromEntries(new FormData(e.currentTarget)),
                  portal,
                });
                await refresh();
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <span className="over">MARKETING COMPLIANCE</span>
            <h1>Welcome back</h1>
            <div className="portals">
              {["reviewer", "submitter"].map((p) => (
                <button
                  type="button"
                  aria-pressed={portal === p}
                  key={p}
                  onClick={() => {
                    setPortal(p);
                    setError("");
                  }}
                >
                  {p === "reviewer" ? "Reviewer" : "Submitter"}
                </button>
              ))}
            </div>
            <label>
              Username
              {local ? (
                <select name="login" key={portal}>
                  {(portal === "reviewer"
                    ? ["reviewer", "manager"]
                    : ["marketing", "affiliate"]
                  ).map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              ) : (
                <input required name="login" autoComplete="username" />
              )}
            </label>
            {!local && (
              <label>
                Password
                <input
                  required
                  name="password"
                  type="password"
                  autoComplete="current-password"
                />
              </label>
            )}
            <ErrorText error={error} />
            <button disabled={busy || local === undefined} className="primary">
              Sign in <ArrowRight />
            </button>
            <small>
              {local
                ? "Local demo accounts"
                : "Secure sign-in with Amazon Cognito"}{" "}
              · Fictional campaigns only
            </small>
          </form>
        </div>
      </div>
    );
  const m = data.me,
    reviewer = staff(m);
  function nav(p: string, i: React.ReactNode) {
    return (
      <button
        className={page === p ? "active" : ""}
        onClick={() => {
          setPage(p);
          void refresh();
        }}
      >
        {i}
        {p}
      </button>
    );
  }
  return (
    <>
      <aside>
        <Logo />
        <div className="over">WORKSPACE</div>
        {nav("Dashboard", <LayoutDashboard />)}
        {nav(reviewer ? "My reviews" : "Revisions", <Inbox />)}
        {nav("Campaigns", <FolderOpen />)}
        {nav("Activity", <Bell />)}
        {reviewer && (
          <>
            <div className="over">COMPLIANCE</div>
            {nav("Knowledge bank", <BookOpen />)}
            {nav("Analytics", <ChartColumn />)}
            {nav("Audit log", <History />)}
          </>
        )}
        <div className="bottom">
          <div className="mode">
            <ShieldCheck />
            Simulated policies
          </div>
          <div className="row">
            <b className="avatar">{m.name.split(" ").map((x) => x[0])}</b>
            <div>
              {m.name}
              <small>{m.role}</small>
            </div>
            <button
              className="plain"
              aria-label="Sign out"
              onClick={async () => {
                await api("logout", {});
                close();
                setData(undefined);
                setPage("Dashboard");
                setError("");
              }}
            >
              <LogOut />
            </button>
          </div>
        </div>
      </aside>
      <section className="workspace">
        <header>
          <div className="row">
            <PanelLeft />
            Compliance <span>/</span>
            <b>{page}</b>
          </div>
          <div className="row">
            <button
              className="plain"
              aria-label="Notifications"
              onClick={() => {
                setPage("Activity");
                void refresh();
              }}
            >
              <Bell />
            </button>
            <button className="primary" onClick={() => setForm(true)}>
              <Plus />
              {data.intakeDraft ? "Resume draft" : "New submission"}
            </button>
          </div>
        </header>
        <article>
          <div className="row spread">
            <h1>
              {page === "Dashboard"
                ? reviewer
                  ? "Review dashboard"
                  : "My submissions"
                : page}
            </h1>
            <small>{date(new Date().toISOString())}</small>
          </div>
          <ErrorText error={error} />
          {["Dashboard", "My reviews", "Revisions"].includes(page) ? (
            <Dashboard key={page} data={data} page={page} open={open} />
          ) : (
            <Admin data={data} page={page} open={open} refresh={refresh} />
          )}
        </article>
      </section>
      {form ? (
        <Intake data={data} detail={detail} close={close} done={done} />
      ) : (
        detail && (
          <Review
            key={detail.s.id}
            initial={detail}
            data={data}
            revise={() => setForm(true)}
            close={close}
            done={done}
          />
        )
      )}
    </>
  );
}
