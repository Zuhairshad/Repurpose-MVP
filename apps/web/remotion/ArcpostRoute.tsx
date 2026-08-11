import React from "react";
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

const colors = { paper: "#f7f4ee", ink: "#1f1e1a", muted: "#777269", coral: "#e85d4a", coralSoft: "#ffe4dc", line: "#d78470", green: "#3c9d6b" };

function Badge({ label, tone }: { label: string; tone: "instagram" | "facebook" | "tiktok" }) {
  const background = tone === "instagram" ? "linear-gradient(135deg,#f9ce34,#ee2a7b 55%,#6228d7)" : tone === "facebook" ? "#1877f2" : "#151515";
  return <div style={{ width: 54, height: 54, display: "grid", placeItems: "center", borderRadius: 16, background, color: "white", fontSize: 22, fontWeight: 800, boxShadow: "0 10px 24px rgba(26,24,20,.16)" }}>{label}</div>;
}

function RouteCard({ x, y, provider, label, detail, state, delay = 0, source = false }: { x: number; y: number; provider: "instagram" | "facebook" | "tiktok"; label: string; detail: string; state?: string; delay?: number; source?: boolean }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const progress = spring({ frame: frame - delay, fps, config: { damping: 18, stiffness: 110, mass: .7 } });
  const translate = interpolate(progress, [0, 1], [26, 0]);
  const opacity = interpolate(progress, [0, 1], [0, 1]);
  return <div style={{ position: "absolute", left: x, top: y, width: 350, display: "flex", alignItems: "center", gap: 18, padding: "18px 20px", border: `1px solid ${source ? "#e3a18f" : "#ded9cf"}`, borderRadius: 18, background: source ? "#fff7f3" : "rgba(255,255,255,.9)", opacity, transform: `translateY(${translate}px)`, boxShadow: "0 18px 35px rgba(57,45,31,.08)" }}><Badge label={provider === "instagram" ? "◎" : provider === "facebook" ? "f" : "♪"} tone={provider} /><div style={{ minWidth: 0, flex: 1 }}><div style={{ color: colors.muted, fontFamily: "monospace", fontSize: 11, letterSpacing: ".12em", textTransform: "uppercase" }}>{source ? "SOURCE" : "DESTINATION"}</div><div style={{ marginTop: 6, color: colors.ink, fontSize: 21, fontWeight: 700 }}>{label}</div><div style={{ marginTop: 4, color: colors.muted, fontSize: 14 }}>{detail}</div></div>{state ? <span style={{ borderRadius: 999, padding: "6px 9px", background: state === "Published" ? "#e5f4eb" : colors.coralSoft, color: state === "Published" ? colors.green : colors.coral, fontFamily: "monospace", fontSize: 11 }}>{state}</span> : null}</div>;
}

export const ArcpostRoute: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const intro = spring({ frame, fps, config: { damping: 22, stiffness: 90 } });
  const lineProgress = interpolate(frame, [55, 105], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const statusProgress = interpolate(frame, [150, 210], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return <AbsoluteFill style={{ background: colors.paper, color: colors.ink, fontFamily: "Arial, Helvetica, sans-serif" }}>
    <div style={{ position: "absolute", inset: 0, backgroundImage: "linear-gradient(rgba(31,30,26,.045) 1px, transparent 1px), linear-gradient(90deg, rgba(31,30,26,.045) 1px, transparent 1px)", backgroundSize: "64px 64px", opacity: .45 }} />
    <div style={{ position: "absolute", left: 110, top: 88, color: colors.muted, fontFamily: "monospace", fontSize: 14, letterSpacing: ".18em" }}>ARCPOST / ROUTE CONTROL</div>
    <div style={{ position: "absolute", left: 110, top: 145, opacity: intro, transform: `translateY(${interpolate(intro, [0, 1], [18, 0])}px)` }}><div style={{ color: colors.coral, fontSize: 16, fontWeight: 800, letterSpacing: ".12em", textTransform: "uppercase" }}>One source</div><div style={{ marginTop: 14, fontSize: 58, fontWeight: 750, letterSpacing: "-.07em" }}>Every destination.</div><div style={{ maxWidth: 420, marginTop: 18, color: colors.muted, fontSize: 20, lineHeight: 1.45 }}>Move content through a route you can read at a glance.</div></div>
    <div style={{ position: "absolute", left: 820, top: 112, width: 920, height: 760, border: "1px solid #ddd8cd", borderRadius: 28, background: "rgba(255,255,255,.55)", boxShadow: "0 35px 100px rgba(57,45,31,.1)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", padding: "25px 28px", borderBottom: "1px solid #e8e3d9", color: colors.muted, fontFamily: "monospace", fontSize: 12 }}><span>WORKFLOW / ACTIVE</span><span style={{ color: colors.green }}>● SAFETY CHECKS ON</span></div>
      <RouteCard x={56} y={142} provider="instagram" label="@studio.kestrel" detail="Instagram business · source" delay={10} source />
      <RouteCard x={512} y={95} provider="facebook" label="Kestrel Field Notes" detail="Facebook page · permission checked" state={statusProgress > .7 ? "Published" : "Queued"} delay={34} />
      <RouteCard x={512} y={260} provider="tiktok" label="@kestrel.team" detail="TikTok creator · controls checked" state={statusProgress > .85 ? "Published" : "Scheduled"} delay={52} />
      <svg width="440" height="250" style={{ position: "absolute", left: 380, top: 170, overflow: "visible" }}><path d="M0 45 C120 45 150 0 260 0 S360 0 430 0" fill="none" stroke={colors.line} strokeWidth="3" strokeDasharray="8 10" strokeDashoffset={interpolate(lineProgress, [0, 1], [320, 0])} /><path d="M0 45 C120 45 150 210 260 210 S360 210 430 210" fill="none" stroke={colors.line} strokeWidth="3" strokeDasharray="8 10" strokeDashoffset={interpolate(lineProgress, [0, 1], [320, 0])} /></svg>
      <div style={{ position: "absolute", left: 28, right: 28, bottom: 24, display: "flex", justifyContent: "space-between", paddingTop: 16, borderTop: "1px solid #e8e3d9", color: colors.muted, fontFamily: "monospace", fontSize: 11 }}><span>3 destinations validated ✓</span><span>Next check <b style={{ color: colors.ink }}>in 14 min</b></span></div>
    </div>
    <div style={{ position: "absolute", left: 110, bottom: 90, display: "flex", alignItems: "center", gap: 12, color: colors.muted, fontFamily: "monospace", fontSize: 12 }}><span style={{ width: 9, height: 9, borderRadius: "50%", background: colors.coral }} /> Official connections · server-side safety · no social passwords</div>
  </AbsoluteFill>;
};

export const composition = { id: "ArcpostRoute", component: ArcpostRoute, durationInFrames: 270, fps: 30, width: 1920, height: 1080 } as const;
