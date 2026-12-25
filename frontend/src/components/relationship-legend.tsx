import { HeartOff } from "lucide-react";
import { useLocale } from "../locale";

export function EndedUnionMark() {
  return (
    <g aria-hidden="true" className="union-ended">
      <rect x={-8} y={-8} width={16} height={16} rx={3} />
      <HeartOff x={-8} y={-8} size={16} strokeWidth={2.25} />
    </g>
  );
}

function LegendSample({
  kind,
  label,
}: {
  kind: "parentage" | "adoptive" | "marriage" | "partnership";
  label: string;
}) {
  return (
    <li>
      <svg viewBox="0 0 36 16" aria-hidden="true">
        <path className={`legend-${kind}`} d="M 0,8 H 36" />
      </svg>
      {label}
    </li>
  );
}

export function RelationshipLegend() {
  const { t } = useLocale();
  return (
    <div
      className="canvas-legend"
      role="group"
      aria-label={t("Relationship legend", "Позначення родинних зв’язків")}
    >
      <ul aria-label={t("Parentage", "Батьківство")}>
        <LegendSample kind="parentage" label={t("Biological", "Біологічне")} />
        <LegendSample kind="adoptive" label={t("Adoptive", "Усиновлення")} />
      </ul>
      <ul aria-label={t("Unions", "Союзи")}>
        <LegendSample kind="marriage" label={t("Marriage", "Шлюб")} />
        <LegendSample
          kind="partnership"
          label={t("Partnership", "Партнерство")}
        />
      </ul>
    </div>
  );
}
