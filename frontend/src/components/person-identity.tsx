import type { ReactElement, ReactNode } from "react";
import childFemale from "../assets/portraits/child-female.png";
import childMale from "../assets/portraits/child-male.png";
import middleAgedFemale from "../assets/portraits/middle-aged-female.png";
import middleAgedMale from "../assets/portraits/middle-aged-male.png";
import olderAdultFemale from "../assets/portraits/older-adult-female.png";
import olderAdultMale from "../assets/portraits/older-adult-male.png";
import youngAdultFemale from "../assets/portraits/young-adult-female.png";
import youngAdultMale from "../assets/portraits/young-adult-male.png";
import {
  initials,
  lifeLabel,
  lifeStatusLabel,
  personAge,
  verificationLabel,
  type Person,
} from "../domain";
import { useLocale } from "../locale";
import { allegedMarker, lifeMarkers, sexMarkers } from "./person-markers";

const middleAgedPortraits = {
  under: 60,
  female: middleAgedFemale,
  male: middleAgedMale,
};
const portraits = [
  { under: 18, female: childFemale, male: childMale },
  { under: 35, female: youngAdultFemale, male: youngAdultMale },
  middleAgedPortraits,
  { under: Infinity, female: olderAdultFemale, male: olderAdultMale },
];

export function PersonPortrait({
  person,
  size,
  photo,
  wrapPhoto,
}: {
  person: Person;
  size: number;
  photo?: string;
  wrapPhoto?: (image: ReactElement) => ReactNode;
}) {
  const { t } = useLocale();
  const age = personAge(person);
  const agePortraits = age && portraits.find(({ under }) => age.years < under);
  const portrait =
    photo ??
    (person.life_status === "living"
      ? (agePortraits ?? middleAgedPortraits)[person.sex]
      : undefined);
  const sex = sexMarkers[person.sex];
  const sexLabel = t(sex.label, sex.ukrainian);
  const status = lifeStatusLabel(person.life_status, person.sex, t);
  const alleged =
    person.verification_status === allegedMarker.value
      ? verificationLabel(person.verification_status, t)
      : undefined;
  const life =
    person.life_status === "unknown"
      ? undefined
      : lifeMarkers[person.life_status];
  const image = portrait && (
    <img
      className={photo ? "card-portrait person-photo" : "card-portrait"}
      src={portrait}
      alt=""
      width={size}
      height={size}
      draggable={false}
    />
  );

  return (
    <span className="card-identity" data-life={person.life_status}>
      {image ? (
        photo && wrapPhoto ? (
          wrapPhoto(image)
        ) : (
          image
        )
      ) : (
        <span className="initials">{initials(person, t)}</span>
      )}
      <span className="card-markers">
        <span className="card-marker" data-marker={sex.value} title={sexLabel}>
          <sex.Icon role="img" aria-label={sexLabel} />
        </span>
        {life && (
          <span className="card-marker" data-marker={life.value} title={status}>
            <life.Icon role="img" aria-label={status} />
          </span>
        )}
        {alleged && (
          <span
            className="card-marker"
            data-marker={allegedMarker.value}
            title={alleged}
          >
            <allegedMarker.Icon role="img" aria-label={alleged} />
          </span>
        )}
      </span>
    </span>
  );
}

export function PersonLifespan({ person }: { person: Person }) {
  const { language, t } = useLocale();
  const age = personAge(person);
  return (
    <>
      {person.birth.qualifier === "unknown" &&
      person.death.qualifier === "unknown"
        ? t("Dates unknown", "Дати невідомі")
        : lifeLabel(person, language)}
      {age && (
        <>
          {" "}
          <span className="card-age">
            ({age.approximate ? "≈" : ""}
            {age.years})
          </span>
        </>
      )}
    </>
  );
}
