"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import {
  ApiError,
  createCombo,
  createEntry,
  createEntryGroup,
  createRecipe,
  deleteEntry,
  deleteCombo,
  deleteEntryGroup,
  dictatePlate,
  getChips,
  getDay,
  getToday,
  logCombo,
  scanBarcode,
  updateCombo,
  updateEntry,
  updateRecipe,
  uploadFoodImage,
  type BarcodeFood,
  type Chip,
  type Combo,
  type ComboItemWrite,
  type Day,
  type DayGroupRow,
  type Entry,
  type EntryGroup,
  type FoodDetail,
  type FoodSummary,
  type LabelExtraction,
  type PlateExtraction,
  type Recipe,
  type SearchHit,
} from "@/lib/api";
import { addDays, backfillEatenAt } from "@/lib/dates";
import { canDictate, newRecognition, transcript, type Recognition } from "@/lib/dictation";
import { dayLabel, fmt, shortDay, shortName } from "@/lib/format";
import { addPill, hitArea } from "@/lib/styles";
import { cn } from "@/lib/utils";
import { serverVersion } from "@/lib/version";
import { AmountForm, AmountSheet } from "@/components/amount-sheet";
import { Camera, type Known } from "@/components/camera/camera";
import { ComboSheet } from "@/components/combo/combo-sheet";
import { DayPicker } from "@/components/day-picker";
import { DaySummary } from "@/components/day-summary";
import { DictationSheet } from "@/components/dictation-sheet";
import { Diary } from "@/components/diary";
import { Dock } from "@/components/dock";
import { FoodEditor } from "@/components/food-editor";
import { BackIcon, ForwardIcon } from "@/components/icons";
import { NavBar, type Tab } from "@/components/nav-bar";
import { PlateSheet } from "@/components/plate/plate-sheet";
import { RecipeSheet } from "@/components/recipe/recipe-sheet";
import { RecipesPage } from "@/components/recipe/recipes-page";
import { DaySkeleton, RowsSkeleton, useDelayed } from "@/components/skeleton";
import { SearchSheet } from "@/components/search-sheet";
import { Settings } from "@/components/settings";
import { Sheet } from "@/components/sheet";
import { Statistics, type StatsAt } from "@/components/stats/statistics";
import { Toast, useToast } from "@/components/toast";

/** The day on view (null: today, as the backend resolves it) and the dock's chips. */
const load = (date: string | null) => Promise.all([date === null ? getToday() : getDay(date), getChips()]);

const TITLES: Record<Tab, string> = { today: "BISS", recipes: "Rezepte", stats: "Statistik", settings: "Einstellungen" };

const DICTATION_OFF = "Das Mikrofon ist aus. Erlaube es im Browser.";
const DICTATION_FAILED = "Diktat hat nicht geklappt.";
const noSubscription = () => () => {};

/**
 * The amount sheet with the grams it comes back with from the editor. With `groupId` the new
 * entry joins that Gericht of the diary. `refresh`: the food was just changed, so "Speichern"
 * takes a new snapshot of the entry even for the same grams.
 */
type AmountState = {
  foodId: number;
  entry?: Entry;
  initial?: { grams: number };
  groupId?: string;
  refresh?: boolean;
};

type SheetState =
  // With `groupId` the search picks one more ingredient for that Gericht.
  | { kind: "search"; groupId?: string }
  | ({ kind: "amount" } & AmountState)
  // A scanned draft from Open Food Facts; its first entry stores it as food.
  | { kind: "draft"; food: BarcodeFood }
  // `back` is the amount sheet "Bearbeiten" came from; a new food has none. `gtin` is a
  // scanned barcode without a hit, `label` the draft read from its label photo, `known` the
  // name and brand Open Food Facts has for it, `photo` the label photo as the product photo.
  | {
      kind: "editor";
      foodId?: number;
      gtin?: string;
      label?: LabelExtraction;
      known?: Known;
      photo?: Blob;
      back?: AmountState;
    }
  // The dish read from a plate photo or a dictated sentence (without `photo`); nothing is
  // stored before "Eintragen" (SPEC 7a, ADR-0013).
  | { kind: "plate"; plate: PlateExtraction; photo?: Blob }
  // Listening to a dictated meal, then `reading` the sentence in the backend (ADR-0013).
  | { kind: "dictation"; heard: string; reading: boolean }
  // A Schnellzugriff to adjust for one entry, or a new one without `combo` (ADR-0010).
  | { kind: "combo"; combo?: Combo }
  // A new recipe, or the one of the amount sheet "Bearbeiten" came from (ADR-0012).
  | { kind: "recipe"; recipeId?: number; back?: AmountState; importing?: boolean }
  // "Tag wählen": the month with a ring per day (ADR-0015).
  | { kind: "calendar" };

/**
 * The single screen: header, the page of the tab (Heute with day summary and diary, Rezepte,
 * Statistik, Einstellungen), dock, the bar of the tabs, sheets and the toast.
 */
export function Home() {
  const [tab, setTab] = useState<Tab>("today");
  const [day, setDay] = useState<Day | null>(null);
  // Today as the backend resolves it, and the earlier day on view (null: today). The app
  // always opens on today (ADR-0015).
  const [today, setToday] = useState<string | null>(null);
  const [view, setView] = useState<string | null>(null);
  const viewRef = useRef<string | null>(null);
  // "+ Nachtragen" on an earlier day: the dock logs on that day.
  const [backfill, setBackfill] = useState(false);
  // The day on view came from "Öffnen" in the statistics: the back button returns there.
  const [fromStats, setFromStats] = useState(false);
  // The period the statistics showed when a day was opened from it: back returns there.
  const [statsAt, setStatsAt] = useState<StatsAt | null>(null);
  const backfillDay = view !== null && backfill ? view : null;
  // The dock's row: Schnellzugriffe and recent foods, the latest used first.
  const [chips, setChips] = useState<Chip[]>([]);
  const combos = chips.flatMap((chip) => (chip.combo ? [chip.combo] : []));
  const [sheet, setSheet] = useState<SheetState | null>(null);
  // Each closed sheet loads "Meine Rezepte" again: a recipe or a draft may have changed.
  const [sheetWasOpen, setSheetWasOpen] = useState(false);
  const [recipesStamp, setRecipesStamp] = useState(0);
  if ((sheet !== null) !== sheetWasOpen) {
    setSheetWasOpen(sheet !== null);
    if (sheet === null) setRecipesStamp(recipesStamp + 1);
  }
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  // The first load failed: without the backend the screen would stay empty without a word.
  const [offline, setOffline] = useState(false);
  const { toast, show, showError, hide } = useToast();
  // Until the first day is there, a skeleton stands in once the wait is noticeable.
  const loadingShown = useDelayed(!day && !offline);
  // The dish of the open plate sheet once it is stored: a second try after a failure updates
  // it instead of storing it twice.
  const plateDish = useRef<{ plate: PlateExtraction; recipe: Recipe } | null>(null);
  // Without speech recognition in the browser there is no microphone (ADR-0013).
  const dictation = useSyncExternalStore(noSubscription, canDictate, () => false);
  // The running recognition; `discard` once its sheet is closed, so nothing is sent.
  const recording = useRef<{ recognition: Recognition; discard: boolean } | null>(null);
  // Counts closed dictation sheets: an answer for a sheet that is gone opens nothing.
  const dictationRun = useRef(0);

  // Every change reloads the day from the backend, which computes all values (ADR-0003). An
  // answer for a day no longer on view is dropped, so fast taps on the arrow end on the last.
  const fetchDay = useCallback(
    (date: string | null) =>
      load(date).then(([loaded, row]) => {
        if (date !== viewRef.current) return;
        setDay(loaded);
        setChips(row);
        if (date === null) setToday(loaded.date);
      }),
    [],
  );
  const reload = useCallback(() => fetchDay(viewRef.current), [fetchDay]);

  /** Loads the day and says so when the backend does not answer. */
  const start = useCallback(
    () =>
      fetchDay(viewRef.current).then(
        () => setOffline(false),
        (failure) => {
          console.error(failure);
          setOffline(true);
        },
      ),
    [fetchDay],
  );

  useEffect(() => {
    start();
  }, [start]);

  /**
   * A failed call is said, not only logged: otherwise a tap seems to do nothing. The toast
   * stays until tapped away; with `retry` it offers "Nochmal".
   */
  const failWith = useCallback(
    (retry?: () => void) => (failure: unknown) => {
      console.error(failure);
      // Removed meanwhile on another device or tab: the connection is fine and a retry
      // cannot help, so it says what happened and shows the day as it is now.
      if (failure instanceof ApiError && failure.status === 404) {
        showError("Das gibt es inzwischen nicht mehr.");
        setSheet(null);
        reload().catch(console.error);
        return;
      }
      showError("Das hat nicht geklappt. Verbindung prüfen.", retry);
    },
    [showError, reload],
  );
  const fail = useMemo(() => failWith(), [failWith]);
  const failRetry = useCallback((failure: unknown, retry: () => void) => failWith(retry)(failure), [failWith]);

  /** Shows a day on Heute; today or later is today. Backfilling ends with the day. */
  const showDay = useCallback(
    (date: string | null, current: string | null) => {
      const next = date === null || current === null || date >= current ? null : date;
      viewRef.current = next;
      setView(next);
      setBackfill(false);
      setFromStats(false);
      setTab("today");
      fetchDay(next).catch(fail);
    },
    [fetchDay, fail],
  );

  // The back button of the phone closes the sheet or the camera instead of leaving the app:
  // an open one stands on a history entry of its own. Closed by a tap, the entry stays and
  // is used again, so at most one is ever left over.
  const overlay = sheet !== null || camera;

  // A phone keeps the page open over night: back in front it loads the day again, and after
  // the change of day it shows the new today, unless a sheet or the camera is open.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      if (overlay || viewRef.current === null) return void start();
      getToday().then((fresh) => (fresh.date !== today ? showDay(null, fresh.date) : reload()), fail);
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [start, overlay, today, showDay, reload, fail]);
  // Away from Heute, the back button goes one step home on that entry too: from a tab to
  // Heute, from a day opened in the statistics back to the statistics.
  const away = tab !== "today" || fromStats;
  const backEntry = overlay || away;
  useEffect(() => {
    if (backEntry && window.history.state?.biss !== "overlay") window.history.pushState({ biss: "overlay" }, "");
  }, [backEntry]);
  // A step inside the sheet, such as the ingredient search of a recipe, goes back first.
  const sheetBack = useRef<(() => boolean) | null>(null);
  useEffect(() => {
    if (!backEntry) return;
    const back = () => {
      const again = () => window.history.pushState({ biss: "overlay" }, "");
      if (overlay) {
        if (sheetBack.current?.()) return again();
        setSheet(null);
        setCamera(false);
        if (away) again();
      } else if (fromStats && today) {
        showDay(null, today);
        setTab("stats");
        again();
      } else setTab("today");
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [backEntry, overlay, away, fromStats, today, showDay]);

  // The phone wakes a sleeping page with its old code: back in front, a newer build on the
  // server loads the app again. Never over an open sheet or camera, their input would be
  // lost; the next return checks again.
  const version = useRef<string | null>(null);
  useEffect(() => {
    serverVersion().then((loaded) => {
      version.current = loaded;
    });
  }, []);
  useEffect(() => {
    if (overlay) return;
    let current = true;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const latest = await serverVersion();
      if (!current || !latest) return;
      if (version.current && version.current !== latest) window.location.reload();
      else version.current = latest;
    };
    document.addEventListener("visibilitychange", check);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", check);
    };
  }, [overlay]);

  // Closing the dictation sheet (scrim, Escape, back button) ends the listening unsent.
  const listening = sheet?.kind === "dictation";
  useEffect(() => {
    if (listening) return;
    dictationRun.current++;
    if (recording.current) {
      recording.current.discard = true;
      recording.current.recognition.abort();
      recording.current = null;
    }
  }, [listening]);

  /** Runs a write, reloads the day and closes the sheet; the toast follows. */
  const write = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      setSheet(null);
      await reload();
    } finally {
      setBusy(false);
    }
  };

  /**
   * Every logged entry says what it brought: "<Name> eingetragen · X kcal", on an earlier day
   * "<Name> eingetragen für Mi 18. Nov · X kcal".
   */
  const loggedText = (name: string, kcal: number, on = backfillDay) =>
    `${name} eingetragen${on ? ` für ${shortDay(on)}` : ""} · ${fmt(kcal)} kcal`;

  /** While backfilling, every new entry gets that day at the clock time of now (SPEC 3). */
  const when = () => (backfillDay ? { eaten_at: backfillEatenAt(backfillDay) } : {});

  const undo = (entryId: number) => () => {
    deleteEntry(entryId).then(reload).catch(fail);
  };

  const logRecent = async (food: FoodSummary, grams: number) => {
    // The grams the chip shows; the backend takes the suggested meal.
    const entry = await createEntry({ food_id: food.id, grams, ...when() });
    // Said at once, the day with its new totals follows.
    show(loggedText(shortName(food.name), entry.macros.kcal), undo(entry.id));
    await reload();
  };

  /** The toast of a logged Schnellzugriff; "Rückgängig" removes the whole group, as for a plate. */
  const comboLogged = (name: string, group: EntryGroup) =>
    show(loggedText(name, group.totals.kcal), () => {
      deleteEntryGroup(group.group_id).then(reload).catch(fail);
    });

  /** One tap: the template's items, the meal the backend suggests. */
  const tapCombo = async (combo: Combo) => {
    const group = await logCombo(combo.id, when());
    comboLogged(combo.name, group);
    await reload();
  };

  // The chip of the tap on its way: further taps wait for it, so nothing is logged twice.
  const [pending, setPending] = useState<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const once = (key: string, action: () => Promise<unknown>) => {
    if (pendingRef.current) return;
    pendingRef.current = key;
    setPending(key);
    action()
      .catch(failWith(() => once(key, action)))
      .finally(() => {
        pendingRef.current = null;
        setPending(null);
      });
  };

  /** Logs the adjusted items; the template stays as it is. */
  const logAdjusted = (combo: Combo) => (items: ComboItemWrite[]) =>
    write(async () => comboLogged(combo.name, await logCombo(combo.id, { items, ...when() }))).catch(fail);

  /** "Als Vorlage speichern" changes the template, "Speichern" of a new one creates it. */
  const saveCombo = (combo?: Combo) => (name: string, items: ComboItemWrite[]) =>
    write(async () => {
      if (combo) await updateCombo(combo.id, { name, items });
      else await createCombo({ name, items });
      show(`${name} als Schnellzugriff gespeichert`);
    }).catch(fail);

  const removeCombo = (combo: Combo) => () =>
    write(async () => {
      await deleteCombo(combo.id);
      show(`${combo.name} gelöscht`);
    }).catch(fail);

  /** "als Schnellzugriff merken": the backend copies foods, grams and name of the group. */
  const remember = async (group: DayGroupRow) => {
    const combo = await createCombo({ group_id: group.group_id });
    await reload();
    show(`${combo.name} als Schnellzugriff gespeichert`);
  };

  /**
   * A draft is logged by its GTIN; the backend stores it as food on this first entry. The
   * meal is the backend's suggestion; the app does not show meals.
   */
  const submit =
    (target: { food_id: number; group_id?: string } | { gtin: string }, entry: Entry | undefined, refresh = false) =>
    (grams: number) =>
    write(async () => {
      if (entry) {
        if (grams !== entry.grams || refresh) await updateEntry(entry.id, { grams });
        show("Gespeichert");
      } else {
        // One more ingredient of a Gericht takes its time, on the day on view.
        const joins = "group_id" in target && !!target.group_id;
        const created = await createEntry({ ...target, grams, ...(joins ? {} : when()) });
        show(loggedText(shortName(created.food.name), created.macros.kcal, joins ? view : backfillDay), undo(created.id));
      }
    }).catch(failWith(() => submit(target, entry, refresh)(grams)));

  const edited = (back?: AmountState) => (food: FoodDetail) => {
    reload().catch(fail); // names and values in the diary may have changed
    if (back) show("Lebensmittel gespeichert");
    setSheet({ kind: "amount", ...(back ? { ...back, refresh: true } : { foodId: food.id }) });
  };

  /**
   * A saved recipe leads to the amount sheet of its food, ready to log portions. Back from
   * "Bearbeiten" the amount keeps its number of portions when a portion now weighs more or less.
   */
  const recipeSaved = (back?: AmountState) => (recipe: Recipe, before?: Recipe) => {
    reload().catch(fail); // names and values in the diary may have changed
    show("Rezept gespeichert");
    // The list under the sheet drops its "Nicht gespeichert" row now, not only when it closes.
    setRecipesStamp((stamp) => stamp + 1);
    if (!back) return setSheet({ kind: "amount", foodId: recipe.food_id });
    const grams =
      back.initial && before
        ? Math.round((back.initial.grams / before.portion_grams) * recipe.portion_grams * 10) / 10
        : undefined;
    setSheet({ kind: "amount", ...back, initial: grams ? { grams } : back.initial, refresh: true });
  };

  const scanned = (food: BarcodeFood) => {
    setCamera(false);
    setSheet(food.id === null ? { kind: "draft", food } : { kind: "amount", foodId: food.id });
  };

  /** A cached product has no food yet: the barcode chain answers its draft, as after a scan. */
  const picked = (groupId?: string) => (hit: SearchHit) => {
    if (hit.id !== null) setSheet({ kind: "amount", foodId: hit.id, groupId });
    else scanBarcode(hit.gtin).then((found) => "food" in found && scanned(found.food), fail);
  };

  /**
   * A plate becomes a dish of its own: a recipe of one portion with the plate photo, logged
   * as one entry of that portion, a dictated plate likewise without a photo. So it can be counted ("2 × 1 Portion"), changed and found
   * again like any recipe. "Rückgängig" removes the entry; the dish stays.
   */
  const submitPlate = (
    plate: PlateExtraction,
    photo: Blob | undefined,
    name: string,
    items: { food_id: number; grams: number }[],
  ) =>
    write(async () => {
      const body = { name, description: "", items, portions: 1, cooked_grams: null };
      const stored = plateDish.current?.plate === plate ? plateDish.current.recipe : null;
      const recipe = stored ? await updateRecipe(stored.id, body) : await createRecipe(body);
      plateDish.current = { plate, recipe };
      // The dish counts without its photo too; a dictated one has none.
      if (photo) await uploadFoodImage(recipe.food_id, photo).catch(console.error);
      // Without grams: the standard serving, which is the one portion.
      const entry = await createEntry({ food_id: recipe.food_id, ...when() });
      show(loggedText(name, entry.macros.kcal), undo(entry.id));
    }).catch(fail);

  /** The heard sentence goes to the backend; its dish opens the plate sheet. */
  const readDictation = async (text: string) => {
    const run = dictationRun.current;
    setSheet({ kind: "dictation", heard: text, reading: true });
    try {
      const plate = await dictatePlate(text);
      if (run !== dictationRun.current) return;
      if (plate.items.length === 0) {
        setSheet(null);
        show(plate.notes || "Kein Lebensmittel verstanden.");
      } else setSheet({ kind: "plate", plate });
    } catch (failure) {
      if (run !== dictationRun.current) return;
      setSheet(null);
      fail(failure);
    }
  };

  /**
   * Tap 1 (the microphone) starts listening, "Fertig" stops it; the end of the recognition,
   * also after a pause or a time limit, sends what was heard. An error never sends (ADR-0013).
   */
  const dictate = () => {
    const recognition = newRecognition();
    const session = { recognition, discard: false };
    const heard = transcript();
    let failed = false;
    recognition.onresult = (event) => {
      if (session.discard) return;
      const text = heard.hear(event);
      setSheet((current) => (current?.kind === "dictation" ? { ...current, heard: text } : current));
    };
    recognition.onerror = ({ error }) => {
      if (session.discard || error === "aborted" || error === "no-speech") return;
      failed = true;
      show(error === "not-allowed" || error === "service-not-allowed" ? DICTATION_OFF : DICTATION_FAILED);
    };
    recognition.onend = () => {
      if (session.discard) return;
      recording.current = null;
      const text = heard.sentence();
      if (failed || !text) setSheet(null);
      else void readDictation(text);
    };
    // start() runs inside the tap, before anything is awaited.
    try {
      recognition.start();
    } catch {
      show(DICTATION_FAILED);
      return;
    }
    recording.current = session;
    setSheet({ kind: "dictation", heard: "", reading: false });
  };

  /**
   * Removes a Gericht. "Rückgängig" logs it again with the same name, meal, time and amounts
   * (a new group with new snapshots), like the undo of a recent chip works after the write.
   */
  const removeGroup = async (group: DayGroupRow) => {
    await deleteEntryGroup(group.group_id);
    await reload();
    show(`${group.group_name} entfernt`, () => {
      createEntryGroup({
        group_name: group.group_name,
        meal: group.meal,
        eaten_at: group.eaten_at,
        items: group.entries.map((entry) => ({ food_id: entry.food.id, grams: entry.grams })),
      })
        .then(reload)
        .catch(fail);
    });
  };

  /**
   * "Rückgängig" of a removed entry logs it again with the same food, grams, meal and moment,
   * in its Gericht while that still exists (a new snapshot, like the undo of a Gericht).
   */
  const restore = (entry: Entry) => {
    const alone = { food_id: entry.food.id, grams: entry.grams, meal: entry.meal, eaten_at: entry.eaten_at };
    const logged = entry.group_id
      ? createEntry({ ...alone, group_id: entry.group_id }).catch(() => createEntry(alone))
      : createEntry(alone);
    logged.then(reload).catch(fail);
  };

  const remove = (entry: Entry) => () =>
    write(async () => {
      await deleteEntry(entry.id);
      show(`${shortName(entry.food.name)} entfernt`, () => restore(entry));
    }).catch(failWith(remove(entry)));

  // The band says which day the dock logs on, on Heute and on Rezepte alike.
  const band = backfillDay && (tab === "today" || tab === "recipes") && (
    <div className="flex items-center justify-between gap-2 border-t bg-accent px-5 py-1 text-[13px] font-semibold">
      <span>{`Trägt ein für ${shortDay(backfillDay)}`}</span>
      <button type="button" onClick={() => setBackfill(false)} className="py-1.5 pl-2.5 font-bold text-primary">
        Fertig
      </button>
    </div>
  );
  const dock = tab === "today" && (view === null || backfill);
  const pastBar = tab === "today" && view !== null && !backfill;

  return (
    // On a phone the app is pinned to the screen: only the diary, the pages and the sheets
    // scroll, the page never does, so the dock with the search always stays at the bottom.
    <div className="mx-auto flex w-full max-w-[420px] flex-col overflow-hidden bg-card text-card-foreground max-sm:fixed max-sm:inset-0 sm:relative sm:my-4 sm:h-[calc(100dvh-32px)] sm:max-h-[880px] sm:rounded-[28px] sm:border sm:border-frame sm:shadow-[0_20px_50px_-20px_var(--biss-shadow)]">
      {/* With a keyboard the search lies behind the whole diary: the first Tab offers a way
          straight there. Seen only while it has the focus, so a tap never meets it. */}
      {dock && (
        <button
          type="button"
          onClick={() => setSheet({ kind: "search" })}
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-bold focus:text-primary-foreground"
        >
          Direkt zur Suche
        </button>
      )}
      <header className="flex min-h-[58px] flex-wrap items-center justify-between gap-1.5 pt-[18px] pr-3 pb-1.5 pl-5">
        <div className="flex min-w-0 items-center gap-2">
          <Image src="/logo.svg" alt="" width={26} height={26} priority />
          <h1 className={cn("font-heading text-[22px] font-extrabold", tab === "today" && "tracking-[.06em]")}>
            {TITLES[tab]}
          </h1>
        </div>
        {tab === "today" && day && today && (
          // The day chosen, not the one loaded: fast taps on a slow network each count, and
          // the arrows keep their place, so a second tap does not land on the date.
          <div className="ml-auto flex items-center text-[13px] font-semibold whitespace-nowrap text-muted-foreground">
            <button
              type="button"
              aria-label="Einen Tag zurück"
              onClick={() => showDay(addDays(viewRef.current ?? today, -1), today)}
              className={cn(hitArea, "grid h-9 w-8 place-items-center")}
            >
              <BackIcon />
            </button>
            <button
              type="button"
              aria-label={`${dayLabel(view ?? today, today)}, Tag wählen`}
              onClick={() => setSheet({ kind: "calendar" })}
              className={cn("min-w-[9.5rem] px-1 py-2 text-center tabular-nums", view !== null && "font-bold text-primary")}
            >
              {dayLabel(view ?? today, today)}
            </button>
            <button
              type="button"
              aria-label="Einen Tag vor"
              hidden={view === null}
              onClick={() => showDay(addDays(viewRef.current ?? today, 1), today)}
              className={cn(hitArea, "grid h-9 w-8 place-items-center")}
            >
              <ForwardIcon />
            </button>
            {view === null && <span aria-hidden="true" className="w-8" />}
          </div>
        )}
      </header>

      <main key={tab} className="flex-1 overflow-y-auto bg-card px-5 pt-1 pb-3">
        {!day && offline && (
          <div role="alert" className="grid justify-items-center gap-3 pt-16 text-center text-sm text-muted-foreground">
            <p>BISS ist gerade nicht erreichbar.</p>
            <button type="button" onClick={start} className="h-11 rounded-xl border px-5 font-bold text-primary">
              Erneut versuchen
            </button>
          </div>
        )}
        {!day && !offline && loadingShown && (tab === "today" ? <DaySkeleton /> : <RowsSkeleton />)}
        {tab === "today" && day && (
          <>
            <DaySummary totals={day.totals} targets={day.targets} />
            <Diary
              rows={day.rows}
              empty={view === null ? undefined : "Für diesen Tag gibt es keine Einträge."}
              comboNames={combos.map((combo) => combo.name)}
              onOpen={(entry) => setSheet({ kind: "amount", foodId: entry.food.id, entry })}
              onAddToGroup={(group) => setSheet({ kind: "search", groupId: group.group_id })}
              onRemoveGroup={(removal) => removeGroup(removal).catch(fail)}
              onRemember={(group) => remember(group).catch(fail)}
            />
          </>
        )}
        {tab === "recipes" && (
          <RecipesPage
            stamp={recipesStamp}
            onPick={(recipe) => setSheet({ kind: "amount", foodId: recipe.food_id })}
            onNew={() => setSheet({ kind: "recipe" })}
            onImport={() => setSheet({ kind: "recipe", importing: true })}
            onError={fail}
          />
        )}
        {tab === "stats" && today && (
          <Statistics
            today={today}
            start={statsAt}
            onOpen={(date, at) => {
              showDay(date, today);
              setFromStats(true);
              setStatsAt(at);
            }}
            onError={failRetry}
          />
        )}
        {tab === "settings" && today && (
          <Settings today={today} show={show} onError={fail} onGoalChanged={() => reload().catch(fail)} />
        )}
      </main>

      {band}
      {pastBar && today && (
        // An earlier day has no dock, so nothing lands there by accident (ADR-0015).
        <div className="grid grid-cols-2 gap-2.5 border-t px-5 pt-2.5 pb-3">
          <button
            type="button"
            onClick={() => showDay(null, today)}
            className="h-11 rounded-[13px] border text-sm font-semibold"
          >
            Zurück zu heute
          </button>
          <button type="button" onClick={() => setBackfill(true)} className={cn(addPill, "h-11 text-sm")}>
            + Nachtragen
          </button>
        </div>
      )}
      {dock && (
        <Dock
          chips={chips}
          pending={pending}
          onCombo={(combo) => once(`combo-${combo.id}`, () => tapCombo(combo))}
          onComboHold={(combo) => setSheet({ kind: "combo", combo })}
          onNewCombo={() => setSheet({ kind: "combo" })}
          onRecent={(food, grams) => once(`food-${food.id}`, () => logRecent(food, grams))}
          onSearch={() => setSheet({ kind: "search" })}
          onDictate={dictation ? dictate : undefined}
        />
      )}

      <NavBar
        tab={tab}
        onTab={(next) => {
          // Heute while on Heute jumps to today.
          if (next === "today" && tab === "today") showDay(null, today);
          else {
            setFromStats(false);
            setStatsAt(null);
            setTab(next);
          }
        }}
        onCamera={() => {
          // The camera always logs for today, from every tab.
          if (view !== null || tab !== "today") showDay(null, today);
          setSheet(null);
          setCamera(true);
        }}
      />

      {camera && (
        <Camera
          onFound={scanned}
          onLabel={(gtin, label, known, photo) => {
            setCamera(false);
            setSheet({ kind: "editor", gtin, label, known, photo });
          }}
          onPlate={(plate, photo) => {
            setCamera(false);
            setSheet({ kind: "plate", plate, photo });
          }}
          onClose={() => setCamera(false)}
        />
      )}

      {sheet && day && (
        <Sheet back={sheetBack} onClose={() => setSheet(null)}>
          {sheet.kind === "search" && (
            <SearchSheet
              key={sheet.groupId ?? "search"}
              onPick={picked(sheet.groupId)}
              // An ingredient of a Gericht is a food there is already.
              foodsOnly={sheet.groupId !== undefined}
              onCreate={sheet.groupId === undefined ? () => setSheet({ kind: "editor" }) : undefined}
              // A Schnellzugriff among the suggestions is logged like its chip in the dock.
              onCombo={sheet.groupId === undefined ? (combo) => write(() => tapCombo(combo)).catch(fail) : undefined}
            />
          )}
          {sheet.kind === "amount" && (
            <AmountSheet
              key={sheet.entry?.id ?? `food-${sheet.foodId}`}
              foodId={sheet.foodId}
              entry={sheet.entry}
              initial={sheet.initial}
              busy={busy}
              onLoadError={(failure) => {
                const again = sheet;
                setSheet(null);
                failWith(() => setSheet(again))(failure);
              }}
              onSubmit={submit({ food_id: sheet.foodId, group_id: sheet.groupId }, sheet.entry, sheet.refresh)}
              onRemove={sheet.entry && remove(sheet.entry)}
              onEdit={(grams, recipeId) => {
                const back = { foodId: sheet.foodId, entry: sheet.entry, initial: { grams }, groupId: sheet.groupId };
                setSheet(
                  recipeId === undefined
                    ? { kind: "editor", foodId: sheet.foodId, back }
                    : { kind: "recipe", recipeId, back },
                );
              }}
            />
          )}
          {sheet.kind === "draft" && (
            <AmountForm
              food={sheet.food}
              busy={busy}
              onSubmit={submit({ gtin: sheet.food.gtin }, undefined)}
            />
          )}
          {sheet.kind === "dictation" && (
            <DictationSheet
              heard={sheet.heard}
              reading={sheet.reading}
              onStop={() => recording.current?.recognition.stop()}
            />
          )}
          {sheet.kind === "plate" && (
            <PlateSheet
              plate={sheet.plate}
              photo={sheet.photo}
              busy={busy}
              onSubmit={(name, items) => submitPlate(sheet.plate, sheet.photo, name, items)}
              onDiscard={() => setSheet(null)}
            />
          )}
          {sheet.kind === "combo" && (
            <ComboSheet
              key={sheet.combo?.id ?? "new"}
              combo={sheet.combo}
              busy={busy}
              onLog={sheet.combo && logAdjusted(sheet.combo)}
              onSave={saveCombo(sheet.combo)}
              onDelete={sheet.combo && removeCombo(sheet.combo)}
              onCancel={() => setSheet(null)}
            />
          )}
          {sheet.kind === "calendar" && today && (
            <DayPicker today={today} selected={day.date} onPick={(date) => {
              setSheet(null);
              showDay(date, today);
            }} onError={fail} />
          )}
          {sheet.kind === "recipe" && (
            <RecipeSheet
              key={sheet.recipeId ?? "new"}
              recipeId={sheet.recipeId}
              importing={sheet.importing}
              onSaved={recipeSaved(sheet.back)}
              onCancel={() => setSheet(sheet.back ? { kind: "amount", ...sheet.back } : null)}
            />
          )}
          {sheet.kind === "editor" && (
            <FoodEditor
              key={sheet.foodId ?? "new"}
              foodId={sheet.foodId}
              gtin={sheet.gtin}
              label={sheet.label}
              known={sheet.known}
              labelPhoto={sheet.photo}
              onSaved={edited(sheet.back)}
              onCancel={() => setSheet(sheet.back ? { kind: "amount", ...sheet.back } : null)}
            />
          )}
        </Sheet>
      )}

      {/* Above the dock, the bar on an earlier day, or the bar of the tabs. */}
      <Toast
        toast={toast}
        onHide={hide}
        top={sheet !== null}
        bottom={dock ? (band ? 234 : 200) : pastBar ? 140 : band ? 106 : 72}
      />
    </div>
  );
}
