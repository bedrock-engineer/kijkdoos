import marimo

__generated_with = "0.25.2"
app = marimo.App(width="medium")


@app.cell
def _():
    import math

    import marimo as mo
    import polars as pl
    from bimpolars import data, georeferenced_bim_crs, read_ifc, set_crs

    from kijkdoos import Viewer

    return Viewer, data, georeferenced_bim_crs, math, mo, pl, read_ifc, set_crs


@app.cell
def _(mo):
    mo.md("""
    # Sixty5 in kijkdoos

    The structure of Sixty5, a building at Strijp-S in Eindhoven, at its place on the map. Click an
    element to see its row in the table below, and shift-click to select several.
    """)
    return


@app.cell
def _(data, georeferenced_bim_crs, math, read_ifc, set_crs):
    # The IFC file doesn't say where the building is, so that comes from its architects
    model = read_ifc(data.fetch(data.SIXTY5_STRUCTURAL))
    crs = georeferenced_bim_crs(
        "EPSG:7415",
        easting=160_071.5,
        northing=384_156.5,
        orthometric_height=18.625,
        rotation=math.degrees(math.atan2(-0.7700680491484481, 0.6379617540893054)),
        unit=model,
    )
    elements = set_crs(model, crs).frame
    return (elements,)


@app.cell
def _(mo):
    color_by = mo.ui.dropdown({"Material": None, "Class": "class"}, "Material", label="Color by")
    color_by
    return (color_by,)


@app.cell
def _(Viewer, elements, mo):
    viewer = mo.ui.anywidget(Viewer(elements))
    viewer
    return (viewer,)


@app.cell
def _(color_by, viewer):
    viewer.widget.color_by = color_by.value
    return


@app.cell
def _(viewer):
    viewer.selection
    return


if __name__ == "__main__":
    app.run()
