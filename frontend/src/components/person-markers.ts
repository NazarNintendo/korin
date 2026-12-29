import { HeartPulse, Mars, QuestionMark, Skull, Venus } from "lucide-react";

export const sexMarkers = {
  male: { value: "male", label: "Male", ukrainian: "Чоловіча", Icon: Mars },
  female: {
    value: "female",
    label: "Female",
    ukrainian: "Жіноча",
    Icon: Venus,
  },
} as const;

export const lifeMarkers = {
  living: { value: "living", Icon: HeartPulse },
  deceased: { value: "deceased", Icon: Skull },
} as const;

export const allegedMarker = { value: "alleged", Icon: QuestionMark } as const;
