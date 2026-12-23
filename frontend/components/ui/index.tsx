import { useRef, useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
export function Modal({
  title,
  children,
  close,
  wide = false,
  footer,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : ""}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="bar">
        <h2>{title}</h2>
        <button
          type="button"
          className="plain"
          aria-label="Close"
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="body">{children}</div>
      {footer && <div className="foot">{footer}</div>}
    </dialog>
  );
}
export function Badge({ value }: { value: string }) {
  return <span className={"badge " + value}>{value}</span>;
}
export function Live({ enabled }: { enabled: boolean }) {
  return (
    <div className="hint">
      <label className="check">
        <input type="checkbox" name="live" disabled={!enabled} />
        Use live AI
      </label>
      <small>
        {enabled
          ? "Sends marketing copy and rendered pages to OpenAI."
          : "No server key configured."}{" "}
        When off, check attachments manually.
      </small>
    </div>
  );
}
export function Logo() {
  return (
    <div className="brand">
      <svg viewBox="0 0 40 40" fill="none">
        <path d="M31 9A15 15 0 1 0 33 29" stroke="#41dec9" strokeWidth="6" />
        <path d="m13 20 6 6L36 7" stroke="white" strokeWidth="4.5" />
      </svg>
      ClearPath
    </div>
  );
}
export function ErrorText({ error }: { error: string }) {
  return error ? (
    <div role="alert" className="error">
      {error}
    </div>
  ) : null;
}
