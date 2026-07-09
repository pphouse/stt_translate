"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TranslatorSession } from "./lib/recognizer";

const MAX_LINES = 30;

export default function Home() {
  const [mode, setMode] = useState("system"); // "system" | "mic"
  const [status, setStatus] = useState("idle"); // idle | connecting | running
  const [interimJa, setInterimJa] = useState("");
  const [lines, setLines] = useState([]); // { id, ja, en }
  const [error, setError] = useState("");
  const [fontSize, setFontSize] = useState(34);
  const [pipActive, setPipActive] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);

  const sessionRef = useRef(null);
  const seqRef = useRef(0);
  const pipWindowRef = useRef(null);
  const pipElRef = useRef(null);
  const linesEndRef = useRef(null);

  useEffect(() => {
    setPipSupported(
      typeof window !== "undefined" && "documentPictureInPicture" in window
    );
  }, []);

  useEffect(() => {
    linesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lines, interimJa]);

  const latestEn = lines.length ? lines[lines.length - 1].en : "";

  // オーバーレイ(PiP)の字幕を更新
  const paintOverlay = useCallback((enText, jaText) => {
    const el = pipElRef.current;
    if (!el) return;
    el.querySelector("[data-en]").textContent = enText || "…";
    const jaEl = el.querySelector("[data-ja]");
    if (jaEl) jaEl.textContent = jaText || "";
  }, []);

  useEffect(() => {
    paintOverlay(latestEn, interimJa);
  }, [latestEn, interimJa, paintOverlay]);

  useEffect(() => {
    if (pipElRef.current) {
      pipElRef.current.querySelector("[data-en]").style.fontSize = `${fontSize}px`;
    }
  }, [fontSize]);

  const translate = useCallback(async (id, jaText) => {
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: jaText, source: "ja", target: "en" }),
      });
      const data = await res.json();
      const en = data.translation || (data.error ? `⚠ ${data.error}` : "");
      setLines((prev) =>
        prev.map((l) => (l.id === id ? { ...l, en } : l))
      );
    } catch (err) {
      setLines((prev) =>
        prev.map((l) => (l.id === id ? { ...l, en: "⚠ 翻訳エラー" } : l))
      );
    }
  }, []);

  const handleFinal = useCallback(
    (jaText) => {
      const id = ++seqRef.current;
      setInterimJa("");
      setLines((prev) => {
        const next = [...prev, { id, ja: jaText, en: "" }];
        return next.slice(-MAX_LINES);
      });
      translate(id, jaText);
    },
    [translate]
  );

  const start = useCallback(async () => {
    setError("");
    const session = new TranslatorSession({
      mode,
      onInterim: (t) => setInterimJa(t),
      onFinal: handleFinal,
      onError: (err) => setError(String(err.message || err)),
      onStatus: (s, reason) => {
        setStatus(s);
        if (s === "idle" && reason) setError(reason);
      },
    });
    sessionRef.current = session;
    try {
      await session.start();
    } catch (err) {
      setError(String(err.message || err));
      setStatus("idle");
      sessionRef.current = null;
    }
  }, [mode, handleFinal]);

  const stop = useCallback(async () => {
    await sessionRef.current?.stop();
    sessionRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      sessionRef.current?.stop();
    };
  }, []);

  // Document Picture-in-Picture で最前面オーバーレイを開く
  const openOverlay = useCallback(async () => {
    if (!("documentPictureInPicture" in window)) {
      setError("このブラウザは Document Picture-in-Picture 非対応です (Chrome/Edge デスクトップが必要)");
      return;
    }
    try {
      const pipWindow = await window.documentPictureInPicture.requestWindow({
        width: 720,
        height: 200,
      });
      pipWindowRef.current = pipWindow;

      const style = pipWindow.document.createElement("style");
      style.textContent = `
        * { box-sizing: border-box; }
        html, body { margin: 0; height: 100%; }
        body {
          background: rgba(8, 10, 15, 0.82);
          color: #fff;
          font-family: system-ui, -apple-system, 'Segoe UI', 'Noto Sans JP', sans-serif;
          display: flex; align-items: center; justify-content: center;
          padding: 16px; text-align: center;
        }
        .wrap { width: 100%; }
        [data-en] {
          font-size: ${fontSize}px; font-weight: 700; line-height: 1.25;
          text-shadow: 0 2px 8px rgba(0,0,0,0.9);
        }
        [data-ja] {
          margin-top: 8px; font-size: 15px; color: #9fb3d1; opacity: 0.9;
          text-shadow: 0 1px 4px rgba(0,0,0,0.9);
        }
      `;
      pipWindow.document.head.appendChild(style);

      const wrap = pipWindow.document.createElement("div");
      wrap.className = "wrap";
      wrap.innerHTML = `<div data-en>…</div><div data-ja></div>`;
      pipWindow.document.body.appendChild(wrap);
      pipElRef.current = wrap;

      paintOverlay(latestEn, interimJa);
      setPipActive(true);

      pipWindow.addEventListener("pagehide", () => {
        pipElRef.current = null;
        pipWindowRef.current = null;
        setPipActive(false);
      });
    } catch (err) {
      setError("オーバーレイを開けませんでした: " + String(err.message || err));
    }
  }, [fontSize, latestEn, interimJa, paintOverlay]);

  const closeOverlay = useCallback(() => {
    pipWindowRef.current?.close();
    pipElRef.current = null;
    pipWindowRef.current = null;
    setPipActive(false);
  }, []);

  const running = status === "running";
  const connecting = status === "connecting";

  return (
    <main style={styles.main}>
      <div style={styles.card}>
        <h1 style={styles.title}>🎙️ STT 同時翻訳オーバーレイ</h1>
        <p style={styles.sub}>
          PC音声を Azure で日本語認識 → Cerebras で英訳 → 字幕を最前面表示
        </p>

        <div style={styles.row}>
          <span style={styles.label}>音声ソース</span>
          <div style={styles.segment}>
            <button
              onClick={() => setMode("system")}
              disabled={running || connecting}
              style={mode === "system" ? styles.segOn : styles.segOff}
            >
              システム/タブ音声
            </button>
            <button
              onClick={() => setMode("mic")}
              disabled={running || connecting}
              style={mode === "mic" ? styles.segOn : styles.segOff}
            >
              マイク
            </button>
          </div>
        </div>

        <div style={styles.row}>
          <span style={styles.label}>字幕サイズ</span>
          <input
            type="range"
            min="20"
            max="72"
            value={fontSize}
            onChange={(e) => setFontSize(Number(e.target.value))}
            style={{ flex: 1 }}
          />
          <span style={{ width: 44, textAlign: "right" }}>{fontSize}px</span>
        </div>

        <div style={styles.controls}>
          {!running && !connecting && (
            <button onClick={start} style={styles.primary}>
              ▶ 開始
            </button>
          )}
          {(running || connecting) && (
            <button onClick={stop} style={styles.danger}>
              ■ 停止
            </button>
          )}
          {connecting && <span style={styles.hint}>接続中…</span>}
          {running &&
            (pipActive ? (
              <button onClick={closeOverlay} style={styles.secondary}>
                オーバーレイを閉じる
              </button>
            ) : (
              <button
                onClick={openOverlay}
                style={styles.secondary}
                disabled={!pipSupported}
                title={
                  pipSupported
                    ? ""
                    : "Chrome/Edge デスクトップで利用できます"
                }
              >
                🪟 オーバーレイ表示
              </button>
            ))}
        </div>

        {mode === "system" && !running && (
          <p style={styles.note}>
            ※ 開始後の共有ダイアログで対象のタブ/画面を選び、
            <b>「タブの音声も共有」</b>を必ず有効にしてください。
          </p>
        )}
        {!pipSupported && (
          <p style={styles.note}>
            ※ オーバーレイ(最前面表示)は Chrome / Edge デスクトップのみ対応です。
          </p>
        )}
        {error && <p style={styles.error}>⚠ {error}</p>}

        <div style={styles.livePane}>
          <div style={styles.liveEn}>{latestEn || "—"}</div>
          <div style={styles.liveJa}>
            {interimJa ? (
              <span style={{ opacity: 0.7 }}>{interimJa}</span>
            ) : lines.length ? (
              lines[lines.length - 1].ja
            ) : (
              "認識待機中…"
            )}
          </div>
        </div>

        <div style={styles.history}>
          {lines.map((l) => (
            <div key={l.id} style={styles.histItem}>
              <div style={styles.histEn}>{l.en || "…"}</div>
              <div style={styles.histJa}>{l.ja}</div>
            </div>
          ))}
          <div ref={linesEndRef} />
        </div>
      </div>
    </main>
  );
}

const styles = {
  main: {
    minHeight: "100vh",
    display: "flex",
    justifyContent: "center",
    padding: "32px 16px",
  },
  card: {
    width: "100%",
    maxWidth: 760,
    background: "#12161f",
    border: "1px solid #212838",
    borderRadius: 16,
    padding: 24,
    boxShadow: "0 12px 40px rgba(0,0,0,0.4)",
  },
  title: { margin: "0 0 4px", fontSize: 24 },
  sub: { margin: "0 0 20px", color: "#8ea0bd", fontSize: 14 },
  row: { display: "flex", alignItems: "center", gap: 12, marginBottom: 14 },
  label: { width: 92, color: "#9fb0cc", fontSize: 14 },
  segment: {
    display: "inline-flex",
    background: "#0c1017",
    borderRadius: 10,
    padding: 4,
    gap: 4,
  },
  segOn: {
    padding: "8px 14px",
    borderRadius: 8,
    border: "none",
    background: "#2f6bff",
    color: "#fff",
    cursor: "pointer",
    fontSize: 14,
  },
  segOff: {
    padding: "8px 14px",
    borderRadius: 8,
    border: "none",
    background: "transparent",
    color: "#9fb0cc",
    cursor: "pointer",
    fontSize: 14,
  },
  controls: { display: "flex", alignItems: "center", gap: 12, marginTop: 8 },
  primary: {
    padding: "12px 24px",
    borderRadius: 10,
    border: "none",
    background: "#2f6bff",
    color: "#fff",
    fontSize: 16,
    fontWeight: 700,
    cursor: "pointer",
  },
  danger: {
    padding: "12px 24px",
    borderRadius: 10,
    border: "none",
    background: "#e0464f",
    color: "#fff",
    fontSize: 16,
    fontWeight: 700,
    cursor: "pointer",
  },
  secondary: {
    padding: "12px 18px",
    borderRadius: 10,
    border: "1px solid #33405a",
    background: "transparent",
    color: "#cfe0ff",
    fontSize: 15,
    cursor: "pointer",
  },
  hint: { color: "#8ea0bd" },
  note: { color: "#c8a76a", fontSize: 13, marginTop: 12 },
  error: { color: "#ff8a8a", fontSize: 14, marginTop: 12 },
  livePane: {
    marginTop: 20,
    padding: 20,
    borderRadius: 12,
    background: "#0b1017",
    border: "1px solid #1c2434",
    minHeight: 96,
  },
  liveEn: { fontSize: 26, fontWeight: 700, lineHeight: 1.3 },
  liveJa: { marginTop: 8, color: "#8ea0bd", fontSize: 15 },
  history: {
    marginTop: 16,
    maxHeight: 260,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  histItem: {
    padding: "10px 12px",
    borderRadius: 8,
    background: "#0d121b",
    border: "1px solid #19212f",
  },
  histEn: { fontSize: 16, fontWeight: 600 },
  histJa: { marginTop: 2, color: "#7c8db0", fontSize: 13 },
};
