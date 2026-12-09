from pathlib import Path

APP_JS = Path("static/js/app.js").read_text(encoding="utf-8")
SERVER = Path("server.py").read_text(encoding="utf-8")
STYLES = Path("static/css/styles.css").read_text(encoding="utf-8")


def test_log_menu_has_only_two_grouped_log_types():
    assert "Alarm/ Events" in APP_JS
    assert "Sensor Faults" in APP_JS
    assert APP_JS.count('class="log-format-button" role="menuitem" data-action="download-log"') == 2
    assert APP_JS.count('class="log-format-button" role="menuitem" data-action="download-problem-log"') == 2
    assert "Temperature PV Status" not in APP_JS
    assert 'data-action="download-status-log"' not in APP_JS


def test_log_menu_has_csv_and_txt_for_each_type():
    assert APP_JS.count('data-format="csv"') >= 2
    assert APP_JS.count('data-format="txt"') >= 2
    assert 'downloadLogFile("events"' in APP_JS
    assert 'downloadLogFile("sensor-faults"' in APP_JS


def test_download_progress_is_visible_for_log_downloads():
    assert "log-download-progress" in APP_JS
    assert "readResponseBlobWithProgress" in APP_JS
    assert "Downloading..." in APP_JS
    assert "Download ready" in APP_JS
    assert "log-download-progress-bar.indeterminate" in STYLES


def test_temperature_status_download_endpoint_is_removed():
    assert "/api/temperature-pv-status/download" not in SERVER
    assert "/api/temperature-pv-status/download" not in APP_JS


def test_sensor_faults_uses_existing_problem_endpoint_and_new_filename():
    assert "/api/problems/download?format=${format}" in APP_JS
    assert "sirius_temperature_sensor_faults_" in SERVER
    assert "SiriusTemp - SENSOR FAULTS" in SERVER
