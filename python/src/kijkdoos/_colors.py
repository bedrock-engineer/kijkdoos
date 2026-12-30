"""Colors for the values of a column."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import numpy as np
import polars as pl

DISTINCT = [
    *("#4477aa", "#ee6677", "#228833", "#ccbb44", "#66ccee"),
    *("#aa3377", "#dd8844", "#44aa99", "#332288", "#999933"),
]
# From viridis, without its darkest and lightest ends
RAMP = np.array([[72, 40, 120], [49, 104, 142], [38, 167, 132], [120, 205, 85], [221, 227, 25]])

LONGEST = 40
"""How many values the legend lists."""

Legend = list[tuple[str, str]]


def colors_of(
    values: pl.Series, colors: Mapping[Any, str] | None = None
) -> tuple[list[str | None], Legend]:
    """A color for each value, and the legend. Missing values have no color.

    With ``colors`` the values that are in it have those, and the others none. Without it, up to
    ten values get distinct colors. More get a ramp: numbers by their size, and other values in
    alphabetical order.
    """
    known = values.drop_nulls().unique().sort()
    if known.dtype == pl.Categorical or isinstance(known.dtype, pl.Enum):
        known = values.drop_nulls().cast(pl.String).unique().sort()
        values = values.cast(pl.String)
    if colors is not None:
        present = set(known)
        by_value = {value: color for value, color in colors.items() if value in present}
    elif len(known) <= len(DISTINCT):
        by_value = dict(zip(known, DISTINCT, strict=False))
    elif known.dtype.is_numeric():
        low, high = float(known.min()), float(known.max())  # type: ignore[arg-type]
        ramp = [
            None if value is None else _ramp((float(value) - low) / (high - low))
            for value in values
        ]
        steps = np.linspace(0, 1, 5)
        return ramp, [(f"{low + step * (high - low):.4g}", _ramp(step)) for step in steps]
    else:
        by_value = {value: _ramp(i / (len(known) - 1)) for i, value in enumerate(known)}
    legend = [(str(value), color) for value, color in by_value.items()]
    if len(legend) > LONGEST:
        legend = [*legend[:LONGEST], (f"and {len(legend) - LONGEST} more", "transparent")]
    return [by_value.get(value) for value in values], legend


def _ramp(fraction: float) -> str:
    at = np.linspace(0, 1, len(RAMP))
    red, green, blue = (round(np.interp(fraction, at, channel)) for channel in RAMP.T)
    return f"#{red:02x}{green:02x}{blue:02x}"
