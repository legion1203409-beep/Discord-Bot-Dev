import { Eyebrow, Lede, SERIF, SectionTitle, sectionBox } from "./parts";

/** „Va urma”: jocul vechi a fost scos din bot; urmează un joc medieval nou. */
export function ComingSoonSection() {
  return (
    <section id="va-urma" aria-labelledby="h-va-urma" data-testid="section-coming-soon" style={sectionBox}>
      <div
        className="card rv vt"
        style={{
          position: "relative",
          overflow: "hidden",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: "28px 40px",
          padding: "clamp(26px,4vw,44px)",
          borderRadius: "24px",
          border: "1px solid rgba(226,180,103,.35)",
          background:
            "radial-gradient(70% 120% at 0% 50%, rgba(255,107,61,.18) 0%, rgba(255,107,61,0) 60%), linear-gradient(180deg,#16181C 0%,#101215 100%)",
          boxSizing: "border-box",
        }}
      >
        <span className="ringB" aria-hidden="true" />
        <svg
          className="ico"
          aria-hidden="true"
          viewBox="0 0 64 64"
          width="96"
          height="96"
          style={{ flex: "none", color: "#E2B467", strokeWidth: 2.2, filter: "drop-shadow(0 0 16px rgba(255,107,61,.55))" }}
        >
          <path d="M14 50 44 20M44 20l4-10 6 6-10 4M17 41l6 6M12 52l3-3" />
          <path d="M50 50 20 20M20 20l-4-10-6 6 10 4M47 41l-6 6M52 52l-3-3" />
          <path d="M32 6v4M26 8l2 3M38 8l-2 3" />
        </svg>
        <div style={{ flex: "1 1 420px", minWidth: "0" }}>
          <Eyebrow>Va urma</Eyebrow>
          <SectionTitle id="h-va-urma" first="Un joc medieval nou." second="Se forjează acum." />
          <Lede>
            Jocul vechi s-a încheiat. În forja regatului se pregătește ceva nou, cu săbii, cetăți și legende. Când e gata, îl anunțăm
            primii pe Discord.
          </Lede>
          <p style={{ margin: "18px 0 0", fontFamily: SERIF, fontSize: "20px", fontStyle: "italic", color: "#F3D08E" }}>Pregătește-ți sabia.</p>
        </div>
      </div>
    </section>
  );
}
