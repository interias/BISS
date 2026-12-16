"""Request and response models; they make up the OpenAPI schema for later clients (SPEC 5)."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from app.domain.category import Category
from app.domain.meal import Meal
from app.labels.draft import LabelDraft
from app.labels.validation import Rule
from app.plates.draft import MAX_DICTATION, MAX_RECIPE_SOURCE

Source = Literal["own", "bls", "off"]
Basis = Literal["g", "ml"]
Origin = Literal["package", "estimated", "own"]
Amount = Annotated[float, Field(ge=0)]


class Macros(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    kcal: float
    protein: float
    carbs: float
    fat: float


class Nutrients(Macros):
    fiber: float | None
    sugar: float | None
    sat_fat: float | None
    salt: float | None


class StandardServing(BaseModel):
    """The amount a recent chip or an entry without grams uses."""

    model_config = ConfigDict(from_attributes=True)

    label: str
    grams: float
    origin: Origin | None = Field(
        description="null: the food has no standard serving, the derived 100 g applies"
    )


class Serving(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    label: str
    grams: float
    origin: Origin
    is_default: bool


class FoodSummary(BaseModel):
    """A food in search results and recent chips; values per 100 g or 100 ml (basis)."""

    id: int
    name: str
    brand: str | None
    source: Source
    basis: Basis
    density: float = Field(description="g/ml, to turn grams into ml for basis ml")
    category: Category | None = Field(
        description="symbol group for a food without a photo; null shows the one of other"
    )
    per_100: Macros
    standard_serving: StandardServing
    recipe: bool = Field(default=False, description="the food of an own recipe (ADR-0012)")
    scanned: bool = Field(default=False, description="a product with a barcode (GTIN)")
    image_path: str | None = Field(
        default=None, description="photo, served at /api/v1/images/{name}; null shows the symbol"
    )


class SearchHit(FoodSummary):
    """A search hit: a food (id set) or a product of the Open Food Facts cache (id null)."""

    id: int | None = Field(
        description="null: a cached product, stored as food on its first entry "
        "(POST /entries or log_meal with gtin)"
    )
    gtin: str | None = Field(description="GTIN-14; always set for a cached product")


class SearchResult(BaseModel):
    hits: list[SearchHit] = Field(description="best match first, duplicates merged")
    off_more: bool = Field(
        description="fewer than 5 hits for a query of 3 or more characters: "
        "GET /foods/search/off may find more"
    )


class Suggestion(BaseModel):
    """A food or a Schnellzugriff; exactly one of them is set."""

    food: SearchHit | None = None
    combo: "Combo | None" = None


class Chip(BaseModel):
    """A chip of the dock: a recent food or a Schnellzugriff; exactly one of them is set."""

    food: FoodSummary | None = None
    combo: "Combo | None" = None
    grams: float | None = Field(
        default=None,
        description="for a food: what a tap logs, the amount last logged as a single entry, "
        "else the standard serving",
    )


class Suggestions(BaseModel):
    """What the search shows before anything is typed (SPEC 6, the Wirt)."""

    likely: list[Suggestion] = Field(
        description="guesses for the next entry at this moment, the most likely first, at most 6"
    )
    recent: list[Suggestion] = Field(
        description="the foods and Schnellzugriffe last used, the latest first, at most 100"
    )


class OffSearchResult(BaseModel):
    """Products of the Open Food Facts text search the local search did not show."""

    hits: list[SearchHit] = Field(
        description="in the order of Open Food Facts; a product whose GTIN a food has is "
        "that food, a new one has id null and is logged with its gtin"
    )
    reason: Literal["short", "limit", "timeout", "error"] | None = Field(
        description="why there are no hits: query under 3 characters, rate limit, timeout "
        "or error of Open Food Facts; null after an answer"
    )


class FoodDetail(BaseModel):
    id: int
    name: str
    brand: str | None
    gtin: str | None
    source: Source
    source_id: str | None
    basis: Basis
    density: float
    image_path: str | None = Field(description="file name, served at /api/v1/images/{name}")
    category: Category | None = Field(description="symbol group; null shows the one of other")
    per_100: Nutrients
    servings: list[Serving]
    standard_serving: StandardServing
    last_grams: list[float] = Field(
        description="amounts last logged as single entries, newest first, at most 3"
    )
    recipe_id: int | None = Field(
        default=None,
        description="set for the food of a recipe: its values come from GET /recipes/{id}",
    )


class BarcodeServing(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    label: str
    grams: float
    origin: Origin
    is_default: bool


class BarcodeFood(BaseModel):
    """A scanned product: a stored food (id set) or a draft from Open Food Facts (id null)."""

    id: int | None = Field(
        description="null: a draft, stored as food on its first entry (POST /entries with gtin)"
    )
    gtin: str = Field(description="GTIN-14")
    name: str
    brand: str | None
    source: Source
    basis: Basis
    density: float
    image_path: str | None = Field(description="file name, served at /api/v1/images/{name}")
    category: Category | None = Field(description="symbol group; null shows the one of other")
    per_100: Nutrients
    servings: list[BarcodeServing]
    standard_serving: StandardServing
    last_grams: list[float] = Field(default=[], description="as in FoodDetail; empty for a draft")


class BarcodeNotFound(BaseModel):
    detail: str
    gtin: str = Field(description="the normalised GTIN-14; the client offers the label photo")
    reason: Literal["unknown", "incomplete", "unavailable"] = Field(
        default="unknown",
        description="unknown: no product; incomplete: Open Food Facts has it without "
        "values; unavailable: Open Food Facts did not answer, scanning again may help",
    )
    name: str | None = Field(default=None, description="of an incomplete product")
    brand: str | None = Field(default=None, description="of an incomplete product")


class NutrientsIn(BaseModel):
    """Values per 100 g or 100 ml as the editor sends them."""

    kcal: Amount
    protein: Amount
    carbs: Amount
    fat: Amount
    fiber: Amount | None = None
    sugar: Amount | None = None
    sat_fat: Amount | None = None
    salt: Amount | None = None


class NutrientsPatch(BaseModel):
    """Only the values sent change; the optional ones may be set to null."""

    kcal: Amount = None
    protein: Amount = None
    carbs: Amount = None
    fat: Amount = None
    fiber: Amount | None = None
    sugar: Amount | None = None
    sat_fat: Amount | None = None
    salt: Amount | None = None


class ServingIn(BaseModel):
    id: int | None = Field(default=None, description="an existing serving; without id it is new")
    label: str = Field(min_length=1)
    grams: float = Field(gt=0)
    is_default: bool = Field(
        default=False, description="at most one; without any the first is the standard serving"
    )


class ServingAsRead(BaseModel):
    label: str = Field(min_length=1)
    grams: float = Field(gt=0)


class NewServingIn(ServingIn):
    """A serving of a new food; it may keep the origin it was read with from a label."""

    origin: Origin = Field(default="own", description="package or estimated as on the label")
    as_read: ServingAsRead | None = Field(
        default=None,
        description="label and grams as read; when they differ the serving becomes own",
    )


class FoodCreate(BaseModel):
    name: str = Field(min_length=1)
    brand: str | None = None
    basis: Basis = "g"
    density: float = Field(default=1.0, gt=0)
    category: Category | None = Field(default=None, description="symbol group, optional")
    gtin: str | None = Field(
        default=None,
        description="a scanned code, stored as GTIN-14; 409 when another food has it",
    )
    per_100: NutrientsIn
    servings: list[NewServingIn] = Field(
        default=[], description="origin own unless sent; a PATCH cannot set it"
    )


class FoodUpdate(BaseModel):
    """Only the fields sent change. servings, when sent, is the complete new list."""

    name: str = Field(default=None, min_length=1)
    brand: str | None = None
    basis: Basis = None
    density: float = Field(default=None, gt=0)
    category: Category | None = None
    per_100: NutrientsPatch | None = None
    servings: list[ServingIn] | None = Field(
        default=None,
        description="servings left out are removed; a changed package or estimated one becomes own",
    )


class AtwaterIn(BaseModel):
    kcal: Amount
    protein: Amount
    carbs: Amount
    fat: Amount
    fiber: Amount | None = Field(default=None, description="missing counts as 0")
    alcohol_vol: Amount | None = Field(
        default=None, description="alcohol in % vol as read from a label; missing counts as 0"
    )


class AtwaterResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    computed_kcal: float = Field(description="4·carbs + 4·protein + 9·fat + 2·fiber")
    deviation_pct: float | None = Field(
        description="|computed - kcal| / kcal in %; null when kcal is 0 and computed is not"
    )
    ok: bool = Field(description="deviation at most 10 % or 10 kcal")


class Validation(BaseModel):
    atwater: AtwaterResult


class LabelFoodDraft(LabelDraft):
    """The draft read from the label; the editor fills its fields with it (SPEC 7)."""

    gtin: str | None = Field(
        description="GTIN-14 from the request, never read from the photo; null without one"
    )


class LabelViolation(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    rule: Rule
    detail: str


class LabelValidation(BaseModel):
    ok: bool = Field(description="no rule violated")
    atwater: AtwaterResult
    violations: list[LabelViolation] = Field(
        description="atwater within 10 % or 10 kcal, energy kJ ≈ kcal · 4.184 within 5 %, "
        "sugar ≤ carbs, saturated_fat ≤ fat"
    )


class LabelExtraction(BaseModel):
    draft: LabelFoodDraft
    validation: LabelValidation = Field(description="of the returned draft; the editor warns")
    model: str = Field(description="the model whose draft is returned")
    attempts: int = Field(description="1, or 2 after a violation in the fast model's draft")


class FoodRef(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    brand: str | None
    source: Source
    category: Category | None
    recipe: bool = Field(default=False, description="the food of an own recipe (ADR-0012)")
    scanned: bool = Field(default=False, description="a product with a barcode (GTIN)")
    image_path: str | None = Field(
        default=None, description="photo, served at /api/v1/images/{name}; null shows the symbol"
    )


class Entry(BaseModel):
    id: int
    food: FoodRef
    grams: float
    meal: Meal
    eaten_at: datetime
    day: date
    macros: Macros = Field(description="snapshot taken when the amount was set")
    group_id: UUID | None = Field(
        description="the plate this entry was logged with (POST /entries/group); null alone"
    )
    group_name: str | None = Field(description="name of that plate, e.g. the dish")


class EntryCreate(BaseModel):
    """Exactly one of food_id and gtin."""

    food_id: int | None = None
    gtin: str | None = Field(
        default=None,
        description="a scanned code; a cached Open Food Facts product is stored as food first",
    )
    grams: float | None = Field(
        default=None,
        gt=0,
        le=10_000,
        description="default: the food's standard serving, else 100 g",
    )
    meal: Meal | None = Field(default=None, description="default: suggested by eaten_at")
    eaten_at: AwareDatetime | None = Field(default=None, description="default: now")
    group_id: UUID | None = Field(
        default=None,
        description="a logged Gericht the entry joins as one more ingredient; its name, "
        "meal and moment apply instead of meal and eaten_at",
    )

    @model_validator(mode="after")
    def _one_food(self) -> "EntryCreate":
        if (self.food_id is None) == (self.gtin is None):
            raise ValueError("give exactly one of food_id and gtin")
        return self


class EntryUpdate(BaseModel):
    grams: float | None = Field(
        default=None, gt=0, le=10_000, description="new amount, new snapshot"
    )
    meal: Meal | None = None


class EntryGroupItem(BaseModel):
    food_id: int
    grams: float = Field(gt=0)


class EntryGroupCreate(BaseModel):
    """The entries of one plate, logged together: one entry per item."""

    group_name: str = Field(min_length=1, description="e.g. the dish of the plate")
    items: list[EntryGroupItem] = Field(min_length=1)
    meal: Meal | None = Field(default=None, description="default: suggested by eaten_at")
    eaten_at: AwareDatetime | None = Field(default=None, description="default: now")


class EntryGroupUpdate(BaseModel):
    """Applied to every entry of the plate; amounts change per entry (PATCH /entries/{id})."""

    group_name: str | None = Field(default=None, min_length=1)
    meal: Meal | None = None


class EntryGroup(BaseModel):
    group_id: UUID
    group_name: str
    meal: Meal
    day: date
    totals: Macros = Field(description="sum of the entries' snapshots")
    entries: list[Entry]


class ComboItemIn(BaseModel):
    food_id: int
    grams: float = Field(gt=0, le=1500)


class ComboItem(BaseModel):
    food: FoodSummary
    grams: float
    density: float = Field(description="g/ml of the food, to turn grams into ml for basis ml")
    macros: Macros = Field(description="values for grams, as an entry would store them now")


class Combo(BaseModel):
    """Schnellzugriff: a saved template, logged as an entry group (POST /combos/{id}/log)."""

    id: int
    name: str
    items: list[ComboItem]
    totals: Macros = Field(description="sum over the items")
    last_used: datetime | None = Field(
        default=None,
        description="eaten_at of the latest entry group named like it; null: never logged",
    )


class RecipeItemIn(BaseModel):
    food_id: int
    grams: float = Field(gt=0, le=10_000)


class RecipeCreate(BaseModel):
    name: str = Field(min_length=1)
    description: str = Field(default="", description="how the dish is made, free text")
    items: list[RecipeItemIn] = Field(min_length=1, description="the raw ingredients")
    portions: int = Field(default=1, ge=1, le=100)
    cooked_grams: float | None = Field(
        default=None,
        gt=0,
        le=50_000,
        description="weight of the finished dish; default: the sum of the ingredients",
    )


class RecipeUpdate(BaseModel):
    """Only the fields sent change; items, when sent, replace all ingredients."""

    name: str | None = Field(default=None, min_length=1)
    description: str | None = None
    items: list[RecipeItemIn] | None = Field(default=None, min_length=1)
    portions: int | None = Field(default=None, ge=1, le=100)
    cooked_grams: float | None = Field(
        default=None, gt=0, le=50_000, description="null: not weighed, the ingredients' sum"
    )


class Recipe(BaseModel):
    """Rezept (ADR-0012): an own dish; its food is logged like any food."""

    id: int
    food_id: int = Field(description="the food to log: per 100 g of the finished dish")
    name: str
    description: str
    image_path: str | None = Field(description="photo of the food, PUT /foods/{food_id}/image")
    portions: int
    cooked_grams: float | None = Field(description="the weighed finished dish; null: not weighed")
    raw_grams: float = Field(description="sum of the ingredients")
    portion_grams: float = Field(description="finished weight / portions: the serving 1 Portion")
    items: list[ComboItem]
    per_100: Nutrients = Field(description="per 100 g of the finished dish")
    per_portion: Macros
    totals: Macros = Field(description="of the whole dish")


class ComboCreate(BaseModel):
    """Exactly one of items and group_id; with items the name is required."""

    name: str | None = Field(default=None, min_length=1, description="default: the group's name")
    items: list[ComboItemIn] | None = Field(default=None, min_length=1)
    group_id: UUID | None = Field(
        default=None, description="copy foods and grams of this entry group from the diary"
    )

    @model_validator(mode="after")
    def _one_source(self) -> "ComboCreate":
        if (self.items is None) == (self.group_id is None):
            raise ValueError("give exactly one of items and group_id")
        if self.items is not None and self.name is None:
            raise ValueError("a combo with items needs a name")
        return self


class ComboUpdate(BaseModel):
    """Only the fields sent change; items, when sent, replace all items."""

    name: str | None = Field(default=None, min_length=1)
    items: list[ComboItemIn] | None = Field(default=None, min_length=1)


class ComboLog(BaseModel):
    """Log the combo as an entry group; items change this entry only, never the template."""

    meal: Meal | None = Field(default=None, description="default: suggested by eaten_at")
    eaten_at: AwareDatetime | None = Field(default=None, description="default: now")
    items: list[ComboItemIn] | None = Field(
        default=None, min_length=1, description="default: the combo's items"
    )


class DayGroup(BaseModel):
    """A plate within a meal: its entries are those of the meal with this group_id."""

    group_id: UUID
    group_name: str
    totals: Macros = Field(description="sum of the entries' snapshots")
    entry_ids: list[int] = Field(description="ids in the meal's entries, in their order")


class MealEntries(BaseModel):
    meal: Meal
    totals: Macros
    entries: list[Entry] = Field(description="all entries of the meal by time, plates included")
    groups: list[DayGroup] = Field(description="the plates among the entries, by first entry")


class DayEntryRow(BaseModel):
    """A diary row of an entry alone."""

    kind: Literal["entry"] = "entry"
    entry: Entry


class DayGroupRow(BaseModel):
    """A diary row of a plate or Schnellzugriff; it unfolds to its entries."""

    kind: Literal["group"] = "group"
    group_id: UUID
    group_name: str
    meal: Meal
    eaten_at: datetime = Field(description="of the first entry; all entries share it")
    totals: Macros = Field(description="sum of the entries' snapshots")
    entries: list[Entry] = Field(description="by time")


DayRow = Annotated[DayEntryRow | DayGroupRow, Field(discriminator="kind")]


class Day(BaseModel):
    date: date
    totals: Macros
    targets: Macros
    rows: list[DayRow] = Field(
        description="the diary as the app shows it: entries and plates newest first by "
        "eaten_at, without meals"
    )
    meals: list[MealEntries] = Field(
        description="breakfast, lunch, snack, dinner; kept for API clients, the app shows rows"
    )
    suggested_meal: Meal = Field(description="the meal for an entry made now")


class GoalIn(BaseModel):
    kcal: float = Field(gt=0)
    protein: Amount
    carbs: Amount
    fat: Amount


class Goal(Macros):
    kind: Literal["day", "default"] = Field(
        description="day: a goal set for this day; default: the default goal applies"
    )


class DefaultGoalIn(BaseModel):
    """The default from today on; the carbs are the remainder of the kcal (SPEC 4)."""

    kcal: float = Field(gt=0)
    protein: Amount
    fat: Amount


class DefaultGoal(Goal):
    valid_from: date | None = Field(
        description="the day this default applies from; null: the defaults of the configuration"
    )


class StoredDefault(Macros):
    valid_from: date | None = Field(description="null: no default stored, the configuration")


class Goals(BaseModel):
    goals: list[StoredDefault] = Field(description="the defaults, the newest first")


class Settings(BaseModel):
    tolerance: float = Field(description="share of the goal a Zielbereich allows, ±")


class SettingsIn(BaseModel):
    tolerance: float = Field(ge=0.05, le=0.20)


class DayTotals(BaseModel):
    date: date
    totals: Macros
    targets: Macros
    entries: int = Field(description="number of entries on the day")


class DayRange(BaseModel):
    days: list[DayTotals] = Field(description="every day of the range, ascending")


class InRange(BaseModel):
    kcal: int
    protein: int
    carbs: int
    fat: int


class PreviousPeriod(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_: date = Field(alias="from")
    to: date
    average_kcal: float | None


class TrailingKcal(BaseModel):
    date: date
    kcal: float | None


class TimesOfDay(BaseModel):
    morning: float
    midday: float
    afternoon: float
    evening: float


class TopItem(BaseModel):
    name: str
    kind: Literal["food", "group"]
    count: int
    kcal: float


class Stats(BaseModel):
    """Only closed days (before today) with at least one entry count (SPEC 4)."""

    model_config = ConfigDict(populate_by_name=True)

    from_: date = Field(alias="from")
    to: date
    today: date
    days_possible: int = Field(description="days of the period before today")
    days_logged: int = Field(description="of those, the days with at least one entry")
    average: Macros | None
    target_average: Macros | None = Field(description="the mean goal of the logged days")
    targets_vary: bool = Field(description="the logged days had different goals")
    tolerance: float
    in_range: InRange = Field(description="logged days in the Zielbereich, per value")
    previous: PreviousPeriod = Field(
        description="the calendar month before a calendar month, else as many days before"
    )
    trailing_kcal: list[TrailingKcal] = Field(
        description="per day the mean kcal of the logged days among it and the six before"
    )
    weekdays: list[float | None] = Field(description="mean kcal Monday to Sunday")
    times_of_day: TimesOfDay = Field(description="shares of the kcal by local clock time")
    top: list[TopItem] = Field(description="the most frequent foods and plates, up to five")
    first_day: date | None = Field(description="the first day with an entry; null: none yet")


Certainty = Literal["recognized", "guessed"]


class PlateItem(BaseModel):
    """A recognised ingredient; food_id null: no food matched, no values ("nicht zugeordnet")."""

    food_id: int | None
    name: str = Field(description="the ingredient as recognised")
    grams: float = Field(description="estimated amount, whole grams")
    confidence: float = Field(description="0 to 1, from the model")
    certainty: Certainty = Field(
        description="recognized from confidence 0.7 on, guessed below (ADR-0009)"
    )
    food: FoodRef | None = Field(description="the matched food")
    basis: Basis | None = Field(description="of the matched food: per_100 per 100 g or 100 ml")
    density: float | None = Field(description="g/ml of the matched food, to turn grams into ml")
    per_100: Macros | None = Field(description="values of the matched food per 100 g or 100 ml")
    macros: Macros | None = Field(description="values for grams, as an entry would store them")


class PlateDictation(BaseModel):
    text: str = Field(
        min_length=1,
        max_length=MAX_DICTATION,
        description="what the speech recognition of the phone heard (ADR-0013)",
    )


class PlateExtraction(BaseModel):
    dish: str
    items: list[PlateItem]
    totals: Macros = Field(description="sum over the matched items")
    notes: str
    model: str = Field(description="the model whose draft is returned")
    attempts: int = Field(description="1, or 2 after a rule violation in the fast model's draft")


class RecipeImportIn(BaseModel):
    source: str = Field(
        min_length=1,
        max_length=MAX_RECIPE_SOURCE,
        description="a recipe as text, or exactly one http(s) link to a recipe page (ADR-0014)",
    )


class RecipeImport(BaseModel):
    """A recipe read from a text or page, not saved: it fills the recipe sheet (ADR-0014)."""

    name: str
    portions: int
    description: str = Field(description="the preparation in short steps, empty when none")
    items: list[PlateItem] = Field(description="the raw ingredients, matched as for a plate")
    notes: str
    link: str | None = Field(description="the page that was read, null for a text")
    model: str = Field(description="the model whose draft is returned")
    attempts: int = Field(description="1, or 2 after a rule violation in the fast model's draft")
