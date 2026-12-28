import { useId, useState, type FormEvent } from "react";
import { api } from "../api";
import { errorText } from "../api-errors";
import { formatCoordinates, parseCoordinates } from "../coordinates";
import {
  emptyPerson,
  parentDetails,
  parentRole,
  parentRoleLabel,
  partnerDetails,
  personLabel,
  relativeActionLabel,
  type Graph,
  type Person,
  type PersonFields,
  type Relationship,
  type RelativeAction,
  type RelativeInput,
  type Sex,
} from "../domain";
import { blankRecordedDate, dateDraft, dateValue } from "../form-dates";
import { useLocale, type Translate } from "../locale";
import {
  PersonForm,
  RelationshipFields,
  type DetailsDraft,
  type PersonDraft,
} from "./fields";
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

function editable(person?: Person, sex?: Sex): PersonDraft {
  if (!person)
    return {
      ...emptyPerson,
      birthplaceName: "",
      birthplaceCoordinates: "",
      sex,
      life_status: "living",
      birth: blankRecordedDate,
      death: blankRecordedDate,
    };
  return {
    ...person,
    birthplaceName: person.birthplace?.name ?? "",
    birthplaceCoordinates: person.birthplace
      ? formatCoordinates(person.birthplace)
      : "",
    birth: dateDraft(person.birth),
    death: dateDraft(person.death),
  };
}

function personInput(
  fields: PersonDraft,
  aliases: string,
  creating: boolean,
  t: Translate,
): PersonFields {
  if (!fields.sex)
    throw new Error(
      t("Select Male or Female.", "Виберіть чоловічу або жіночу стать."),
    );
  const name = fields.birthplaceName.trim();
  const coordinates = parseCoordinates(fields.birthplaceCoordinates);
  let birthplace = null;
  if (name || fields.birthplaceCoordinates.trim()) {
    if (!name || !coordinates)
      throw new Error(
        t(
          "Enter a birthplace name and decimal coordinates (latitude, longitude).",
          "Вкажіть назву місця народження та десяткові координати (широту, довготу).",
        ),
      );
    birthplace = { name, ...coordinates };
  }
  return {
    sex: fields.sex,
    given_name: fields.given_name?.trim() || null,
    patronymic: fields.patronymic?.trim() || null,
    surname: fields.surname?.trim() || null,
    birth_surname: fields.birth_surname?.trim() || null,
    aliases: aliases
      .split("\n")
      .map((name) => name.trim())
      .filter(Boolean),
    life_status: fields.life_status,
    verification_status: fields.verification_status,
    birth: dateValue(fields.birth, creating),
    birthplace,
    biography: fields.biography?.trim() ? fields.biography : null,
    death: dateValue(fields.death, creating),
  };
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
  const { t } = useLocale();
  const relative = mode.kind === "relative" ? mode : undefined;
  const relationship = mode.kind === "relationship" ? mode : undefined;
  const requiredSex =
    relative?.action === "mother"
      ? "female"
      : relative?.action === "father"
        ? "male"
        : undefined;
  const formId = useId();
  const [fields, setFields] = useState(() =>
    editable(mode.kind === "person" ? mode.person : undefined, requiredSex),
  );
  const [aliases, setAliases] = useState(fields.aliases.join("\n"));
  const [details, setDetails] = useState<DetailsDraft>(() => {
    const previous = relationship?.edge.details;
    if (previous?.type === "parent") return previous;
    if (previous?.type === "partner" || relative?.action === "partner") {
      const partner = previous ?? partnerDetails;
      return {
        ...partner,
        start: dateDraft(partner.start),
        end: dateDraft(partner.end),
      };
    }
    return parentDetails;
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
  const searchName = [
    fields.given_name,
    fields.patronymic,
    fields.surname,
    fields.birth_surname,
  ]
    .map((name) => name?.trim())
    .filter(Boolean)
    .join(" ");
  const creating = mode.kind === "home" || mode.kind === "relative";
  const relationshipParent =
    relationship &&
    (relationship.edge.source === relationship.person.id
      ? relationship.person
      : relationship.other);
  const parentSex =
    relationshipParent?.sex ??
    (relative?.action === "child"
      ? relative.person.sex
      : ((linkExisting ? existing?.sex : fields.sex) ?? requiredSex));
  const needsParent = sibling && parents.length === 0;
  const title =
    mode.kind === "home"
      ? t("Add yourself", "Додати себе")
      : mode.kind === "person"
        ? t("Edit person", "Редагувати особу")
        : mode.kind === "relative"
          ? relativeActionLabel(mode.action, t)
          : t("Edit relationship", "Редагувати зв’язок");
  const description =
    mode.kind === "home"
      ? t(
          "Your record becomes the starting point for the tree.",
          "Ваш запис стане початком родинного дерева.",
        )
      : mode.kind === "person"
        ? t("Update this person’s record.", "Оновіть відомості про цю особу.")
        : mode.kind === "relative"
          ? t(
              `Link a relative to ${personLabel(mode.person, t)}.`,
              `Додайте родича до запису «${personLabel(mode.person, t)}».`,
            )
          : t(
              `${personLabel(mode.person, t)} and ${personLabel(mode.other, t)}`,
              `${personLabel(mode.person, t)} і ${personLabel(mode.other, t)}`,
            );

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
    const relationshipDetails =
      details.type === "partner"
        ? {
            ...details,
            start: dateValue(details.start),
            end: dateValue(details.end),
          }
        : details;
    try {
      if (mode.kind === "home")
        onSaved(await api.createHome(personInput(fields, aliases, true, t)));
      if (mode.kind === "person")
        onSaved(
          await api.editPerson(
            mode.person.id,
            personInput(fields, aliases, false, t),
          ),
        );
      if (mode.kind === "relationship") {
        if (confirmUnlink) await api.unlink(mode.edge.id);
        else await api.editRelationship(mode.edge.id, relationshipDetails);
        onSaved();
      }
      if (mode.kind === "relative") {
        if (linkExisting && !existing)
          throw new Error(
            t("Select an existing person.", "Виберіть особу з архіву."),
          );
        if (includeSecond && !second)
          throw new Error(
            t(
              "Select the second parent or turn off that option.",
              "Виберіть другого з батьків або вимкніть цю опцію.",
            ),
          );
        if (!linkExisting && !confirmNew && searchName.length >= 2) {
          const matches = await api.search(searchName, { sex: fields.sex });
          if (matches.some((match) => match.id !== mode.person.id)) {
            setConfirmNew(true);
            return;
          }
        }
        const input: RelativeInput = {
          action: mode.action,
          ...(linkExisting
            ? { existing_id: existing?.id }
            : { person: personInput(fields, aliases, true, t) }),
          ...(sibling
            ? {
                shared_parents: shared.map((id) => ({
                  id,
                  details: parentDetails,
                })),
              }
            : { details: relationshipDetails }),
          ...(includeSecond && second
            ? { second_parent: { id: second.id, details: secondDetails } }
            : {}),
        };
        const saved = await api.addRelative(mode.person.id, input);
        onSaved(saved.person);
      }
    } catch (reason) {
      setError(
        errorText(
          reason,
          t,
          t(
            "Save failed. Try again.",
            "Не вдалося зберегти. Спробуйте ще раз.",
          ),
        ),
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
      <form
        id={formId}
        className="editor-form"
        onSubmit={(event) => void save(event)}
      >
        <fieldset disabled={busy} className="editor-fields">
          {relative && !needsParent && (
            <div
              className="segment editor-segment"
              role="group"
              aria-label={t("Record source", "Джерело запису")}
            >
              <Button
                variant="ghost"
                aria-pressed={!linkExisting}
                onClick={() => setLinkExisting(false)}
              >
                {t("Create person", "Створити запис")}
              </Button>
              <Button
                variant="ghost"
                aria-pressed={linkExisting}
                onClick={() => setLinkExisting(true)}
              >
                {t("Link existing", "Вибрати з архіву")}
              </Button>
            </div>
          )}
          {needsParent ? (
            <p className="editor-note">
              {t(
                "Add a known parent to this person first. Then choose which parents the siblings share.",
                "Спочатку додайте до запису когось із батьків. Потім виберіть спільних батьків для братів і сестер.",
              )}
            </p>
          ) : relative && linkExisting ? (
            <PersonPicker
              label={t("Person to link", "Особа для зв’язку")}
              value={existing}
              exclude={[relative.person.id, second?.id ?? ""]}
              onPick={setExisting}
              sex={requiredSex}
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
                creating={creating}
                sexLocked={requiredSex !== undefined}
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
                sex={fields.sex}
                onPick={selectExisting}
                suggestions
              />
            )}
          {confirmNew && !linkExisting && (
            <p className="editor-note" role="status">
              {t(
                "Review the possible matches above, or choose Create separate record.",
                "Перегляньте можливі збіги вище або виберіть «Створити окремий запис».",
              )}
            </p>
          )}
          {(relationship || (relative && !sibling)) && !confirmUnlink && (
            <div className="details-area">
              <h3>{t("Relationship details", "Відомості про зв’язок")}</h3>
              <RelationshipFields
                value={details}
                update={setDetails}
                parentSex={parentSex}
              />
            </div>
          )}
          {sibling && !needsParent && (
            <fieldset className="details-area shared-parents">
              <legend>{t("Shared parents", "Спільні батьки")}</legend>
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
                  <span>
                    {personLabel(person, t)} ·{" "}
                    {parentRoleLabel(parentRole(person.sex), t).toLowerCase()}
                  </span>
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
                {t("Add a second parent", "Додати другого з батьків")}
              </label>
              {includeSecond && (
                <>
                  <PersonPicker
                    label={t("Second parent", "Другий із батьків")}
                    exclude={[relative.person.id, existing?.id ?? ""]}
                    value={second}
                    onPick={setSecond}
                  />
                  <RelationshipFields
                    value={secondDetails}
                    parentSex={second?.sex}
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
              {t(
                "Remove this link from the tree? Both people stay in the archive and remain searchable.",
                "Видалити цей зв’язок із дерева? Обидві особи залишаться в архіві й будуть доступні в пошуку.",
              )}
            </p>
          )}
          {error && (
            <p role="alert" className="error-note">
              {error}
            </p>
          )}
        </fieldset>
      </form>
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
            {t("Unlink", "Видалити зв’язок")}
          </Button>
        )}
        <Button
          variant="outline"
          disabled={busy}
          onClick={confirmUnlink ? () => setConfirmUnlink(false) : onClose}
        >
          {needsParent ? t("Close", "Закрити") : t("Cancel", "Скасувати")}
        </Button>
        {!needsParent && (
          <Button
            type="submit"
            form={formId}
            variant={confirmUnlink ? "danger" : "default"}
            disabled={busy}
          >
            {busy
              ? t("Saving…", "Збереження…")
              : confirmUnlink
                ? t("Unlink relationship", "Підтвердити видалення зв’язку")
                : confirmNew && !linkExisting
                  ? t("Create separate record", "Створити окремий запис")
                  : t("Save", "Зберегти")}
          </Button>
        )}
      </footer>
    </Dialog>
  );
}
