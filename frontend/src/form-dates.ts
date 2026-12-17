import { unknownDate, type DateValue, type Point } from "./domain";

export type PointDraft = { year: string; month?: string; day?: string };
export type DateDraft = {
  qualifier: DateValue["qualifier"];
  start?: PointDraft;
  end?: PointDraft;
};

export const blankCompletePoint: PointDraft = { year: "", month: "", day: "" };
export const blankRecordedDate: DateDraft = {
  qualifier: "exact",
  start: blankCompletePoint,
};

function pointDraft(point: Point): PointDraft {
  return {
    year: String(point.year),
    month: point.month == null ? undefined : String(point.month),
    day: point.day == null ? undefined : String(point.day),
  };
}

export function dateDraft(value: DateValue): DateDraft {
  return {
    qualifier: value.qualifier,
    start: value.start ? pointDraft(value.start) : undefined,
    end: value.end ? pointDraft(value.end) : undefined,
  };
}

export function isBlankRecordedDate(draft: DateDraft): boolean {
  return (
    draft.qualifier === "exact" &&
    !draft.start?.year &&
    !draft.start?.month &&
    !draft.start?.day
  );
}

function pointValue(point: PointDraft): Point {
  return {
    year: Number(point.year),
    month: point.month === undefined ? undefined : Number(point.month),
    day: point.day === undefined ? undefined : Number(point.day),
  };
}

export function dateValue(draft: DateDraft, allowBlank = false): DateValue {
  if (allowBlank && isBlankRecordedDate(draft)) return unknownDate;
  return {
    qualifier: draft.qualifier,
    start: draft.start ? pointValue(draft.start) : undefined,
    end: draft.end ? pointValue(draft.end) : undefined,
  };
}
