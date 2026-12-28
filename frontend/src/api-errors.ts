import type { Translate } from "./locale";

type Issue = { field: string; message: string };
const unreachable = "The archive could not be reached. Try again.";
const review = "Review the information and try again.";
const messages: Record<string, string> = {
  [unreachable]: "Не вдалося підключитися до архіву. Спробуйте ще раз.",
  [review]: "Перевірте введені дані й спробуйте ще раз.",
  "Connect Google Calendar again.": "Підключіть Google Календар знову.",
  "Check the Calendar API and account permissions.":
    "Перевірте Calendar API та дозволи облікового запису.",
  "The linked Google Calendar series is unavailable.":
    "Пов’язана серія у Google Календарі недоступна.",
  "Google Calendar is unavailable. Try again.":
    "Google Календар недоступний. Спробуйте ще раз.",
  "Review the current name and exact date in Korin.":
    "Перевірте актуальне ім’я та точну дату в Korin.",
  "Calendar links changed. Review the matches again.":
    "Зв’язки календаря змінилися. Перевірте збіги ще раз.",
  "This series is already linked to someone.":
    "Ця серія вже пов’язана з іншою особою.",
  "Choose a yearly all-day series.":
    "Виберіть щорічну серію подій на весь день.",
  "A matching series already exists. Review existing events.":
    "Збіг уже є. Перевірте наявні події.",
  "This series changed. Review it again.":
    "Серія змінилася. Перевірте її ще раз.",
  "The archive database is temporarily unavailable.":
    "База даних архіву тимчасово недоступна.",
  "Photo storage is temporarily unavailable.":
    "Сховище фото тимчасово недоступне.",
  "Upload a cropped 512 × 512 JPEG.":
    "Завантажте обрізане зображення JPEG розміром 512 × 512.",
  "The cropped photo exceeds 1 MB.": "Обрізане фото перевищує 1 МБ.",
  "The requested record could not be found.": "Не вдалося знайти запис.",
  "A home person has already been set.": "Початкову особу вже вибрано.",
  "A person cannot be linked to themselves.":
    "Не можна пов’язати особу із самою собою.",
  "This link would make someone their own ancestor.":
    "Цей зв’язок зробив би особу її власним предком.",
  "This relationship is already recorded.":
    "Цей родинний зв’язок уже записано.",
  "Keep the existing relationship type when editing.":
    "Під час редагування збережіть наявний тип зв’язку.",
  "Select a different person.": "Виберіть іншу особу.",
  "Select a different second parent.":
    "Виберіть іншу особу як другого з батьків.",
  "Select a male person to link as the father.":
    "Виберіть чоловіка, щоб додати його як батька.",
  "Select a female person to link as the mother.":
    "Виберіть жінку, щоб додати її як матір.",
  "Select parents already linked to this person.":
    "Виберіть батьків, уже пов’язаних із цією особою.",
  "Enter at least one name.": "Вкажіть принаймні одне ім’я або прізвище.",
  "A recorded death date requires deceased status.":
    "Щоб записати дату смерті, позначте особу як померлу.",
  "Death cannot be earlier than birth.":
    "Дата смерті не може передувати даті народження.",
  "The partnership cannot end before it starts.":
    "Дата завершення союзу не може передувати даті початку.",
  "day is out of range for month": "У цьому місяці немає такого дня.",
  "A day requires a month.": "Щоб указати день, укажіть місяць.",
  "A known date requires a start value.": "Вкажіть дату або початок проміжку.",
  "Only a range has an end value.":
    "Кінцеву дату можна вказати лише для проміжку.",
  "The range ends before it starts.": "Кінець проміжку передує його початку.",
  "Supply a new person or select one existing person.":
    "Створіть нову особу або виберіть наявну.",
  "Select at least one shared parent, once each.":
    "Виберіть принаймні одного спільного з батьків.",
  "Shared parents apply to siblings.":
    "Спільних батьків можна вибирати для братів і сестер.",
  "A second parent applies to a child.":
    "Другого з батьків можна вибрати під час додавання дитини.",
  "Relationship details do not match the selected action.":
    "Відомості про зв’язок не відповідають вибраній дії.",
  "Field required": "Заповніть це поле.",
  "Source links must not contain credentials.":
    "Видаліть облікові дані з посилання на джерело.",
  "Use YYYY-MM-DD for the research date.":
    "Укажіть дату дослідження у форматі РРРР-ММ-ДД.",
};

const fields: Record<string, string> = {
  sex: "стать",
  given_name: "ім’я",
  patronymic: "по батькові",
  surname: "прізвище",
  birth_surname: "прізвище при народженні",
  aliases: "інші імена",
  birth: "народження",
  birthplace: "місце народження",
  biography: "біографія",
  archive_reference: "архівне посилання",
  source_url: "посилання на джерело",
  finding: "результат дослідження",
  researched_on: "дата дослідження",
  name: "назва",
  latitude: "широта",
  longitude: "довгота",
  death: "смерть",
  life_status: "статус життя",
  verification_status: "статус перевірки",
  start: "початок",
  end: "кінець",
  day: "день",
  month: "місяць",
  year: "рік",
  qualifier: "тип дати",
  person: "особа",
  details: "відомості про зв’язок",
  second_parent: "другий із батьків",
  shared_parents: "спільні батьки",
};

export class ApiError extends Error {
  constructor(
    message: string = unreachable,
    readonly issues: Issue[] = [],
  ) {
    super(message);
  }
}

function localizedIssue(message: string) {
  if (messages[message]) return messages[message];
  const limit = message.match(
    /^Input should be (greater|less) than or equal to (\d+)$/,
  );
  if (limit)
    return limit[1] === "greater"
      ? `Мінімальне значення — ${limit[2]}.`
      : `Максимальне значення — ${limit[2]}.`;
  if (message === "Input should be 'male' or 'female'")
    return "Виберіть чоловічу або жіночу стать.";
  if (message === "Input should be 'real' or 'alleged'")
    return "Виберіть статус перевірки.";
  return "Перевірте значення цього поля.";
}

export function errorText(reason: unknown, t: Translate, fallback: string) {
  if (!(reason instanceof Error)) return fallback;
  if (!(reason instanceof ApiError)) return reason.message;
  if (!reason.issues.length)
    return t(reason.message, messages[reason.message] ?? fallback);
  return reason.issues
    .map(({ field, message }) => {
      const name = t(
        field.replaceAll("_", " ").replaceAll(".", " · "),
        field
          .split(".")
          .map(
            (part) =>
              fields[part] ??
              (/^\d+$/.test(part) ? String(Number(part) + 1) : ""),
          )
          .filter(Boolean)
          .join(" · "),
      );
      const detail = message.replace(/^Value error, /, "");
      return [name, t(detail, localizedIssue(detail))]
        .filter(Boolean)
        .join(" — ");
    })
    .join("\n");
}
