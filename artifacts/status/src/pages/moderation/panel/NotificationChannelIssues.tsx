import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import {
  findNotificationDestinationProblems, NOTIFICATION_CHANNEL_TARGET_CHANGE_EVENT, type NotificationChannel,
} from "./notification-destinations";
import { usePanel } from "./context";
import { Ico, Spinner } from "./fields";

export function NotificationChannelIssues({ config, channels }: {
  config: unknown;
  channels: readonly NotificationChannel[] | undefined;
}) {
  const { removeNotificationDestination } = usePanel();
  const [removing, setRemoving] = useState<string | null>(null);
  const problems = findNotificationDestinationProblems(config, channels);
  const focusTarget = useCallback(() => {
    const targetId = decodeURIComponent(window.location.hash.slice(1));
    if (!targetId.startsWith("notification-channel-")) return;

    let attempts = 0;
    const focusWhenReady = () => {
      const target = document.getElementById(targetId);
      if (target instanceof HTMLSelectElement && !target.closest("[inert]")) {
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: "center" });
        return;
      }
      if (attempts++ < 30) window.requestAnimationFrame(focusWhenReady);
    };
    window.requestAnimationFrame(focusWhenReady);
  }, []);

  useEffect(() => {
    focusTarget();
    window.addEventListener("hashchange", focusTarget);
    window.addEventListener(NOTIFICATION_CHANNEL_TARGET_CHANGE_EVENT, focusTarget);
    return () => {
      window.removeEventListener("hashchange", focusTarget);
      window.removeEventListener(NOTIFICATION_CHANNEL_TARGET_CHANGE_EVENT, focusTarget);
    };
  }, [focusTarget]);

  if (problems.length === 0) return null;

  return (
    <div className="pn mb-4">
      <section className="pn-note is-bad" role="alert" data-testid="notification-channel-issues">
        <Ico name="alert" />
        <div>
          <p><strong>Canale de notificare indisponibile ({problems.length})</strong></p>
          <p>Aceste destinații nu pot primi mesaje pe serverul selectat. Verifică fiecare selector:</p>
          <ul className="mt-2 grid gap-2">
            {problems.map((problem) => (
              <li key={`${problem.route}:${problem.selector}`} className="rounded-lg border border-current/15 bg-black/10 p-2.5">
                <p className="font-medium">{problem.selector}: {problem.channelName}</p>
                <p className="text-xs opacity-80">
                  {problem.reason === "not-text"
                    ? "Canalul există, dar nu este un canal text acceptat."
                    : "Canalul lipsește din serverul selectat, aparține altui server sau botul nu îl poate vedea."}
                </p>
                <Link
                  className="mt-1 inline-block text-xs font-semibold underline underline-offset-2" href={problem.route}
                  onClick={() => window.setTimeout(() => window.dispatchEvent(new Event(NOTIFICATION_CHANNEL_TARGET_CHANGE_EVENT)), 0)}
                >
                  Corectează în {problem.page} → {problem.selector}
                </Link>
                {removeNotificationDestination ? <button
                  type="button"
                  className="pn-btn-ghost pn-btn-sm ml-3"
                  data-testid={`remove-notification-destination-${problem.path.join("-")}`}
                  disabled={removing !== null}
                  onClick={async () => {
                    const confirmed = window.confirm(
                      `Elimini destinația „${problem.selector}” (${problem.channelName})? Botul nu va mai trimite notificări acolo; canalul Discord nu va fi șters. Se salvează doar eliminarea, iar celelalte modificări nesalvate rămân în ciornă.`,
                    );
                    if (!confirmed) return;
                    const key = problem.path.join(".");
                    setRemoving(key);
                    try {
                      await removeNotificationDestination([...problem.path]);
                    } finally {
                      setRemoving(null);
                    }
                  }}
                >
                  {removing === problem.path.join(".") ? <><Spinner />Se elimină…</> : "Elimină destinația"}
                </button> : null}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
