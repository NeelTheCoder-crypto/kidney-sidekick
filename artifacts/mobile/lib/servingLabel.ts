const UNIT_PLURAL: Record<string, string> = {
  cup: "cups",
  piece: "pieces",
  slice: "slices",
  serving: "servings",
  handful: "handfuls",
  packet: "packets",
  can: "cans",
  bottle: "bottles",
  scoop: "scoops",
  tablet: "tablets",
  lb: "lbs",
};

const UNIT_SINGULAR: Record<string, string> = Object.fromEntries(
  Object.entries(UNIT_PLURAL).map(([singular, plural]) => [plural, singular])
);

export function scaleServingLabel(label: string, servings: number): string {
  if (servings === 1) return label;
  return label.replace(
    /(\d+(?:\.\d+)?)(\s*)([a-zA-Z]*)/g,
    (_match, numStr, space, word) => {
      const scaled = parseFloat(numStr) * servings;
      const rounded = Math.round(scaled * 10) / 10;
      const scaledStr = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);

      if (!word) return scaledStr;

      const lword = word.toLowerCase();
      const scaledNum = parseFloat(scaledStr);
      let outWord: string;
      if (scaledNum !== 1) {
        outWord = UNIT_PLURAL[lword] ?? word;
      } else {
        outWord = UNIT_SINGULAR[lword] ?? word;
      }
      return scaledStr + space + outWord;
    }
  );
}

export function formatServingDisplay(servings: number, servingLabel: string): string {
  const unit = servings === 1 ? "serving" : "servings";
  const scaled = scaleServingLabel(servingLabel, servings);
  return `${servings} ${unit} = ${scaled}`;
}
