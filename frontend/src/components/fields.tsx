import { useId, type ReactNode } from "react";
import {
  type DateValue,
  type Details,
  type PersonFields,
  type Point,
  unknownDate,
} from "../domain";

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

function DatePointFields({
  title,
  value,
  update,
}: {
  title: string;
  value: Point;
  update: (point: Point) => void;
}) {
  const precision =
    value.day != null ? "day" : value.month != null ? "month" : "year";
  return (
    <div className="point-fields">
      <Field label={`${title} precision`}>
        <select
          value={precision}
          onChange={(event) => {
            const next = event.target.value;
            update({
              year: value.year,
              month: next === "year" ? null : (value.month ?? 0),
              day: next === "day" ? (value.day ?? 0) : null,
            });
          }}
        >
          <option value="year">Year only</option>
          <option value="month">Month and year</option>
          <option value="day">Complete date</option>
        </select>
      </Field>
      <Field label={`${title} year`}>
        <input
          type="number"
          inputMode="numeric"
          required
          min={1}
          max={9999}
          placeholder="Year"
          value={value.year || ""}
          onChange={(event) =>
            update({ ...value, year: Number(event.target.value) })
          }
        />
      </Field>
      {value.month != null && (
        <Field label={`${title} month`}>
          <input
            type="number"
            inputMode="numeric"
            required
            min={1}
            max={12}
            placeholder="MM"
            value={value.month || ""}
            onChange={(event) =>
              update({ ...value, month: Number(event.target.value) })
            }
          />
        </Field>
      )}
      {value.day != null && (
        <Field label={`${title} day`}>
          <input
            type="number"
            inputMode="numeric"
            required
            min={1}
            max={31}
            placeholder="DD"
            value={value.day || ""}
            onChange={(event) =>
              update({ ...value, day: Number(event.target.value) })
            }
          />
        </Field>
      )}
    </div>
  );
}

export function DateField({
  label,
  value,
  update,
}: {
  label: string;
  value: DateValue;
  update: (date: DateValue) => void;
}) {
  const id = useId();
  return (
    <div className="date-field">
      <label className="field" htmlFor={id}>
        <span>{label}</span>
        <select
          id={id}
          value={value.qualifier}
          onChange={(event) => {
            const qualifier = event.target.value as DateValue["qualifier"];
            if (qualifier === "unknown") update(unknownDate);
            else
              update({
                qualifier,
                start: value.start ?? { year: 0 },
                end: qualifier === "range" ? (value.end ?? { year: 0 }) : null,
              });
          }}
        >
          <option value="unknown">Unknown</option>
          <option value="exact">Recorded date</option>
          <option value="circa">Approximate · circa</option>
          <option value="before">Before</option>
          <option value="after">After</option>
          <option value="range">Range</option>
        </select>
      </label>
      {value.qualifier !== "unknown" && value.start && (
        <DatePointFields
          title={value.qualifier === "range" ? `${label} from` : label}
          value={value.start}
          update={(start) => update({ ...value, start })}
        />
      )}
      {value.qualifier === "range" && value.end && (
        <DatePointFields
          title={`${label} to`}
          value={value.end}
          update={(end) => update({ ...value, end })}
        />
      )}
    </div>
  );
}

const nameFields = [
  ["given_name", "Given name"],
  ["patronymic", "Patronymic"],
  ["surname", "Surname"],
  ["birth_surname", "Birth surname"],
] as const;

export function PersonForm({
  value,
  aliasesText,
  update,
  updateAliases,
}: {
  value: PersonFields;
  aliasesText: string;
  update: (person: PersonFields) => void;
  updateAliases: (aliases: string) => void;
}) {
  return (
    <>
      <div className="form-columns">
        {nameFields.map(([key, label]) => (
          <Field key={key} label={label}>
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
      <Field label="Alternative names, one per line">
        <textarea
          rows={2}
          value={aliasesText}
          onChange={(event) => updateAliases(event.target.value)}
        />
      </Field>
      <Field label="Life status">
        <select
          value={value.life_status}
          onChange={(event) =>
            update({
              ...value,
              life_status: event.target.value as PersonFields["life_status"],
            })
          }
        >
          <option value="unknown">Unknown</option>
          <option value="living">Living</option>
          <option value="deceased">Deceased</option>
        </select>
      </Field>
      <DateField
        label="Birth date"
        value={value.birth}
        update={(birth) => update({ ...value, birth })}
      />
      {(value.life_status === "deceased" ||
        value.death.qualifier !== "unknown") && (
        <DateField
          label="Death date"
          value={value.death}
          update={(death) => update({ ...value, death })}
        />
      )}
    </>
  );
}

export function RelationshipFields({
  value,
  update,
}: {
  value: Details;
  update: (details: Details) => void;
}) {
  if (value.type === "parent") {
    return (
      <div className="form-columns">
        <Field label="Parentage kind">
          <select
            value={value.kind}
            onChange={(event) =>
              update({
                ...value,
                kind: event.target.value as typeof value.kind,
              })
            }
          >
            <option value="unspecified">Unspecified</option>
            <option value="biological">Biological</option>
            <option value="adoptive">Adoptive</option>
          </select>
        </Field>
        <Field label="Parent role">
          <select
            value={value.role}
            onChange={(event) =>
              update({
                ...value,
                role: event.target.value as typeof value.role,
              })
            }
          >
            <option value="unspecified">Unspecified</option>
            <option value="father">Father</option>
            <option value="mother">Mother</option>
          </select>
        </Field>
      </div>
    );
  }
  return (
    <>
      <Field label="Union kind">
        <select
          value={value.kind}
          onChange={(event) =>
            update({ ...value, kind: event.target.value as typeof value.kind })
          }
        >
          <option value="unspecified">Unspecified</option>
          <option value="marriage">Marriage</option>
          <option value="partnership">Partnership</option>
        </select>
      </Field>
      <DateField
        label="Start date"
        value={value.start}
        update={(start) => update({ ...value, start })}
      />
      <DateField
        label="End date"
        value={value.end}
        update={(end) => update({ ...value, end })}
      />
    </>
  );
}
