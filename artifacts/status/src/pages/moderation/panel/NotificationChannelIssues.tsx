import { Link } from "wouter";
import { findNotificationDestinationProblems, type NotificationChannel } from "./notification-destinations";
import { Ico } from "./fields";

export function NotificationChannelIssues({ config, channels }: {
  config: unknown;
  channels: readonly NotificationChannel[] | undefined;
}) {
  const problems = findNotificationDestinationProblems(config, channels);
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
                <Link className="mt-1 inline-block text-xs font-semibold underline underline-offset-2" href={problem.route}>
                  Corectează în {problem.page} → {problem.selector}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
