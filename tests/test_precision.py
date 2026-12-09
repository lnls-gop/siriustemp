from temperature_dashboard.epics_monitor import _temperature_text, _temperature_to_celsius


def test_temperature_text_truncates_without_rounding():
    assert _temperature_text(23.129) == "23.12"
    assert _temperature_text(23.999) == "23.99"
    assert _temperature_text(-7.899) == "-7.89"
    assert _temperature_text(20) == "20.00"
    assert _temperature_text(-0.001) == "0.00"
    assert _temperature_text(None) is None


def test_kelvin_pv_conversion_to_celsius():
    pv = "SI-03SP:RF-CryoMod-1:BT111_CavBotTemp-Mon"
    assert _temperature_to_celsius(pv, 296.15) == 23.0
    assert _temperature_text(_temperature_to_celsius(pv, 77.0)) == "-196.15"
    assert _temperature_to_celsius("OTHER:PV:Temp-Mon", 296.15) == 296.15
