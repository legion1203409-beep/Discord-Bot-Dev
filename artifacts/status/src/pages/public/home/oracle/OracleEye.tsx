import { useRef } from "react";
import { SeerEye } from "../../../moderation/SeerEye";
import { eyeGeometry } from "./geometry";

/**
 * Ochiul Oracolului: inelele cu rune și razele de aici, iar în mijloc ochiul
 * viu (SeerEye), același ca în panou: urmărește cursorul, se uită singur în
 * jur, clipește. `busy` îl face să „gândească”, `spoke` îl face să clipească.
 */
export function OracleEye({ busy, spoke }: { busy: boolean; spoke: boolean }) {
  const eye = useRef<SVGSVGElement>(null);
  const geo = eyeGeometry();

  return (
    <svg
      ref={eye}
      className={"orcEye" + (busy ? " think" : "") + (spoke ? " spoke" : "")}
      viewBox="-200 -200 400 400"
      role="img"
      aria-label="Ochiul Oracolului, care îți urmărește cursorul"
    >
      <defs>
        <radialGradient id="oHalo" cx="0" cy="0" r="200" gradientUnits="userSpaceOnUse">
          <stop offset=".25" stopColor="#FF6B3D" stopOpacity=".22" />
          <stop offset=".62" stopColor="#FF6B3D" stopOpacity=".06" />
          <stop offset="1" stopColor="#FF6B3D" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="oRim" x1="-122" y1="0" x2="122" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8A5A22" />
          <stop offset=".5" stopColor="#F3D08E" />
          <stop offset="1" stopColor="#8A5A22" />
        </linearGradient>
      </defs>
      <circle r="200" fill="url(#oHalo)" />
      <circle className="oOut" r="188" />
      <path className="oRunes" d={geo.runesD} />
      <circle className="oOut" r="146" opacity=".6" />
      <circle className="oDash" r="137" />
      <circle className="oTicks" r="124" />
      <circle className="oFlashC" r="150" />
      <path className="oRay" d={geo.raysA} />
      <path className="oRay r2" d={geo.raysB} />
      <path className="oRay r3" d={geo.raysC} />
      <SeerEye thinking={busy} blink={spoke} box={{ x: -124, y: -78, width: 248, height: 155 }} />
      <path className="oAlmRim" d="M-117 0Q0 -102 117 0Q0 102 -117 0Z" />
    </svg>
  );
}
