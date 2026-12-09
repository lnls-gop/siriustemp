#!/usr/bin/env python3
"""Compatibility entry point for the current browser regression."""
from pathlib import Path
import runpy
runpy.run_path(str(Path(__file__).with_name("verify_v11014_browser.py")), run_name="__main__")
