"use client";

import {
  useDeferredValue,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Editor } from "@tiptap/react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Church,
  CircleAlert,
  CircleHelp,
  Code2,
  FileText,
  FlaskConical,
  Layers,
  Leaf,
  LoaderCircle,
  Mail,
  Menu,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Upload,
  Users,
  X,
} from "lucide-react";
import type { Draft, PortalState } from "../lib/data";
import type { ImportResult } from "../lib/directory";
import type { RenderedEmail, Token } from "../lib/templates";
import type { StaffIdentity } from "../lib/access";
import type { SenderStatus } from "../lib/sender-credentials";
import { RichEditor } from "./editor";

type View = "Messages" | "Congregation" | "Merge tags" | "Settings";
type Configuration = {
  storage: string;
  sheetsConfigured: boolean;
  sendingEnabled: false;
  authMode: "local" | "google";
  googleConfigured: boolean;
  identity: StaffIdentity;
  sender: SenderStatus;
  project: string | null;
  region: string;
  timezone: string;
};
type Review = {
  eligible: number;
  issues: { email: string; error: string }[];
  sendingEnabled: false;
};
const navigation = [
  { label: "Messages", icon: Mail },
  { label: "Congregation", icon: Users },
  { label: "Merge tags", icon: Code2 },
  { label: "Settings", icon: Settings2 },
] as const;

async function api<ResponseType>(
  body?: unknown,
  signal?: AbortSignal,
): Promise<ResponseType> {
  const response = await fetch("/api/portal", {
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
    cache: "no-store",
    signal: signal ?? AbortSignal.timeout(15000),
  });
  const result = await response.json();
  if (response.status === 401) window.location.assign("/login");
  if (!response.ok) throw new Error(result.error || "Request failed");
  return result as ResponseType;
}

function Modal({
  title,
  error,
  children,
  onClose,
}: {
  title: string;
  error?: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="modal"
      aria-labelledby={titleId}
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
    >
      <div className="modal-head">
        <h2 id={titleId}>{title}</h2>
        <button
          className="icon-button"
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          title="Close"
        >
          <X size={20} />
        </button>
      </div>
      {error && (
        <div className="alert error modal-error" role="alert">
          <CircleAlert size={18} />
          <span>{error}</span>
        </div>
      )}
      {children}
    </dialog>
  );
}

export function Portal() {
  const [state, setState] = useState<PortalState>();
  const [configuration, setConfiguration] = useState<Configuration>();
  const [view, setView] = useState<View>("Messages");
  const [messageTab, setMessageTab] = useState("Compose");
  const [draft, setDraft] = useState<Draft>();
  const [dirty, setDirty] = useState(false);
  const [memberId, setMemberId] = useState("");
  const [preview, setPreview] = useState<RenderedEmail>();
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewMode, setPreviewMode] = useState("Email");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [tokenFilter, setTokenFilter] = useState("all");
  const [editingToken, setEditingToken] = useState<Token>();
  const [newToken, setNewToken] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [csv, setCsv] = useState("");
  const [importPreview, setImportPreview] = useState<ImportResult>();
  const [tokenPicker, setTokenPicker] = useState(false);
  const [review, setReview] = useState<Review>();
  const subject = useRef<HTMLInputElement>(null);
  const editor = useRef<Editor | null>(null);
  const insertionTarget = useRef<"subject" | "body">("body");

  async function load() {
    try {
      const result = await api<{
        state: PortalState;
        configuration: Configuration;
      }>();
      setState(result.state);
      setConfiguration(result.configuration);
      setDraft(result.state.drafts[0]);
      setMemberId(result.state.members[0]?.id || "");
      setDirty(false);
      const parameters = new URLSearchParams(window.location.search);
      if (parameters.get("view") === "settings") setView("Settings");
      setError(
        parameters.get("connection") === "failed"
          ? "Google mailbox connection failed. Check the approved account, consent and secret access."
          : "",
      );
      if (parameters.get("connection") === "connected")
        setNotice("Google mailbox connected");
      if (parameters.has("connection"))
        window.history.replaceState(null, "", window.location.pathname);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!draft || !memberId) {
      setPreview(undefined);
      return;
    }
    const controller = new AbortController();
    setPreviewBusy(true);
    const timer = setTimeout(() => {
      api<{ preview: RenderedEmail }>(
        { action: "preview", memberId, template: draft },
        controller.signal,
      )
        .then((result) => {
          setPreview(result.preview);
          setPreviewBusy(false);
        })
        .catch((failure: Error) => {
          if (failure.name !== "AbortError") {
            setPreview(undefined);
            setPreviewBusy(false);
            setError(failure.message);
          }
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [draft, memberId, state?.revision]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(""), 3500);
      return () => clearTimeout(timer);
    }
  }, [notice]);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function disconnectSender() {
    if (
      !window.confirm(
        "Disconnect the church sending mailbox? No email will be sent.",
      )
    )
      return;
    await run(async () => {
      const response = await fetch("/api/auth/disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Could not disconnect the mailbox");
      const refreshed = await api<{ configuration: Configuration }>();
      setConfiguration(refreshed.configuration);
      setNotice(result.warning || "Google mailbox disconnected");
    });
  }
  function changeDraft(change: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...change } : current));
    setDirty(true);
  }
  async function saveDraft() {
    if (!draft || !state) return;
    await run(async () => {
      const result = await api<{ state: PortalState }>({
        action: "saveDraft",
        revision: state.revision,
        draft: { ...draft, id: draft.id || undefined },
      });
      setState(result.state);
      setDraft(
        result.state.drafts.find((entry) => entry.id === draft.id) ||
          result.state.drafts[0],
      );
      setDirty(false);
      setNotice("Draft saved");
    });
  }
  function selectDraft(next: Draft) {
    if (dirty && !window.confirm("Discard unsaved changes to this draft?"))
      return;
    setDraft(next);
    setDirty(false);
    setMessageTab("Compose");
    setView("Messages");
  }
  function createDraft() {
    selectDraft({
      id: "",
      name: "Untitled message",
      subject: "",
      body: "<p>Dear {{member.first_name}},</p><p></p>",
      updatedAt: "",
    });
    setDirty(true);
  }
  function insertToken(key: string) {
    const text = `{{${key}}}`;
    if (insertionTarget.current === "subject" && draft) {
      const start = subject.current?.selectionStart ?? draft.subject.length;
      const end = subject.current?.selectionEnd ?? start;
      changeDraft({
        subject:
          draft.subject.slice(0, start) + text + draft.subject.slice(end),
      });
      setTimeout(() => {
        subject.current?.focus();
        subject.current?.setSelectionRange(
          start + text.length,
          start + text.length,
        );
      }, 0);
    } else
      editor.current
        ?.chain()
        .focus()
        .insertContent({ type: "text", text })
        .run();
    setTokenPicker(false);
  }
  async function previewImport(fromSheet = false) {
    await run(async () => {
      const result = fromSheet
        ? await api<{ csv: string; importPreview: ImportResult }>({
            action: "sheetPreview",
          })
        : await api<{ importPreview: ImportResult }>({
            action: "import",
            revision: state?.revision,
            csv,
            commit: false,
          });
      if ("csv" in result && typeof result.csv === "string") setCsv(result.csv);
      setImportPreview(result.importPreview);
    });
  }
  async function commitImport() {
    await run(async () => {
      const result = await api<{ state: PortalState }>({
        action: "import",
        revision: state?.revision,
        csv,
        commit: true,
      });
      setState(result.state);
      setMemberId(result.state.members[0]?.id || "");
      setImportOpen(false);
      setImportPreview(undefined);
      setCsv("");
      setNotice("Directory imported");
    });
  }
  function downloadExample() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob(
        [
          "member_id,first_name,last_name,email,email_opt_in,group,custom_ministry\n1,Grace,Morgan,grace@example.org,yes,Congregation,Welcome team\n",
        ],
        { type: "text/csv" },
      ),
    );
    link.download = "directory-example.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  if (!state || !configuration || !draft)
    return (
      <main className="loading-screen">
        <Church size={32} />
        <h1>Church Communications</h1>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="button primary" onClick={() => void load()}>
              Try again
            </button>
          </>
        ) : (
          <LoaderCircle className="spin" aria-label="Loading workspace" />
        )}
      </main>
    );
  const eligible = state.members.filter(
    (member) => member.status === "subscribed",
  ).length;
  const selectedMember = state.members.find((member) => member.id === memberId);
  const filteredMembers = state.members.filter((member) =>
    `${member.firstName} ${member.lastName} ${member.email} ${member.group}`
      .toLowerCase()
      .includes(deferredSearch.toLowerCase()),
  );
  const filteredTokens = state.tokens.filter(
    (token) =>
      (tokenFilter === "all" || token.source === tokenFilter) &&
      `${token.key} ${token.label}`
        .toLowerCase()
        .includes(deferredSearch.toLowerCase()),
  );

  return (
    <div className="app-shell">
      {mobileMenu && (
        <button
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileMenu(false)}
        />
      )}
      <aside className={`sidebar ${mobileMenu ? "is-open" : ""}`}>
        <a className="brand" href="/" aria-label="Church Communications home">
          <span className="brand-mark">
            <Church size={24} strokeWidth={1.5} />
          </span>
          <span>
            Church<span className="brand-subtitle">COMMUNICATIONS</span>
          </span>
        </a>
        <div className="workspace-name">
          <span className="workspace-avatar">
            {state.churchName.slice(0, 1)}
          </span>
          <div>
            <strong>{state.churchName}</strong>
            <small>Church office</small>
          </div>
          <ShieldCheck size={16} />
        </div>
        <p className="nav-caption">WORKSPACE</p>
        <nav aria-label="Main navigation">
          {navigation.map(({ label, icon: Icon }) => (
            <button
              key={label}
              aria-label={label}
              className={`nav-item ${view === label ? "active" : ""}`}
              onClick={() => {
                setView(label);
                setSearch("");
                setMobileMenu(false);
              }}
            >
              <Icon size={19} />
              <span>{label}</span>
              {label === "Messages" && (
                <span className="nav-count">{state.drafts.length}</span>
              )}
              {view === label && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="local-indicator">
            <span />
            {configuration.authMode === "google"
              ? "Google Workspace"
              : "Local workspace"}
          </span>
          <button className="nav-item" onClick={() => setView("Settings")}>
            <CircleHelp size={18} />
            <span>Connection & setup</span>
            <ArrowRight size={15} />
          </button>
          <div className="staff-profile">
            <span className="staff-avatar">CO</span>
            <div>
              <strong>
                {configuration.authMode === "google"
                  ? configuration.identity.email
                  : "Church office"}
              </strong>
              <small>
                {configuration.authMode === "google"
                  ? configuration.identity.role
                  : "Development session"}
              </small>
            </div>
          </div>
          {configuration.authMode === "google" && (
            <form action="/api/auth/logout" method="post">
              <button type="submit" className="nav-item">
                Sign out
              </button>
            </form>
          )}
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <button
            className="icon-button mobile-only"
            title="Open navigation"
            aria-label="Open navigation"
            onClick={() => setMobileMenu(true)}
          >
            <Menu size={21} />
          </button>
          <div className="breadcrumb">
            Workspace <ChevronRight size={13} />
            <span>{view}</span>
          </div>
          <div className="topbar-right">
            <span className="connection-status">
              <span />
              {configuration.sender.connected
                ? "Gmail connected"
                : "Gmail not connected"}
            </span>
            <span className="topbar-avatar">CO</span>
          </div>
        </header>
        <main className="workspace-main">
          <div className="page-heading">
            <div>
              <div className="eyebrow">CHURCH OFFICE</div>
              <h1>
                {view}
                <span className="heading-dot">.</span>
              </h1>
            </div>
            <div className="heading-actions">
              {view === "Messages" ? (
                <>
                  <span className="save-status">
                    {dirty ? "Unsaved changes" : "Draft workspace"}
                  </span>
                  <button
                    className="button secondary"
                    onClick={() => void saveDraft()}
                    disabled={busy || !dirty}
                  >
                    <Check size={16} />
                    Save draft
                  </button>
                </>
              ) : view === "Congregation" ? (
                <button
                  className="button primary"
                  onClick={() => setImportOpen(true)}
                >
                  <Upload size={16} />
                  Import directory
                </button>
              ) : view === "Merge tags" ? (
                <button
                  className="button primary"
                  onClick={() => {
                    setNewToken(true);
                    setEditingToken({
                      key: "church.",
                      label: "",
                      source: "church",
                      value: "",
                      fallback: "",
                      required: false,
                    });
                  }}
                >
                  <Plus size={16} />
                  New merge tag
                </button>
              ) : null}
            </div>
          </div>
          {error && (
            <div className="alert error" role="alert">
              <CircleAlert size={18} />
              <span>{error}</span>
              <button
                className="icon-button"
                title="Dismiss error"
                aria-label="Dismiss error"
                onClick={() => setError("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {!state.imported && (
            <div className="sample-banner">
              <FlaskConical size={16} />
              <span>
                Sample directory<span className="banner-separator">/</span>
                {state.members.length} example contacts
              </span>
              <button onClick={() => setImportOpen(true)}>
                Import your directory <ArrowRight size={14} />
              </button>
            </div>
          )}
          <section className="metrics" aria-label="Workspace summary">
            <div>
              <span className="metric-icon teal">
                <Users size={19} />
              </span>
              <div>
                <span>Eligible recipients</span>
                <strong>
                  {eligible.toLocaleString()}
                  <small>
                    {state.imported ? "from your directory" : "sample contacts"}
                  </small>
                </strong>
              </div>
            </div>
            <div>
              <span className="metric-icon rose">
                <FileText size={19} />
              </span>
              <div>
                <span>Saved drafts</span>
                <strong>
                  {state.drafts.length}
                  <small>not sent</small>
                </strong>
              </div>
            </div>
            <div>
              <span className="metric-icon gold">
                <Code2 size={19} />
              </span>
              <div>
                <span>Merge tags</span>
                <strong>
                  {state.tokens.length}
                  <small>across 3 sources</small>
                </strong>
              </div>
            </div>
          </section>

          {view === "Messages" && (
            <>
              <div className="section-tabs">
                <div className="tabs" role="tablist" aria-label="Message view">
                  {["Compose", "Saved drafts"].map((tab) => (
                    <button
                      key={tab}
                      role="tab"
                      aria-selected={messageTab === tab}
                      className={messageTab === tab ? "selected" : ""}
                      onClick={() => setMessageTab(tab)}
                    >
                      {tab}
                      {tab === "Saved drafts" && (
                        <span>{state.drafts.length}</span>
                      )}
                    </button>
                  ))}
                </div>
                <button className="text-button" onClick={createDraft}>
                  <Plus size={16} />
                  New message
                </button>
              </div>
              {messageTab === "Saved drafts" ? (
                <div className="draft-list">
                  {state.drafts.map((entry) => (
                    <button
                      key={entry.id}
                      className="draft-row"
                      onClick={() => selectDraft(entry)}
                    >
                      <span className="draft-symbol">
                        <Mail size={21} />
                      </span>
                      <span>
                        <strong>{entry.name}</strong>
                        <small>{entry.subject || "No subject"}</small>
                      </span>
                      <span className="badge neutral">Draft</span>
                      <ChevronRight size={19} />
                    </button>
                  ))}
                </div>
              ) : (
                <div className="composer-grid">
                  <section className="compose-pane" aria-label="Email composer">
                    <div className="pane-heading">
                      <div className="pane-title">
                        <span className="number-marker">01</span>
                        <h2>The message</h2>
                      </div>
                      <span className="badge neutral">Draft</span>
                    </div>
                    <label className="field-label" htmlFor="draft-name">
                      Message name
                    </label>
                    <input
                      id="draft-name"
                      className="input"
                      value={draft.name}
                      maxLength={100}
                      onChange={(event) =>
                        changeDraft({ name: event.target.value })
                      }
                    />
                    <div className="audience-row">
                      <span className="audience-icon">
                        <Users size={16} />
                      </span>
                      <div>
                        <strong>Whole congregation</strong>
                        <small>{eligible} eligible recipients</small>
                      </div>
                      <ShieldCheck size={17} />
                      <span className="muted">Opt-outs excluded</span>
                    </div>
                    <div className="field-heading">
                      <label className="field-label" htmlFor="subject">
                        Subject line
                      </label>
                      <span>{draft.subject.length}/300</span>
                    </div>
                    <input
                      id="subject"
                      ref={subject}
                      className="input subject-input"
                      value={draft.subject}
                      maxLength={300}
                      onFocus={() => {
                        insertionTarget.current = "subject";
                      }}
                      onChange={(event) =>
                        changeDraft({ subject: event.target.value })
                      }
                      placeholder="A note for your congregation"
                    />
                    <div className="field-heading body-heading">
                      <span className="field-label">Email body</span>
                      <div className="token-picker-wrap">
                        <button
                          className={`text-button token-trigger ${tokenPicker ? "active" : ""}`}
                          aria-expanded={tokenPicker}
                          onClick={() => setTokenPicker(!tokenPicker)}
                        >
                          <Code2 size={15} />
                          Insert merge tag
                          <ChevronDown size={13} />
                        </button>
                        {tokenPicker && (
                          <div className="token-picker">
                            <div className="picker-heading">
                              MERGE TAGS
                              <button
                                className="icon-button"
                                title="Close merge tags"
                                aria-label="Close merge tags"
                                onClick={() => setTokenPicker(false)}
                              >
                                <X size={14} />
                              </button>
                            </div>
                            {state.tokens.map((token) => (
                              <button
                                key={token.key}
                                onClick={() => insertToken(token.key)}
                              >
                                <span>{token.label}</span>
                                <code>{`{{${token.key}}}`}</code>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div
                      onFocusCapture={() => {
                        insertionTarget.current = "body";
                      }}
                    >
                      <RichEditor
                        value={draft.body}
                        onChange={(body) => changeDraft({ body })}
                        onReady={(instance) => {
                          editor.current = instance;
                        }}
                      />
                    </div>
                    <div className="compose-footer">
                      <span>
                        <ShieldCheck size={15} />
                        Sending disabled
                      </span>
                      <button
                        className="button primary"
                        disabled={
                          busy || !draft.subject.trim() || !draft.body.trim()
                        }
                        onClick={() =>
                          void run(async () => {
                            const result = await api<{ review: Review }>({
                              action: "review",
                              template: draft,
                            });
                            setReview(result.review);
                          })
                        }
                      >
                        Review email
                        <ArrowRight size={16} />
                      </button>
                    </div>
                  </section>
                  <section
                    className="preview-pane"
                    aria-label="Personalized email preview"
                  >
                    <div className="pane-heading">
                      <div className="pane-title">
                        <span className="number-marker">02</span>
                        <h2>Member preview</h2>
                      </div>
                      {previewBusy ? (
                        <LoaderCircle
                          size={16}
                          className="spin"
                          aria-label="Updating preview"
                        />
                      ) : (
                        <span className="preview-live">
                          <span />
                          Live
                        </span>
                      )}
                    </div>
                    <div className="preview-controls">
                      <label className="preview-as">
                        Preview as
                        <select
                          aria-label="Preview as member"
                          value={memberId}
                          onChange={(event) => setMemberId(event.target.value)}
                        >
                          {state.members.map((member) => (
                            <option key={member.id} value={member.id}>
                              {`${member.firstName} ${member.lastName}`.trim() ||
                                member.email}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="segmented" aria-label="Preview format">
                        {["Email", "Text"].map((mode) => (
                          <button
                            key={mode}
                            aria-pressed={previewMode === mode}
                            className={previewMode === mode ? "selected" : ""}
                            onClick={() => setPreviewMode(mode)}
                          >
                            {mode}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="mail-preview">
                      <div className="mail-envelope">
                        <div>
                          <span className="envelope-avatar">
                            <Church size={17} />
                          </span>
                          <div>
                            <strong>{state.churchName}</strong>
                            <small>
                              To: {selectedMember?.email || "Select a member"}
                            </small>
                          </div>
                        </div>
                        <p>{preview?.subject || "Your email subject"}</p>
                      </div>
                      {previewMode === "Email" ? (
                        <>
                          <div className="letter-cover">
                            <img
                              src="/church.jpg"
                              alt="Sunlit stained-glass windows inside a church"
                            />
                            <span className="image-overlay" />
                            <div>
                              <Leaf size={24} strokeWidth={1.4} />
                              <strong>{state.churchName}</strong>
                              <span>GATHER. BELONG. GROW.</span>
                            </div>
                          </div>
                          <div
                            className="email-body"
                            onClick={(event) => {
                              if ((event.target as HTMLElement).closest("a"))
                                event.preventDefault();
                            }}
                            dangerouslySetInnerHTML={{
                              __html:
                                preview?.html ||
                                "<p>Select a member to preview this email.</p>",
                            }}
                          />
                        </>
                      ) : (
                        <pre className="plain-preview">
                          {preview?.text ||
                            "Select a member to preview this email."}
                        </pre>
                      )}
                      <div className="letter-footer">
                        <Church size={17} />
                        <span>{state.churchName}</span>
                        <small>Preview only · no email has been sent</small>
                      </div>
                    </div>
                    {Boolean(preview?.errors.length) && (
                      <div className="preview-errors" role="status">
                        {preview?.errors.map((issue) => (
                          <p key={issue}>
                            <CircleAlert size={14} />
                            {issue}
                          </p>
                        ))}
                      </div>
                    )}
                    <div className="preview-note">
                      <CheckCircle2 size={15} />
                      <span>
                        {preview?.errors.length
                          ? "Resolve token issues before sending"
                          : "Personalized with saved merge-tag values"}
                      </span>
                    </div>
                  </section>
                </div>
              )}
            </>
          )}

          {view === "Congregation" && (
            <section className="data-section">
              <div className="section-toolbar">
                <h2>
                  Directory{" "}
                  <span className="count-label">{state.members.length}</span>
                </h2>
                <label className="search-field">
                  <Search size={16} />
                  <input
                    placeholder="Search people or groups"
                    aria-label="Search congregation"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Group</th>
                      <th>Mailing status</th>
                      <th>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMembers.map((member) => (
                      <tr key={member.id + member.email}>
                        <td>
                          <span className="person-cell">
                            <span className="person-avatar">
                              {member.firstName.slice(0, 1) ||
                                member.lastName.slice(0, 1)}
                            </span>
                            <strong>
                              {`${member.firstName} ${member.lastName}`.trim() ||
                                "Unnamed member"}
                            </strong>
                          </span>
                        </td>
                        <td>{member.email}</td>
                        <td>{member.group}</td>
                        <td>
                          <span
                            className={`badge ${member.status === "subscribed" ? "success" : member.status === "unsubscribed" ? "rose" : "neutral"}`}
                          >
                            {member.status === "subscribed"
                              ? "Eligible"
                              : member.status === "unsubscribed"
                                ? "Unsubscribed"
                                : "Inactive"}
                          </span>
                        </td>
                        <td>
                          {member.status !== "unsubscribed" && (
                            <button
                              className="text-button danger-text"
                              disabled={busy}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Exclude ${member.email} from future mailings?`,
                                  )
                                )
                                  void run(async () => {
                                    const result = await api<{
                                      state: PortalState;
                                    }>({
                                      action: "suppress",
                                      revision: state.revision,
                                      memberId: member.id,
                                    });
                                    setState(result.state);
                                    setNotice("Address excluded from mailings");
                                  });
                              }}
                            >
                              Exclude
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!filteredMembers.length && (
                <div className="empty-state">
                  <Users size={26} />
                  <h3>No matching contacts</h3>
                </div>
              )}
            </section>
          )}

          {view === "Merge tags" && (
            <section className="data-section">
              <div className="section-toolbar">
                <div className="segmented">
                  {[
                    ["all", "All tags"],
                    ["church", "Church"],
                    ["member", "Member"],
                    ["content", "Shared content"],
                  ].map(([value, label]) => (
                    <button
                      key={value}
                      className={tokenFilter === value ? "selected" : ""}
                      aria-pressed={tokenFilter === value}
                      onClick={() => setTokenFilter(value!)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="search-field">
                  <Search size={16} />
                  <input
                    aria-label="Search merge tags"
                    placeholder="Find a merge tag"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
              </div>
              <div className="token-list">
                {filteredTokens.map((token) => (
                  <button
                    className="token-row"
                    key={token.key}
                    onClick={() => {
                      setNewToken(false);
                      setEditingToken({ ...token });
                    }}
                  >
                    <span
                      className={`token-symbol ${token.source === "church" ? "teal" : token.source === "content" ? "rose" : "gold"}`}
                    >
                      {token.source === "church" ? (
                        <Church size={19} />
                      ) : token.source === "content" ? (
                        <Layers size={19} />
                      ) : (
                        <Users size={19} />
                      )}
                    </span>
                    <span className="token-name">
                      <strong>{token.label}</strong>
                      <code>{`{{${token.key}}}`}</code>
                    </span>
                    <span className="token-value">
                      {token.source === "member"
                        ? `Fallback: ${token.fallback || "None"}`
                        : token.source === "content"
                          ? "Rich-text content"
                          : token.value || "No value"}
                    </span>
                    <span className="badge neutral">
                      {token.source === "content"
                        ? "Shared content"
                        : token.source}
                    </span>
                    <ChevronRight size={17} />
                  </button>
                ))}
              </div>
              {!filteredTokens.length && (
                <div className="empty-state">
                  <Code2 size={26} />
                  <h3>No matching merge tags</h3>
                </div>
              )}
            </section>
          )}

          {view === "Settings" && (
            <section className="settings-section">
              <div className="settings-intro">
                <span className="settings-symbol">
                  <Settings2 size={24} />
                </span>
                <div>
                  <h2>Workspace connections</h2>
                  <span className="badge neutral">
                    {configuration.authMode === "google"
                      ? "Google sign-in"
                      : "Local development"}
                  </span>
                </div>
              </div>
              <div className="setting-row">
                <div>
                  <h3>Google Workspace sender</h3>
                  <p>
                    {configuration.sender.email ||
                      configuration.sender.expectedEmail ||
                      "No sender configured"}
                  </p>
                  <p>
                    {configuration.sender.connected
                      ? "Send-only approval saved"
                      : "Not connected"}
                  </p>
                </div>
                {configuration.sender.connected ? (
                  <button
                    className="button secondary"
                    disabled={busy || configuration.identity.role !== "admin"}
                    onClick={() => void disconnectSender()}
                  >
                    Disconnect
                  </button>
                ) : (
                  <form action="/api/auth/connect" method="post">
                    <button
                      className="button primary"
                      type="submit"
                      disabled={
                        !configuration.googleConfigured ||
                        configuration.identity.role !== "admin"
                      }
                    >
                      <Mail size={15} />
                      Connect Gmail
                    </button>
                  </form>
                )}
              </div>
              {configuration.sender.error && (
                <div className="alert error" role="alert">
                  {configuration.sender.error}
                </div>
              )}
              <div className="setting-row">
                <div>
                  <h3>Google Cloud project</h3>
                  <p>{configuration.project || "Not configured"}</p>
                </div>
                <span className="badge neutral">{configuration.region}</span>
              </div>
              <div className="setting-row">
                <div>
                  <h3>Church timezone</h3>
                  <p>{configuration.timezone}</p>
                </div>
              </div>
              <div className="setting-row">
                <div>
                  <h3>Google Sheet directory</h3>
                  <p>
                    {configuration.sheetsConfigured
                      ? "Configured · read-only access"
                      : "No spreadsheet configured"}
                  </p>
                </div>
                <button
                  className="button secondary"
                  onClick={() => setImportOpen(true)}
                >
                  <Upload size={15} />
                  Import
                </button>
              </div>
              <div className="setting-row">
                <div>
                  <h3>Draft storage</h3>
                  <p>
                    {configuration.storage === "firestore"
                      ? "Google Cloud Firestore"
                      : "Local files · this machine only"}
                  </p>
                </div>
                <span className="badge success">
                  <Check size={12} />
                  Active
                </span>
              </div>
              <div className="setting-row">
                <div>
                  <h3>Staff authentication & cloud access</h3>
                  <p>
                    {configuration.googleConfigured
                      ? "Approved Google staff accounts only."
                      : "Google OAuth client setup pending. Cloud access remains locked."}
                  </p>
                </div>
                <a className="button secondary" href="/login">
                  <ShieldCheck size={15} />
                  Staff sign-in
                </a>
              </div>
              <div className="setting-row">
                <div>
                  <h3>Recurring mail & unsubscribe</h3>
                  <p>
                    Not enabled in this milestone. No messages leave this
                    workspace.
                  </p>
                </div>
                <span className="badge neutral">Pending</span>
              </div>
              <div className="settings-footnote">
                <ShieldCheck size={18} />
                <span>No mailbox password or inbox access is requested.</span>
              </div>
            </section>
          )}
          <footer className="workspace-footer">
            <span>
              <Church size={13} />
              Church Communications
            </span>
            <span>Made for the people behind the parish.</span>
          </footer>
        </main>
      </div>
      {notice && (
        <div className="toast" role="status">
          <CheckCircle2 size={18} />
          {notice}
        </div>
      )}

      {editingToken && (
        <Modal
          title={newToken ? "New merge tag" : "Edit merge tag"}
          error={error}
          onClose={() => setEditingToken(undefined)}
        >
          <form
            className="modal-body"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                if (
                  newToken &&
                  state.tokens.some((token) => token.key === editingToken.key)
                )
                  throw new Error("This key already exists. Choose a new key.");
                const result = await api<{ state: PortalState }>({
                  action: "saveToken",
                  revision: state.revision,
                  token: editingToken,
                });
                setState(result.state);
                setEditingToken(undefined);
                setNotice("Merge tag saved");
              });
            }}
          >
            <label className="field-label" htmlFor="token-label">
              Label
            </label>
            <input
              id="token-label"
              className="input"
              value={editingToken.label}
              required
              maxLength={80}
              onChange={(event) =>
                setEditingToken({ ...editingToken, label: event.target.value })
              }
            />
            <label className="field-label" htmlFor="token-source">
              Source
            </label>
            <select
              id="token-source"
              className="input"
              value={editingToken.source}
              disabled={!newToken}
              onChange={(event) => {
                const source = event.target.value as Token["source"];
                setEditingToken({
                  ...editingToken,
                  source,
                  key: source === "member" ? "member.custom." : `${source}.`,
                });
              }}
            >
              <option value="church">Church-wide value</option>
              <option value="member">Member field</option>
              <option value="content">Reusable content</option>
            </select>
            <label className="field-label" htmlFor="token-key">
              Token key
            </label>
            <input
              id="token-key"
              className="input mono"
              value={editingToken.key}
              disabled={!newToken}
              required
              maxLength={100}
              onChange={(event) =>
                setEditingToken({ ...editingToken, key: event.target.value })
              }
            />
            {editingToken.source !== "member" && (
              <>
                <label className="field-label" htmlFor="token-value">
                  {editingToken.source === "content"
                    ? "Content (HTML)"
                    : "Value"}
                </label>
                <textarea
                  id="token-value"
                  className={`input ${editingToken.source === "content" ? "code-input" : ""}`}
                  rows={editingToken.source === "content" ? 8 : 3}
                  value={editingToken.value}
                  maxLength={15000}
                  onChange={(event) =>
                    setEditingToken({
                      ...editingToken,
                      value: event.target.value,
                    })
                  }
                />
              </>
            )}
            <label className="field-label" htmlFor="token-fallback">
              Fallback value
            </label>
            <input
              id="token-fallback"
              className="input"
              value={editingToken.fallback}
              maxLength={500}
              onChange={(event) =>
                setEditingToken({
                  ...editingToken,
                  fallback: event.target.value,
                })
              }
            />
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={editingToken.required}
                onChange={(event) =>
                  setEditingToken({
                    ...editingToken,
                    required: event.target.checked,
                  })
                }
              />
              Require a value before sending
            </label>
            <div className="modal-actions">
              <button
                className="button secondary"
                type="button"
                onClick={() => setEditingToken(undefined)}
              >
                Cancel
              </button>
              <button className="button primary" type="submit" disabled={busy}>
                <Check size={16} />
                Save merge tag
              </button>
            </div>
          </form>
        </Modal>
      )}

      {importOpen && (
        <Modal
          title="Import congregation"
          error={error}
          onClose={() => {
            setImportOpen(false);
            setImportPreview(undefined);
          }}
        >
          <div className="modal-body">
            <div className="import-top">
              <button
                className="button secondary"
                disabled={busy || !configuration.sheetsConfigured}
                onClick={() => void previewImport(true)}
              >
                <BookOpen size={16} />
                Read Google Sheet
              </button>
              <button className="text-button" onClick={downloadExample}>
                <ArrowDownToLine size={15} />
                CSV example
              </button>
            </div>
            {!configuration.sheetsConfigured && (
              <div className="small-notice">
                Google Sheet not connected. CSV import is available.
              </div>
            )}
            <label className="file-input">
              <Upload size={21} />
              <strong>Choose a CSV file</strong>
              <span>Up to 150 KB · UTF-8</span>
              <input
                aria-label="Choose directory CSV file"
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file)
                    void run(async () => {
                      if (file.size > 150000)
                        throw new Error(
                          "Choose a CSV file smaller than 150 KB",
                        );
                      setCsv(await file.text());
                      setImportPreview(undefined);
                    });
                }}
              />
            </label>
            <label className="field-label" htmlFor="csv-content">
              CSV content
            </label>
            <textarea
              id="csv-content"
              className="input code-input"
              rows={6}
              value={csv}
              maxLength={150000}
              placeholder="first_name,last_name,email,email_opt_in,group"
              onChange={(event) => {
                setCsv(event.target.value);
                setImportPreview(undefined);
              }}
            />
            <div className="small-notice">
              Required: email. Mailing permission: email_opt_in=yes. Missing
              permission stays inactive. A confirmed full import marks absent
              contacts inactive. Existing opt-outs stay excluded.
            </div>
            {importPreview && (
              <div className="import-results" role="status">
                <strong>
                  {importPreview.members.length} valid contacts ·{" "}
                  {importPreview.total} rows
                </strong>
                <p>
                  {
                    importPreview.members.filter(
                      (member) => member.status === "subscribed",
                    ).length
                  }{" "}
                  eligible in file · existing opt-outs still apply
                </p>
                {importPreview.errors.slice(0, 5).map((issue) => (
                  <p className="danger-text" key={issue}>
                    {issue}
                  </p>
                ))}
                {importPreview.warnings.slice(0, 3).map((issue) => (
                  <p key={issue}>{issue}</p>
                ))}
                {(importPreview.errors.length > 5 ||
                  importPreview.warnings.length > 3) && (
                  <p>Additional rows need review.</p>
                )}
              </div>
            )}
            <div className="modal-actions">
              <button
                className="button secondary"
                onClick={() => setImportOpen(false)}
              >
                Cancel
              </button>
              {importPreview ? (
                <button
                  className="button primary"
                  disabled={
                    busy ||
                    Boolean(importPreview.errors.length) ||
                    !importPreview.members.length
                  }
                  onClick={() => void commitImport()}
                >
                  <Check size={16} />
                  Confirm import
                </button>
              ) : (
                <button
                  className="button primary"
                  disabled={busy || !csv.trim()}
                  onClick={() => void previewImport()}
                >
                  <Search size={16} />
                  Preview import
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {review && (
        <Modal
          title="Email review"
          error={error}
          onClose={() => setReview(undefined)}
        >
          <div className="modal-body">
            <div className="review-summary">
              <span className="metric-icon teal">
                <Users size={22} />
              </span>
              <div>
                <strong>{review.eligible} eligible recipients</strong>
                <span>
                  {state.imported
                    ? "From your directory"
                    : "Sample contacts only"}
                </span>
              </div>
            </div>
            <div
              className={`review-check ${review.issues.length ? "has-errors" : ""}`}
            >
              {review.issues.length ? (
                <CircleAlert size={19} />
              ) : (
                <CheckCircle2 size={19} />
              )}
              <span>
                {review.issues.length
                  ? `${review.issues.length} merge-tag issues`
                  : "Merge-tag checks passed"}
              </span>
            </div>
            {review.issues.slice(0, 5).map((issue, index) => (
              <div key={index} className="review-issue">
                <strong>{issue.email}</strong>
                <span>{issue.error}</span>
              </div>
            ))}
            <div className="alert warning">
              <ShieldCheck size={20} />
              <span>
                No email will be sent. Live sending, scheduling, and public
                unsubscribe support are not enabled.
              </span>
            </div>
            <div className="modal-actions">
              <button
                className="button secondary"
                onClick={() => setReview(undefined)}
              >
                <ArrowLeft size={15} />
                Back to message
              </button>
              <button
                className="button primary"
                disabled={busy}
                onClick={() => void saveDraft()}
              >
                <Check size={16} />
                Save draft
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
