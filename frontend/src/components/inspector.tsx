import {
  Focus,
  Heart,
  Home,
  Pencil,
  PersonStanding,
  UserRound,
  UserRoundPlus,
  UsersRound,
} from "lucide-react";
import { lazy, Suspense } from "react";
import { googleMapsUrl } from "../coordinates";
import {
  formatDate,
  lifeLabel,
  personLabel,
  personName,
  relationshipLabel,
  relativeActionLabel,
  unionHasEnded,
  verificationLabel,
  type Graph,
  type Person,
  type RelativeAction,
} from "../domain";
import { visibleKin } from "../kinship";
import { useLocale } from "../locale";
import { CalendarPanel } from "./calendar-panel";
import type { EditMode } from "./editor";
import { PersonLifespan } from "./person-identity";
import { sexMarkers } from "./person-markers";
import { PersonPhoto } from "./person-photo";
import { ResearchNotes } from "./research-notes";
import { Button } from "./ui/button";

const Markdown = lazy(() => import("react-markdown"));

const relativeActions = [
  ["father", sexMarkers.male.Icon],
  ["mother", sexMarkers.female.Icon],
  ["parent", UserRoundPlus],
  ["child", PersonStanding],
  ["sibling", UsersRound],
  ["partner", Heart],
] as const;

export function Inspector({
  person,
  home,
  focus,
  detail,
  graph,
  loading,
  error,
  retry,
  onEdit,
  onFocus,
  onHome,
}: {
  person?: Person;
  home: string;
  focus: string;
  detail?: Graph;
  graph?: Graph;
  loading: boolean;
  error?: string;
  retry: () => void;
  onEdit: (mode: EditMode) => void;
  onFocus: (id: string) => void;
  onHome: (id: string) => Promise<void>;
}) {
  const { language, t } = useLocale();
  const derived = person && graph ? visibleKin(graph, person.id, t) : [];
  function add(action: RelativeAction) {
    if (person) onEdit({ kind: "relative", person, action, neighbors: detail });
  }
  return (
    <aside
      id="person-inspector"
      className="inspector"
      aria-label={t("Person details", "Відомості про особу")}
    >
      {!person ? (
        <div className="inspector-placeholder">
          {t(
            "Select a person to view their record.",
            "Виберіть особу, щоб переглянути її запис.",
          )}
        </div>
      ) : (
        <>
          <div className="identity">
            <PersonPhoto person={person} key={person.id} />
            <div>
              <h2>{personName(person, t)}</h2>
              <p>
                <PersonLifespan person={person} />
              </p>
              {person.birthplace && (
                <dl className="identity-birthplace">
                  <dt>{t("Birthplace", "Місце народження")}</dt>
                  <dd>
                    <a
                      href={googleMapsUrl(person.birthplace)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={t(
                        "Open Google Maps in a new tab",
                        "Відкрити Google Maps у новій вкладці",
                      )}
                    >
                      {person.birthplace.name}
                    </a>
                    <span className="birthplace-coordinates">
                      {t("Coordinates", "Координати")}:{" "}
                      {person.birthplace.latitude.toFixed(2)},{" "}
                      {person.birthplace.longitude.toFixed(2)}
                    </span>
                  </dd>
                </dl>
              )}
            </div>
          </div>
          <dl className="identity-details">
            <dt>{t("Verification status", "Статус перевірки")}</dt>
            <dd data-verification={person.verification_status}>
              {verificationLabel(person.verification_status, t)}
            </dd>
            {person.birth_surname && (
              <>
                <dt>{t("Birth surname", "Прізвище при народженні")}</dt>
                <dd>{person.birth_surname}</dd>
              </>
            )}
            {person.aliases.length > 0 && (
              <>
                <dt>{t("Also known as", "Інші імена")}</dt>
                <dd>{person.aliases.join(", ")}</dd>
              </>
            )}
          </dl>
          <div className="inspector-actions">
            <Button
              variant="outline"
              onClick={() => onEdit({ kind: "person", person })}
            >
              <Pencil /> {t("Edit", "Змінити")}
            </Button>
            {person.id !== focus && (
              <Button variant="ghost" onClick={() => onFocus(person.id)}>
                <Focus /> {t("Focus", "Фокус")}
              </Button>
            )}
            {person.id !== home && (
              <Button variant="ghost" onClick={() => void onHome(person.id)}>
                <Home /> {t("Make home", "Задати початок")}
              </Button>
            )}
            {person.id === home && (
              <span className="home-note">
                <Home size={14} /> {t("Home person", "Початкова особа")}
              </span>
            )}
          </div>
          <CalendarPanel key={`calendar-${person.id}`} person={person} />
          {person.biography && (
            <details className="profile-biography" open>
              <summary className="section-label">
                {t("Biography", "Біографія")}
              </summary>
              <div className="biography-markdown">
                <Suspense
                  fallback={
                    <p role="status">
                      {t("Loading biography…", "Завантаження біографії…")}
                    </p>
                  }
                >
                  <Markdown skipHtml disallowedElements={["img"]}>
                    {person.biography}
                  </Markdown>
                </Suspense>
              </div>
            </details>
          )}
          <ResearchNotes key={`research-notes-${person.id}`} person={person} />
          <section className="relationship-section">
            <h3 className="section-label">
              {t("Relationships", "Родинні зв’язки")}
            </h3>
            {loading && !detail && (
              <p className="muted" role="status">
                {t("Loading relationships…", "Завантаження зв’язків…")}
              </p>
            )}
            {error && (
              <p className="error-note" role="alert">
                {error}{" "}
                <Button variant="outline" size="small" onClick={retry}>
                  {t("Retry", "Повторити")}
                </Button>
              </p>
            )}
            {detail?.relationships.length === 0 && (
              <p className="muted">
                {t(
                  "No relationships recorded.",
                  "Родинних зв’язків ще не додано.",
                )}
              </p>
            )}
            <ul className="relationships">
              {detail?.relationships.map((edge) => {
                const other = detail.people.find(
                  (item) =>
                    item.id ===
                    (edge.source === person.id ? edge.target : edge.source),
                );
                if (!other) return null;
                const label = relationshipLabel(edge, person.id, t, other.sex);
                const unionDate =
                  edge.details.type === "partner" &&
                  edge.details.start.qualifier !== "unknown"
                    ? ` · ${formatDate(edge.details.start, language)}`
                    : "";
                const unionEnd =
                  edge.details.type === "partner" && unionHasEnded(edge.details)
                    ? edge.details.end.qualifier === "unknown"
                      ? t("Ended", "Завершено")
                      : t(
                          `Ended ${formatDate(edge.details.end, language)}`,
                          `Завершено ${formatDate(edge.details.end, language)}`,
                        )
                    : "";
                return (
                  <li key={edge.id}>
                    <button
                      type="button"
                      className="relative-link"
                      onClick={() => onFocus(other.id)}
                    >
                      {edge.details.type === "partner" ? (
                        <Heart />
                      ) : (
                        <UserRound />
                      )}
                      <span>
                        <strong>{personLabel(other, t)}</strong>
                        <small>
                          {label}
                          {unionDate}
                          {unionEnd && ` · ${unionEnd}`} ·{" "}
                          {lifeLabel(other, language)}
                        </small>
                      </span>
                    </button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t(
                        `Edit ${label.toLowerCase()} link to ${personLabel(other, t)}`,
                        `Редагувати зв’язок з особою «${personLabel(other, t)}»`,
                      )}
                      onClick={() =>
                        onEdit({ kind: "relationship", edge, person, other })
                      }
                    >
                      <Pencil />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
          <section
            className="relative-actions"
            aria-label={t("Add relatives", "Додати родичів")}
          >
            {relativeActions.map(([action, Icon]) => (
              <Button
                key={action}
                variant="outline"
                disabled={action === "sibling" && !detail}
                onClick={() => add(action)}
              >
                <Icon />
                {relativeActionLabel(action, t)}
              </Button>
            ))}
          </section>
          {derived.length > 0 && (
            <section className="kinship-section">
              <h3 className="section-label">
                {t("Kinship in this view", "Спорідненість у цьому вигляді")}
              </h3>
              <ul className="relationships">
                {derived.map(({ person: relative, labels }) => (
                  <li key={relative.id}>
                    <button
                      type="button"
                      className="relative-link"
                      onClick={() => onFocus(relative.id)}
                    >
                      <UsersRound />
                      <span>
                        <strong>{personLabel(relative, t)}</strong>
                        <small>{labels.join(" · ")}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </aside>
  );
}
