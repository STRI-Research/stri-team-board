"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Voice dictation with the browser's own speech recognition (the Planner's
 * VoiceDictateButton). Words show as they're heard; each settled phrase is
 * added to the text. Best in Chrome and Edge; elsewhere it says so.
 */

interface SRResult { isFinal: boolean; 0: { transcript: string } }
interface SREvent { resultIndex: number; results: SRResult[] }
interface SRLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SREvent) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: ((ev: Event) => void) | null;
  start(): void;
  stop(): void;
}
type SRCtor = new () => SRLike;
const recogniser = (): SRCtor | undefined => {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

export function Dictate({ onText, disabled }: { onText(chunk: string): void; disabled?: boolean }) {
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);
  const rec = useRef<SRLike | null>(null);
  const want = useRef(false);
  const add = useRef(onText);
  add.current = onText;

  useEffect(() => { setSupported(!!recogniser()); }, []);
  useEffect(() => () => { want.current = false; try { rec.current?.stop(); } catch { /* gone */ } }, []);

  function start() {
    const Ctor = recogniser();
    if (!Ctor) return;
    const r = new Ctor();
    r.continuous = true;
    r.interimResults = true;
    r.lang = "en-GB";
    r.onresult = (ev) => {
      let now = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        if (res.isFinal) { const t = res[0].transcript.trim(); if (t) add.current(t); } else now += res[0].transcript;
      }
      setHeard(now.trim());
    };
    r.onerror = (ev) => {
      setProblem(ev.error === "not-allowed" ? "The microphone isn't allowed for this page." : ev.error);
      if (ev.error === "not-allowed" || ev.error === "audio-capture") { want.current = false; setListening(false); }
    };
    // Some browsers stop after a silence; carry on while the button says so.
    r.onend = () => { if (want.current) { try { r.start(); } catch { /* transient */ } } else setHeard(""); };
    try {
      r.start();
      rec.current = r;
      want.current = true;
      setListening(true);
      setProblem(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Couldn't start listening");
    }
  }
  function stop() {
    want.current = false;
    setListening(false);
    setHeard("");
    try { rec.current?.stop(); } catch { /* gone */ }
    rec.current = null;
  }

  if (!supported) {
    return <button type="button" className="tb-mini" disabled title="Voice dictation isn't supported in this browser (try Chrome or Edge)">🎙 n/a</button>;
  }
  return (
    <span className="tb-dictate">
      <button type="button" className="tb-mini" data-on={listening || undefined} disabled={disabled} onClick={listening ? stop : start}
        title={listening ? "Stop dictating" : "Dictate notes"}>
        {listening ? "■ Stop" : "🎙 Dictate"}
      </button>
      {listening && heard && <span className="tb-quiet tb-heard">{heard}</span>}
      {problem && <span className="tb-quiet">{problem}</span>}
    </span>
  );
}
