import { Switch, Route, Redirect, useSearch } from "wouter";
import "./index.css";
import { AmbientSound } from "./components/AmbientSound";
import { useActiveGuild } from "./hooks/use-moderation-api";
import { Toaster } from "./components/ui/toaster";
import { ClawCursor } from "./components/ClawCursor";
import { ButtonFx } from "./components/ButtonFx";
import { PublicLayout } from "./components/public/PublicLayout";
import { StartPage } from "./pages/public/StartPage";
import { lazy, Suspense, useEffect, useState } from "react";

const ModerationLayout = lazy(() => import("./pages/moderation/ModerationLayout").then((module) => ({ default: module.ModerationLayout })));
const OverviewPage = lazy(() => import("./pages/moderation/panel/overview").then((module) => ({ default: module.OverviewPage })));
const HallPage = lazy(() => import("./pages/moderation/panel/hub").then((module) => ({ default: module.HallPage })));
const ConfigOverviewPage = lazy(() => import("./pages/moderation/ConfigOverview").then((module) => ({ default: module.ConfigOverviewPage })));
const ProtectionGroupPage = lazy(() => import("./pages/moderation/panel/ProtectionGroup").then((module) => ({ default: module.ProtectionGroupPage })));
const JudgePage = lazy(() => import("./pages/moderation/panel/JudgePage").then((module) => ({ default: module.JudgePage })));
const SanctionsGroupPage = lazy(() => import("./pages/moderation/panel/SanctionsGroup").then((module) => ({ default: module.SanctionsGroupPage })));
const LogsGroupPage = lazy(() => import("./pages/moderation/panel/LogsGroup").then((module) => ({ default: module.LogsGroupPage })));
const RecordsGroupPage = lazy(() => import("./pages/moderation/panel/RecordsGroup").then((module) => ({ default: module.RecordsGroupPage })));
const CommandsPanelPage = lazy(() => import("./pages/moderation/panel/commands").then((module) => ({ default: module.CommandsPanelPage })));
const VerificationGroupPage = lazy(() => import("./pages/moderation/panel/VerificationGroup").then((module) => ({ default: module.VerificationGroupPage })));
const TicketsGroupPage = lazy(() => import("./pages/moderation/panel/TicketsGroup").then((module) => ({ default: module.TicketsGroupPage })));
const OracleGroupPage = lazy(() => import("./pages/moderation/panel/OracleGroup").then((module) => ({ default: module.OracleGroupPage })));
const SettingsGroupPage = lazy(() => import("./pages/moderation/panel/SettingsGroup").then((module) => ({ default: module.SettingsGroupPage })));
const ControlGroupPage = lazy(() => import("./pages/moderation/panel/ControlGroup").then((module) => ({ default: module.ControlGroupPage })));
const MessagesGroupPage = lazy(() => import("./pages/moderation/panel/MessagesGroup").then((module) => ({ default: module.MessagesGroupPage })));
const ServerSetupPage = lazy(() => import("./pages/moderation/ServerSetup").then((module) => ({ default: module.ServerSetupPage })));
const XpPage = lazy(() => import("./pages/moderation/panel/xp").then((module) => ({ default: module.XpPage })));
const PromoPanelPage = lazy(() => import("./pages/moderation/panel/promo").then((module) => ({ default: module.PromoPage })));
const DirectorPanelPage = lazy(() => import("./pages/moderation/panel/director").then((module) => ({ default: module.DirectorPage })));
const AnnouncePage = lazy(() => import("./pages/moderation/panel/announce").then((module) => ({ default: module.AnnouncePage })));
const LicensesPage = lazy(() => import("./pages/moderation/panel/licenses").then((module) => ({ default: module.LicensesPage })));
const SeasonThemesPage = lazy(() => import("./pages/moderation/panel/season").then((module) => ({ default: module.SeasonThemesPage })));
const ReportsPage = lazy(() => import("./pages/moderation/panel/reports").then((module) => ({ default: module.ReportsPage })));
const AnswersPage = lazy(() => import("./pages/moderation/panel/answers").then((module) => ({ default: module.AnswersPage })));
const ChatHeatPage = lazy(() => import("./pages/moderation/panel/chat-heat").then((module) => ({ default: module.ChatHeatPage })));
const GuardPage = lazy(() => import("./pages/moderation/panel/guard").then((module) => ({ default: module.GuardPage })));
const CardThemePage = lazy(() => import("./pages/moderation/panel/card-theme").then((module) => ({ default: module.CardThemePage })));
const RulebookPage = lazy(() => import("./pages/moderation/panel/rulebook").then((module) => ({ default: module.RulebookPage })));
const ThanksPage = lazy(() => import("./pages/moderation/panel/thanks").then((module) => ({ default: module.ThanksPage })));
const VoiceRoomsPage = lazy(() => import("./pages/moderation/panel/voice-rooms").then((module) => ({ default: module.VoiceRoomsPage })));
const CandlePage = lazy(() => import("./pages/moderation/panel/candle").then((module) => ({ default: module.CandlePage })));
const FazanPage = lazy(() => import("./pages/moderation/panel/fazan").then((module) => ({ default: module.FazanPage })));
const SuggestionsPage = lazy(() => import("./pages/moderation/panel/suggestions").then((module) => ({ default: module.SuggestionsPage })));
const AchievementsPage = lazy(() => import("./pages/moderation/panel/achievements").then((module) => ({ default: module.AchievementsPage })));
const StaffGuidePage = lazy(() => import("./pages/moderation/panel/staff-guide").then((module) => ({ default: module.StaffGuidePage })));
const StaffActivityPage = lazy(() => import("./pages/moderation/panel/staff-activity").then((module) => ({ default: module.StaffActivityPage })));
const AssistantPage = lazy(() => import("./pages/moderation/panel/assistant").then((module) => ({ default: module.AssistantPage })));
const BotHealthPage = lazy(() => import("./pages/moderation/panel/bot-health").then((module) => ({ default: module.BotHealthPage })));
const StaffBoardPage = lazy(() => import("./pages/moderation/panel/staff-board").then((module) => ({ default: module.StaffBoardPage })));
const VoiceAiPage = lazy(() => import("./pages/moderation/panel/voice-ai").then((module) => ({ default: module.VoiceAiPage })));
const OfflineAssistant = lazy(() => import("./pages/moderation/OfflineAssistant").then((module) => ({ default: module.OfflineAssistant })));
const TranslatorPage = lazy(() => import("./pages/moderation/TranslatorPage").then((module) => ({ default: module.TranslatorPage })));
const HomePage = lazy(() => import("./pages/public/home/HomePage").then((module) => ({ default: module.HomePage })));
const MapPage = lazy(() => import("./pages/public/map/MapPage").then((module) => ({ default: module.MapPage })));
const BotLookPage = lazy(() => import("./pages/moderation/panel/bot-look").then((module) => ({ default: module.BotLookPage })));
const KingdomMapPage = lazy(() => import("./pages/moderation/panel/kingdom-map").then((module) => ({ default: module.KingdomMapPage })));
const OperatorHealthPage = lazy(() => import("./pages/public/OperatorHealthPage").then((module) => ({ default: module.OperatorHealthPage })));
const VerificationPage = lazy(() => import("./pages/public/VerificationPage").then((module) => ({ default: module.VerificationPage })));
const AppealPage = lazy(() => import("./pages/public/AppealPage").then((module) => ({ default: module.AppealPage })));
const DailyStatsPage = lazy(() => import("./pages/public/DailyStatsPage").then((module) => ({ default: module.DailyStatsPage })));
const PromoPage = lazy(() => import("./pages/public/PromoPage").then((module) => ({ default: module.PromoPage })));
const PromoDetailPage = lazy(() => import("./pages/public/PromoPage").then((module) => ({ default: module.PromoDetailPage })));
const ProfilePage = lazy(() => import("./pages/public/ProfilePage").then((module) => ({ default: module.ProfilePage })));

function ScrollAnimations() {
  useEffect(() => {
    const elements = () => Array.from(document.querySelectorAll<HTMLElement>("[data-aos]"));
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const revealAll = () => elements().forEach((element) => element.classList.add("aos-animate"));

    if (prefersReducedMotion || !("IntersectionObserver" in window)) {
      revealAll();
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("aos-animate");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.16, rootMargin: "0px 0px -7% 0px" });

    const observeElements = () => elements()
      .filter((element) => !element.classList.contains("aos-animate"))
      .forEach((element) => observer.observe(element));
    observeElements();

    const mutations = new MutationObserver(observeElements);
    mutations.observe(document.body, { childList: true, subtree: true });

    return () => {
      mutations.disconnect();
      observer.disconnect();
    };
  }, []);

  return null;
}

// Root: the start page with the two doors (the official community and the bot panel).
// The community page itself is /server; the operator status view lives behind #status / #ops.
function HomeApp() {
  const [hash, setHash] = useState(window.location.hash);
  
  useEffect(() => {
    const handleHash = () => setHash(window.location.hash);
    // Wouter emits history events for client-side navigation as well as popstate.
    const events = ["hashchange", "popstate", "pushState", "replaceState"];
    events.forEach((event) => window.addEventListener(event, handleHash));
    return () => events.forEach((event) => window.removeEventListener(event, handleHash));
  }, []);

  if (hash === "#ops" || hash === "#status") {
    return <OperatorHealthPage />;
  }

  return <StartPage />;
}

function ModerationApp() {
  const { guildId } = useActiveGuild();
  return (
    <ModerationLayout>
      <div key={guildId ?? "no-guild"}>
        <Switch>
          <Route path="/" component={OverviewPage} />
          <Route path="/categorie/:id" component={HallPage} />
          {/* The protection group is one page: the same component on all six routes keeps unsaved changes while moving between modules. */}
          <Route path="/protectie" component={ProtectionGroupPage} />
          <Route path="/automod" component={ProtectionGroupPage} />
          <Route path="/anti-spam" component={ProtectionGroupPage} />
          <Route path="/anti-flood" component={ProtectionGroupPage} />
          <Route path="/anti-raid" component={ProtectionGroupPage} />
          <Route path="/comportament-suspect" component={ProtectionGroupPage} />
          <Route path="/ai" component={JudgePage} />
          {/* The sanctions group is one page too: escalation, staff commands, roles and channels, and the schedule. */}
          <Route path="/sanctiuni" component={SanctionsGroupPage} />
          <Route path="/sanctiuni/escaladare" component={SanctionsGroupPage} />
          <Route path="/sanctiuni/comenzi" component={SanctionsGroupPage} />
          <Route path="/sanctiuni/roluri-canale" component={SanctionsGroupPage} />
          <Route path="/sanctiuni/program" component={SanctionsGroupPage} />
          <Route path="/sanctiuni/contestatii" component={SanctionsGroupPage} />
          <Route path="/sanctiuni/ocolire-ban" component={SanctionsGroupPage} />
          {/* Older addresses of the same settings, kept for bookmarks and links. */}
          <Route path="/politici" component={() => <Redirect to="/sanctiuni/roluri-canale" replace />} />
          <Route path="/config/escaladare" component={() => <Redirect to="/sanctiuni/escaladare" replace />} />
          <Route path="/config/unelte" component={() => <Redirect to="/sanctiuni/comenzi" replace />} />
          {/* Cases and logs: the settings of cases, the audit and the activity logs, as one page. */}
          <Route path="/jurnale" component={LogsGroupPage} />
          <Route path="/jurnale/cazuri" component={LogsGroupPage} />
          <Route path="/jurnale/audit" component={LogsGroupPage} />
          <Route path="/jurnale/activitate" component={LogsGroupPage} />
          <Route path="/config/cazuri-audit" component={() => <Redirect to="/jurnale/cazuri" replace />} />
          <Route path="/comenzi" component={CommandsPanelPage} />
          {/* The case list and the audit log: one page, two modules. */}
          <Route path="/cazuri" component={RecordsGroupPage} />
          <Route path="/audit" component={RecordsGroupPage} />
          <Route path="/config" component={ConfigOverviewPage} />
          <Route path="/config/mesaje" component={MessagesGroupPage} />
          <Route path="/config/mesaje/jurnale" component={MessagesGroupPage} />
          <Route path="/config/mesaje/alianta" component={MessagesGroupPage} />
          <Route path="/config/avansat" component={() => <Redirect to="/setari/acces" replace />} />
          <Route path="/config/embeduri" component={() => <Redirect to="/setari/notificari" replace />} />
          <Route path="/canale" component={() => <Redirect to="/control/canale" replace />} />
          <Route path="/provisioning" component={() => <Redirect to="/control/canale" replace />} />
          <Route path="/bot" component={LegacyBotRedirect} />
          <Route path="/verificare" component={VerificationGroupPage} />
          <Route path="/verificare/setari" component={VerificationGroupPage} />
          <Route path="/verificare/mesaje" component={VerificationGroupPage} />
          <Route path="/verificare/membri" component={VerificationGroupPage} />
          <Route path="/tichete" component={TicketsGroupPage} />
          <Route path="/tichete/aplicatii" component={TicketsGroupPage} />
          <Route path="/tichete/parteneriate" component={TicketsGroupPage} />
          <Route path="/tichete/ajutor" component={TicketsGroupPage} />
          <Route path="/tichete/contestatii" component={TicketsGroupPage} />
          <Route path="/tichete/setari" component={TicketsGroupPage} />
          <Route path="/tichete/bot" component={TicketsGroupPage} />
          <Route path="/tichete/reputatie" component={TicketsGroupPage} />
          <Route path="/oracol" component={OracleGroupPage} />
          <Route path="/oracol/pornire" component={OracleGroupPage} />
          <Route path="/oracol/conversatie" component={OracleGroupPage} />
          <Route path="/oracol/ton" component={OracleGroupPage} />
          <Route path="/oracol/profetii" component={OracleGroupPage} />
          <Route path="/oracol/comunitate" component={OracleGroupPage} />
          <Route path="/setari" component={SettingsGroupPage} />
          <Route path="/traducator" component={TranslatorPage} />
          <Route path="/setari/acces" component={SettingsGroupPage} />
          <Route path="/setari/notificari" component={SettingsGroupPage} />
          <Route path="/setari/privat" component={SettingsGroupPage} />
          <Route path="/setari/bun-venit" component={SettingsGroupPage} />
          <Route path="/control" component={ControlGroupPage} />
          <Route path="/control/invitatii" component={ControlGroupPage} />
          <Route path="/control/recrutare" component={ControlGroupPage} />
          <Route path="/control/raport" component={ControlGroupPage} />
          <Route path="/control/top-activi" component={ControlGroupPage} />
          <Route path="/control/canale" component={ControlGroupPage} />
          <Route path="/control/bot" component={ControlGroupPage} />
          <Route path="/pornire-server" component={ServerSetupPage} />
          <Route path="/ranguri-activitate" component={XpPage} />
          <Route path="/anunturi" component={AnnouncePage} />
          <Route path="/coduri" component={LicensesPage} />
          <Route path="/stare-bot" component={BotHealthPage} />
          <Route path="/realizari" component={AchievementsPage} />
          <Route path="/sugestii" component={SuggestionsPage} />
          <Route path="/termometru" component={ChatHeatPage} />
          <Route path="/harta" component={KingdomMapPage} />
          <Route path="/hainele-botului" component={BotLookPage} />
          <Route path="/raportari" component={ReportsPage} />
          <Route path="/raspunsuri" component={AnswersPage} />
          <Route path="/garda" component={GuardPage} />
          <Route path="/multumiri" component={ThanksPage} />
          <Route path="/regulament" component={RulebookPage} />
          <Route path="/tema-poze" component={CardThemePage} />
          <Route path="/camere" component={VoiceRoomsPage} />
          <Route path="/fazan" component={FazanPage} />
          <Route path="/lumanarea" component={CandlePage} />
          <Route path="/teme-sezon" component={SeasonThemesPage} />
          <Route path="/activitate-staff" component={StaffActivityPage} />
          <Route path="/asistent-ai" component={AssistantPage} />
          <Route path="/staff" component={StaffBoardPage} />
          <Route path="/ghid-staff" component={StaffGuidePage} />
          <Route path="/voce" component={VoiceAiPage} />
          <Route path="/promovare" component={PromoPanelPage} />
          <Route path="/director" component={DirectorPanelPage} />
          <Route path="/asistent" component={OfflineAssistant} />
          <Route component={() => <div className="text-muted-foreground p-8 text-center border border-dashed border-border rounded-xl">Această secțiune este în lucru.</div>} />
        </Switch>
      </div>
    </ModerationLayout>
  );
}

function LegacyBotRedirect() {
  const search = useSearch();
  const tab = new URLSearchParams(search).get("tab");
  return <Redirect to={tab === "roles" ? "/control/canale" : "/control"} replace />;
}

function NotFound() {
  return (
    <div className="public-not-found flex min-h-[100dvh] items-center justify-center p-6">
      <div className="public-not-found__card w-full max-w-md rounded-2xl p-8 text-center">
        <h1 className="mb-4 font-display text-5xl text-[var(--ember-light)]">404</h1>
        <p>Poarta a fost închisă.</p>
        <a href="/" className="mt-6 inline-block text-[var(--gold-light)] underline underline-offset-4">Întoarce-te în regat</a>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <>
      <ScrollAnimations />
      <Suspense fallback={<div className="grid min-h-[40vh] place-items-center p-8 text-center text-sm text-muted-foreground" role="status">Se încarcă pagina...</div>}>
        <Switch>
          <Route path="/" component={HomeApp} />
          <Route path="/server" component={HomePage} />
          <Route path="/harta" component={MapPage} />
          <Route path="/joc" component={() => <Redirect to="/server" replace />} />
          <Route path="/verificare" component={VerificationPage} />
          <Route path="/contestatie" component={AppealPage} />
          <Route path="/profil" component={ProfilePage} />
          <Route path="/profil/:userId" component={ProfilePage} />
          <Route path="/statistici" component={() => <PublicLayout><DailyStatsPage /></PublicLayout>} />
          <Route path="/promovare">
            {() => <PublicLayout><PromoPage /></PublicLayout>}
          </Route>
          <Route path="/promovare/:id">
            {(params) => <PublicLayout><PromoDetailPage id={params.id} /></PublicLayout>}
          </Route>
          <Route path="/moderare" nest>
            <ModerationApp />
          </Route>
          <Route component={NotFound} />
        </Switch>
      </Suspense>
      <Toaster />
      <ButtonFx />
      <ClawCursor />
      <AmbientSound />
    </>
  );
}
