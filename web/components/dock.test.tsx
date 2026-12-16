import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { Chip, Combo, FoodSummary } from "@/lib/api";
import { banana, coffeeCombo } from "@/test/fixtures";
import { Dock, HOLD_MS } from "./dock";

afterEach(() => vi.useRealTimers());

const comboChip = (combo: Combo): Chip => ({ food: null, combo });
const foodChip = (food: FoodSummary): Chip => ({ food, combo: null, grams: food.standard_serving.grams });

function renderDock() {
  const actions = {
    onCombo: vi.fn(),
    onComboHold: vi.fn(),
    onNewCombo: vi.fn(),
    onRecent: vi.fn(),
    onSearch: vi.fn(),
  };
  render(<Dock chips={[comboChip(coffeeCombo()), foodChip(banana)]} {...actions} />);
  return { ...actions, chip: screen.getByRole("button", { name: "Schnellzugriff Kaffee" }) };
}

test("+ Neu and the cookbook stand first, then the chips mixed in the backend's order", () => {
  const actions = {
    onCombo: vi.fn(),
    onComboHold: vi.fn(),
    onNewCombo: vi.fn(),
    onRecent: vi.fn(),
    onSearch: vi.fn(),
  };
  const rice = { ...banana, id: 8, name: "Reis gekocht" };
  render(<Dock chips={[foodChip(rice), comboChip(coffeeCombo()), foodChip(banana)]} {...actions} />);
  const chips = within(screen.getByRole("group", { name: "Zuletzt gegessen" })).getAllByRole("button");
  expect(chips.map((chip) => chip.getAttribute("aria-label"))).toEqual([
    "Neuer Schnellzugriff",
    "Reis gekocht 120 g",
    "Schnellzugriff Kaffee",
    "Banane roh 120 g",
  ]);
  fireEvent.click(chips[0]);
  expect(actions.onNewCombo).toHaveBeenCalled();
});

test("a chip shows the name above grams and kcal", () => {
  const { chip } = renderDock();
  // The combo: 200 g coffee and 5 g sugar, 24 kcal.
  expect(chip).toHaveTextContent("Kaffee205 g · 24 kcal");
  const recent = screen.getByRole("button", { name: "Banane roh 120 g" });
  expect(recent).toHaveTextContent("Banane roh120 g · 112 kcal");
});

test("a recent chip shows and logs the grams the backend sends, not the standard serving", () => {
  const onRecent = vi.fn();
  render(
    <Dock
      chips={[{ food: banana, combo: null, grams: 240 }]}
      onCombo={vi.fn()}
      onComboHold={vi.fn()}
      onNewCombo={vi.fn()}
      onRecent={onRecent}
      onSearch={vi.fn()}
    />,
  );
  const chip = screen.getByRole("button", { name: "Banane roh 240 g" });
  expect(chip).toHaveTextContent("Banane roh240 g · 223 kcal");
  fireEvent.click(chip);
  expect(onRecent).toHaveBeenCalledWith(banana, 240);
});

test("long names are cut to about 14 characters, the full name stays in the label", () => {
  const long = { ...coffeeCombo(), name: "Frühstücksmüsli mit Joghurt" };
  const food = { ...banana, name: "Vollkornhaferflocken extra zart, roh" };
  render(
    <Dock
      chips={[comboChip(long), foodChip(food)]}
      onCombo={vi.fn()}
      onComboHold={vi.fn()}
      onNewCombo={vi.fn()}
      onRecent={vi.fn()}
      onSearch={vi.fn()}
    />,
  );
  const combo = screen.getByRole("button", { name: "Schnellzugriff Frühstücksmüsli mit Joghurt" });
  expect(combo).toHaveTextContent(/^Frühstücksmüs…\d/);
  expect(combo).toHaveAttribute("title", "Frühstücksmüsli mit Joghurt");
  const chip = screen.getByRole("button", { name: "Vollkornhaferflocken extra zart 120 g" });
  expect(chip).toHaveTextContent(/^Vollkornhafer…\d/);
});

test("a short press logs the combo", () => {
  vi.useFakeTimers();
  const { chip, onCombo, onComboHold } = renderDock();
  fireEvent.pointerDown(chip);
  vi.advanceTimersByTime(HOLD_MS - 100);
  fireEvent.pointerUp(chip);
  fireEvent.click(chip, { detail: 1 });
  vi.advanceTimersByTime(HOLD_MS);
  expect(onCombo).toHaveBeenCalledWith(coffeeCombo());
  expect(onComboHold).not.toHaveBeenCalled();
});

test("a long press opens the combo and the click that ends it logs nothing", () => {
  vi.useFakeTimers();
  const { chip, onCombo, onComboHold } = renderDock();
  fireEvent.pointerDown(chip);
  vi.advanceTimersByTime(HOLD_MS);
  expect(onComboHold).toHaveBeenCalledTimes(1);
  // On a phone the long press also brings the context menu; it opens nothing twice.
  fireEvent.contextMenu(chip);
  fireEvent.pointerUp(chip);
  fireEvent.click(chip, { detail: 1 });
  expect(onComboHold).toHaveBeenCalledTimes(1);
  expect(onCombo).not.toHaveBeenCalled();

  fireEvent.pointerDown(chip); // the next tap logs again
  fireEvent.pointerUp(chip);
  fireEvent.click(chip, { detail: 1 });
  expect(onCombo).toHaveBeenCalledTimes(1);
});

test("the context menu opens the combo, moving away cancels a press", () => {
  vi.useFakeTimers();
  const { chip, onCombo, onComboHold } = renderDock();
  fireEvent.pointerDown(chip);
  fireEvent.pointerCancel(chip); // e.g. the chip row scrolls
  vi.advanceTimersByTime(HOLD_MS);
  expect(onComboHold).not.toHaveBeenCalled();

  expect(fireEvent.contextMenu(chip)).toBe(false); // no browser menu
  expect(onComboHold).toHaveBeenCalledTimes(1);
  fireEvent.contextMenu(chip); // a later one opens it again
  expect(onComboHold).toHaveBeenCalledTimes(2);
  expect(onCombo).not.toHaveBeenCalled();
});

test("a recent chip without a photo shows the symbol of its category", () => {
  renderDock();
  const chip = screen.getByRole("button", { name: "Banane roh 120 g" });
  expect(chip.querySelector('[data-category="fruit"]')).not.toBeNull();
});

test("the chip of a recipe stands in the accent colour", () => {
  const actions = {
    onCombo: vi.fn(),
    onComboHold: vi.fn(),
    onNewCombo: vi.fn(),
    onRecent: vi.fn(),
    onSearch: vi.fn(),
  };
  const rolls = { ...banana, id: 71, name: "Skyrbrötchen", recipe: true };
  render(<Dock chips={[rolls, banana].map(foodChip)} {...actions} />);

  // The cookbook moved to the tab Rezepte (ADR-0015).
  expect(screen.queryByRole("button", { name: "Meine Rezepte" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Skyrbrötchen/ })).toHaveClass("border-primary");
  expect(screen.getByText("Skyrbrötchen")).toHaveClass("text-primary");
  expect(screen.getByRole("button", { name: /^Banane roh/ })).not.toHaveClass("border-primary");
});

test("the chip of a scanned product stands in turquoise, a recipe wins over it", () => {
  const actions = {
    onCombo: vi.fn(),
    onComboHold: vi.fn(),
    onNewCombo: vi.fn(),
    onRecent: vi.fn(),
    onSearch: vi.fn(),
  };
  const bar = { ...banana, id: 80, name: "Testriegel", scanned: true };
  const both = { ...banana, id: 81, name: "Eigenes Brot", scanned: true, recipe: true };
  render(<Dock chips={[bar, both, banana].map(foodChip)} {...actions} />);
  expect(screen.getByRole("button", { name: /^Testriegel/ })).toHaveClass("border-scan");
  expect(screen.getByText("Testriegel")).toHaveClass("text-scan");
  expect(screen.getByText("Eigenes Brot")).toHaveClass("text-primary");
  expect(screen.getByText("Banane roh")).not.toHaveClass("text-scan");
});

test("a chip shows the photo of its food when it has one", () => {
  const actions = {
    onCombo: vi.fn(),
    onComboHold: vi.fn(),
    onNewCombo: vi.fn(),
    onRecent: vi.fn(),
    onSearch: vi.fn(),
  };
  const rolls = { ...banana, id: 71, name: "Skyrbrötchen", image_path: "rolls.webp" };
  render(<Dock chips={[rolls, banana].map(foodChip)} {...actions} />);
  expect(screen.getByRole("button", { name: /^Skyrbrötchen/ }).querySelector("img")).toHaveAttribute(
    "src",
    "/api/v1/images/rolls.webp",
  );
  expect(screen.getByRole("button", { name: /^Banane roh/ }).querySelector("img")).toBeNull();
});

test("the microphone stands at the right end of the search row only with onDictate", () => {
  const onDictate = vi.fn();
  const { rerender } = render(
    <Dock chips={[]} onCombo={vi.fn()} onComboHold={vi.fn()} onNewCombo={vi.fn()}
      onRecent={vi.fn()} onSearch={vi.fn()} />,
  );
  expect(screen.queryByRole("button", { name: "Mahlzeit diktieren" })).not.toBeInTheDocument();
  rerender(
    <Dock chips={[]} onCombo={vi.fn()} onComboHold={vi.fn()} onNewCombo={vi.fn()}
      onRecent={vi.fn()} onSearch={vi.fn()} onDictate={onDictate} />,
  );
  const mic = screen.getByRole("button", { name: "Mahlzeit diktieren" });
  expect(mic.previousElementSibling).toHaveTextContent("Lebensmittel suchen");
  expect(mic.nextElementSibling).toBeNull();
  // The camera stands in the bar of the tabs (ADR-0015).
  expect(screen.queryByRole("button", { name: /^Kamera/ })).not.toBeInTheDocument();
  fireEvent.click(mic);
  expect(onDictate).toHaveBeenCalled();
});
