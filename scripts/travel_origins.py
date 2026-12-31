"""Date-based home-airport assumptions; explicit itineraries take priority."""
import datetime as dt


def origin_for_trip(raw, defaults):
    explicit = str(raw.get("origin") or "").strip().upper()
    if explicit:
        return explicit, "Explicit trip origin."
    value = raw.get("date")
    try:
        date = dt.date.fromisoformat(value) if isinstance(value, str) else None
    except ValueError:
        date = None
    periods = defaults.get("originPeriods") or []
    if date is not None:
        for period in periods:
            start = dt.date.fromisoformat(period["start"])
            end = dt.date.fromisoformat(period["end"]) if period.get("end") else dt.date.max
            if start <= date <= end:
                origin = str(period["origin"]).upper()
                return origin, f"Estimated home airport from user-supplied career period: {origin}."
        if periods:
            return "", "Trip date falls outside supplied origin periods; origin needs review."
    # Preserve existing undated estimates, visibly flagged rather than assigning a date.
    origin = str(defaults.get("origin") or "").upper()
    return origin, f"Legacy fallback origin {origin}; missing/invalid trip date prevents period matching; review needed."
