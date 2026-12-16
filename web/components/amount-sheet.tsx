"use client";

import { useEffect, useState } from "react";
import { getFood, imageUrl, kindColor, type Entry, type FoodDetail, type Serving } from "@/lib/api";
import { ENTRY_MAX_GRAMS, MIN_GRAMS, previewMacros, servingCount, servingsGrams } from "@/lib/amount";
import { brandLine, fmt, fmtGrams, SOURCE_LABELS } from "@/lib/format";
import { kicker, primaryOff } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { FoodPic } from "@/components/food-pic";
import { IngredientGrams } from "@/components/ingredient-grams";
import { SheetTitle } from "@/components/sheet";

type Actions = {
  busy?: boolean;
  onSubmit: (grams: number) => void;
  onRemove?: () => void;
  /**
   * Opens the editor; gets the current grams so the sheet can come back as it was, and the
   * recipe when the food is one (then the recipe is edited, not the food).
   */
  onEdit?: (grams: number, recipeId?: number) => void;
};

/** Grams to start with, e.g. when the sheet comes back from the editor. */
type Initial = { grams: number };

/** What the form shows: a stored food or a scanned draft, whose servings have no id yet. */
export type AmountFood = Pick<
  FoodDetail,
  | "name"
  | "brand"
  | "source"
  | "basis"
  | "density"
  | "image_path"
  | "category"
  | "per_100"
  | "standard_serving"
  | "last_grams"
  | "recipe_id"
> & { servings: Omit<Serving, "id">[]; gtin?: string | null };

/**
 * Amount sheet; loads the food for servings and density, then shows the form. Without an
 * answer `onLoadError` closes it with a word: an empty sheet would look like nothing opened.
 */
export function AmountSheet({
  foodId,
  entry,
  initial,
  onLoadError,
  ...actions
}: Actions & { foodId: number; entry?: Entry; initial?: Initial; onLoadError: (failure: unknown) => void }) {
  const [food, setFood] = useState<FoodDetail | null>(null);
  useEffect(() => {
    let live = true;
    getFood(foodId).then(
      (detail) => live && setFood(detail),
      (failure) => live && onLoadError(failure),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loaded once per food
  }, [foodId]);

  if (!food) return <SheetTitle className="sr-only">Menge wählen</SheetTitle>;
  return <AmountForm food={food} entry={entry} initial={initial} {...actions} />;
}

export const DOTS = [
  { key: "protein", label: "Eiweiß", color: "var(--biss-prot)" },
  { key: "carbs", label: "KH", color: "var(--biss-carb)" },
  { key: "fat", label: "Fett", color: "var(--biss-fat)" },
] as const;

const CHIP =
  "inline-flex flex-none items-center gap-1.5 rounded-full border bg-surface-2 px-3 py-[7px] text-[13px] font-semibold whitespace-nowrap";

/**
 * Picture, source, name, brand, grams with ± or typed, serving chips and the local preview
 * of kcal/E/K/F (ADR-0003). With an entry it edits: "Speichern" and "Entfernen". There is no
 * meal: the backend suggests it by the time of day and the diary does not show it.
 *
 * A new entry starts with the amount last logged of the food, else with its standard
 * serving. A tap on the chip of a serving sets it, each further tap adds one more; the chosen
 * chip shows its count from one on ("1 × 1 Ei", "2 × 1 Ei"), so the adding is no surprise;
 * from two servings on a − behind the chip takes one away. The chips stand in one row that
 * scrolls, so a growing chip never wraps and moves away from the finger.
 * The amounts last logged that are no serving stand behind the servings as "zuletzt".
 */
export function AmountForm({
  food,
  entry,
  initial,
  busy,
  onSubmit,
  onRemove,
  onEdit,
}: Actions & { food: AmountFood; entry?: Entry; initial?: Initial }) {
  const [grams, setGrams] = useState(
    initial?.grams ?? entry?.grams ?? food.last_grams?.[0] ?? food.standard_serving.grams,
  );
  const last = (food.last_grams ?? []).filter(
    (amount) => !food.servings.some((serving) => servingCount(amount, serving.grams)),
  );
  const preview = previewMacros(food.per_100, grams, food.basis, food.density);
  // Grams that fit several servings (100 g = "1 Becher" and "2 × 50 g") mark one chip only:
  // the standard serving if it fits, else the first that does.
  const fits = food.servings.filter((serving) => servingCount(grams, serving.grams) > 0);
  const chosen =
    fits.find(
      (serving) =>
        serving.label === food.standard_serving.label && serving.grams === food.standard_serving.grams,
    ) ?? fits[0];

  return (
    <>
      <div className="mb-3.5 grid grid-cols-[auto_1fr_auto] items-center gap-3.5">
        <FoodPic size={64} src={food.image_path && imageUrl(food.image_path)} category={food.category} />
        <div className="min-w-0">
          <p className={cn(kicker, "mb-1")}>{food.recipe_id ? "Rezept" : SOURCE_LABELS[food.source]}</p>
          {/* The name in the colour of its kind, as in the lists. */}
          <SheetTitle
            className={cn(
              // A long word breaks instead of running under "Bearbeiten".
              "font-heading text-[21px] leading-[1.15] font-bold text-balance break-words",
              kindColor({ recipe: !!food.recipe_id, scanned: !!food.gtin }),
            )}
          >
            {food.name}
          </SheetTitle>
          <p className="mt-[3px] text-[13.5px] text-muted-foreground tabular-nums">
            {food.recipe_id
              ? `${food.standard_serving.label} · ${fmtGrams(food.standard_serving.grams)} g`
              : brandLine(food.brand, food.source)}
          </p>
        </div>
        <div className="grid justify-items-end gap-1.5">
          {onEdit && (
            <button
              type="button"
              onClick={() => (food.recipe_id ? onEdit(grams, food.recipe_id) : onEdit(grams))}
              className="inline-flex items-center gap-1 text-[12.5px] font-bold text-primary"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                <path d="M4 20h4L19 9l-4-4L4 16z" />
              </svg>
              Bearbeiten
            </button>
          )}
        </div>
      </div>

      {food.source === "off" && (
        // Attribution for data under ODbL (ADR-0002).
        <p className="-mt-1 mb-3 text-[12px] text-muted-foreground">Daten von Open Food Facts (ODbL)</p>
      )}

      <IngredientGrams large grams={grams} max={ENTRY_MAX_GRAMS} onChange={setGrams} />

      {food.servings.length + last.length > 0 && (
        // One row from the left that scrolls sideways: a chip that grows under the finger
        // only pushes what stands right of it, so the next tap hits the same chip.
        <div
          data-testid="serving-chips"
          className="biss-no-scrollbar -mx-5 mb-[18px] flex gap-2 overflow-x-auto px-5"
        >
          {food.servings.map((serving) => {
            const count = serving === chosen ? servingCount(grams, serving.grams) : 0;
            return (
              <span key={`${serving.label}-${serving.grams}`} className="inline-flex flex-none items-center gap-1">
                <button
                  type="button"
                  onClick={() => setGrams(servingsGrams(count + 1, serving.grams))}
                  aria-pressed={count > 0}
                  className={cn(CHIP, count > 0 && "border-primary bg-accent")}
                >
                  {/* "1 ×" on the chosen chip says that the next tap makes it "2 ×". */}
                  {count > 0 && <span className="tabular-nums">{`${count} × `}</span>}
                  {serving.label}
                  <small className="font-medium text-muted-foreground tabular-nums">
                    {fmtGrams(servingsGrams(count || 1, serving.grams))} g
                  </small>
                </button>
                {/* Behind the chip, so it does not move the chip when it appears. */}
                {count > 1 && (
                  <button
                    type="button"
                    aria-label={`${serving.label} abziehen`}
                    onClick={() => setGrams(servingsGrams(count - 1, serving.grams))}
                    className="size-[34px] flex-none rounded-full border border-primary bg-surface-2 text-[17px] leading-none font-bold"
                  >
                    −
                  </button>
                )}
              </span>
            );
          })}
          {last.map((amount) => (
            <button
              key={amount}
              type="button"
              onClick={() => setGrams(amount)}
              aria-label={`zuletzt ${fmtGrams(amount)} g`}
              aria-pressed={amount === grams}
              className={cn(CHIP, amount === grams && "border-primary bg-accent")}
            >
              <small className="font-medium text-muted-foreground">zuletzt</small>
              <span className="tabular-nums">{fmtGrams(amount)} g</span>
            </button>
          ))}
        </div>
      )}

      <div data-testid="preview" className="mb-[18px] grid grid-cols-4 rounded-[14px] border tabular-nums">
        <div className="px-1.5 py-2.5 text-center">
          <b className="block text-[17px]">{fmt(preview.kcal)}</b>
          <span className="text-[11.5px] font-semibold text-muted-foreground">kcal</span>
        </div>
        {DOTS.map(({ key, label, color }) => (
          <div key={key} className="border-l px-1.5 py-2.5 text-center">
            <b className="block text-[17px]">{fmt(preview[key])}</b>
            <span className="text-[11.5px] font-semibold text-muted-foreground">
              <i
                className="mr-1 inline-block size-[7px] rounded-full align-[1px]"
                style={{ background: color }}
              />
              {label}
            </span>
          </div>
        ))}
      </div>

      {(grams < MIN_GRAMS || grams > ENTRY_MAX_GRAMS) && (
        // Why the button is grey, in words: a screen reader hears nothing of grey.
        <p role="status" className="-mt-2 mb-2.5 text-center text-[13px] font-semibold text-warn">
          Eine Menge von 1 bis 10.000 g.
        </p>
      )}
      <div className="flex gap-2.5">
        {entry && onRemove && (
          <button
            type="button"
            disabled={busy}
            onClick={onRemove}
            className="h-[54px] rounded-2xl border px-[18px] font-semibold text-muted-foreground"
          >
            Entfernen
          </button>
        )}
        <button
          type="button"
          // 0 g or more than an entry takes is never saved as something else.
          disabled={busy || grams < MIN_GRAMS || grams > ENTRY_MAX_GRAMS}
          onClick={() => onSubmit(grams)}
          className={cn("h-[54px] flex-1 rounded-2xl bg-primary text-base font-bold text-primary-foreground tabular-nums", primaryOff)}
        >
          {entry ? "Speichern" : "Eintragen"} · {fmt(preview.kcal)} kcal
        </button>
      </div>
    </>
  );
}
