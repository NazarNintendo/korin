import { useState, type FormEvent } from "react";
import { api } from "../api";
import {
  emptyPerson,
  parentDetails,
  partnerDetails,
  personName,
  type Details,
  type Graph,
  type Person,
  type PersonFields,
  type Relationship,
  type RelativeAction,
  type RelativeInput,
} from "../domain";
import { PersonForm, RelationshipFields } from "./fields";
import { PersonPicker, SearchResults } from "./search";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

export type EditMode =
  | { kind: "home" }
  | { kind: "person"; person: Person }
  | {
      kind: "relative";
      action: RelativeAction;
      person: Person;
      neighbors?: Graph;
    }
  | { kind: "relationship"; edge: Relationship; person: Person; other: Person };

function editable(person?: Person): PersonFields {
  if (!person) return emptyPerson;
  return {
    given_name: person.given_name,
    patronymic: person.patronymic,
    surname: person.surname,
    birth_surname: person.birth_surname,
    aliases: person.aliases,
    life_status: person.life_status,
    birth: person.birth,
    death: person.death,
  };
}

function relativeTitle(action: RelativeAction): string {
  return `Add ${action}`;
}

export function Editor({
  mode,
  onClose,
  onSaved,
}: {
  mode: EditMode;
  onClose: () => void;
  onSaved: (person?: Person) => void;
}) {
  const relative = mode.kind === "relative" ? mode : undefined;
  const relationship = mode.kind === "relationship" ? mode : undefined;
  const [fields, setFields] = useState(() =>
    editable(mode.kind === "person" ? mode.person : undefined),
  );
  const [aliases, setAliases] = useState(fields.aliases.join("\n"));
  const [details, setDetails] = useState<Details>(() => {
    if (relationship) return relationship.edge.details;
    if (relative?.action === "partner") return partnerDetails;
    const role =
      relative?.action === "father" || relative?.action === "mother"
        ? relative.action
        : "unspecified";
    return { ...parentDetails, role };
  });
  const [existing, setExisting] = useState<Person>();
  const [linkExisting, setLinkExisting] = useState(false);
  const [includeSecond, setIncludeSecond] = useState(false);
  const [second, setSecond] = useState<Person>();
  const [secondDetails, setSecondDetails] = useState(parentDetails);
  const [shared, setShared] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const parentIds = new Set(
    relative?.neighbors?.relationships
      .filter(
        (edge) =>
          edge.details.type === "parent" && edge.target === relative.person.id,
      )
      .map((edge) => edge.source),
  );
  const parents =
    relative?.neighbors?.people.filter((person) => parentIds.has(person.id)) ??
    [];
  const sibling = relative?.action === "sibling";
  const searchName = (
    fields.surname ||
    fields.given_name ||
    fields.birth_surname ||
    ""
  ).trim();
  const needsParent = sibling && parents.length === 0;
  const title =
    mode.kind === "home"
      ? "Add yourself"
      : mode.kind === "person"
        ? "Edit person"
        : mode.kind === "relative"
          ? relativeTitle(mode.action)
          : "Edit relationship";
  const description =
    mode.kind === "home"
      ? "Your record becomes the starting point for the tree."
      : mode.kind === "person"
        ? "Record the names and dates you know."
        : mode.kind === "relative"
          ? `Link a relative to ${personName(mode.person)}.`
          : `${personName(mode.person)} and ${personName(mode.other)}`;

  function selectExisting(person: Person) {
    setExisting(person);
    setLinkExisting(true);
    if (second?.id === person.id) setSecond(undefined);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || needsParent) return;
    setError("");
    setBusy(true);
    const person: PersonFields = {
      ...fields,
      ...Object.fromEntries(
        (["given_name", "patronymic", "surname", "birth_surname"] as const).map(
          (key) => [key, fields[key]?.trim() || null],
        ),
      ),
      aliases: aliases
        .split("\n")
        .map((name) => name.trim())
        .filter(Boolean),
    };
    try {
      if (mode.kind === "home") onSaved(await api.createHome(person));
      if (mode.kind === "person")
        onSaved(await api.editPerson(mode.person.id, person));
      if (mode.kind === "relationship") {
        if (confirmUnlink) await api.unlink(mode.edge.id);
        else await api.editRelationship(mode.edge.id, details);
        onSaved();
      }
      if (mode.kind === "relative") {
        if (linkExisting && !existing)
          throw new Error("Select an existing person.");
        if (includeSecond && !second)
          throw new Error("Select the second parent or turn off that option.");
        const action =
          mode.action === "father" || mode.action === "mother"
            ? "parent"
            : mode.action;
        if (!linkExisting && !confirmNew && searchName.length >= 2) {
          const matches = await api.search(searchName);
          if (matches.some((match) => match.id !== mode.person.id)) {
            setConfirmNew(true);
            return;
          }
        }
        const input: RelativeInput = {
          action,
          ...(linkExisting ? { existing_id: existing?.id } : { person }),
          ...(sibling
            ? {
                shared_parents: shared.map((id) => ({
                  id,
                  details: parentDetails,
                })),
              }
            : { details }),
          ...(includeSecond && second
            ? { second_parent: { id: second.id, details: secondDetails } }
            : {}),
        };
        const saved = await api.addRelative(mode.person.id, input);
        onSaved(saved.person);
      }
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Save failed. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={title}
      description={description}
      busy={busy}
      onClose={onClose}
    >
      <form className="editor-form" onSubmit={(event) => void save(event)}>
        <fieldset disabled={busy} className="editor-fields">
          {relative && !needsParent && (
            <div
              className="segment editor-segment"
              role="group"
              aria-label="Record source"
            >
              <Button
                variant="ghost"
                aria-pressed={!linkExisting}
                onClick={() => setLinkExisting(false)}
              >
                Create person
              </Button>
              <Button
                variant="ghost"
                aria-pressed={linkExisting}
                onClick={() => setLinkExisting(true)}
              >
                Link existing
              </Button>
            </div>
          )}
          {needsParent ? (
            <p className="editor-note">
              Add a known parent to this person first. Then choose which parents
              the siblings share.
            </p>
          ) : relative && linkExisting ? (
            <PersonPicker
              label="Person to link"
              value={existing}
              exclude={[relative.person.id, second?.id ?? ""]}
              onPick={setExisting}
            />
          ) : (
            !relationship && (
              <PersonForm
                value={fields}
                aliasesText={aliases}
                update={(value) => {
                  setFields(value);
                  setConfirmNew(false);
                }}
                updateAliases={setAliases}
              />
            )
          )}
          {relative &&
            !linkExisting &&
            !needsParent &&
            searchName.length >= 2 && (
              <SearchResults
                query={searchName}
                exclude={[relative.person.id]}
                onPick={selectExisting}
                suggestions
              />
            )}
          {confirmNew && !linkExisting && (
            <p className="editor-note" role="status">
              Review the possible matches above, or choose Create separate
              record.
            </p>
          )}
          {(relationship || (relative && !sibling)) && !confirmUnlink && (
            <div className="details-area">
              <h3>Relationship details</h3>
              <RelationshipFields value={details} update={setDetails} />
            </div>
          )}
          {sibling && !needsParent && (
            <fieldset className="details-area shared-parents">
              <legend>Shared parents</legend>
              {parents.map((person) => (
                <label key={person.id} className="check-field">
                  <input
                    type="checkbox"
                    checked={shared.includes(person.id)}
                    onChange={(event) =>
                      setShared(
                        event.target.checked
                          ? [...shared, person.id]
                          : shared.filter((id) => id !== person.id),
                      )
                    }
                  />
                  {personName(person)}
                </label>
              ))}
            </fieldset>
          )}
          {relative?.action === "child" && (
            <div className="details-area">
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={includeSecond}
                  onChange={(event) => setIncludeSecond(event.target.checked)}
                />
                Add a second parent
              </label>
              {includeSecond && (
                <>
                  <PersonPicker
                    label="Second parent"
                    exclude={[relative.person.id, existing?.id ?? ""]}
                    value={second}
                    onPick={setSecond}
                  />
                  <RelationshipFields
                    value={secondDetails}
                    update={(value) => {
                      if (value.type === "parent") setSecondDetails(value);
                    }}
                  />
                </>
              )}
            </div>
          )}
          {confirmUnlink && (
            <p className="editor-note">
              Remove this link from the tree? Both people stay in the archive
              and remain searchable.
            </p>
          )}
          {error && (
            <p role="alert" className="error-note">
              {error}
            </p>
          )}
        </fieldset>
        <footer className="dialog-actions">
          {relationship && !confirmUnlink && (
            <Button
              variant="danger"
              className="unlink-button"
              onClick={() => {
                setConfirmUnlink(true);
                setError("");
              }}
              disabled={busy}
            >
              Unlink
            </Button>
          )}
          <Button
            variant="outline"
            disabled={busy}
            onClick={confirmUnlink ? () => setConfirmUnlink(false) : onClose}
          >
            {needsParent ? "Close" : "Cancel"}
          </Button>
          {!needsParent && (
            <Button
              type="submit"
              variant={confirmUnlink ? "danger" : "default"}
              disabled={busy}
            >
              {busy
                ? "Saving…"
                : confirmUnlink
                  ? "Unlink relationship"
                  : confirmNew && !linkExisting
                    ? "Create separate record"
                    : "Save"}
            </Button>
          )}
        </footer>
      </form>
    </Dialog>
  );
}
