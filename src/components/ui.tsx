import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, X } from "lucide-react";
import { useApp } from "../store";

export function Spinner({ size = 16, className = "" }: { size?: number; className?: string }) {
  return <span className={`spinner ${className}`} style={{ width: size, height: size }} aria-hidden="true" />;
}

export function Dot({ tone = "gray" }: { tone?: "green" | "amber" | "red" | "gray" | "blue" }) {
  return <span className={`status-dot dot-${tone}`} aria-hidden="true" />;
}

export function CopyButton({ text, label, className = "", onCopied }: { text: string; label?: string; className?: string; onCopied?: () => void }) {
  const [copied, setCopied] = useState(false);
  const { toast } = useApp();
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for non-secure or restricted clipboard contexts.
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        toast("Could not copy to clipboard.", "error");
        return;
      } finally {
        document.body.removeChild(ta);
      }
    }
    setCopied(true);
    onCopied?.();
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1800);
  };
  return (
    <button type="button" className={`copy-btn ${className}`} onClick={copy} aria-label={label ?? "Copy"}>
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {label ? <span>{copied ? "Copied" : label}</span> : null}
    </button>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 560,
  closable = true,
  className = "",
}: {
  open: boolean;
  onClose?: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  closable?: boolean;
  className?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && closable) onClose?.();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose, closable]);

  if (!open) return null;
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && closable) onClose?.(); }}>
      <div className={`modal ${className}`} style={{ width: `min(${width}px, calc(100vw - 32px))` }} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : "Dialog"}>
        {(title || closable) && (
          <div className="modal-head">
            <div>
              {title ? <h2 className="modal-title">{title}</h2> : null}
              {subtitle ? <p className="modal-sub">{subtitle}</p> : null}
            </div>
            {closable ? (
              <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Close">
                <X size={17} />
              </button>
            ) : null}
          </div>
        )}
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export function Switch({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  return (
    <label className={`switch-row ${disabled ? "disabled" : ""}`}>
      <span className="switch-text">
        <span className="switch-label">{label}</span>
        {description ? <span className="switch-desc">{description}</span> : null}
      </span>
      <input type="checkbox" className="switch-input" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
      <span className="switch-track" aria-hidden="true"><span className="switch-thumb" /></span>
    </label>
  );
}

export function Field({ label, hint, children, className = "" }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`field ${className}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function Segmented<T extends string>({ options, value, onChange, size = "md" }: { options: Array<{ value: T; label: string; icon?: ReactNode }>; value: T; onChange: (v: T) => void; size?: "sm" | "md" }) {
  return (
    <div className={`segmented seg-${size}`} role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} className={`segmented-item ${value === o.value ? "active" : ""}`} onClick={() => onChange(o.value)}>
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function PageHeader({ title, description, actions, kicker }: { title: string; description?: ReactNode; actions?: ReactNode; kicker?: string }) {
  return (
    <header className="page-header">
      <div>
        {kicker ? <div className="kicker">{kicker}</div> : null}
        <h1 className="page-title">{title}</h1>
        {description ? <p className="page-desc">{description}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}

export function CompatBadge({ level, small = false }: { level: "runs-well" | "runs-tight" | "streams" | "unsupported"; small?: boolean }) {
  const labels = { "runs-well": "Runs well", "runs-tight": "Tight fit", streams: "Disk streaming", unsupported: "Not practical" };
  return <span className={`badge badge-${level} ${small ? "badge-sm" : ""}`}>{labels[level]}</span>;
}

export function ProgressBar({ value, tone = "dark" }: { value: number; tone?: "dark" | "light" }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className={`progress ${tone === "light" ? "progress-light" : ""}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className="progress-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}
