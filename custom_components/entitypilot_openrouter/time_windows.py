"""Pure time-window resolution. All evaluation uses one reference instant.

Supported: -Nh, -Nd (duration), today, yesterday, this_week,
'daily@HH:MM-HH:MM' (most recent completed occurrence), and explicit
ISO-8601 start/end supplied as two arguments or 'start/end' expression.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

_DURATION = re.compile(r"^-(\d+(?:\.\d+)?)([hd])$", re.I)
_DAILY = re.compile(r"^daily@(\d{2}:\d{2})-(\d{2}:\d{2})$", re.I)


class WindowError(ValueError):
    """Invalid or ambiguous history window."""


@dataclass(frozen=True)
class TimeWindow:
    start: datetime
    end: datetime
    expression: str
    timezone_name: str

    @property
    def utc_start(self) -> datetime:
        return self.start.astimezone(timezone.utc)

    @property
    def utc_end(self) -> datetime:
        return self.end.astimezone(timezone.utc)

    def as_dict(self) -> dict:
        return {
            "expression": self.expression,
            "timezone": self.timezone_name,
            "start": self.start.isoformat(),
            "end": self.end.isoformat(),
            "start_utc": self.utc_start.isoformat(),
            "end_utc": self.utc_end.isoformat(),
            "duration_seconds": (self.utc_end - self.utc_start).total_seconds(),
        }


def _aware(value: str) -> datetime:
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except (ValueError, AttributeError) as exc:
        raise WindowError("An explicit timestamp must be ISO 8601 with a UTC offset") from exc
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise WindowError("Absolute timestamps must include a timezone offset")
    return parsed


def resolve_window(
    expression: str | None,
    *,
    now: datetime,
    timezone_name: str,
    start: str | None = None,
    end: str | None = None,
) -> TimeWindow:
    """Resolve exactly one window with deterministic precedence and validation.

    Explicit bounds are a pair; they cannot be mixed with an expression.
    The endpoint is inclusive only as far as Recorder's own query semantics.
    """
    if now.tzinfo is None or now.utcoffset() is None:
        raise WindowError("Reference time must be timezone-aware")
    tz = ZoneInfo(timezone_name)
    current = now.astimezone(tz)

    if start is not None or end is not None:
        if not (start and end) or expression:
            raise WindowError("Use either a window expression or both start/end bounds")
        beginning, ending = _aware(start).astimezone(tz), _aware(end).astimezone(tz)
        label = "absolute"
    else:
        expr = (expression or "").strip()
        if not expr:
            raise WindowError("History window cannot be empty")
        label = expr
        match = _DURATION.fullmatch(expr)
        if match:
            amount = float(match.group(1))
            if amount <= 0 or amount > 24 * 365:
                raise WindowError("Rolling history duration must be positive and at most 365 days")
            seconds = amount * (3600 if match.group(2).lower() == "h" else 86400)
            ending = current
            beginning = (current.astimezone(timezone.utc) - timedelta(seconds=seconds)).astimezone(tz)
        elif expr in ("today", "yesterday", "this_week"):
            today = current.date()
            if expr == "today":
                day = today
                ending = current
            elif expr == "yesterday":
                day = today - timedelta(days=1)
                ending = datetime.combine(today, time.min, tzinfo=tz)
            else:
                day = today - timedelta(days=today.weekday())
                ending = current
            beginning = datetime.combine(day, time.min, tzinfo=tz)
        elif match := _DAILY.fullmatch(expr):
            try:
                from_time, to_time = (time.fromisoformat(x) for x in match.groups())
            except ValueError as exc:
                raise WindowError("Daily window must use 24-hour HH:MM times") from exc
            day = current.date()
            beginning = datetime.combine(day, from_time, tzinfo=tz)
            ending = datetime.combine(day, to_time, tzinfo=tz)
            if ending <= beginning:
                ending += timedelta(days=1)  # e.g. daily@22:00-02:00
            while ending.astimezone(timezone.utc) > now.astimezone(timezone.utc):
                beginning -= timedelta(days=1)
                ending -= timedelta(days=1)
        elif "/" in expr:
            parts = expr.split("/")
            if len(parts) != 2:
                raise WindowError("Absolute interval must be 'start/end'")
            beginning, ending = (_aware(x).astimezone(tz) for x in parts)
        else:
            raise WindowError(f"Unsupported history window: {expr!r}")

    if beginning.astimezone(timezone.utc) >= ending.astimezone(timezone.utc):
        raise WindowError("Window start must precede window end")
    if ending.astimezone(timezone.utc) > now.astimezone(timezone.utc) + timedelta(seconds=1):
        raise WindowError("History window cannot end in the future")
    return TimeWindow(beginning, ending, label, timezone_name)
