from pathlib import Path


CSS = (Path(__file__).resolve().parents[1] / "static" / "css" / "styles.css").read_text(encoding="utf-8")


def test_hover_readout_keeps_v2320_baseline_and_scales_for_uhd():
    marker = "/* UHD typography --------------------------------------------------------- */"
    block = CSS.split(marker, 1)[1]
    assert "font-size: calc(26px * var(--hover-scale, 1)) !important;" in block
    assert "min-height: calc(82px * var(--hover-scale, 1))" in block
    assert ".hover-pv-name," in block
    assert ".hover-pv-value" in block


def test_chart_metadata_scales_with_display_profile():
    marker = "/* UHD typography --------------------------------------------------------- */"
    block = CSS.split(marker, 1)[1]
    assert "--chart-meta-scale" in block
    assert ".summary-group" in block
    assert ".alarm-line-legend" in block
    assert ".panel-title" in block


def test_multiview_alignment_and_selection_controls_have_dedicated_layout_rules():
    marker = "/* MultiView interaction, spacing and alignment -------------------------- */"
    block = CSS.split(marker, 1)[1]
    assert ".monitor-grid.multi {" in block
    assert "align-items: stretch;" in block
    assert ".panel-remove-button" in block
    assert ".multiview-edit-button" in block
    assert ".secondary-footer-actions" in block


def test_v2326_overrides_cover_compact_uhd_grid_and_panel_settings():
    marker = "/* Display profiles, per-chart settings and UHD compact grid ------------- */"
    block = CSS.split(marker, 1)[1]
    assert ".monitor-grid.multi.compact-uhd-grid" in block
    assert ".panel-settings-button" in block
    assert ".panel-header-actions" in block
    assert "--thermal-gradient-height" in block


def test_multiview_fit_screen_is_optional_and_uses_adaptive_matrix_only_when_active():
    assert ".multiview-fit-toggle" in CSS
    assert ".monitor-view.multiview-fit-screen" in CSS
    assert "height: 100vh;" in CSS
    assert "max-height: 100vh;" in CSS
    assert "overflow: hidden;" in CSS
    assert ".monitor-grid.multi.fit-screen" in CSS
    fit_block = CSS.split("/* Optional MultiView Fit Screen", 1)[1]
    assert "six-track row" in fit_block
    assert "height: 100% !important;" in fit_block
    assert "--multiview-fit-scale" in fit_block
    assert "--multiview-fit-gap" in fit_block
