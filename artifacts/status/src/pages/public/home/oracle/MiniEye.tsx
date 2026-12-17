import { SeerEye } from "../../../moderation/SeerEye";

/** Ochiul mic din avatarul Oracolului: același ochi ca cel mare, doar clipește. */
export function MiniEye({ size }: { size: number }) {
  return (
    <span className="oMini oMini-seer" style={{ width: `${size}px`, height: `${size}px` }}>
      <SeerEye still />
    </span>
  );
}

/** Avatarul rotund cu ochiul mic, ca în designul chatului. */
export function Avatar({ size }: { size: 28 | 38 }) {
  return (
    <span
      className="oAv"
      aria-hidden="true"
      style={size === 38 ? { width: "46px", height: "46px", boxShadow: "0 0 24px -6px rgba(255,107,61,.65)" } : undefined}
    >
      <MiniEye size={size} />
    </span>
  );
}
