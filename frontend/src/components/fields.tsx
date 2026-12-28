import {
  CircleCheck,
  CircleQuestionMark,
  ExternalLink,
  type LucideIcon,
} from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import {
  biographyLimit,
  lifeStatusLabel,
  parentRole,
  parentRoleLabel,
  verificationLabel,
  type ParentDetails,
  type PartnerDetails,
  type PersonFields,
  type Sex,
} from "../domain";
import {
  blankCompletePoint,
  isBlankRecordedDate,
  type DateDraft,
  type PointDraft,
} from "../form-dates";
import { useLocale } from "../locale";
import { lifeMarkers, sexMarkers } from "./person-markers";

export type PersonDraft = Omit<
  PersonFields,
  "birth" | "death" | "sex" | "birthplace"
> & {
  sex?: Sex;
  birth: DateDraft;
  death: DateDraft;
  birthplaceName: string;
  birthplaceCoordinates: string;
};
export type DetailsDraft =
  | ParentDetails
  | (Omit<PartnerDetails, "start" | "end"> & {
      start: DateDraft;
      end: DateDraft;
    });

export function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={className ?? "field"}>
      <span>{label}</span>
      {children}
    </label>
  );
}

const dateParts = [
  {
    part: "day",
    label: "Day",
    ukrainian: "День",
    placeholder: "DD",
    localPlaceholder: "ДД",
    max: 31,
  },
  {
    part: "month",
    label: "Month",
    ukrainian: "Місяць",
    placeholder: "MM",
    localPlaceholder: "ММ",
    max: 12,
  },
  {
    part: "year",
    label: "Year",
    ukrainian: "Рік",
    placeholder: "Year",
    localPlaceholder: "Рік",
    max: 9999,
  },
] as const;

function DatePointFields({
  title,
  precisionLabel,
  value,
  update,
  required,
}: {
  title: string;
  precisionLabel: string;
  value: PointDraft;
  update: (point: PointDraft) => void;
  required: boolean;
}) {
  const { t } = useLocale();
  const inputs = useRef<
    Partial<Record<keyof PointDraft, HTMLInputElement | null>>
  >({});
  const precision =
    value.day != null ? "day" : value.month != null ? "month" : "year";
  return (
    <div className="point-fields">
      <Field label={precisionLabel}>
        <select
          aria-label={t(`${title} precision`, `${title} · точність`)}
          value={precision}
          onChange={(event) => {
            const next = event.target.value;
            update({
              year: value.year,
              month: next === "year" ? undefined : (value.month ?? ""),
              day: next === "day" ? (value.day ?? "") : undefined,
            });
          }}
        >
          <option value="year">{t("Year only", "Лише рік")}</option>
          <option value="month">{t("Month and year", "Місяць і рік")}</option>
          <option value="day">{t("Complete date", "Повна дата")}</option>
        </select>
      </Field>
      {dateParts.map(
        (
          { part, label, ukrainian, placeholder, localPlaceholder, max },
          index,
        ) =>
          value[part] !== undefined && (
            <Field key={part} label={t(label, ukrainian)}>
              <input
                aria-label={t(
                  `${title} ${part}`,
                  `${title} · ${ukrainian.toLowerCase()}`,
                )}
                ref={(input) => {
                  inputs.current[part] = input;
                }}
                type="number"
                inputMode="numeric"
                required={required}
                min={1}
                max={max}
                placeholder={t(placeholder, localPlaceholder)}
                value={value[part]}
                onChange={({ currentTarget: input, nativeEvent }) => {
                  update({ ...value, [part]: input.value });
                  const next = dateParts[index + 1];
                  if (
                    next &&
                    /^[0-9]{2}$/.test(input.value) &&
                    input.validity.valid &&
                    nativeEvent instanceof InputEvent &&
                    nativeEvent.inputType.startsWith("insert")
                  ) {
                    inputs.current[next.part]?.focus();
                  }
                }}
              />
            </Field>
          ),
      )}
    </div>
  );
}

export function DateField({
  label,
  value,
  update,
  allowBlank = false,
}: {
  label: string;
  value: DateDraft;
  update: (date: DateDraft) => void;
  allowBlank?: boolean;
}) {
  const { t } = useLocale();
  const id = useId();
  const blankPoint = allowBlank ? blankCompletePoint : { year: "" };
  return (
    <div className="date-field">
      <label className="field" htmlFor={id}>
        <span>{label}</span>
        <select
          id={id}
          value={value.qualifier}
          onChange={(event) => {
            const qualifier = event.target.value as DateDraft["qualifier"];
            if (qualifier === "unknown") update({ qualifier });
            else
              update({
                qualifier,
                start: value.start ?? blankPoint,
                end:
                  qualifier === "range" ? (value.end ?? blankPoint) : undefined,
              });
          }}
        >
          <option value="unknown">{t("Unknown", "Невідомо")}</option>
          <option value="exact">{t("Recorded date", "Записана дата")}</option>
          <option value="circa">
            {t("Approximate · circa", "Приблизна дата")}
          </option>
          <option value="before">{t("Before", "До")}</option>
          <option value="after">{t("After", "Після")}</option>
          <option value="range">{t("Range", "Проміжок")}</option>
        </select>
      </label>
      {value.qualifier !== "unknown" && value.start && (
        <DatePointFields
          title={
            value.qualifier === "range"
              ? t(`${label} from`, `${label} · від`)
              : label
          }
          precisionLabel={
            value.qualifier === "range"
              ? t("From · precision", "Від · точність")
              : t("Precision", "Точність")
          }
          value={value.start}
          update={(start) => update({ ...value, start })}
          required={!allowBlank || !isBlankRecordedDate(value)}
        />
      )}
      {value.qualifier === "range" && value.end && (
        <DatePointFields
          title={t(`${label} to`, `${label} · до`)}
          precisionLabel={t("To · precision", "До · точність")}
          value={value.end}
          update={(end) => update({ ...value, end })}
          required
        />
      )}
    </div>
  );
}

const nameFields = [
  ["given_name", "Given name", "Ім’я"],
  ["patronymic", "Patronymic", "По батькові"],
  ["surname", "Surname", "Прізвище"],
  ["birth_surname", "Birth surname", "Прізвище при народженні"],
] as const;

function PersonToggle<Value extends string>({
  label,
  value,
  options,
  onChange,
  required,
  disabled,
}: {
  label: string;
  value: Value | undefined;
  options: { value: Value; label: string; Icon: LucideIcon }[];
  onChange: (value: Value) => void;
  required?: boolean;
  disabled?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="person-toggle" disabled={disabled}>
      <legend>{label}</legend>
      <div className="person-toggle-options">
        {options.map(({ value: option, label, Icon }) => (
          <label key={option} className="person-toggle-option">
            <input
              type="radio"
              name={name}
              value={option}
              checked={value === option}
              required={required}
              onChange={() => onChange(option)}
            />
            <span>
              <Icon size={16} aria-hidden="true" />
              {label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function PersonForm({
  value,
  aliasesText,
  update,
  updateAliases,
  creating,
  sexLocked,
}: {
  value: PersonDraft;
  aliasesText: string;
  update: (person: PersonDraft) => void;
  updateAliases: (aliases: string) => void;
  creating: boolean;
  sexLocked: boolean;
}) {
  const { t } = useLocale();
  const coordinatesHintId = useId();
  return (
    <>
      <div className="form-columns">
        {nameFields.map(([key, en, uk]) => (
          <Field key={key} label={t(en, uk)}>
            <input
              autoComplete="off"
              maxLength={160}
              value={value[key] ?? ""}
              onChange={(event) =>
                update({ ...value, [key]: event.target.value || null })
              }
            />
          </Field>
        ))}
      </div>
      <Field
        label={t(
          "Alternative names, one per line",
          "Інші імена, по одному в рядку",
        )}
      >
        <textarea
          rows={2}
          value={aliasesText}
          onChange={(event) => updateAliases(event.target.value)}
        />
      </Field>
      <div className="form-columns">
        <PersonToggle
          label={t("Sex", "Стать")}
          value={value.sex}
          options={Object.values(sexMarkers).map((option) => ({
            ...option,
            label: t(option.label, option.ukrainian),
          }))}
          onChange={(sex) => update({ ...value, sex })}
          required
          disabled={sexLocked}
        />
        <PersonToggle
          label={
            value.life_status === "unknown"
              ? t("Life status · Unknown", "Статус життя · невідомо")
              : t("Life status", "Статус життя")
          }
          value={
            value.life_status === "unknown" ? undefined : value.life_status
          }
          options={Object.values(lifeMarkers).map((option) => ({
            ...option,
            label: lifeStatusLabel(option.value, value.sex, t),
          }))}
          onChange={(life_status) => update({ ...value, life_status })}
        />
      </div>
      <PersonToggle
        label={t("Verification status", "Статус перевірки")}
        value={value.verification_status}
        options={[
          {
            value: "real",
            label: verificationLabel("real", t),
            Icon: CircleCheck,
          },
          {
            value: "alleged",
            label: verificationLabel("alleged", t),
            Icon: CircleQuestionMark,
          },
        ]}
        onChange={(verification_status) =>
          update({ ...value, verification_status })
        }
        required
      />
      <DateField
        label={t("Birth date", "Дата народження")}
        value={value.birth}
        update={(birth) => update({ ...value, birth })}
        allowBlank={creating}
      />
      {(value.life_status === "deceased" ||
        (value.death.qualifier !== "unknown" &&
          (!creating || !isBlankRecordedDate(value.death)))) && (
        <DateField
          label={t("Death date", "Дата смерті")}
          value={value.death}
          update={(death) => update({ ...value, death })}
          allowBlank={creating}
        />
      )}
      <fieldset className="details-area birthplace-fields">
        <legend>{t("Birthplace", "Місце народження")}</legend>
        <a
          className="button button-outline button-small"
          href="https://www.google.com/maps"
          target="_blank"
          rel="noopener noreferrer"
          title={t("Opens in a new tab", "Відкривається в новій вкладці")}
        >
          {t("Open Google Maps", "Відкрити Google Maps")}
          <ExternalLink size={14} aria-hidden="true" />
        </a>
        <div className="form-columns">
          <Field label={t("Place name", "Назва місця")}>
            <input
              maxLength={240}
              value={value.birthplaceName}
              onChange={(event) =>
                update({ ...value, birthplaceName: event.target.value })
              }
            />
          </Field>
          <Field label={t("Latitude, longitude", "Широта, довгота")}>
            <input
              aria-describedby={coordinatesHintId}
              autoComplete="off"
              maxLength={64}
              placeholder="49.8397, 24.0297"
              value={value.birthplaceCoordinates}
              onChange={(event) =>
                update({ ...value, birthplaceCoordinates: event.target.value })
              }
            />
          </Field>
        </div>
        <p id={coordinatesHintId} className="birthplace-hint">
          {t(
            "Right-click a spot in Google Maps, click the coordinates to copy them, then paste them here.",
            "У Google Maps клацніть місце правою кнопкою миші, натисніть на координати, щоб скопіювати їх, і вставте їх сюди.",
          )}
        </p>
      </fieldset>
      <Field label={t("Biography (Markdown)", "Біографія (Markdown)")}>
        <textarea
          rows={7}
          maxLength={biographyLimit}
          value={value.biography ?? ""}
          onChange={(event) =>
            update({ ...value, biography: event.target.value || null })
          }
        />
      </Field>
    </>
  );
}

export function RelationshipFields({
  value,
  update,
  parentSex,
}: {
  value: DetailsDraft;
  update: (details: DetailsDraft) => void;
  parentSex?: Sex;
}) {
  const { language, t } = useLocale();
  if (value.type === "parent") {
    return (
      <div className="form-columns">
        <Field label={t("Parentage kind", "Тип батьківства")}>
          <select
            value={value.kind}
            onChange={(event) =>
              update({
                ...value,
                kind: event.target.value as typeof value.kind,
              })
            }
          >
            <option value="unspecified">
              {t("Unspecified", "Не вказано")}
            </option>
            <option value="biological">{t("Biological", "Біологічне")}</option>
            <option value="adoptive">{t("Adoptive", "Усиновлення")}</option>
          </select>
        </Field>
        <Field label={t("Parent role", "Роль у родині")}>
          <input
            className="parent-role-value"
            readOnly
            value={
              parentSex
                ? language === "en"
                  ? parentRole(parentSex)
                  : parentRoleLabel(parentRole(parentSex), t)
                : ""
            }
            placeholder={t("Select a parent", "Виберіть когось із батьків")}
          />
        </Field>
      </div>
    );
  }
  return (
    <>
      <Field label={t("Union kind", "Тип союзу")}>
        <select
          value={value.kind}
          onChange={(event) =>
            update({ ...value, kind: event.target.value as typeof value.kind })
          }
        >
          <option value="unspecified">{t("Unspecified", "Не вказано")}</option>
          <option value="marriage">{t("Marriage", "Шлюб")}</option>
          <option value="partnership">{t("Partnership", "Партнерство")}</option>
        </select>
      </Field>
      <DateField
        label={t("Start date", "Дата початку")}
        value={value.start}
        update={(start) => update({ ...value, start })}
      />
      <DateField
        label={t("End date", "Дата завершення")}
        value={value.end}
        update={(end) => update({ ...value, end })}
      />
      {value.end.qualifier === "unknown" && (
        <label className="check-field">
          <input
            type="checkbox"
            checked={value.ended_without_date}
            onChange={(event) =>
              update({ ...value, ended_without_date: event.target.checked })
            }
          />
          <span>
            {t("Union ended, date unknown", "Союз завершився, дата невідома")}
          </span>
        </label>
      )}
    </>
  );
}
