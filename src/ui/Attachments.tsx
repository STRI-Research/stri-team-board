"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ATTACH_ACCEPT, MAX_ATTACHMENT_BYTES, type Attachment, type UploadLink } from "../extras";
import type { BoardExtras } from "../extras-client";
import { shrinkPhoto } from "./shrink";

/**
 * A job's attachments in its panel (the Planner's): photos, PDFs and Office
 * files, uploaded here, from the camera, or from a phone through a QR code
 * that lets anyone holding it add photos to this job for 15 minutes.
 */
export function Attachments({ extras, jobId, canChange }: { extras: BoardExtras; jobId: string; canChange: boolean }) {
  const [items, setItems] = useState<Attachment[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState(false);
  const file = useRef<HTMLInputElement | null>(null);
  const camera = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try { setItems(await extras.attachments(jobId)); } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); }
  }, [extras, jobId]);
  useEffect(() => { void load(); }, [load]);
  // While the QR is up, photos from the phone appear within a few seconds.
  useEffect(() => {
    if (!qr) return;
    const t = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(t);
  }, [qr, load]);

  async function upload(picked: File | undefined) {
    if (!picked) return;
    const f = await shrinkPhoto(picked);
    if (f.size > MAX_ATTACHMENT_BYTES) { setProblem("File exceeds 4 MB limit"); return; }
    setBusy(true);
    setProblem(null);
    try {
      const a = await extras.attach(jobId, f, f.name.slice(0, 200));
      setItems((l) => [a, ...(l ?? [])]);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function remove(a: Attachment) {
    if (!window.confirm(`Remove "${a.title}" from this job?`)) return;
    try { await extras.detach(jobId, a.id); setItems((l) => (l ?? []).filter((x) => x.id !== a.id)); } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <div className="tb-field tba">
      <span>Attachments{items ? ` (${items.length})` : ""}</span>
      {problem && <p className="tb-error" role="alert">{problem}</p>}
      {items && !items.length && <p className="tb-quiet">No attachments yet.</p>}
      {items && items.length > 0 && (
        <ul className="tba-list">
          {items.map((a) => (
            <li key={a.id}>
              <span aria-hidden>{a.mimeType?.startsWith("image/") ? "🖼" : "📎"}</span>
              <a href={a.href} target="_blank" rel="noreferrer">{a.title}</a>
              {canChange && <button type="button" className="tba-x" title="Remove attachment" aria-label={`Remove ${a.title}`} onClick={() => remove(a)}>×</button>}
            </li>
          ))}
        </ul>
      )}
      {canChange && (
        <div className="tba-tools">
          <input ref={file} type="file" hidden accept={ATTACH_ACCEPT} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
          <input ref={camera} type="file" hidden accept="image/*" capture="environment" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
          <button type="button" disabled={busy} onClick={() => file.current?.click()}>{busy ? "Uploading…" : "Upload"}</button>
          <button type="button" disabled={busy} onClick={() => camera.current?.click()}>Camera</button>
          <button type="button" title="Show a QR code your team can scan to take a photo on their phone" onClick={() => setQr(true)}>Phone QR</button>
          <span className="tb-quiet">Photos, PDFs, Word and Excel up to 4 MB.</span>
        </div>
      )}
      {qr && <PhoneQr extras={extras} jobId={jobId} onClose={() => setQr(false)} />}
    </div>
  );
}

function PhoneQr({ extras, jobId, onClose }: { extras: BoardExtras; jobId: string; onClose(): void }) {
  const [link, setLink] = useState<UploadLink | null>(null);
  const [left, setLeft] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const mint = useCallback(async () => {
    setLink(null);
    setProblem(null);
    try { setLink(await extras.uploadLink(jobId)); } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); }
  }, [extras, jobId]);
  useEffect(() => { void mint(); }, [mint]);
  useEffect(() => {
    if (!link) return;
    const tick = () => setLeft(Math.max(0, Math.round((Date.parse(link.expiresAt) - Date.now()) / 1000)));
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [link]);
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <div className="tb-panel-backdrop tb-dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tb-panel tb-dialog tba-qr" role="dialog" aria-modal="true" aria-label="Phone QR">
        <header className="tb-panel-head">
          <h2>Phone QR: add a photo to this job</h2>
          <button type="button" className="tb-panel-x" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="tb-panel-body">
          <p className="tb-quiet">Scan with any phone camera. Every photo taken is attached to this job, and appears here within a few seconds.</p>
          {problem && <p className="tb-error" role="alert">{problem}</p>}
          {!link && !problem && <p className="tb-quiet">Generating QR…</p>}
          {link && left > 0 && (
            <>
              <img className="tba-qr-img" src={extras.qrSrc(link.url)} alt="QR code for the phone upload page" width={240} height={240} />
              <p className="tba-qr-time" data-low={left < 60 || undefined}>Expires in {mmss}</p>
              <p className="tba-qr-url"><code>{link.url}</code></p>
            </>
          )}
          {link && left === 0 && (
            <div>
              <p>QR expired. Generate a fresh one to keep uploading.</p>
              <button type="button" className="tb-primary" onClick={mint}>New QR</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
