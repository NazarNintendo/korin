import {
  ArrowUpRight,
  Heart,
  Home,
  Pencil,
  PersonStanding,
  UserRound,
  UserRoundPlus,
  UsersRound,
} from "lucide-react";
import {
  formatDate,
  initials,
  lifeLabel,
  personName,
  relationshipLabel,
  type Graph,
  type Person,
  type RelativeAction,
} from "../domain";
import { visibleKin } from "../kinship";
import type { EditMode } from "./editor";
import { Button } from "./ui/button";

const relativeActions = [
  ["father", "Add father", UserRound],
  ["mother", "Add mother", UserRound],
  ["parent", "Add parent", UserRoundPlus],
  ["child", "Add child", PersonStanding],
  ["sibling", "Add sibling", UsersRound],
  ["partner", "Add partner", Heart],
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
  const derived = person && graph ? visibleKin(graph, person.id) : [];
  function add(action: RelativeAction) {
    if (person) onEdit({ kind: "relative", person, action, neighbors: detail });
  }
  return (
    <aside
      id="person-inspector"
      className="inspector"
      aria-label="Person details"
    >
      {!person ? (
        <div className="inspector-placeholder">
          Select a person to view their record.
        </div>
      ) : (
        <>
          <p className="section-label">Selected person</p>
          <div className="identity">
            <span className="initials">{initials(person)}</span>
            <div>
              <h2>{personName(person)}</h2>
              <p>{lifeLabel(person)}</p>
            </div>
          </div>
          {(person.birth_surname ||
            person.aliases.length > 0 ||
            person.life_status !== "unknown") && (
            <dl className="identity-details">
              {person.birth_surname && (
                <>
                  <dt>Birth surname</dt>
                  <dd>{person.birth_surname}</dd>
                </>
              )}
              {person.aliases.length > 0 && (
                <>
                  <dt>Also known as</dt>
                  <dd>{person.aliases.join(", ")}</dd>
                </>
              )}
              {person.life_status !== "unknown" && (
                <>
                  <dt>Life status</dt>
                  <dd>{person.life_status}</dd>
                </>
              )}
            </dl>
          )}
          <div className="inspector-actions">
            <Button
              variant="outline"
              onClick={() => onEdit({ kind: "person", person })}
            >
              <Pencil /> Edit person
            </Button>
            {person.id !== focus && (
              <Button variant="ghost" onClick={() => onFocus(person.id)}>
                <ArrowUpRight /> Focus tree
              </Button>
            )}
            {person.id !== home && (
              <Button variant="ghost" onClick={() => void onHome(person.id)}>
                <Home /> Make home
              </Button>
            )}
            {person.id === home && (
              <span className="home-note">
                <Home size={14} /> Home person
              </span>
            )}
          </div>
          <section className="relationship-section">
            <h3 className="section-label">Relationships</h3>
            {loading && !detail && (
              <p className="muted" role="status">
                Loading relationships…
              </p>
            )}
            {error && (
              <p className="error-note" role="alert">
                {error}{" "}
                <Button variant="outline" size="small" onClick={retry}>
                  Retry
                </Button>
              </p>
            )}
            {detail?.relationships.length === 0 && (
              <p className="muted">No relationships recorded.</p>
            )}
            <ul className="relationships">
              {detail?.relationships.map((edge) => {
                const other = detail.people.find(
                  (item) =>
                    item.id ===
                    (edge.source === person.id ? edge.target : edge.source),
                );
                if (!other) return null;
                const label = relationshipLabel(edge, person.id);
                const unionDate =
                  edge.details.type === "partner" &&
                  edge.details.start.qualifier !== "unknown"
                    ? ` · ${formatDate(edge.details.start)}`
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
                        <strong>{personName(other)}</strong>
                        <small>
                          {label}
                          {unionDate} · {lifeLabel(other)}
                        </small>
                      </span>
                    </button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${label.toLowerCase()} link to ${personName(other)}`}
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
          <section className="relative-actions" aria-label="Add relatives">
            {relativeActions.map(([action, text, Icon]) => (
              <Button
                key={action}
                variant="outline"
                disabled={action === "sibling" && !detail}
                onClick={() => add(action)}
              >
                <Icon />
                {text}
              </Button>
            ))}
          </section>
          {derived.length > 0 && (
            <section className="kinship-section">
              <h3 className="section-label">Kinship in this view</h3>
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
                        <strong>{personName(relative)}</strong>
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
