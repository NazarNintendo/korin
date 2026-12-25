import { RotateCcw, RotateCw } from "lucide-react";
import { useCallback, useId, useRef, useState, type FormEvent } from "react";
import AvatarEditor, { type AvatarEditorRef } from "react-avatar-editor";
import { api } from "../api";
import { errorText } from "../api-errors";
import { useLocale } from "../locale";
import { photoDataUrl } from "../person-photos";
import { Field } from "./fields";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

const photoSize = 512;
const cropSize = 224;
const cropBorder = 14;
const angleLimit = 180;
const sourceLimit = 20 * 1024 * 1024;
const rotationControls = [
  [RotateCcw, -90, "Rotate left 90°", "Повернути ліворуч на 90°"],
  [RotateCw, 90, "Rotate right 90°", "Повернути праворуч на 90°"],
] as const;

export default function PhotoEditor({
  personId,
  title,
  onClose,
  onSaved,
}: {
  personId: string;
  title: string;
  onClose: () => void;
  onSaved: (photo: string) => void;
}) {
  const { t } = useLocale();
  const editor = useRef<AvatarEditorRef>(null);
  const rotationId = useId();
  const [file, setFile] = useState<File>();
  const [source, setSource] = useState<HTMLImageElement>();
  const [scale, setScale] = useState(1);
  const [angle, setAngle] = useState("0");
  const rotation = Math.max(
    -angleLimit,
    Math.min(angleLimit, Number(angle) || 0),
  );
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const imageLoaded = useCallback(
    ({ resource }: { resource?: HTMLImageElement }) => setSource(resource),
    [],
  );
  const imageFailed = useCallback(() => setInvalid(true), []);

  function turn(degrees: number) {
    const next = rotation + degrees;
    const wrapped =
      next > angleLimit ? next - 360 : next < -angleLimit ? next + 360 : next;
    setAngle(String(Number(wrapped.toFixed(6))));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editor.current || !source || busy) return;
    setBusy(true);
    setError("");
    const fallback = t(
      "Could not save the photo. Try again.",
      "Не вдалося зберегти фото. Спробуйте ще раз.",
    );
    try {
      const { x, y, width, height } = editor.current.getCroppingRect();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = photoSize;
      const context = canvas.getContext("2d");
      if (!context) throw new Error(fallback);
      context.fillStyle = "#fff";
      context.fillRect(0, 0, photoSize, photoSize);
      context.translate(photoSize / 2, photoSize / 2);
      context.rotate((rotation * Math.PI) / 180);
      // Pixels outside the unrotated crop can rotate into the saved square.
      context.drawImage(
        source,
        -(x / width + 0.5) * photoSize,
        -(y / height + 0.5) * photoSize,
        photoSize / width,
        photoSize / height,
      );
      const cropped = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.93),
      );
      if (!cropped) throw new Error(fallback);
      const photo = await photoDataUrl(cropped);
      await api.replacePhoto(personId, cropped);
      onSaved(photo);
    } catch (reason) {
      setError(errorText(reason, t, fallback));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={title}
      description={t(
        "Position the photo inside the circle. Use the arrow keys or drag to move it.",
        "Розмістіть фото в межах кола. Щоб пересунути його, перетягніть або скористайтеся клавішами зі стрілками.",
      )}
      busy={busy}
      onClose={onClose}
    >
      <form className="photo-form" onSubmit={(event) => void save(event)}>
        <Field label={t("Photo file", "Файл фото")}>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={(event) => {
              const selected = event.target.files?.[0];
              setSource(undefined);
              setInvalid(false);
              setError("");
              setScale(1);
              setAngle("0");
              if (selected && selected.size > sourceLimit) {
                setFile(undefined);
                setError(
                  t(
                    "Choose a photo up to 20 MB.",
                    "Виберіть фото розміром до 20 МБ.",
                  ),
                );
              } else {
                setFile(selected);
              }
            }}
          />
        </Field>
        {file && !invalid && (
          <div className="crop-preview" aria-busy={busy}>
            <div className="crop-image">
              <AvatarEditor
                ref={editor}
                image={file}
                width={cropSize}
                height={cropSize}
                border={cropBorder}
                borderRadius={cropSize / 2}
                color={[12, 16, 15, 0.72]}
                scale={scale}
                rotate={rotation}
                onLoadSuccess={imageLoaded}
                onLoadFailure={imageFailed}
              />
              {source && (
                <svg
                  className="crop-guides"
                  viewBox="0 0 120 120"
                  width={cropSize}
                  height={cropSize}
                  style={{ inset: cropBorder }}
                  aria-hidden="true"
                >
                  <path
                    className="crop-grid"
                    d="M40 0v120 M80 0v120 M0 40h120 M0 80h120"
                  />
                  <path
                    className="crop-head"
                    d="M60 17C43 17 33 31 33 48v7C27 54 26 60 28 67c1 5 4 10 8 10 4 15 14 26 24 26s20-11 24-26c4 0 7-5 8-10 2-7 1-13-5-12v-7C87 31 77 17 60 17Z"
                  />
                </svg>
              )}
            </div>
            <div className="crop-controls">
              <Field label={t("Zoom", "Масштаб")}>
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={0.01}
                  value={scale}
                  disabled={busy || !source}
                  onChange={(event) => setScale(event.target.valueAsNumber)}
                />
              </Field>
              <div className="crop-rotation">
                <label htmlFor={rotationId}>{t("Rotation", "Поворот")}</label>
                <div className="crop-angle">
                  <input
                    type="number"
                    aria-label={t(
                      "Rotation angle in degrees",
                      "Кут повороту в градусах",
                    )}
                    min={-angleLimit}
                    max={angleLimit}
                    step="any"
                    value={angle}
                    disabled={busy || !source}
                    onChange={(event) => setAngle(event.target.value)}
                    onBlur={() => setAngle(String(rotation))}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        event.currentTarget.blur();
                      }
                    }}
                  />
                  <span aria-hidden="true">°</span>
                </div>
                <div
                  className="crop-turns"
                  role="group"
                  aria-label={t("Rotate photo", "Повернути фото")}
                >
                  {rotationControls.map(([Icon, degrees, en, uk]) => (
                    <Button
                      key={degrees}
                      size="icon"
                      variant="outline"
                      aria-label={t(en, uk)}
                      title={t(en, uk)}
                      disabled={busy || !source}
                      onClick={() => turn(degrees)}
                    >
                      <Icon aria-hidden="true" />
                    </Button>
                  ))}
                </div>
                <input
                  id={rotationId}
                  type="range"
                  min={-angleLimit}
                  max={angleLimit}
                  step={0.1}
                  value={rotation}
                  aria-valuetext={`${rotation}°`}
                  disabled={busy || !source}
                  onChange={(event) => setAngle(event.target.value)}
                />
              </div>
            </div>
          </div>
        )}
        {(error || invalid) && (
          <p className="error-note" role="alert">
            {error ||
              t(
                "Choose a valid JPEG, PNG, or WebP image.",
                "Виберіть коректний файл JPEG, PNG або WebP.",
              )}
          </p>
        )}
        <div className="dialog-actions">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t("Cancel", "Скасувати")}
          </Button>
          <Button type="submit" disabled={!source || busy}>
            {busy
              ? t("Saving…", "Збереження…")
              : t("Save photo", "Зберегти фото")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
