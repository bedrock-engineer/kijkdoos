import polars as pl

from kijkdoos._colors import DISTINCT, colors_of


def test_a_few_values_get_distinct_colors() -> None:
    colors, legend = colors_of(pl.Series(["beam", None, "column", "beam"], dtype=pl.Categorical))
    assert colors == [DISTINCT[0], None, DISTINCT[1], DISTINCT[0]]
    assert legend == [("beam", DISTINCT[0]), ("column", DISTINCT[1])]


def test_many_numbers_get_a_ramp_by_size() -> None:
    colors, legend = colors_of(pl.Series([*range(12), 100]))
    assert colors[0] == legend[0][1] and colors[-1] == legend[-1][1]
    assert colors[8] != colors[-1]
    assert [label for label, _ in legend] == ["0", "25", "50", "75", "100"]
