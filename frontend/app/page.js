"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import "./globals.css";

const API = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000/api/v1";

const FIELD_DEFS = [
  { key: "brand", label: "Brand" },
  { key: "category", label: "Category" },
  { key: "color", label: "Color" },
  { key: "model", label: "Model" },
];

function confidenceLabel(conf) {
  if (conf == null) return "Unknown confidence";
  if (conf >= 0.85) return "High confidence";
  if (conf >= 0.6) return "Medium confidence";
  return "Low confidence";
}

function pctLabel(pct) {
  if (pct == null) return { word: "Not available", cls: "na" };
  if (pct >= 85) return { word: "Excellent", cls: "" };
  if (pct >= 65) return { word: "Good", cls: "" };
  if (pct >= 45) return { word: "Fair", cls: "mid" };
  return { word: "Poor", cls: "low" };
}

const DECISION_INFO = {
  APPROVE: { tone: "approve", title: "PASS — Ready for publication", sub: "All critical checks cleared. Image meets marketplace standards." },
  REVIEW: { tone: "review", title: "NEEDS REVIEW", sub: "Evidence was inconclusive. A human reviewer should confirm this listing." },
  REJECT: { tone: "reject", title: "FAIL — Do not publish", sub: "Listing attributes conflict with what the images show." },
};

export default function Home() {
  const [tab, setTab] = useState("analysis");
  const [showForm, setShowForm] = useState(true);

  const [form, setForm] = useState({ title: "", description: "", brand: "", category: "", color: "", model: "", sku: "" });
  const [images, setImages] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef(null);

  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState(null);

  const [reviews, setReviews] = useState([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);

  useEffect(() => {
    fetch(`${API}/system-status`).then((r) => r.json()).then(setStatus).catch(() => setStatus(null));
    loadReviews();
  }, []);

  useEffect(() => {
    const urls = images.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [images]);

  function loadReviews() {
    setReviewsLoading(true);
    fetch(`${API}/reviews`)
      .then((r) => r.json())
      .then(setReviews)
      .catch(() => setReviews([]))
      .finally(() => setReviewsLoading(false));
  }

  function update(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  function addFiles(fileList) {
    const incoming = Array.from(fileList || []).filter((f) => f.type.startsWith("image/"));
    setImages((prev) => [...prev, ...incoming].slice(0, 8));
  }

  function removeImage(idx) {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  }

  function startNewAnalysis() {
    setResult(null);
    setError("");
    setImages([]);
    setForm({ title: "", description: "", brand: "", category: "", color: "", model: "", sku: "" });
    setShowForm(true);
    setTab("analysis");
  }

  async function runVerify() {
    setError("");
    if (!form.title.trim()) return setError("Give the listing a title before running verification.");
    if (!images.length) return setError("Upload at least one product photo.");
    setLoading(true);
    const body = new FormData();
    Object.entries(form).forEach(([k, v]) => body.append(k, v));
    images.forEach((img) => body.append("images", img));
    try {
      const r = await fetch(`${API}/verify`, { method: "POST", body });
      if (!r.ok) throw new Error(await r.text());
      const data = await r.json();
      setResult(data);
      setShowForm(false);
      loadReviews();
    } catch (e) {
      setError(String(e.message || e).slice(0, 400));
    } finally {
      setLoading(false);
    }
  }

  async function submitReview(decision) {
    if (!result) return;
    await fetch(`${API}/reviews/${result.review_id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reviewer_note: note }),
    });
    setResult({ ...result, decision, human_review_required: false });
    loadReviews();
  }

  async function viewReview(id) {
    const r = await fetch(`${API}/reviews/${id}`);
    if (!r.ok) return;
    const data = await r.json();
    setImages([]);
    setResult(data);
    setShowForm(false);
    setTab("analysis");
  }

  const stats = useMemo(() => {
    const total = reviews.length;
    const approved = reviews.filter((r) => r.decision === "APPROVE").length;
    const needsReview = reviews.filter((r) => r.human_review_required).length;
    const avgScore = total ? (reviews.reduce((s, r) => s + (r.correctness_score || 0), 0) / total).toFixed(1) : "—";
    const passRate = total ? Math.round((approved / total) * 100) : null;
    return { total, needsReview, avgScore, passRate };
  }, [reviews]);

  return (
    <div className="app-shell">
      <Sidebar tab={tab} setTab={setTab} onNewAnalysis={startNewAnalysis} />
      <main className="main">
        {status && !status.gemini_configured && (
          <div className="banner-warn">
            <span>&#9888;&#65039;</span>
            <span>
              No Gemini key configured on the backend — attributes will read <b>UNKNOWN</b>. Add{" "}
              <code>GOOGLE_API_KEY</code> to <code>backend/.env</code> and restart.
            </span>
          </div>
        )}

        {tab === "dashboard" && <Dashboard stats={stats} reviews={reviews} loading={reviewsLoading} onView={viewReview} onNew={startNewAnalysis} />}

        {tab === "analysis" && (
          <div>
            <div className="page-head">
              <h1>Analysis</h1>
              <p>Verify a listing's images against its claimed attributes.</p>
            </div>
            {showForm || !result ? (
              <IntakeForm
                form={form} update={update} images={images} previews={previews}
                addFiles={addFiles} removeImage={removeImage}
                dragActive={dragActive} setDragActive={setDragActive}
                fileInputRef={fileInputRef} onSubmit={runVerify} loading={loading} error={error}
              />
            ) : (
              <ReportCard result={result} previewImage={previews[0]} note={note} setNote={setNote} onReview={submitReview} onNewAnalysis={startNewAnalysis} />
            )}
          </div>
        )}

        {tab === "archive" && <Archive reviews={reviews} loading={reviewsLoading} onView={viewReview} />}
        {tab === "support" && <Placeholder title="Support" text="Questions about how VISTA scores a listing? Open the evidence drawers on any analysis for the full reasoning trail." />}
        {tab === "settings" && <Placeholder title="Settings" text="Thresholds, models and RAG sources are configured via backend/.env — see APPROVE_THRESHOLD, REVIEW_THRESHOLD and GEMINI_VLM_MODEL." />}
      </main>
    </div>
  );
}

function Sidebar({ tab, setTab, onNewAnalysis }) {
  const items = [
    { key: "dashboard", label: "Dashboard", icon: "▦" },
    { key: "analysis", label: "Analysis", icon: "◎" },
    { key: "archive", label: "Archive", icon: "▤" },
  ];
  const bottom = [
    { key: "support", label: "Support", icon: "?" },
    { key: "settings", label: "Settings", icon: "⚙" },
  ];
  return (
    <aside className="sidebar">
      <div className="sb-brand">
        <div className="mark">V</div>
        <span>VISTA</span>
      </div>
      <nav className="sb-nav">
        {items.map((it) => (
          <button key={it.key} className={`sb-item ${tab === it.key ? "active" : ""}`} onClick={() => setTab(it.key)}>
            <span className="ic">{it.icon}</span>{it.label}
          </button>
        ))}
      </nav>
      <button className="sb-new" onClick={onNewAnalysis}>+ New Analysis</button>
      <div className="sb-bottom">
        {bottom.map((it) => (
          <button key={it.key} className={`sb-item ${tab === it.key ? "active" : ""}`} onClick={() => setTab(it.key)}>
            <span className="ic">{it.icon}</span>{it.label}
          </button>
        ))}
      </div>
    </aside>
  );
}

function Dashboard({ stats, reviews, loading, onView, onNew }) {
  return (
    <div>
      <div className="page-head">
        <h1>Dashboard</h1>
        <p>Live totals computed from your verification history.</p>
      </div>
      <div className="stat-grid">
        <div className="card stat-card">
          <div className="stat-label">Total analyzed</div>
          <div className="stat-value">{stats.total}</div>
        </div>
        <div className="card stat-card">
          <div className="stat-label">Pass rate</div>
          <div className="stat-value">{stats.passRate == null ? "—" : `${stats.passRate}%`}</div>
          <div className="stat-sub">Share of listings approved</div>
        </div>
        <div className="card stat-card">
          <div className="stat-label">Avg. correctness score</div>
          <div className="stat-value">{stats.avgScore}</div>
        </div>
        <div className="card stat-card">
          <div className="stat-label">Awaiting human review</div>
          <div className="stat-value">{stats.needsReview}</div>
        </div>
      </div>
      <div className="card">
        <div className="qc-head"><h3>Recent analyses</h3></div>
        {loading ? (
          <div className="placeholder-card">Loading…</div>
        ) : reviews.length === 0 ? (
          <div className="placeholder-card">No analyses yet. <button className="link-btn" onClick={onNew}>Run your first one</button>.</div>
        ) : (
          <ReviewTable reviews={reviews.slice(0, 6)} onView={onView} />
        )}
      </div>
    </div>
  );
}

function Archive({ reviews, loading, onView }) {
  return (
    <div>
      <div className="page-head">
        <h1>Archive</h1>
        <p>Every listing that has been run through verification.</p>
      </div>
      <div className="card">
        {loading ? (
          <div className="placeholder-card">Loading…</div>
        ) : reviews.length === 0 ? (
          <div className="placeholder-card">Nothing here yet.</div>
        ) : (
          <ReviewTable reviews={reviews} onView={onView} />
        )}
      </div>
    </div>
  );
}

function ReviewTable({ reviews, onView }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr><th>Listing</th><th>Decision</th><th>Score</th><th>Confidence</th><th>Date</th><th></th></tr>
        </thead>
        <tbody>
          {reviews.map((r) => (
            <tr key={r.id}>
              <td>{r.title}</td>
              <td><DecisionPill decision={r.decision} /></td>
              <td>{r.correctness_score}</td>
              <td>{Math.round((r.confidence || 0) * 100)}%</td>
              <td>{new Date(r.created_at).toLocaleDateString()}</td>
              <td><button className="link-btn" onClick={() => onView(r.id)}>View</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DecisionPill({ decision }) {
  const info = DECISION_INFO[decision] || DECISION_INFO.REVIEW;
  const label = decision === "APPROVE" ? "Approved" : decision === "REJECT" ? "Rejected" : "Review";
  return <span className={`pill ${info.tone}`}>{label}</span>;
}

function Placeholder({ title, text }) {
  return (
    <div>
      <div className="page-head"><h1>{title}</h1></div>
      <div className="card placeholder-card">{text}</div>
    </div>
  );
}

function IntakeForm({ form, update, images, previews, addFiles, removeImage, dragActive, setDragActive, fileInputRef, onSubmit, loading, error }) {
  return (
    <div className="card form-card">
      <label className="flabel">Title</label>
      <input className="field" name="title" value={form.title} onChange={update} placeholder="e.g. Premium Leather Jacket" />
      <div className="field-row2">
        {FIELD_DEFS.map((f) => (
          <div key={f.key}>
            <label className="flabel">{f.label}</label>
            <input className="field" name={f.key} value={form[f.key]} onChange={update} />
          </div>
        ))}
      </div>
      <label className="flabel">Description</label>
      <textarea className="field" name="description" value={form.description} onChange={update} placeholder="Seller-provided description, specs, condition..." />

      <label className="flabel">Product photos ({images.length}/8)</label>
      <div
        className={`dropzone ${dragActive ? "active" : ""}`}
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => { e.preventDefault(); setDragActive(false); addFiles(e.dataTransfer.files); }}
      >
        <p className="dz-title">Drop images here or click to browse</p>
        <p>JPG or PNG, up to 8 photos</p>
        <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={(e) => addFiles(e.target.files)} />
      </div>
      {previews.length > 0 && (
        <div className="thumbs">
          {previews.map((src, i) => (
            <div className="thumb" key={i}>
              <img src={src} alt={`upload ${i + 1}`} />
              <button type="button" onClick={() => removeImage(i)}>&times;</button>
            </div>
          ))}
        </div>
      )}
      {error && <div className="banner-warn" style={{ marginTop: 14 }}><span>&#9888;&#65039;</span><span>{error}</span></div>}
      <button className="btn-primary" onClick={onSubmit} disabled={loading}>
        {loading && <span className="spinner" />}
        {loading ? "Running verification…" : "Run verification"}
      </button>
    </div>
  );
}

function ReportCard({ result, previewImage, note, setNote, onReview, onNewAnalysis }) {
  const tone = result.decision === "APPROVE" ? "approve" : result.decision === "REJECT" ? "reject" : "review";
  const ringColor = tone === "approve" ? "var(--green)" : tone === "reject" ? "var(--red)" : "var(--amber)";
  const score = Math.max(0, Math.min(100, result.correctness_score));
  const c = 2 * Math.PI * 42;
  const dash = `${(score / 100) * c} ${c}`;
  const banner = DECISION_INFO[result.decision] || DECISION_INFO.REVIEW;
  const textMatch = pctLabel(result.text_image_match_pct);
  const imgQuality = pctLabel(result.image_quality_pct);
  const checks = result.quality_checks || [];
  const passedCount = checks.filter((c) => c.passed).length;

  return (
    <div className="card">
      <div className="report-top">
        <div className="thumb-lg">
          {previewImage ? <img src={previewImage} alt="product" /> : <div style={{ display: "grid", placeItems: "center", height: "100%", color: "var(--ink-soft)", fontSize: 12 }}>No preview</div>}
        </div>
        <div className="report-mid">
          <div className="report-tags">
            <span className="tag-id">ID: RVW-{result.review_id}</span>
            <span className="pill approve" style={{ background: "var(--gray-soft)", color: "var(--ink-soft)" }}>Analyzed</span>
          </div>
          <h2>{result.listing?.title}</h2>
          {result.listing?.description && <p className="desc">{result.listing.description}</p>}
          <div>
            {result.attributes.map((a, i) => {
              const cls = a.status === "MATCH" ? "match" : a.status === "MISMATCH" ? "mismatch" : "unknown";
              const icon = a.status === "MATCH" ? "✓" : a.status === "MISMATCH" ? "✕" : "?";
              return (
                <span className={`chip ${cls}`} key={i}>
                  {icon} {a.attribute}: {a.detected || a.expected || "—"}
                </span>
              );
            })}
          </div>
        </div>
        <div className="report-right">
          <div className="r-label">Overall Correctness</div>
          <div className="ring-wrap">
            <svg viewBox="0 0 100 100">
              <circle className="ring-track" cx="50" cy="50" r="42" />
              <circle className="ring-value" cx="50" cy="50" r="42" stroke={ringColor} strokeDasharray={dash} />
            </svg>
            <div className="ring-num">{Math.round(score)}</div>
          </div>
          <div className="conf-pill"><span className={`pill ${tone}`}>{confidenceLabel(result.confidence)}</span></div>
        </div>
      </div>

      <div className="mid-grid">
        <div className="metric-card">
          <div className="m-icon">⇄</div>
          <div className="m-label">Text-Image Match</div>
          <div className="m-value">{result.text_image_match_pct == null ? "—" : `${Math.round(result.text_image_match_pct)}%`}</div>
          <div className={`m-sub ${textMatch.cls}`}>{textMatch.word}</div>
        </div>
        <div className="metric-card">
          <div className="m-icon">▣</div>
          <div className="m-label">Image Quality</div>
          <div className="m-value">{result.image_quality_pct == null ? "—" : `${Math.round(result.image_quality_pct)}%`}</div>
          <div className={`m-sub ${imgQuality.cls}`}>{imgQuality.word}</div>
        </div>
      </div>

      <div className="quote-box">
        <p>&ldquo;{result.explanation}&rdquo;</p>
        <div className="quote-attr">🤖 Automated Analyst</div>
      </div>

      <div className="qc-card">
        <div className="qc-head">
          <h3>Quality Checks</h3>
          <span className="qc-frac">{passedCount}/{checks.length} Passed</span>
        </div>
        {checks.length === 0 ? (
          <div className="qc-empty">No quality metrics were computed for this image.</div>
        ) : (
          checks.map((c, i) => (
            <div className="qc-row" key={i}>
              <span className={`qc-check ${c.passed ? "pass" : "fail"}`}>{c.passed ? "✓" : "✕"}</span>
              <div>
                <div className="qc-label">{c.label}</div>
                <div className="qc-detail">{c.detail}</div>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="attr-table">
        {result.attributes.map((a, i) => (
          <div className="attr-row-line" key={i}>
            <span className="a-name">{a.attribute}</span>
            <span className="a-vals">listing: {a.expected || "—"} · image: {a.detected || "—"}</span>
          </div>
        ))}
      </div>

      <div className="evidence-wrap">
        <details className="drawer">
          <summary>Gemini vision analysis ({result.image_analysis.length})</summary>
          <div className="drawer-body">
            {result.image_analysis.map((a, i) => <pre className="raw" key={i}>{JSON.stringify(a, null, 2)}</pre>)}
          </div>
        </details>
        <details className="drawer">
          <summary>OCR text on images</summary>
          <div className="drawer-body">{result.ocr_text.flat().length ? result.ocr_text.flat().join(", ") : "No text detected."}</div>
        </details>
        <details className="drawer">
          <summary>Trusted product evidence ({result.product_evidence.length})</summary>
          <div className="drawer-body">
            {result.product_evidence.length ? result.product_evidence.map((e, i) => <div key={i}><b>{e.source}:</b> {e.text}</div>) : "None retrieved."}
          </div>
        </details>
        <details className="drawer">
          <summary>Marketplace policy evidence ({result.policy_evidence.length})</summary>
          <div className="drawer-body">
            {result.policy_evidence.length ? result.policy_evidence.map((e, i) => <div key={i}><b>{e.source}:</b> {e.text}</div>) : "None retrieved."}
          </div>
        </details>
      </div>

      {result.human_review_required && (
        <div className="review-note">
          <label className="flabel">Reviewer note (optional)</label>
          <textarea className="field" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      )}

      <div className={`decision-banner ${banner.tone}`}>
        <div className="db-text">
          <b>{banner.title}</b>
          <span>{banner.sub}</span>
        </div>
        <div className="db-actions">
          {result.human_review_required ? (
            <>
              <button className="btn-solid red" onClick={() => onReview("REJECT")}>Reject listing</button>
              <button className="btn-solid green" onClick={() => onReview("APPROVE")}>Approve listing</button>
            </>
          ) : (
            <button className="btn-ghost" onClick={onNewAnalysis}>New analysis</button>
          )}
        </div>
      </div>
    </div>
  );
}
