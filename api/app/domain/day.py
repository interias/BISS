"""Day boundary: a day is the calendar day in Europe/Berlin, it starts at midnight."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

TIMEZONE = ZoneInfo("Europe/Berlin")


def to_local(moment: datetime) -> datetime:
    """Convert an aware datetime to Europe/Berlin."""
    if moment.tzinfo is None or moment.utcoffset() is None:
        raise ValueError("datetime must be timezone-aware")
    return moment.astimezone(TIMEZONE)


def day_of(eaten_at: datetime) -> date:
    """Return the day an entry eaten at the given moment belongs to."""
    return to_local(eaten_at).date()
