import { Camera } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { personName, type Person } from "../domain";
import { useLocale } from "../locale";
import { updatePersonPhoto, usePersonPhoto } from "../person-photos";
import { PersonPortrait } from "./person-identity";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

const PhotoEditor = lazy(() => import("./photo-editor"));

export function PersonPhoto({ person }: { person: Person }) {
  const { t } = useLocale();
  const photo = usePersonPhoto(person.id);
  const [editing, setEditing] = useState(false);
  const close = () => setEditing(false);
  const name = personName(person, t);
  const label = photo?.src
    ? t("Change photo", "Змінити фото")
    : t("Add photo", "Додати фото");
  return (
    <div className="profile-portrait">
      <PersonPortrait
        person={person}
        size={60}
        photo={photo?.src}
        wrapPhoto={(image) => (
          <Dialog
            title={name}
            className="photo-viewer"
            trigger={
              <button
                type="button"
                className="photo-view-button"
                aria-label={t(
                  `View photo of ${name}`,
                  `Переглянути фото особи «${name}»`,
                )}
              >
                {image}
              </button>
            }
          >
            <img
              src={photo?.src}
              alt={t(`Photo of ${name}`, `Фото особи «${name}»`)}
              width={512}
              height={512}
            />
          </Dialog>
        )}
      />
      <Button
        className="photo-edit-button"
        variant="ghost"
        size="icon"
        aria-label={label}
        title={label}
        onClick={() => setEditing(true)}
      >
        <Camera />
      </Button>
      {photo?.unavailable && (
        <span className="photo-unavailable" role="status">
          {t("Photo unavailable", "Фото недоступне")}
        </span>
      )}
      {editing && (
        <Suspense
          fallback={
            <span role="status">
              {t("Opening photo editor…", "Відкриття редактора фото…")}
            </span>
          }
        >
          <PhotoEditor
            personId={person.id}
            title={label}
            onClose={close}
            onSaved={(src) => {
              updatePersonPhoto(person.id, src);
              close();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
