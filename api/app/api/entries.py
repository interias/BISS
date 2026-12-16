from uuid import UUID

from fastapi import APIRouter, HTTPException, Response, status
from fastapi.responses import JSONResponse

from app.api import convert, schemas
from app.api.deps import NowDep, SessionDep
from app.barcode import chain
from app.barcode.gtin import InvalidGtin
from app.models import Food
from app.services import combos, entries, foods
from app.services.combos import ComboView
from app.services.entries import NotFound

router = APIRouter(tags=["entries"])

NOT_FOUND = {404: {"description": "unknown food or entry"}}


@router.post(
    "/entries",
    status_code=status.HTTP_201_CREATED,
    responses={
        404: {
            "description": "unknown food_id or group_id; for a gtin no food and no cached "
            "product, then the body is a BarcodeNotFound with the normalised gtin"
        },
        422: {"description": "not exactly one of food_id and gtin, or an invalid gtin"},
    },
)
def create_entry(body: schemas.EntryCreate, session: SessionDep, now: NowDep) -> schemas.Entry:
    """Log a food. Without grams the standard serving applies, without meal the suggestion.

    With gtin instead of food_id a product shown from Open Food Facts is stored as food
    with source off on its first entry (SPEC 4). With group_id the entry joins that Gericht.
    """
    try:
        food_id = body.food_id
        if body.gtin is not None:
            food_id = chain.food_for_entry(session, body.gtin, now).id
        entry = entries.create_entry(
            session,
            food_id,
            grams=body.grams,
            meal=body.meal,
            eaten_at=body.eaten_at,
            group_id=body.group_id,
        )
    except InvalidGtin as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except chain.NotFound as error:
        return JSONResponse(
            status_code=404,
            content=schemas.BarcodeNotFound(detail=str(error), gtin=error.gtin).model_dump(),
        )
    except NotFound as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    return convert.entry(entry, session.get(Food, entry.food_id))


@router.post(
    "/entries/group",
    status_code=status.HTTP_201_CREATED,
    responses={404: {"description": "an unknown food_id; then nothing is logged"}},
)
def create_group(
    body: schemas.EntryGroupCreate, session: SessionDep, now: NowDep
) -> schemas.EntryGroup:
    """Log a plate: one entry per item, sharing group_id, group_name, meal and moment.

    Each entry takes its own snapshot (SPEC 4). Without meal the suggestion applies.
    """
    try:
        group = entries.create_group(
            session,
            body.group_name,
            [(item.food_id, item.grams) for item in body.items],
            meal=body.meal,
            eaten_at=body.eaten_at or now,
        )
    except NotFound as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    return convert.entry_group(group)


GROUP_NOT_FOUND = {404: {"description": "no entry has this group_id"}}


@router.patch("/entries/group/{group_id}", responses=GROUP_NOT_FOUND)
def update_group(
    group_id: UUID, body: schemas.EntryGroupUpdate, session: SessionDep
) -> schemas.EntryGroup:
    """Change meal or name of every entry of the plate; the snapshots stay."""
    try:
        group = entries.update_group(session, group_id, body.group_name, body.meal)
    except NotFound as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    return convert.entry_group(group)


@router.delete(
    "/entries/group/{group_id}", status_code=status.HTTP_204_NO_CONTENT, responses=GROUP_NOT_FOUND
)
def delete_group(group_id: UUID, session: SessionDep) -> Response:
    """Remove every entry of the plate, also for "Rückgängig"."""
    try:
        entries.delete_group(session, group_id)
    except NotFound as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/entries/{entry_id}", responses=NOT_FOUND)
def update_entry(entry_id: int, body: schemas.EntryUpdate, session: SessionDep) -> schemas.Entry:
    """Change amount (new snapshot) or meal (snapshot unchanged)."""
    try:
        entry = entries.update_entry(session, entry_id, grams=body.grams, meal=body.meal)
    except NotFound as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    return convert.entry(entry, session.get(Food, entry.food_id))


@router.delete("/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT, responses=NOT_FOUND)
def delete_entry(entry_id: int, session: SessionDep) -> Response:
    """Remove an entry, also for "Rückgängig"."""
    try:
        entries.delete_entry(session, entry_id)
    except NotFound as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/recent")
def recent(session: SessionDep) -> list[schemas.FoodSummary]:
    """Recent chips: the 8 most used foods (entries, recency), with the standard serving."""
    return [
        convert.food_summary(food, serving) for food, serving, _ in entries.recent_foods(session)
    ]


@router.get("/chips")
def chips(session: SessionDep) -> list[schemas.Chip]:
    """The chip row of the dock after "+ Schnellzugriff" and the cookbook: every
    Schnellzugriff and the recent foods of /recent, the latest used first; a Schnellzugriff
    never logged follows the used chips. A food chip logs the amount last logged, as the
    amount sheet starts with it."""
    return [
        schemas.Chip(combo=convert.combo(chip))
        if isinstance(chip, ComboView)
        else schemas.Chip(
            food=convert.food_summary(*chip),
            grams=next(iter(foods.last_grams(session, chip[0].id, limit=1)), chip[1].grams),
        )
        for chip in combos.dock_chips(session)
    ]
